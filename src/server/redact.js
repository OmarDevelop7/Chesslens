'use strict';
/* The engine's failure, made safe to show and to keep.
 *
 * The reason an engine did not start is the one fact that turns "it fell back to the slow engine"
 * into something fixable, so it is written to the app's log and offered under the notice. It is also
 * the text most likely to carry a machine's own paths, and a path with someone's name in it is not
 * something to print in the UI or hand to a stranger reading a log. This keeps the reason and takes
 * the names out.
 */

// The roots this app knows it owns: the install and the data folder. Anything under them becomes a
// token, so a log line still says which file it was without saying where the person lives.
function redact(text, roots) {
  let s = String(text == null ? '' : text).replace(/[\r\n]+/g, ' ').slice(0, 400);
  for (const [root, token] of roots || []) {
    if (!root) continue;
    const esc = String(root).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(esc + '[^\\s"\']*', 'g'), token);
  }
  // Whatever is left of a home directory: Windows, macOS and Linux shapes.
  s = s.replace(/[A-Za-z]:\\Users\\[^\\\s"']+/g, '%USERPROFILE%');
  s = s.replace(/\/Users\/[^/\s"']+/g, '~');
  s = s.replace(/\/home\/[^/\s"']+/g, '~');
  return s.trim();
}

module.exports = { redact };
