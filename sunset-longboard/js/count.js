// Counts visits and clicks for the owner: a number per day, country and origin. No cookies, no addresses, nothing personal.
const HOST = 'daymov-downhill.pages.dev';
// only the public game counts: not a copy in a frame, a test address or a browser driven by a script
const live = location.hostname === HOST && window.top === window && !navigator.webdriver;

const SITES = [
  ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/], ['tiktok', /(^|\.)tiktok\.com$/], ['instagram', /(^|\.)instagram\.com$/], ['facebook', /(^|\.)(facebook\.com|fb\.com)$/],
  ['kakao', /(^|\.)(kakao\.com|daum\.net)$/], ['naver', /(^|\.)naver\.com$/], ['google', /(^|\.)google\.[a-z.]+$/], ['x', /(^|\.)(x\.com|twitter\.com|t\.co)$/],
  ['shop', /(^|\.)davidnjonathan\.(com|cafe24\.com)$/],
];

/** Where this visit came from, as one word of a short list. */
function origin() {
  if (location.hash.includes('SD1.')) return 'friend';
  const tag = (new URLSearchParams(location.search).get('utm_source') ?? '').toLowerCase();
  if (SITES.some(([name]) => name === tag)) return tag;
  let host = '';
  try {
    host = new URL(document.referrer).hostname;
  } catch {
    return 'direct';
  }
  if (host === location.hostname) return 'direct';
  return SITES.find(([, is]) => is.test(host))?.[0] ?? 'other';
}

const from = origin();
const once = new Set();

function send(what) {
  if (!live) return;
  try {
    navigator.sendBeacon('/api/hit', JSON.stringify({ what, from }));
  } catch {
    /* counting never gets in the way of the game */
  }
}

/** The page is open. A browser counts once a day as a visitor, and once ever as a new one. */
export function arrive(store) {
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // the owner's day, in Seoul
  const last = store.get('day', '');
  const what = ['open'];
  if (last !== day) what.push('visit');
  if (!last) what.push('new');
  if (live) store.set('day', day);
  send(what);
}

/** Something that counts once for each time the page is opened. */
export function first(what) {
  if (once.has(what)) return;
  once.add(what);
  send([what]);
}

export const every = (what) => send([what]);
