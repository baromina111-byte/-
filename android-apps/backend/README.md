# 부자노트 실거래가 중계 서버 (Cloudflare Worker)

앱 → 이 서버 → 공공데이터포털(국토교통부 아파트 매매 실거래가).
서비스 키를 앱에 넣지 않고, 같은 조회는 캐시해 공공 API 일일 호출 한도를 아낀다.

`GET /apt/trades?lawd=11350&ym=202611` → `{ lawd, ym, count, source, trades: [{ apt, dong, area, floor, price, date, buildYear }] }`

- `lawd`: 시군구 코드 5자리, `ym`: 계약 연월 `YYYYMM`
- 해제(취소)된 거래는 제외, 금액은 원 단위, 최신 거래 순
- 이번 달은 6시간, 지난 달은 7일 캐시

## 배포 순서

1. [공공데이터포털](https://www.data.go.kr)에 가입하고 "국토교통부_아파트 매매 실거래가 자료" 활용 신청 → 일반 인증키(**Decoding**)를 복사한다.
2. Cloudflare 계정으로 로그인하고 키를 비밀 값으로 넣은 뒤 배포한다.

```bash
npx wrangler login
```

```bash
npx wrangler secret put SERVICE_KEY
```

```bash
npx wrangler deploy
```

3. 출력된 주소(`https://bujanote-api.<계정>.workers.dev`)로 확인한다.

```bash
curl "https://bujanote-api.<계정>.workers.dev/apt/trades?lawd=11350&ym=202611"
```

4. 그 주소를 넣어 앱을 빌드한다.

```bash
./gradlew :app-realty:bundleRelease -PapiBaseUrl=https://bujanote-api.<계정>.workers.dev
```

## 테스트

```bash
npm test
```

공공 API 응답은 문서화된 형식의 예시 XML로 검증했다. 실제 키로 3번 단계를 한 번 확인한 뒤 출시한다.
