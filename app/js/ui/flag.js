// A flag beside an imported game's opponent. Windows does not draw flag emoji, so a flag is a file
// in the bundle (the MIT flag-icons set, 4x3, licence next to the files) rather than a character.
//
// The codes below are exactly the files that ship, so a site answering with something odd can never
// put a broken image in the list. IL draws a plain black flag by his own decision, stated on record:
// he stands with the Palestinian cause and does not want Israel's flag in his app, so a black square
// takes its place. It is a product decision, not a fault, and no later cleanup of special cases may
// remove it.
//
// The slot never falls back to nothing. A row with no country, a code we do not ship, or an image
// that fails to load draws the app's white pawn - the same placeholder a player with no picture gets
// everywhere else (item 20) - so a row can never show an empty gap where a flag belongs.
import { pawnMark } from './avatar.js';
import { html, raw } from './dom.js';

const BLACK = 'il';
const CODES = new Set(('ad ae af afu ag ai al am ao aq ar arab as asean at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq bq-bo bq-se br bs bt bv bw by bz ca cc cd cefta cf cg ch ci ck cl cm cn co cp cr cu cv cw cx cy cz de dg dj dk dm do dz eac ec ee eg eh er es es-ct es-ga es-pv et eu fi fj fk fm fo fr ga gb gb-eng gb-nir gb-sct gb-wls gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu ic id ie il im in io iq iq-kr ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nato nc ne nf ng ni nl no np nr nu nz om pa pc pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh sh-ac sh-hl sh-ta si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um un us uy uz va vc ve vg vi vn vu wf ws xk xx ye yt za zm zw').split(' '));

/**
 * The flag for a two-letter country code, or the app's pawn when there is no flag to draw.
 * @param {string} code
 * @param {string} [cls] extra class for the img
 * @returns {string}
 */
export function flag(code, cls) {
  const c = String(code || '').trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(c) || !CODES.has(c)) return `<span class="flgn" style="display:inline-block;vertical-align:-2px;margin:0 6px">${pawnMark(13)}</span>`;
  const file = c === BLACK ? '_black' : c;
  return `<img class="flg${cls ? ' ' + cls : ''}" src="assets/flags/${file}.svg" alt="" width="18" height="13" loading="lazy" decoding="async" style="border-radius:2px;object-fit:cover;vertical-align:-2px;margin:0 6px">`;
}

/** The codes that ship, for the tests to hold the two lists together. */
export const FLAG_CODES = CODES;

// An image that fails to load is the same case as a code we do not have: the slot keeps the pawn
// rather than a broken box. Capture phase, because an image error does not bubble.
document.addEventListener('error', e => {
  const t = /** @type {HTMLImageElement} */ (e.target);
  if (t && t.tagName === 'IMG' && t.classList.contains('flg')) {
    const s = document.createElement('span');
    s.className = 'flgn';
    s.setAttribute('style', 'display:inline-block;vertical-align:-2px;margin:0 6px');
    s.innerHTML = html`${raw(pawnMark(13))}`;
    t.replaceWith(s);
  }
}, true);
