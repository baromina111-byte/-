// 국토교통부 아파트 매매 실거래가 (공공데이터포털) 응답을 앱이 쓰기 쉬운 JSON 으로 바꾼다.
export const UPSTREAM = 'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';
const PAGE_SIZE = 1000;
const MAX_PAGES = 5;

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim() : '';
};

export class UpstreamError extends Error {}

/** XML 한 페이지 -> { total, trades }. 오류 응답이면 UpstreamError */
export function parseTrades(xml) {
  const auth = tag(xml, 'returnAuthMsg') || tag(xml, 'errMsg');
  if (auth) throw new UpstreamError(auth);
  const code = tag(xml, 'resultCode');
  if (code && !/^0+$/.test(code)) throw new UpstreamError(tag(xml, 'resultMsg') || `resultCode ${code}`);
  if (!code && !xml.includes('<items')) throw new UpstreamError('unexpected response');

  const trades = [];
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    if (tag(item, 'cdealType')) continue; // 해제(취소)된 거래 제외
    const manwon = Number(tag(item, 'dealAmount').replace(/,/g, ''));
    const area = Number(tag(item, 'excluUseAr'));
    const y = tag(item, 'dealYear'), m = tag(item, 'dealMonth'), d = tag(item, 'dealDay');
    if (!manwon || !area || !y) continue;
    trades.push({
      apt: tag(item, 'aptNm'),
      dong: tag(item, 'umdNm'),
      area,
      floor: Number(tag(item, 'floor')) || 0,
      price: manwon * 10000,
      date: `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
      buildYear: Number(tag(item, 'buildYear')) || 0,
    });
  }
  return { total: Number(tag(xml, 'totalCount')) || trades.length, trades };
}

/** 한 시군구·한 달의 모든 거래를 최신순으로 가져온다. */
export async function fetchTrades(lawd, ym, serviceKey, fetchImpl = fetch) {
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${UPSTREAM}?serviceKey=${encodeURIComponent(serviceKey)}&LAWD_CD=${lawd}&DEAL_YMD=${ym}&pageNo=${page}&numOfRows=${PAGE_SIZE}`;
    const res = await fetchImpl(url);
    if (!res.ok) throw new UpstreamError(`HTTP ${res.status}`);
    const { total, trades } = parseTrades(await res.text());
    all.push(...trades);
    if (page * PAGE_SIZE >= total) break;
  }
  return all.sort((a, b) => b.date.localeCompare(a.date) || b.price - a.price);
}
