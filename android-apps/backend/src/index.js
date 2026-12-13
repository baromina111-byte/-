// Cloudflare Worker: 앱 -> (이 서버) -> 공공데이터포털.
// 서비스 키를 앱에 넣지 않고, 같은 조회는 캐시해 일일 호출 한도를 아낀다.
import { fetchTrades, UpstreamError } from './molit.js';

const json = (body, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store',
    },
  });

function currentYm(now) {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  return `${kst.getUTCFullYear()}${String(kst.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function handle(request, env, ctx, deps = {}) {
  const now = deps.now ?? new Date();
  const url = new URL(request.url);
  if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  if (url.pathname !== '/apt/trades') return json({ error: 'not found' }, 404);

  const lawd = url.searchParams.get('lawd') ?? '';
  const ym = url.searchParams.get('ym') ?? '';
  const month = Number(ym.slice(4));
  if (!/^\d{5}$/.test(lawd) || !/^\d{6}$/.test(ym) || month < 1 || month > 12 || ym < '200601' || ym > currentYm(now)) {
    return json({ error: 'lawd 는 시군구 코드 5자리, ym 은 200601 이후 YYYYMM 이어야 합니다.' }, 400);
  }
  if (!env.SERVICE_KEY) return json({ error: 'SERVICE_KEY 가 설정되지 않았습니다.' }, 500);

  const cache = deps.cache ?? (typeof caches !== 'undefined' ? caches.default : null);
  const cacheKey = new Request(`https://cache.local/apt/trades?lawd=${lawd}&ym=${ym}`);
  const hit = cache && (await cache.match(cacheKey));
  if (hit) return hit;

  try {
    const trades = await fetchTrades(lawd, ym, env.SERVICE_KEY, deps.fetch ?? fetch);
    // 이번 달은 신고가 계속 추가되므로 6시간, 지난 달은 7일 보관
    const maxAge = ym === currentYm(now) ? 6 * 3600 : 7 * 24 * 3600;
    const res = json({ lawd, ym, count: trades.length, source: '국토교통부 실거래가 공개시스템', trades }, 200, maxAge);
    if (cache) {
      const put = cache.put(cacheKey, res.clone());
      if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
    }
    return res;
  } catch (e) {
    if (e instanceof UpstreamError) return json({ error: `공공데이터포털 오류: ${e.message}` }, 502);
    throw e;
  }
}

export default { fetch: handle };
