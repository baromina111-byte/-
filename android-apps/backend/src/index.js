// Cloudflare Worker: 앱 -> (이 서버) -> 공공데이터포털.
// 서비스 키를 앱에 넣지 않고, 같은 조회는 캐시해 일일 호출 한도를 아낀다.
import { fetchTrades, UpstreamError } from './molit.js';
import { fetchBids, KINDS } from './g2b.js';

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

/** 경로별 요청 검증. 통과하면 { cacheKey, maxAge, load }, 아니면 { error } */
function route(url, env, now, fetchImpl) {
  const p = url.searchParams;
  if (url.pathname === '/apt/trades') {
    const lawd = p.get('lawd') ?? '';
    const ym = p.get('ym') ?? '';
    const month = Number(ym.slice(4));
    if (!/^\d{5}$/.test(lawd) || !/^\d{6}$/.test(ym) || month < 1 || month > 12 || ym < '200601' || ym > currentYm(now)) {
      return { error: 'lawd 는 시군구 코드 5자리, ym 은 200601 이후 YYYYMM 이어야 합니다.' };
    }
    return {
      cacheKey: `apt/trades?lawd=${lawd}&ym=${ym}`,
      // 이번 달은 신고가 계속 추가되므로 6시간, 지난 달은 7일 보관
      maxAge: ym === currentYm(now) ? 6 * 3600 : 7 * 24 * 3600,
      load: async () => {
        const trades = await fetchTrades(lawd, ym, env.SERVICE_KEY, fetchImpl);
        return { lawd, ym, count: trades.length, source: '국토교통부 실거래가 공개시스템', trades };
      },
    };
  }
  if (url.pathname === '/bids') {
    const q = (p.get('q') ?? '').trim();
    const kind = p.get('kind') ?? 'thng';
    const days = Number(p.get('days') ?? '7');
    if (q.length < 1 || q.length > 30 || !Object.hasOwn(KINDS, kind) || !Number.isInteger(days) || days < 1 || days > 30) {
      return { error: 'q 는 1~30자, kind 는 thng·servc·cnstwk, days 는 1~30 이어야 합니다.' };
    }
    return {
      cacheKey: `bids?q=${encodeURIComponent(q)}&kind=${kind}&days=${days}`,
      maxAge: 15 * 60,
      load: async () => {
        const bids = await fetchBids(kind, q, days, env.SERVICE_KEY, now, fetchImpl);
        return { q, kind, days, count: bids.length, source: '조달청 나라장터', bids };
      },
    };
  }
  return null;
}

export async function handle(request, env, ctx, deps = {}) {
  const now = deps.now ?? new Date();
  if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405);
  const r = route(new URL(request.url), env, now, deps.fetch ?? fetch);
  if (!r) return json({ error: 'not found' }, 404);
  if (r.error) return json({ error: r.error }, 400);
  if (!env.SERVICE_KEY) return json({ error: 'SERVICE_KEY 가 설정되지 않았습니다.' }, 500);

  const cache = deps.cache ?? (typeof caches !== 'undefined' ? caches.default : null);
  const cacheKey = new Request(`https://cache.local/${r.cacheKey}`);
  const hit = cache && (await cache.match(cacheKey));
  if (hit) return hit;

  try {
    const res = json(await r.load(), 200, r.maxAge);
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
