import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTrades, UpstreamError } from '../src/molit.js';
import { handle } from '../src/index.js';

const item = (o) => `<item>${Object.entries(o).map(([k, v]) => `<${k}>${v}</${k}>`).join('')}</item>`;
const page = (items, total = items.length) =>
  `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${items.join('')}</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>${total}</totalCount></body></response>`;
const A = { aptNm: '공릉풍림아이원', umdNm: '공릉동', excluUseAr: '84.97', floor: '12', dealAmount: ' 85,000', dealYear: '2026', dealMonth: '11', dealDay: '3', buildYear: '2004', cdealType: '' };
const B = { ...A, aptNm: '태릉해링턴', dealAmount: '112,500', dealDay: '21', floor: '7' };
const CANCELED = { ...A, aptNm: '취소단지', cdealType: 'O' };

test('parses items, converts 만원 to 원 and drops canceled deals', () => {
  const { total, trades } = parseTrades(page([item(A), item(B), item(CANCELED)], 3));
  assert.equal(total, 3);
  assert.equal(trades.length, 2);
  assert.deepEqual(trades[0], { apt: '공릉풍림아이원', dong: '공릉동', area: 84.97, floor: 12, price: 850_000_000, date: '2026-11-03', buildYear: 2004 });
});

test('empty month is not an error', () => {
  assert.deepEqual(parseTrades(page([])), { total: 0, trades: [] });
});

test('gateway and result errors surface as UpstreamError', () => {
  assert.throws(() => parseTrades('<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>'), UpstreamError);
  assert.throws(() => parseTrades('<response><header><resultCode>03</resultCode><resultMsg>NO DATA</resultMsg></header></response>'), /NO DATA/);
  assert.throws(() => parseTrades('<html>gateway timeout</html>'), UpstreamError);
});

const memCache = () => { const m = new Map(); return { match: async (r) => m.get(r.url)?.clone(), put: async (r, res) => void m.set(r.url, res), size: () => m.size }; };
const now = new Date('2026-12-13T03:00:00Z');
const call = (path, deps = {}, env = { SERVICE_KEY: 'k+/=' }) => handle(new Request(`https://api.test${path}`), env, undefined, { now, ...deps });

test('handler returns sorted trades, encodes the key and caches', async () => {
  const urls = [];
  const fetchStub = async (u) => { urls.push(u); return new Response(page([item(A), item(B)])); };
  const cache = memCache();
  const res = await call('/apt/trades?lawd=11350&ym=202611', { fetch: fetchStub, cache });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.count, 2);
  assert.equal(body.trades[0].apt, '태릉해링턴'); // 최신 거래가 먼저
  assert.match(urls[0], /serviceKey=k%2B%2F%3D&LAWD_CD=11350&DEAL_YMD=202611/);
  assert.match(res.headers.get('cache-control'), /max-age=604800/); // 지난 달 7일
  await call('/apt/trades?lawd=11350&ym=202611', { fetch: fetchStub, cache });
  assert.equal(urls.length, 1); // 두 번째는 캐시
});

test('current month is cached for 6 hours and multiple pages are merged', async () => {
  let n = 0;
  const fetchStub = async () => new Response(page([item({ ...A, dealYear: '2026', dealMonth: '12', dealDay: String(++n) })], 1500));
  const res = await call('/apt/trades?lawd=11350&ym=202612', { fetch: fetchStub, cache: memCache() });
  assert.match(res.headers.get('cache-control'), /max-age=21600/);
  assert.equal((await res.json()).count, 2);
});

test('rejects bad input, future months and missing key; maps upstream failure to 502', async () => {
  const boom = async () => { throw new Error('should not be called'); };
  for (const p of ['/apt/trades?lawd=1135&ym=202611', '/apt/trades?lawd=11350&ym=202613', '/apt/trades?lawd=11350&ym=202701', '/apt/trades?lawd=11350;x&ym=202611']) {
    assert.equal((await call(p, { fetch: boom })).status, 400, p);
  }
  assert.equal((await call('/other', { fetch: boom })).status, 404);
  assert.equal((await call('/apt/trades?lawd=11350&ym=202611', { fetch: boom }, {})).status, 500);
  const cache = memCache();
  const res = await call('/apt/trades?lawd=11350&ym=202611', { fetch: async () => new Response('x', { status: 503 }), cache });
  assert.equal(res.status, 502);
  assert.equal(cache.size(), 0); // 실패는 캐시하지 않는다
});
