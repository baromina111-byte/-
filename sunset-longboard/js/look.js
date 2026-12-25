// The wardrobe. `need` is how many pairs of socks open a colour, for wheels how many medals.
export const WEAR = {
  // the real DAYMOV grip socks, colours measured on the product photos
  socks: [
    { id: 'terra', color: 0xc46c42, en: 'Terracotta', ko: '테라코타' },
    { id: 'white', color: 0xefece4, en: 'White', ko: '화이트' },
    { id: 'black', color: 0x2b313d, en: 'Black', ko: '블랙' },
    { id: 'mustard', color: 0xd9a452, en: 'Yellow', ko: '옐로' },
  ],
  shirt: [
    { color: 0xffffff, en: 'White', ko: '화이트' },
    { color: 0xdcc7a2, need: 3, en: 'Sand', ko: '샌드' },
    { color: 0x9cc3d2, need: 8, en: 'Sky', ko: '스카이' },
    { color: 0x587a5c, need: 15, en: 'Forest', ko: '포레스트' },
    { color: 0x2b2b2f, need: 24, en: 'Night', ko: '블랙' },
  ],
  helmet: [
    { color: 0xffffff, en: 'White', ko: '화이트' },
    { color: 0xff8a3a, need: 5, en: 'Sunset', ko: '선셋' },
    { color: 0x59b7c4, need: 12, en: 'Sea', ko: '바다' },
    { color: 0xf5cb46, need: 20, en: 'Gold', ko: '골드' },
  ],
  wheels: [
    { color: 0xc8321e, en: 'Red', ko: '레드' },
    { color: 0x16a596, need: 1, en: 'Mint', ko: '민트' },
    { color: 0xeee6d2, need: 2, en: 'Cream', ko: '크림' },
    { color: 0xf0a820, need: 4, en: 'Gold', ko: '골드' },
  ],
};
export const KINDS = Object.keys(WEAR);

/** Four small numbers, one for each kind, made safe whatever was stored or received. */
export const tidy = (pick) => KINDS.map((k, i) => (Number.isInteger(pick?.[i]) && WEAR[k][pick[i]] ? pick[i] : 0));
export const colours = (pick) => Object.fromEntries(KINDS.map((k, i) => [k, WEAR[k][pick[i]].color]));
