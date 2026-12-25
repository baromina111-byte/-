// site/data.js 의 공장 목록에서 장면에 필요한 것만 뽑는다

/** 향·화장품은 작은 칸, 양말과 의류는 넓은 칸 */
function groupOf({ tags }) {
  if (tags.includes('socks')) return 'socks';
  if (tags.includes('apparel')) return 'wear';
  return 'scent';
}

/** 품목마다 예시 조건 하나. 맞는 공장은 공개된 값으로만 거르고 손으로 고르지 않는다 */
const RULES = {
  scent: {
    ja: 'ディフューザーを500個', ko: '디퓨저 500개',
    fits: maker => maker.tags.includes('diffuser') && maker.moq != null && maker.moq <= 500,
  },
  socks: {
    ja: '靴下、工場登録か最小ロットを確認できた工場', ko: '양말, 공장등록이나 최소 수량이 확인된 곳',
    fits: maker => maker.tags.includes('socks') && (maker.registered || maker.moq != null),
  },
  wear: {
    ja: 'アパレルを100枚', ko: '의류 100장',
    fits: maker => maker.tags.includes('apparel') && maker.moq != null && maker.moq <= 100,
  },
};
const SHOWN = 3; // 맞는 곳은 앞에서부터 이만큼만 연다

export const GROUPS = Object.keys(RULES);
export const ruleOf = group => ({ ja: RULES[group].ja, ko: RULES[group].ko });

/** 예시 조건에 맞는 공장 번호 모두. 화면 글이 "조건에 맞는 곳은 이 3곳"이라고 하므로 scripts/check-site.mjs 가 정확히 3곳인지 본다 */
export const fitsOf = makers => Object.fromEntries(GROUPS.map(group => [group, makers.filter(RULES[group].fits).map(maker => maker.id)]));

/** list = 공장 목록, byGroup = 품목마다 공장 순번, matched = 품목마다 예시 조건에 맞는 순번 */
export function readMakers(makers) {
  const list = makers.map(maker => ({ ...maker, no: maker.id.replace('M-', ''), group: groupOf(maker) }));
  const indexes = test => list.flatMap((maker, i) => (test(maker) ? [i] : []));
  const byGroup = {}, matched = {};
  for (const group of GROUPS) {
    byGroup[group] = indexes(maker => maker.group === group);
    matched[group] = indexes(RULES[group].fits).slice(0, SHOWN);
  }
  return { list, byGroup, matched };
}
