// One list of shortcuts, and the only one. The keydown handler dispatches by id, and Settings renders
// its list from this array, so the keys the app documents cannot drift from the keys that work - the
// two used to be separate: a hand-written list in Settings and a chain of ifs in app.js.
//
// Matching is by `code` for letters (the physical key) and by `key` for named keys. That is what makes
// F and Ctrl+O work on an Arabic layout, where F types "ب": e.key is the character, e.code is the key.

export const SHORTCUTS = [
  { id: 'prev', key: 'ArrowLeft', when: 'game', keys: '\u2190', ar: 'الحركة السابقة', en: 'Previous move' },
  { id: 'next', key: 'ArrowRight', when: 'game', keys: '\u2192', ar: 'الحركة التالية', en: 'Next move' },
  { id: 'first', key: 'Home', when: 'game', keys: 'Home', ar: 'أول حركة', en: 'First move' },
  { id: 'last', key: 'End', when: 'game', keys: 'End', ar: 'آخر حركة', en: 'Last move' },
  { id: 'flip', code: 'KeyF', when: 'game', keys: 'F', ar: 'اقلب الرقعة', en: 'Flip the board' },
  { id: 'open', code: 'KeyO', mod: true, when: 'any', keys: 'Ctrl+O', ar: 'افتح ملف PGN', en: 'Open a PGN file' },
  { id: 'paste', code: 'KeyV', mod: true, when: 'any', keys: 'Ctrl+V', ar: 'الصق PGN', en: 'Paste a PGN' },
  { id: 'find', code: 'KeyF', mod: true, when: 'any', keys: 'Ctrl+F', ar: 'بحث المكتبة', en: 'Search the library' },
  { id: 'cancel', key: 'Escape', when: 'any', keys: 'Esc', ar: 'إلغاء التحليل', en: 'Cancel the analysis' }
];

/** The shortcut an event belongs to, or null. `mod` means Ctrl on Windows/Linux, Cmd on macOS. */
export function shortcutFor(e) {
  const mod = !!(e.ctrlKey || e.metaKey);
  for (const s of SHORTCUTS) {
    if (!!s.mod !== mod) continue;
    if (s.code && e.code === s.code) return s;
    if (s.key && e.key === s.key) return s;
  }
  return null;
}
