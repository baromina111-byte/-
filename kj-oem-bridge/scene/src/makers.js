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
    ja: 'ソックス、海外取引の記載あり', ko: '양말, 해외 거래 기재 있음',
    fits: maker => maker.tags.includes('socks') && maker.export,
  },
  wear: {
    ja: 'アパレル、海外取引の記載あり', ko: '의류, 해외 거래 기재 있음',
    fits: maker => maker.tags.includes('apparel') && maker.export,
  },
};
const SHOWN = 3; // 맞는 곳은 앞에서부터 이만큼만 연다

export const GROUPS = Object.keys(RULES);
export const ruleOf = group => ({ ja: RULES[group].ja, ko: RULES[group].ko });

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
