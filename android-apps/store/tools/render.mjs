// 스토어 그래픽 생성기: node store/tools/render.mjs  (Playwright + Chromium 필요)
// 스크린샷은 앱 화면을 같은 계산식으로 재현한 홍보용 이미지다. 실제 기기 캡처로 교체해도 된다.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const won = (v) => Math.round(v).toLocaleString('ko-KR') + '원';
const pct = (v, d = 2) => v.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
const kor = (v) => {
  const n = Math.round(v);
  if (n < 10000) return won(n);
  const eok = Math.floor(n / 1e8), man = Math.floor((n % 1e8) / 1e4), rest = n % 1e4;
  return [eok ? eok.toLocaleString('ko-KR') + '억' : '', man ? man.toLocaleString('ko-KR') + '만' : '', rest && !eok ? rest.toLocaleString('ko-KR') : ''].filter(Boolean).join(' ') + '원';
};

// ---- 앱과 같은 계산식 (calc 모듈 참조) ----
function loan(p, rate, months) {
  const r = rate / 100 / 12, f = (1 + r) ** months, pay = (p * r * f) / (f - 1);
  let bal = p, interest = 0; const rows = [];
  for (let m = 1; m <= months; m++) {
    const i = bal * r, pr = m === months ? bal : pay - i;
    bal = Math.max(0, bal - pr); interest += i;
    if (m <= 3) rows.push([m, pr, i, bal]);
  }
  return { pay, interest, total: p + interest, rows };
}
function margin({ price, cost, fee, ship = 0, pack = 0, ad = 0 }) {
  const f = (price * fee) / 100, before = price - cost - f - ship - pack, profit = before - ad;
  return { fee: f, profit, total: price - profit, m: (profit / price) * 100, roas: before > 0 ? (price / before) * 100 : null };
}
const channels = [['스마트스토어', 6.0], ['쿠팡', 10.8], ['11번가', 13.0], ['G마켓·옥션', 13.0], ['자사몰', 3.5]];

// ---- 화면 조각 ----
const field = (label, value, suffix = '원', help = '') =>
  `<div class="field"><span class="lbl">${label}</span><span class="val">${value}</span><span class="suf">${suffix}</span></div>${help ? `<div class="help">${help}</div>` : ''}`;
const chips = (items, on) => `<div class="chips">${items.map((c) => `<span class="chip ${c === on ? 'on' : ''}">${c === on ? '✓ ' : ''}${c}</span>`).join('')}</div>`;
const card = (title, head, rows, note = '') =>
  `<div class="card"><div class="ct">${title}</div>${head ? `<div class="hl">${head[0]}</div><div class="hv">${head[1]}</div>` : ''}${rows
    .map(([k, v]) => `<div class="row"><span>${k}</span><b>${v}</b></div>`).join('')}${note ? `<div class="note">${note}</div>` : ''}</div>`;

const apps = {
  realty: {
    name: '부자노트', color: '#1B5E20', soft: '#E8F5E9', premium: true,
    tabs: [['🏦', '대출'], ['🤝', '중개보수'], ['📈', '임대수익'], ['⚖️', '경매·NPL']],
    icon: `<path fill="#fff" d="M54,32 L78,52 L71,52 L71,76 L37,76 L37,52 L30,52 Z"/><path fill="#1B5E20" d="M49,60 L59,60 L59,76 L49,76 Z"/>`,
    tagline: '부동산·대출 계산을 3초 만에',
    sub: '대출 상환 · 중개보수 · 임대수익률 · 경매·NPL',
    shots: () => {
      const l = loan(3e8, 4.5, 360);
      const eq = 3e8 + 1e7 - 1.5e8 - 2e7, net = (120e4 - 10e4) * 12 - 1.5e8 * 0.04;
      const fl = { loan: 1.6e8, eq: 4.6e7, int: 4.8e6, profit: 2.62e7 };
      return [
        { tab: 0, head: '대출 이자,<br>3초 만에 계산', body:
          field('대출금', '300000000', '원', '3억원') + field('연 이자율', '4.5', '%') + field('대출 기간', '30', '년') +
          chips(['원리금균등', '원금균등', '만기일시'], '원리금균등') +
          card('상환 결과', ['매월 상환액', won(l.pay)], [['총 이자', kor(l.interest)], ['총 상환액', kor(l.total)]]) +
          `<div class="tbl"><div class="tr th"><span>회차</span><span>원금</span><span>이자</span><span>잔액</span></div>${l.rows
            .map((r) => `<div class="tr"><span>${r[0]}</span>${r.slice(1).map((x) => `<span>${Math.round(x).toLocaleString('ko-KR')}</span>`).join('')}</div>`).join('')}</div>` },
        { tab: 1, head: '중개보수 상한,<br>계약 전에 확인', body:
          chips(['매매', '전세', '월세'], '매매') + field('매매가', '500000000', '원', '5억원') +
          card('주택 중개보수 (상한)', ['최대 중개보수 (부가세 별도)', won(2e6)], [['상한요율', '0.4%'], ['부가세 10% 포함 시', won(2.2e6)]],
            '주택 기준 상한요율이며, 실제 보수는 상한 이내에서 중개사와 협의해 정합니다.') },
        { tab: 2, head: '레버리지 수익률과<br>월 현금흐름까지', body:
          field('대출금', '150000000', '원', '1억 5,000만원') + field('임대 보증금', '20000000', '원', '2,000만원') + field('월세', '1200000', '원', '120만원') +
          card('임대수익률', ['실투자금 대비 연 수익률', pct((net / eq) * 100)], [['실투자금', kor(eq)], ['연 순수익 (이자 차감 후)', kor(net)], ['월 현금흐름', won(net / 12)],
            ['대출 없이 샀을 때 수익률', pct(((110e4 * 12) / 2.9e8) * 100)]], '세금과 공실은 반영되지 않은 세전 수익률입니다.') },
        { tab: 3, head: '경매·NPL 투자,<br>남는 돈부터 계산', body:
          field('낙찰가 / 채권 매입가', '200000000', '원', '2억원') + field('보유 기간', '6', '개월') + field('예상 매각가 / 배당액', '240000000', '원', '2억 4,000만원') +
          card('투자 수익', ['순이익', kor(fl.profit)], [['실투자금', kor(fl.eq)], ['대출금', kor(fl.loan)], ['보유 기간 이자', kor(fl.int)],
            ['투자수익률 (ROI)', pct((fl.profit / fl.eq) * 100)], ['연환산 수익률 (단리)', pct((fl.profit / fl.eq) * 200)]], '입력한 가정에 따른 추정치이며 투자 권유가 아닙니다.') },
      ];
    },
  },
  seller: {
    name: '셀러마진', color: '#0D47A1', soft: '#E3F2FD', premium: true,
    tabs: [['🧮', '마진'], ['📊', '채널비교'], ['🎯', '목표가'], ['📁', '저장']],
    icon: `<path fill="#fff" d="M34,62h10v14h-10z"/><path fill="#fff" d="M49,50h10v26h-10z"/><path fill="#FFC107" d="M64,34h10v42h-10z"/>`,
    tagline: '팔면 얼마 남는지 바로 계산',
    sub: '마진 · 손익분기 ROAS · 채널 비교 · 목표가 역산',
    shots: () => {
      const base = { price: 12900, cost: 4000, ship: 3000, pack: 300 };
      const m = margin({ ...base, fee: 6 });
      const cmp = channels.map(([n, f]) => [n, f, margin({ ...base, fee: f })]).sort((a, b) => b[2].profit - a[2].profit);
      const tp = (f) => (4000 + 3000 + 300) / (1 - f / 100 - 0.3);
      const saved = [['A4 클리어파일 20매', '스마트스토어', 12900, m], ['3단 필통 세트', '쿠팡', 15900, margin({ price: 15900, cost: 5200, fee: 10.8, ship: 3000, pack: 300 })]];
      return [
        { tab: 0, head: '팔면 얼마 남을까?<br>수수료까지 한 번에', body:
          chips(['스마트스토어', '쿠팡', '11번가'], '스마트스토어') + field('판매가', '12900', '원', kor(12900)) + field('수수료율 (카테고리에 맞게 수정)', '6.0', '%') + field('원가 (매입가·제조원가)', '4000') +
          card('스마트스토어 마진', ['개당 순이익', won(m.profit)], [['마진율', pct(m.m, 1)], ['판매 수수료', won(m.fee)], ['총 비용', won(m.total)], ['손익분기 ROAS', pct(m.roas, 0)]]) },
        { tab: 1, head: '어느 채널에서<br>가장 많이 남을까', body:
          cmp.slice(0, 3).map(([n, f, r], i) => card((i === 0 ? '👑 ' : '') + n, ['개당 순이익', won(r.profit)], [['마진율', pct(r.m, 1)], [`수수료 (${pct(f, 1)})`, won(r.fee)]])).join('') },
        { tab: 2, head: '목표 마진을 지키는<br>판매가를 역산', body:
          `<div class="sec">목표 마진율을 지키는 최소 판매가</div>` + field('목표 마진율', '30', '%') + field('원가 (매입가·제조원가)', '4000') + field('배송비 (판매자 부담분)', '3000') +
          card('채널별 최소 판매가', null, channels.map(([n, f]) => [`${n} (${pct(f, 1)})`, won(tp(f))]), "부가세 미반영 기준입니다.") },
        { tab: 3, head: '상품별 마진을<br>저장하고 CSV로', body:
          `<div class="obtn">CSV 내보내기</div>` + saved.map(([n, ch, p, r]) =>
            `<div class="card"><div class="ct">${n}</div><div class="row"><span>${ch} · 판매가 ${won(p)}</span></div><div class="pri">순이익 ${won(r.profit)} · 마진율 ${pct(r.m, 1)}</div><div class="acts"><span>불러오기</span><span>삭제</span></div></div>`).join('') },
      ];
    },
  },
  bid: {
    name: '입찰알리미', color: '#4A148C', soft: '#F3E5F5', premium: true,
    tabs: [['📋', '공고'], ['🔑', '키워드'], ['⭐', '관심']],
    icon: `<path fill="#fff" d="M54,32 C44,32 39,40 39,50 L39,62 L34,69 L74,69 L69,62 L69,50 C69,40 64,32 54,32 Z"/><path fill="#FFC107" d="M48,72 L60,72 C60,76 57,78 54,78 C51,78 48,76 48,72 Z"/>`,
    tagline: '나라장터 새 공고, 놓치지 않게',
    sub: '키워드 등록 · 입찰공고 검색 · 마감 D-day · 새 공고 알림',
    shots: () => {
      // 화면 구성을 보여주기 위한 가상의 예시 공고다. 실제 공고가 아니다.
      const bids = [
        ['[예시] 2027학년도 문구류 연간 단가계약', '○○교육지원청 · 제한경쟁', 'D-4  12-17 10:00', 18500000],
        ['[예시] 신학기 문구 및 사무용품 구매', '△△초등학교 · 일반경쟁', 'D-2  12-15 14:00', 6200000],
        ['[예시] 사무용 문구 납품', '□□군청 · 제한경쟁', 'D-9  12-22 11:00', 42000000],
      ];
      const bcard = ([t, o, d, b], star = '☆ 관심') =>
        `<div class="card"><div class="ct" style="font-size:14px">${t}</div><div class="note">${o}</div><div class="brow"><div><div class="pri">${d}</div><div style="font-size:13px">예산 ${kor(b)}</div></div><span>${star}</span></div></div>`;
      const kw = (k) => `<div class="card krow"><b>${k}</b><span>삭제</span></div>`;
      return [
        { tab: 0, head: '내 품목 입찰공고만<br>골라서 본다', body:
          chips(['문구', '사무용품', '복사용지'], '문구') + chips(['물품', '용역', '공사'], '물품') + chips(['최근 7일', '최근 30일'], '최근 30일') +
          `<div class="sec">‘문구’ 물품 공고 3건</div>` + bids.map((b) => bcard(b)).join('') },
        { tab: 1, head: '새 공고가 뜨면<br>알림으로 먼저', body:
          field('키워드 (공고명에 들어갈 단어)', '토너', '') + `<div class="fbtn">키워드 추가</div><div class="help" style="margin:0">등록 3 / 20개</div>` +
          ['문구', '사무용품', '복사용지'].map(kw).join('') +
          `<div class="card"><div class="krow"><div class="ct">새 공고 알림</div><i class="sw"></i></div><div class="note">등록한 키워드의 물품·용역 공고를 약 3시간마다 확인해, 새로 올라온 공고가 있으면 알려드립니다.</div></div>` },
        { tab: 2, head: '관심 공고는<br>마감 임박순으로', body:
          `<div class="sec">관심 공고 2건 (마감 임박순)</div>` + [bids[1], bids[0]].map((b) => bcard(b, '★ 관심')).join('') +
          `<div class="note">공고를 누르면 나라장터 원문이 열립니다. 화면의 공고는 예시입니다.</div>` },
      ];
    },
  },
};

const fonts = `<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700;900&family=Noto+Color+Emoji&display=block" rel="stylesheet">`;
const baseCss = `*{box-sizing:border-box;margin:0}body{font-family:'Noto Sans KR','Noto Color Emoji',sans-serif;color:#1b1b1f}`;

function shotHtml(app, s) {
  return `<!doctype html><html><head><meta charset="utf-8">${fonts}<style>${baseCss}
body{width:1080px;height:1920px;background:${app.color};overflow:hidden}
h1{color:#fff;font-size:84px;font-weight:900;line-height:1.22;padding:96px 72px 0;height:400px;letter-spacing:-2px}
.phone{position:absolute;left:72px;top:400px;width:936px;height:1640px;background:#fdfcff;border-radius:56px 56px 0 0;overflow:hidden;box-shadow:0 20px 80px rgba(0,0,0,.35)}
.scr{zoom:2.25;width:416px;height:676px;display:flex;flex-direction:column}
.top{height:56px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:22px;font-weight:700}
.top span{font-size:14px;color:${app.color}}
.body>*{flex:none}.body{flex:1;padding:8px 16px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.field{position:relative;border:1px solid #79747e;border-radius:4px;height:52px;display:flex;align-items:center;padding:0 14px;font-size:16px}
.field .lbl{position:absolute;top:-8px;left:10px;background:#fdfcff;padding:0 4px;font-size:11px;color:#49454f}
.field .val{flex:1}.field .suf{color:#49454f}
.help{font-size:11px;color:#49454f;margin:-6px 0 0 14px}
.chips{display:flex;gap:8px}.chip{border:1px solid #79747e;border-radius:8px;padding:5px 12px;font-size:13px;white-space:nowrap}
.chip.on{background:${app.soft};border-color:${app.soft};color:${app.color};font-weight:500}
.card{background:#f1edf4;border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:6px}
.ct{font-size:16px;font-weight:700}.hl{font-size:13px;font-weight:500}.hv{font-size:27px;font-weight:700;color:${app.color}}
.row{display:flex;justify-content:space-between;font-size:14px;color:#49454f}.row b{color:#1b1b1f;font-weight:500}
.note{font-size:11px;color:#49454f;line-height:1.4}.pri{font-size:14px;font-weight:700;color:${app.color}}
.acts{display:flex;gap:24px;font-size:14px;color:${app.color};font-weight:500;padding-top:4px}
.sec{font-size:16px;font-weight:700}
.brow{display:flex;justify-content:space-between;align-items:center}.brow>span{font-size:14px;color:${app.color};font-weight:500}
.krow{flex-direction:row!important;display:flex;justify-content:space-between;align-items:center}.krow span{font-size:14px;color:${app.color};font-weight:500}
.fbtn{background:${app.color};color:#fff;border-radius:20px;height:40px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:500}
.sw{width:52px;height:32px;border-radius:16px;background:${app.color};position:relative;flex:none}.sw:after{content:'';position:absolute;right:4px;top:4px;width:24px;height:24px;border-radius:12px;background:#fff}
.obtn{border:1px solid #79747e;border-radius:20px;height:40px;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:500;color:${app.color}}
.tbl{font-size:11px}.tr{display:grid;grid-template-columns:.6fr 1fr 1fr 1.3fr;text-align:right;padding:2px 0}.th{font-weight:700}
.nav{height:76px;background:#f3edf7;display:flex}
.nav div{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:12px;gap:4px;color:#49454f}
.nav i{font-style:normal;font-size:20px;width:60px;height:30px;border-radius:15px;display:flex;align-items:center;justify-content:center}
.nav .on{color:#1b1b1f;font-weight:700}.nav .on i{background:${app.soft}}
</style></head><body><h1>${s.head}</h1><div class="phone"><div class="scr">
<div class="top">${app.name}<span>PREMIUM ✓</span></div><div class="body">${s.body}</div>
<div class="nav">${app.tabs.map(([e, l], i) => `<div class="${i === s.tab ? 'on' : ''}"><i>${e}</i>${l}</div>`).join('')}</div>
</div></div></body></html>`;
}
const iconHtml = (app) => `<!doctype html><html><body style="margin:0"><svg width="512" height="512" viewBox="18 18 72 72" style="display:block;background:${app.color}">${app.icon}</svg></body></html>`;
const featureHtml = (app) => `<!doctype html><html><head><meta charset="utf-8">${fonts}<style>${baseCss}
body{width:1024px;height:500px;background:${app.color};color:#fff;display:flex;align-items:center;gap:56px;padding:0 80px}
svg{width:220px;height:220px;flex:none;border-radius:48px;background:rgba(255,255,255,.14)}
h1{font-size:76px;font-weight:900;letter-spacing:-2px}p{font-size:36px;font-weight:700;margin-top:12px}small{display:block;font-size:22px;opacity:.85;margin-top:18px}
</style></head><body><svg viewBox="18 18 72 72">${app.icon.replaceAll(app.color, 'transparent')}</svg><div><h1>${app.name}</h1><p>${app.tagline}</p><small>${app.sub}</small></div></body></html>`;

const browser = await chromium.launch();
async function shoot(html, w, h, file) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file, omitBackground: false });
  await page.close();
}
for (const [id, app] of Object.entries(apps)) {
  const out = join(root, id);
  mkdirSync(out, { recursive: true });
  await shoot(iconHtml(app), 512, 512, join(out, 'icon-512.png'));
  await shoot(featureHtml(app), 1024, 500, join(out, 'feature-1024x500.png'));
  const shots = app.shots();
  for (let i = 0; i < shots.length; i++) await shoot(shotHtml(app, shots[i]), 1080, 1920, join(out, `screenshot-${i + 1}.png`));
}
await browser.close();
console.log('done');
