// ChessLens shared import logic. Used by the desktop server (Node) and by the self-hosted site build (browser).
// ctx = { UP:{chesscom,lichess}, getJSON(url), getText(url,accept), dataUri(url)|null }
(function (root) {
  'use strict';
  const USER_RE = /^[A-Za-z0-9_-]{2,40}$/;
  const AV_RE = /^https:\/\/([\w-]+\.)?chesscomfiles\.com\//;
  // Avatars are decoration, and chess.com rate-limits anonymous traffic: six parallel workers over
  // sixty names in every import earned a 429, and a 429 fails the whole import. Two at a time, a
  // short gap between them, and a cap on how many names one import looks up.
  const AV_CONCURRENCY = 2, AV_PAUSE_MS = 120, AV_MAX_NAMES = 24;
  const hdrOf = (pgn, k) => { const m = new RegExp('\\[' + k + ' "([^"]*)"\\]').exec(pgn); return m ? m[1] : ''; };
  const fmtTC = tc => {
    if (!tc) return '';
    if (String(tc).includes('/')) return 'Daily';
    const [b, i] = String(tc).split('+'), m = (+b) / 60;
    return (m >= 1 ? (Number.isInteger(m) ? m : m.toFixed(1)) : b + 's') + (i && i !== '0' ? '+' + i : m >= 1 ? ' min' : '');
  };
  const cut = (s, n) => String(s == null ? '' : s).slice(0, n);

  function mk(ctx) {
    const { UP, getJSON, getText } = ctx, avOk = ctx.avOk || (u => AV_RE.test(u));
    // One request per name, not two: /pub/player carries the avatar and the country together, so the
    // flag costs nothing extra. A country that is missing, or is not a two-letter code, is stored as
    // empty and the card simply shows no flag - a flag is decoration and must never hold up a list.
    // A name that failed is not a name that fails for ever. The cache used to keep the empty answer for
    // the life of the process, so a row that lost its flag when the host hiccuped never got one back,
    // however many times the reader imported again - the name was never asked for a second time. A
    // success is kept for a day, a failure for ten minutes, and the next import asks again.
    const AV_OK_MS = 24 * 60 * 60 * 1000, AV_FAIL_MS = 10 * 60 * 1000;
    const avCache = new Map(), pRaw = new Map();
    const avFresh = h => !!h && Date.now() - h.t < (h.c || h.a ? AV_OK_MS : AV_FAIL_MS);
    // Which format the account card speaks for, when the site gives more than one: rapid, then the
    // faster formats, then the slowest. Same order for both sites so the card reads the same either way.
    const RATE_ORDER = ['rapid', 'blitz', 'bullet', 'daily'];
    const cc = v => {
      const t = String(v || '').split('/').filter(Boolean).pop() || '';
      return /^[A-Za-z]{2}$/.test(t) ? t.toUpperCase() : '';
    };
    async function playerOf(name) {
      const hit = avCache.get(name);
      if (avFresh(hit)) return hit;
      /** @type {{a:string,c:string,t:number}} */
      const out = { a: '', c: '', t: Date.now() };
      try {
        const p = await getJSON(`${UP.chesscom}/pub/player/${name}`);
        pRaw.set(name, p);
        // The page can show the host's own URL (its img-src allows it), so a conversion that
        // fails leaves the address in place rather than the pawn: an inlined copy is a nicety,
        // not the picture.
        if (typeof p.avatar === 'string' && avOk(p.avatar)) out.a = ctx.dataUri ? (await ctx.dataUri(p.avatar)) || p.avatar : p.avatar;
        out.c = cc(p.country);
      } catch (e) { /* no avatar, no country: the answer is kept for ten minutes, then asked again */ }
      avCache.set(name, out); return out;
    }
    const avatarOf = async name => (await playerOf(name)).a;
    const pause = ms => new Promise(r => setTimeout(r, ms));
    // Every name asked about gets an answer back, but only the ones we do not already know are looked
    // up. The cap is on lookups, not on names: a page of a hundred names used to spend its twenty-four
    // on whichever names came first, so the rest of the page kept an empty code and, once the list was
    // gone, was never asked about again. Now each import covers the next twenty-four it has not met.
    async function avatars(names) {
      const out = {}; let i = 0;
      const want = [...new Set(names.map(n => String(n).toLowerCase()).filter(n => USER_RE.test(n)))];
      const list = want.filter(n => !avFresh(avCache.get(n))).slice(0, AV_MAX_NAMES);
      await Promise.all(Array.from({ length: Math.min(AV_CONCURRENCY, list.length) }, async () => {
        while (i < list.length) { const n = list[i++]; await playerOf(n); await pause(AV_PAUSE_MS); }
      }));
      for (const n of want) out[n] = avCache.get(n) || { a: '', c: '', t: 0 };
      return out;
    }
    const profileOf = async (p, fallback, avatar) => ({
      name: p.username || fallback, avatar: avatar || '', country: String(p.country || '').split('/').pop(), title: p.title || ''
    });

    async function importChesscom(user, page) {
      const u = user.toLowerCase(), pg = Math.max(0, parseInt(page, 10) || 0);
      const arch = await getJSON(`${UP.chesscom}/pub/player/${u}/games/archives`);
      const all = arch.archives || [], end = all.length - pg * 3, start = Math.max(0, end - 3);
      // chess.com answers 404 with an internal-error body for single months of large accounts
      // (one month of Hikaru's archive does). One dead month must not fail the whole import:
      // skip it, keep the rest, and say "not found" only when every month we asked for failed.
      const months = all.slice(start, Math.max(0, end)).reverse().filter(url => url.startsWith(`${UP.chesscom}/pub/player/${u}/games/`));
      let games = [], skipped = 0, firstErr = null;
      for (const url of months) {
        try { const j = await getJSON(url); games.push(...(j.games || []).reverse()); }
        catch (e) { skipped++; if (!firstErr) firstErr = e; }
      }
      if (months.length && skipped === months.length) throw firstErr;
      games = games.filter(g => g && g.pgn && g.rules === 'chess');
      const names = new Set([u]); games.forEach(g => { names.add(String(g.white.username).toLowerCase()); names.add(String(g.black.username).toLowerCase()); });
      const av = await avatars([...names].filter(n => USER_RE.test(n)).slice(0, 60));
      const list = games.map(g => {
        const wn = g.white.username, bn = g.black.username;
        const res = hdrOf(g.pgn, 'Result') || (g.white.result === 'win' ? '1-0' : g.black.result === 'win' ? '0-1' : '1/2-1/2');
        // A single malformed opening URL used to throw out of here and fail the whole import. The
        // opening name is a label on the card; it is not worth losing thirty games over.
        const eco = hdrOf(g.pgn, 'ECOUrl');
        let open = '';
        if (eco) { try { open = decodeURIComponent(eco.split('/openings/')[1] || '').replace(/-/g, ' ').replace(/\s+\d+\..*$/, '').slice(0, 60); } catch (e) { open = ''; } }
        const aw = av[wn.toLowerCase()] || { a: '', c: '' }, ab = av[bn.toLowerCase()] || { a: '', c: '' };
        return { id: g.url, url: g.url, t: (g.end_time || 0) * 1000, pgn: g.pgn, w: { n: wn, r: g.white.rating, a: aw.a, c: aw.c }, b: { n: bn, r: g.black.rating, a: ab.a, c: ab.c },
          res, date: hdrOf(g.pgn, 'Date').replace(/\./g, '-'), tc: fmtTC(g.time_control), cls: g.time_class || '', open, me: wn.toLowerCase() === u ? 'w' : bn.toLowerCase() === u ? 'b' : null };
      });
      const mine = list.find(g => g.me);
      // The profile is the same response the avatar pass already read for this name: it is taken from
      // there when it is still in hand, and only asked for again if it is not.
      let prof = pRaw.get(u) || { username: user };
      if (!pRaw.has(u)) {
        try { prof = await getJSON(`${UP.chesscom}/pub/player/${u}`); } catch (e) { /* optional */ }
      }
      // av[u] is the {avatar, country} pair the pass collected, not the avatar: passing the pair made
      // the profile's avatar an object, the page's picture test rejected it, and the account card fell
      // back to the pawn on every import while the header, which reads the account answer, had the
      // photo.
      const profile = await profileOf(prof, user, av[u] && av[u].a);
      // The rating under the account's name is the one for the format the player actually plays, not
      // the rating of whichever game happened to be newest: one bullet game at the top of the list put
      // "100 . ELO" under a name whose rapid rating is 301, and the card looked wrong. The player
      // endpoint carries no rating, so the stats endpoint is asked once, on the first page only.
      // Only the first page sets it: every page has a game of its own at the top of its slice, so
      // letting older pages overwrite it made the card drift as the reader paged back (1508, 1445).
      if (pg === 0) {
        try {
          const st = await getJSON(`${UP.chesscom}/pub/player/${u}/stats`);
          const pick = RATE_ORDER.map(k => {
            const o = st && st['chess_' + k];
            return o && o.last && o.last.rating ? { k, r: o.last.rating } : null;
          }).find(Boolean);
          if (pick) { profile.rating = pick.r; profile.rateFormat = pick.k; }
        } catch (e) { /* a rating is not worth failing an import over */ }
        // The last resort is the newest game's own rating, which is what the card used to show alone.
        if (profile.rating == null || profile.rating === '') {
          const m = mine || list.find(g => g.me);
          if (m) profile.rating = m.me === 'w' ? m.w.r : m.b.r;
        }
      }
      return { profile, games: list, more: start > 0 };
    }

    // Lichess keeps the flag on the user profile, not on the game, so the opponents of a page are
    // looked up in one batch: POST /api/users?profile=true takes up to 300 ids. Answers are cached by
    // name for the life of this importer, so paging back through a library asks about each opponent
    // once. A failed batch is not a failed import: the flags go missing and the games stay.
    const lichCache = new Map();
    // Lichess answers /api/users with a 429 for anonymous traffic once the per-address budget is
    // spent, and paging back through a library would ask again for every page. One refusal parks the
    // batch for five minutes: the flags are decoration, and the import must not spend its rate limit
    // on them.
    let flagsParkedUntil = 0;
    async function lichessFlags(names) {
      /** @type {Record<string,string>} */
      const out = {}, want = [];
      for (const n of names) {
        const k = String(n || '').toLowerCase();
        if (!k) continue;
        if (lichCache.has(k)) out[k] = lichCache.get(k);
        else if (USER_RE.test(k)) want.push(k);
      }
      if (want.length && typeof ctx.postJSON === 'function' && Date.now() > flagsParkedUntil) {
        for (let i = 0; i < want.length; i += 300) {
          const chunk = want.slice(i, i + 300);
          try {
            const arr = await ctx.postJSON(`${UP.lichess}/api/users?profile=true`, 'ids=' + encodeURIComponent(chunk.join(',')), 'application/x-www-form-urlencoded');
            for (const u of arr || []) {
              const k = String((u && (u.id || u.username)) || '').toLowerCase();
              if (!k) continue;
              const c = cc(u.profile && (u.profile.flag || u.profile.country));
              out[k] = c; lichCache.set(k, c);
            }
          } catch (e) {
            // decoration: the list is still the list. A rate limit also parks the next attempt.
            if (e && e.code === 'rate_limited') flagsParkedUntil = Date.now() + 5 * 60 * 1000;
          }
        }
        for (const k of want) if (!(k in out)) { out[k] = ''; lichCache.set(k, ''); }
      }
      return out;
    }

    async function importLichess(user, before) {
      const enc = encodeURIComponent(user), b = parseInt(before, 10);
      const url = `${UP.lichess}/api/games/user/${enc}?max=30&pgnInJson=true&opening=true&clocks=false&evals=false${b > 0 ? '&until=' + (b - 1) : ''}`;
      // One page of games is one request, so a 429 here ends the whole lichess import: the upstream
      // layer has already waited out its own ladder by the time this throws, and there is no other
      // call to carry on with. So a throttle gets one more try of its own, honouring Retry-After,
      // before the import gives up - a reader who was throttled mid-scan keeps the games.
      let nd;
      for (let a = 0; ; a++) {
        try { nd = await getText(url, 'application/x-ndjson'); break; }
        catch (e) {
          if (e.code !== 'rate_limited' || a >= 1) throw e;
          await new Promise(r => setTimeout(r, Math.min(30000, e.retryAfter || 2000)));
        }
      }
      const prof = await getJSON(`${UP.lichess}/api/user/${enc}`).catch(() => ({ username: user }));
      const u = user.toLowerCase(), list = [];
      // How many games the page actually carried, before the filters below drop the variants and the
      // aborted ones. "more" has to answer that question: a page of thirty with three variants in it
      // is still a full page, and saying there is nothing older made those games unreachable.
      let raw = 0;
      for (const line of nd.split('\n')) {
        if (!line.trim()) continue; let g; try { g = JSON.parse(line); } catch (e) { continue; }
        raw++;
        if (g.variant !== 'standard' || g.status === 'aborted' || !g.pgn) continue;
        const nameOf = p => (p && p.user && p.user.name) || (p && p.aiLevel ? 'Stockfish ' + p.aiLevel : 'Anonymous');
        const W = g.players.white, B = g.players.black, wn = nameOf(W), bn = nameOf(B);
        list.push({ id: g.id, url: 'https://lichess.org/' + g.id, t: g.createdAt, pgn: g.pgn, w: { n: wn, r: W.rating || '', a: '', c: '' }, b: { n: bn, r: B.rating || '', a: '', c: '' },
          res: g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : '1/2-1/2', date: new Date(g.createdAt).toISOString().slice(0, 10),
          tc: g.clock ? fmtTC(g.clock.initial + '+' + g.clock.increment) : '', cls: g.speed || '', open: g.opening ? cut(g.opening.name, 60) : '',
          me: wn.toLowerCase() === u ? 'w' : bn.toLowerCase() === u ? 'b' : null });
      }
      const pf = prof.perfs || {};
      const lp = ['rapid', 'blitz', 'classical', 'bullet'].map(k => (pf[k] && pf[k].rating ? { k, r: pf[k].rating } : null)).find(Boolean);
      const r = lp ? lp.r : '';
      const names = [...new Set(list.flatMap(g => [g.w.n, g.b.n]).filter(n => n && n.toLowerCase() !== u))];
      const flags = await lichessFlags(names);
      for (const g of list) { g.w.c = flags[g.w.n.toLowerCase()] || ''; g.b.c = flags[g.b.n.toLowerCase()] || ''; }
      return { profile: { name: prof.username || user, avatar: '', country: cc(prof.profile && (prof.profile.flag || prof.profile.country)), title: prof.title || '', rating: r, rateFormat: lp ? lp.k : '' }, games: list, more: raw >= 30 };
    }

    async function accountChesscom(user) {
      const u = user.toLowerCase();
      const [prof, st] = await Promise.all([getJSON(`${UP.chesscom}/pub/player/${u}`), getJSON(`${UP.chesscom}/pub/player/${u}/stats`)]);
      const modes = {}; let W = 0, L = 0, D = 0;
      for (const k of ['bullet', 'blitz', 'rapid', 'daily']) {
        const o = st['chess_' + k]; if (!o) continue; const r = o.record || {};
        modes[k] = { rating: (o.last && o.last.rating) || '', best: (o.best && o.best.rating) || '', w: r.win || 0, l: r.loss || 0, d: r.draw || 0 };
        W += r.win || 0; L += r.loss || 0; D += r.draw || 0;
      }
      const pl = await playerOf(u), av = pl.a;
      // The card under the account's name reads "<rating> · ELO", the same line the Home card reads
      // after an import. The player endpoint carries no rating, so it comes from the stats we have
      // in hand: the account's strongest-established mode first, which is the one its games are in.
      const pick = ['rapid', 'blitz', 'bullet', 'daily'].map(k => (modes[k] && modes[k].rating ? { k, r: modes[k].rating } : null)).find(Boolean);
      const rating = pick ? pick.r : '';
      const base = await profileOf(prof, user, av);
      return { profile: { ...base, country: base.country || pl.c, rating, rateFormat: pick ? pick.k : '' }, stats: { modes, total: { w: W, l: L, d: D, games: W + L + D } } };
    }
    async function accountLichess(user) {
      const p = await getJSON(`${UP.lichess}/api/user/${encodeURIComponent(user)}`), c = p.count || {}, modes = {};
      for (const k of ['bullet', 'blitz', 'rapid', 'classical']) { const o = (p.perfs || {})[k]; if (o && o.games) modes[k] = { rating: o.rating || '', games: o.games }; }
      const pf = p.perfs || {};
      const ap = ['rapid', 'blitz', 'classical', 'bullet'].map(k => (pf[k] && pf[k].rating ? { k, r: pf[k].rating } : null)).find(Boolean);
      const rating = ap ? ap.r : '';
      return { profile: { name: p.username || user, avatar: '', country: cc(p.profile && (p.profile.flag || p.profile.country)), title: p.title || '', rating, rateFormat: ap ? ap.k : '' },
        stats: { modes, total: { w: c.win || 0, l: c.loss || 0, d: c.draw || 0, games: c.all || 0 } } };
    }
    // The countries of a list of names, for rows stored before the country was kept: the library asks
    // once, the answers go through the same cache and the same politeness as an import, and a lookup
    // that failed is asked again later instead of being remembered as an empty flag for ever.
    async function countries(site, names) {
      const list = [...new Set((names || []).map(n => String(n || '').toLowerCase()).filter(n => USER_RE.test(n)))].slice(0, AV_MAX_NAMES);
      if (!list.length) return {};
      if (site === 'l') return await lichessFlags(list);
      const av = await avatars(list);
      /** @type {Record<string,string>} */
      const out = {};
      for (const n of list) out[n] = (av[n] && av[n].c) || '';
      return out;
    }
    return { importChesscom, importLichess, accountChesscom, accountLichess, avatars, countries, cc, AV_MAX_NAMES };
  }
  const api = { mk, USER_RE, AV_RE, hdrOf, fmtTC, AV_MAX_NAMES, AV_CONCURRENCY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CLIMP = api;
})(typeof window !== 'undefined' ? window : this);
