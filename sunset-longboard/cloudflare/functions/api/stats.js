// GET /api/stats?days=30 with the owner's key in the X-Key header: the numbers behind /stats.
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function onRequestGet({ request, env }) {
  const key = request.headers.get('x-key') ?? '';
  if (!/^[\w-]{20,64}$/.test(key)) return reply({ error: 'key' }, 401);
  const hash = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
  if (!(await env.DB.prepare('SELECT 1 FROM keys WHERE hash = ?').bind(hash).first())) return reply({ error: 'key' }, 401);
  const days = Math.min(366, Math.max(1, Math.round(Number(new URL(request.url).searchParams.get('days'))) || 30));
  const at = (back) => new Date(Date.now() + 9 * 3600e3 - back * 864e5).toISOString().slice(0, 10);
  const sum = (by) => env.DB.prepare(`SELECT ${by}, what, SUM(n) AS n FROM hits WHERE day >= ? GROUP BY ${by}, what`).bind(at(days - 1));
  const [day, land, src, all, lands] = await env.DB.batch([
    sum('day'), sum('land'), sum('src'),
    env.DB.prepare('SELECT what, SUM(n) AS n FROM hits GROUP BY what'),
    env.DB.prepare("SELECT COUNT(DISTINCT land) AS n FROM hits WHERE what = 'visit' AND land <> 'XX'"),
  ]);
  return reply({ today: at(0), days, day: day.results, land: land.results, src: src.results, all: all.results, lands: lands.results[0].n });
}
