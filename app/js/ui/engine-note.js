// What the engine is, said next to the depth control: name, threads and hash when it is the real
// engine, and a plain sentence when it is not. It is a state rather than a string because the note
// is redrawn when the language changes, so an Arabic sentence never survives into the English UI.

import { $ } from './dom.js';
import { L } from '../i18n/index.js';
import { copyTxt } from './clipboard.js';

/** @type {{kind:string,text:string}|null} */
let ENOTE = null;

export function paintEngineNote() {
  if (!$('#engnote')) {
    const n = document.createElement('div');
    n.id = 'engnote';
    const dp = $('#dp');
    if (dp && dp.parentNode) dp.insertAdjacentElement('afterend', n);
  }
  const el = $('#engnote');
  if (!el) return;
  el.innerHTML = '';
  if (!ENOTE) {
    el.hidden = true;
    el.textContent = '';
    return;
  }
  el.hidden = false;
  el.style.cssText = 'font-size:12px;margin:4px 0 0;line-height:1.45;' + (ENOTE.kind === 'fail' ? 'color:#e0463f' : 'color:var(--mute)');
  el.textContent =
    ENOTE.kind === 'fail'
      ? L('تعذّر تشغيل محرك سطح المكتب، لذا سنستخدم محرك المتصفح الأبطأ.', 'The desktop engine could not start, so the slower in-page engine is being used.')
      : ENOTE.text;
  // A dead engine is not the user's fault and it is fixable: offer the retry rather than
  // leaving them with a sentence telling them the app is slower than it should be.
  if (ENOTE.kind === 'fail') {
    const b = document.createElement('button');
    b.className = 'btn sm';
    b.dataset.act = 'retryeng';
    b.style.marginInlineStart = '8px';
    b.textContent = L('حاول مرة أخرى', 'Try again');
    el.appendChild(b);
    if (ENOTE.text) el.appendChild(whyDetails(ENOTE.text));
  }
}

// Why it failed, in one line, behind a disclosure so the sentence above stays calm. The server has
// already taken the machine's own paths out of it, and it can be copied in one click: a report that
// says "it fell back" cannot be acted on, a report that says "EACCES on the engine binary" can.
function whyDetails(why) {
  const d = document.createElement('details');
  d.className = 'disc';
  d.style.marginTop = '4px';
  const s = document.createElement('summary');
  s.textContent = L('التفاصيل التقنية', 'Technical details');
  const body = document.createElement('div');
  body.className = 'disc-body';
  const code = document.createElement('div');
  code.className = 'sm n';
  code.id = 'engwhy';
  code.dir = 'ltr';
  code.style.wordBreak = 'break-word';
  code.textContent = why;
  const copy = document.createElement('button');
  copy.type = 'button';
  copy.className = 'bt';
  copy.textContent = L('نسخ', 'Copy');
  // The button carries its own handler. It used to rely on one delegated [data-copy] path in
  // app.js, which was removed as unreachable because no markup in the page carries that attribute -
  // this control is built here, at the moment the engine fails, and the click then did nothing at
  // all on the one screen where the text is worth copying.
  copy.addEventListener('click', () => copyTxt(why));
  body.append(code, copy);
  d.append(s, body);
  return d;
}

export function setEngineNote(text, warn) {
  // A warning is not a string: the failure sentence belongs to this module, so an empty text must
  // still raise it. Passing '' with warn used to store null and hide the note, which is how a build
  // that fell back to the slower in-page engine came to say nothing about it.
  ENOTE = warn ? { kind: 'fail', text: text || '' } : text ? { kind: 'ok', text } : null;
  paintEngineNote();
}
