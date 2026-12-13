import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBids, kstStamp } from '../src/g2b.js';
import { UpstreamError } from '../src/molit.js';
import { handle } from '../src/index.js';

const raw = (o) => ({ bidNtceNo: 'R26BK00000001', bidNtceOrd: '000', bidNtceNm: ' 2027년 사무용품(문구류) 구매 ', ntceInsttNm: '충청남도 금산교육지원청', dminsttNm: '금산초등학교',
  bidNtceDt: '2026-12-10 09:30:00', bidClseDt: '2026-12-17 10:00:00', asignBdgtAmt: '18500000', presmptPrce: '16818181', cntrctCnclsMthdNm: '제한경쟁', bidNtceDtlUrl: 'https://www.g2b.go.kr/link/x', ...o });
const body = (items, total = items.length) => JSON.stringify({ response: { header: { resultCode: '00', resultMsg: '정상' }, body: { items, numOfRows: 100, pageNo: 1, totalCount: total } } });

test('normalizes bid items', () => {
  const { total, bids } = parseBids(body([raw({}), raw({ bidNtceNo: 'R26BK00000002', asignBdgtAmt: '', bidNtceNm: '' })], 2));
  assert.equal(total, 2);
  assert.equal(bids.length, 1); // 제목 없는 항목 제외
  assert.deepEqual(bids[0], { id: 'R26BK00000001-000', title: '2027년 사무용품(문구류) 구매', org: '충청남도 금산교육지원청', demand: '금산초등학교',
    posted: '2026-12-10 09:30:00', closes: '2026-12-17 10:00:00', budget: 18500000, method: '제한경쟁', url: 'https://www.g2b.go.kr/link/x' });
});

test('falls back to estimated price, accepts empty and wrapped item lists', () => {
  assert.equal(parseBids(body([raw({ asignBdgtAmt: '' })])).bids[0].budget, 16818181);
  assert.deepEqual(parseBids(body('')).bids, []);
  assert.equal(parseBids(body({ item: raw({}) })).bids.length, 1);
});

test('error responses become UpstreamError', () => {
  assert.throws(() => parseBids('<OpenAPI_ServiceResponse><cmmMsgHeader><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg></cmmMsgHeader></OpenAPI_ServiceResponse>'), /NOT_REGISTERED/);
  assert.throws(() => parseBids(JSON.stringify({ response: { header: { resultCode: '07', resultMsg: '입력범위값 초과 에러' } } })), /입력범위/);
  assert.throws(() => parseBids('{}'), UpstreamError);
});

test('kstStamp converts to Korean time', () => {
  assert.equal(kstStamp(new Date('2026-12-13T03:05:00Z')), '202612131205');
  assert.equal(kstStamp(new Date('2026-12-31T16:00:00Z')), '202701010100');
});

const now = new Date('2026-12-13T03:00:00Z');
const memCache = () => { const m = new Map(); return { match: async (r) => m.get(r.url)?.clone(), put: async (r, res) => void m.set(r.url, res) }; };
const call = (path, deps) => handle(new Request(`https://api.test${path}`), { SERVICE_KEY: 'k' }, undefined, { now, ...deps });

test('/bids queries the right operation and window, sorts newest first, caches 15 minutes', async () => {
  const urls = [];
  const fetchStub = async (u) => { urls.push(u); return new Response(body([raw({}), raw({ bidNtceNo: 'R26BK00000009', bidNtceDt: '2026-12-12 15:00:00' })])); };
  const cache = memCache();
  const path = `/bids?q=${encodeURIComponent('문구')}&kind=servc&days=7`;
  const res = await call(path, { fetch: fetchStub, cache });
  assert.equal(res.status, 200);
  const out = await res.json();
  assert.equal(out.bids[0].id, 'R26BK00000009-000');
  assert.match(urls[0], /getBidPblancListInfoServcPPSSrch\?serviceKey=k&type=json/);
  assert.match(urls[0], /inqryDiv=1&inqryBgnDt=202612061200&inqryEndDt=202612131200&bidNtceNm=%EB%AC%B8%EA%B5%AC/);
  assert.match(res.headers.get('cache-control'), /max-age=900/);
  await call(path, { fetch: fetchStub, cache });
  assert.equal(urls.length, 1);
});

test('/bids rejects bad parameters', async () => {
  const boom = async () => { throw new Error('should not be called'); };
  for (const p of ['/bids', '/bids?q=', '/bids?q=a&kind=x', '/bids?q=a&days=31', '/bids?q=a&days=1.5', `/bids?q=${'a'.repeat(31)}`, '/bids?q=a&kind=constructor']) {
    assert.equal((await call(p, { fetch: boom })).status, 400, p);
  }
});
