// Asking a site about a username, and the words for what went wrong. The stats screen and the import
// screen both read the same answers, so the sentences are written once here.

import { L } from '../i18n/index.js';
import { api } from './api.js';

export const SITEN = { c: 'Chess.com', l: 'Lichess' };

// The username field takes whatever is typed into it, so a display name can end up here. Asking the
// site about "Omar Bendary" earns a 400 from our own server, and the reader used to be told the site
// had failed. A handle that cannot exist is a field to fix, and it is not sent at all.
export const HANDLE = /^[A-Za-z0-9_-]{2,40}$/;

export const fetchAccount = (site, user) => api(`/api/account?site=${site}&user=${encodeURIComponent(user)}`);

const IMPERR = {
  not_found: ['اسم المستخدم غير موجود على الموقع.', 'Username not found on that site.'],
  blocked: ['رفض الموقع الطلب (حظر مؤقت). حاول بعد دقيقة.', 'The site blocked the request. Try again in a minute.'],
  rate_limited: ['طلبات كثيرة، انتظر دقيقة ثم حاول.', 'Too many requests — wait a minute and retry.'],
  timeout: ['تأخر الموقع في الرد. حاول مرة أخرى.', 'The site took too long. Try again.'],
  bad_request: [
    'اسم المستخدم غير صالح — الأحرف والأرقام والشرطة فقط، بلا مسافات. صحّحه في الإعدادات.',
    'That username is not a valid handle — letters, digits, dash and underscore, no spaces. Fix it in Settings.'
  ],
  network: ['لا يوجد اتصال بالإنترنت أو الموقع غير متاح.', 'No internet connection, or the site is unreachable.'],
  upstream: ['لم يردّ الموقع كما هو متوقع. حاول مرة أخرى بعد دقيقة.', 'The site did not answer as expected. Try again in a minute.']
};

/** What to tell the reader about a failed account or import call. */
export const acctError = code => {
  const pair = IMPERR[code] || IMPERR.upstream;
  return L(pair[0], pair[1]);
};
