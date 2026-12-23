// A flag beside an imported game's opponent. Windows does not draw flag emoji, so a flag is a file
// in the bundle (the MIT flag-icons set, 4x3, licence next to the files) rather than a character.
//
// The codes below are exactly the files that ship: a code that is not in this list draws nothing at
// all, so a site answering with something odd can never put a broken image in the list. IL is drawn
// as a plain black flag by product decision, and that is a file of its own (`_black.svg`), so the
// decision lives in one place and no other code can reach it by accident.
const CODES = new Set(('ad ae af afu ag ai al am ao aq ar arab as asean at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq bq-bo bq-se br bs bt bv bw by bz ca cc cd cefta cf cg ch ci ck cl cm cn co cp cr cu cv cw cx cy cz de dg dj dk dm do dz eac ec ee eg eh er es es-ct es-ga es-pv et eu fi fj fk fm fo fr ga gb gb-eng gb-nir gb-sct gb-wls gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu ic id ie il im in io iq iq-kr ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nato nc ne nf ng ni nl no np nr nu nz om pa pc pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh sh-ac sh-hl sh-ta si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um un us uy uz va vc ve vg vi vn vu wf ws xk xx ye yt za zm zw').split(' '));
const BLACK = 'il';

/**
 * The flag for a two-letter country code, or an empty string when there is nothing to draw.
 * @param {string} code
 * @param {string} [cls] extra class for the img
 * @returns {string}
 */
export function flag(code, cls) {
  const c = String(code || '').trim().toLowerCase();
  if (!/^[a-z]{2}$/.test(c) || !CODES.has(c)) return '';
  const file = c === BLACK ? '_black' : c;
  return `<img class="flg${cls ? ' ' + cls : ''}" src="assets/flags/${file}.svg" alt="" width="18" height="13" loading="lazy" decoding="async" style="border-radius:2px;object-fit:cover;vertical-align:-2px;margin-inline-end:6px">`;
}

/** The codes that ship, for the tests to hold the two lists together. */
export const FLAG_CODES = CODES;
