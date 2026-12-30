// Writing text to the clipboard, with the fallback that makes it work everywhere.
//
// A clipboard write can be refused - the window is not focused, the platform withholds the
// permission - and a silent no-op reads as a button that does nothing. So a refusal says so. It
// lives here rather than in app.js because more than one module offers a copy control: the
// engine-failure note has one, and a module that wants to copy a line must not import the page.

import { toast } from './toast.js';
import { L } from '../i18n/index.js';

/**
 * Put a string on the clipboard, and say whether it landed.
 * @param {string} t the text to copy
 * @returns {Promise<void>}
 */
export async function copyTxt(t) {
  try {
    await navigator.clipboard.writeText(t);
    toast(L('تم النسخ', 'Copied'));
  } catch (e) {
    // Older and unfocused contexts have no clipboard API at all, and execCommand still works there.
    const a = document.createElement('textarea');
    a.value = t;
    document.body.appendChild(a);
    a.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      /* no execCommand here either: the toast below says it did not land */
    }
    a.remove();
    toast(ok ? L('تم النسخ', 'Copied') : L('تعذّر النسخ — الصق يدويًا', 'Copy failed — paste it manually'));
  }
}
