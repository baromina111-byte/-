// POST /api/hit { what: [...], from }: adds one to today's numbers for the country the request came from.
const WHAT = new Set(['open', 'visit', 'new', 'race', 'roam', 'finish', 'dare', 'shop-plaza', 'shop-closet']);
const FROM = new Set(['youtube', 'tiktok', 'instagram', 'facebook', 'kakao', 'naver', 'google', 'x', 'shop', 'friend', 'direct', 'other']);

export async function onRequestPost({ request, env, waitUntil }) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return new Response(null, { status: 403 });
  const text = await request.text();
  let hit = null;
  try {
    hit = text.length < 300 ? JSON.parse(text) : null;
  } catch {
    /* answered below */
  }
  const what = Array.isArray(hit?.what) ? [...new Set(hit.what)].filter((w) => WHAT.has(w)) : [];
  if (!what.length || !FROM.has(hit.from)) return new Response(null, { status: 400 });
  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const land = /^[A-Z]{2}$/.test(request.cf?.country ?? '') ? request.cf.country : 'XX';
  const add = env.DB.prepare('INSERT INTO hits (day, what, land, src, n) VALUES (?, ?, ?, ?, 1) ON CONFLICT DO UPDATE SET n = n + 1');
  // past the free plan's daily limit this fails: the numbers pause until the next day, the game does not
  waitUntil(env.DB.batch(what.map((w) => add.bind(day, w, land, hit.from))).catch((e) => console.error('hit not counted:', e.message)));
  return new Response(null, { status: 204 });
}
