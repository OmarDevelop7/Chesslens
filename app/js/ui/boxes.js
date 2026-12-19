// The empty state a screen shows when it has nothing to draw. It is the same box everywhere - icon,
// title, one line, one way out - so it lives on its own instead of in each screen that needs it.

import { ic } from './icons.js';

export const emptyBox = (i, title, line, action) =>
  `<div class="empty"><div class="eic">${ic(i)}</div><b>${title}</b>${line ? `<p>${line}</p>` : ''}${action || ''}</div>`;
