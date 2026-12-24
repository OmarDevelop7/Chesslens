import { L } from '../i18n/index.js';
import { esc } from '../ui/dom.js';

/** Newest first: by the saved timestamp, then by the date the game itself carries. */
export const byNewest = (a, b) => (b.t || 0) - (a.t || 0) || String(b.date || '').localeCompare(String(a.date || ''));

const MONTHS = [
  ['يناير', 'Jan'],
  ['فبراير', 'Feb'],
  ['مارس', 'Mar'],
  ['أبريل', 'Apr'],
  ['مايو', 'May'],
  ['يونيو', 'Jun'],
  ['يوليو', 'Jul'],
  ['أغسطس', 'Aug'],
  ['سبتمبر', 'Sep'],
  ['أكتوبر', 'Oct'],
  ['نوفمبر', 'Nov'],
  ['ديسمبر', 'Dec']
];

// PGN writes its date as 2026.10.12, which is a database value, not a date. Say the month.
/**
 * @param {string} v the date as the library stores it
 * @param {boolean} [short] a narrow row has no room for the year
 * @returns {string}
 */
export function fmtDate(v, short) {
  const m = String(v || '').match(/^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})/);
  if (!m) return v || '';
  const y = +m[1],
    mo = +m[2],
    d = +m[3];
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return v || '';
  const nm = MONTHS[mo - 1];
  // A narrow row has no room for the year, and an ellipsis landing inside it reads as broken.
  if (short) return L(`${d} ${nm[0]}`, `${d} ${nm[1]}`);
  return L(`${d} ${nm[0]} ${y}`, `${d} ${nm[1]} ${y}`);
}

// Which rating the number is, named the way the filter chips name the formats: a bare "ELO" left
// the reader guessing, and a bullet rating under a rapid player's name reads as a wrong number.
export const FMT_LABEL = { bullet: ['رصاص', 'Bullet'], blitz: ['خاطف', 'Blitz'], rapid: ['سريع', 'Rapid'], classical: ['كلاسيكي', 'Classical'], daily: ['يومي', 'Daily'] };
/** The name of a speed in the reader's language. One table, one function: the import chips used to
    keep a second copy of the same words, which is how one of them ends up untranslated. */
export const fmtName = k => (FMT_LABEL[k] ? L(FMT_LABEL[k][0], FMT_LABEL[k][1]) : '');
/** A player's rating line: the number, which format it belongs to, and the site's title. */
export const eloLine = p => {
  const bits = [];
  if (p && p.rating) {
    const f = p.rateFormat && FMT_LABEL[p.rateFormat];
    bits.push(`<span class="n">${esc(p.rating)}</span> · ${f ? L(f[0], f[1]) : 'ELO'}`);
  }
  if (p && p.title) bits.push(esc(p.title));
  return bits.length ? `<span dir="ltr">${bits.join(' · ')}</span>` : '';
};

/** An accuracy as a percentage, or a dash when there is none. */
export const cardPct = v => (v == null ? '—' : Math.round(v) + '%');

/** A player's name with their rating beside it, as one left-to-right block inside the sentence. */
export const nameRating = (name, rating, cls) => `<bdi>${esc(name)}${rating ? ` <span class="${cls || 'mu n'}">${esc(rating)}</span>` : ''}</bdi>`;
