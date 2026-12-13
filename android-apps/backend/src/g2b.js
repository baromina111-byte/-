// 조달청 나라장터 입찰공고정보서비스 (공공데이터포털) -> 앱용 JSON
import { UpstreamError } from './molit.js';

const BASE = 'https://apis.data.go.kr/1230000/ad/BidPublicInfoService';
export const KINDS = {
  thng: 'getBidPblancListInfoThngPPSSrch', // 물품
  servc: 'getBidPblancListInfoServcPPSSrch', // 용역
  cnstwk: 'getBidPblancListInfoCnstwkPPSSrch', // 공사
};

const pad = (n) => String(n).padStart(2, '0');
/** 조회 구간용 KST yyyyMMddHHmm */
export function kstStamp(date) {
  const k = new Date(date.getTime() + 9 * 3600 * 1000);
  return `${k.getUTCFullYear()}${pad(k.getUTCMonth() + 1)}${pad(k.getUTCDate())}${pad(k.getUTCHours())}${pad(k.getUTCMinutes())}`;
}

const xmlTag = (text, name) => text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim() ?? '';

export function parseBids(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    // 인증 오류 등은 type=json 이어도 XML 로 온다
    throw new UpstreamError(xmlTag(text, 'returnAuthMsg') || xmlTag(text, 'errMsg') || 'unexpected response');
  }
  const res = data.response ?? data['nkoneps.com.response.ResponseError'];
  const header = res?.header;
  if (!header) throw new UpstreamError('unexpected response');
  if (!/^0+$/.test(String(header.resultCode))) throw new UpstreamError(header.resultMsg || `resultCode ${header.resultCode}`);

  let items = res.body?.items ?? [];
  if (!Array.isArray(items)) items = items.item ? [].concat(items.item) : [];
  const bids = items.map((it) => ({
    id: `${it.bidNtceNo}-${it.bidNtceOrd ?? '000'}`,
    title: String(it.bidNtceNm ?? '').trim(),
    org: it.ntceInsttNm ?? '',
    demand: it.dminsttNm ?? '',
    posted: it.bidNtceDt ?? '',
    closes: it.bidClseDt ?? '',
    budget: Number(it.asignBdgtAmt) || Number(it.presmptPrce) || 0,
    method: it.cntrctCnclsMthdNm ?? '',
    url: it.bidNtceDtlUrl || it.bidNtceUrl || '',
  })).filter((b) => b.title && b.id);
  return { total: Number(res.body?.totalCount) || bids.length, bids };
}

/** 공고명에 q 가 들어간 최근 days 일의 입찰공고를 최신순으로 */
export async function fetchBids(kind, q, days, serviceKey, now, fetchImpl = fetch) {
  const from = new Date(now.getTime() - days * 24 * 3600 * 1000);
  const url = `${BASE}/${KINDS[kind]}?serviceKey=${encodeURIComponent(serviceKey)}&type=json&pageNo=1&numOfRows=100` +
    `&inqryDiv=1&inqryBgnDt=${kstStamp(from)}&inqryEndDt=${kstStamp(now)}&bidNtceNm=${encodeURIComponent(q)}`;
  const res = await fetchImpl(url);
  if (!res.ok) throw new UpstreamError(`HTTP ${res.status}`);
  const { bids } = parseBids(await res.text());
  return bids.sort((a, b) => b.posted.localeCompare(a.posted));
}
