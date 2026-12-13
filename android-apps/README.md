# OfficeK3 안드로이드 앱 3종 (무료 다운로드 + 인앱 결제)

| 모듈 | 앱 | 패키지 | 무료 | 프리미엄 |
|---|---|---|---|---|
| `app-realty` | 부자노트 부동산계산기 | `com.officek3.realtycalc` | 아파트 실거래가 최근 2개월, 대출 상환 계산, 주택 중개보수 | 실거래가 24개월 + 거래 요약, 임대수익률, 경매·NPL 수익, 전체 상환 스케줄 |
| `app-seller` | 셀러마진 계산기 | `com.officek3.sellermargin` | 마진·손익분기 ROAS 계산, 저장 3개 | 채널 비교, 목표가 역산, 저장 무제한, CSV |
| `app-bid` | 입찰알리미 | `com.officek3.bidalert` | 키워드 2개, 나라장터 입찰공고 최근 7일, 관심 공고 | 새 공고 알림(약 3시간 주기), 키워드 20개, 최근 30일 |

공용 모듈
- `calc` — 순수 Kotlin 계산 로직 + 단위 테스트 (`./gradlew :calc:test --configure-on-demand`)
- `common` — Google Play Billing 9 래퍼(`BillingManager`), 결제 시트, 공용 Compose UI
- `backend` — 실거래가·입찰공고 중계 서버(Cloudflare Worker). 배포 방법은 `backend/README.md`

기술 스택: Kotlin 2.5 · Jetpack Compose (Material 3) · AGP 9.5 · Play Billing Library 9.2 · minSdk 26 / compileSdk 37.2 / targetSdk 36.
로그인·개인정보 수집이 없다. 서버는 공공 API 중계용 Worker 하나뿐이다.

실거래가 탭은 `-PapiBaseUrl=` 로 서버 주소를 넣은 빌드에서만 나타난다. 주소 없이 만든 디버그 빌드는 가상의 샘플 데이터를 보여주고, 릴리스 빌드는 탭을 숨긴다. 시군구 목록(`Regions.kt`)은 서울·광역시·세종·경기 주요 지역과 금산군만 들어 있으며, 출시 전 법정동코드 공식 목록과 대조해야 한다.

입찰알리미도 같은 `-PapiBaseUrl=` 를 쓴다. 주소 없이 만든 디버그 빌드는 "[샘플]" 가상 공고를 보여주고 알림은 동작하지 않는다. 주소 없는 릴리스 빌드는 공고를 불러오지 못하므로 반드시 주소를 넣어 빌드한다. 알림은 WorkManager 주기 작업(약 3시간, 네트워크 연결 시)이며 서버 푸시가 아니다.

## 빌드

Android SDK(platform 37.2, 최신 Compose 요구사항)가 필요하다. `ANDROID_HOME` 을 설정하거나 `local.properties` 에 `sdk.dir=` 를 적는다.

```bash
./gradlew :app-realty:assembleDebug :app-seller:assembleDebug :app-bid:assembleDebug   # 테스트용 APK
./gradlew :app-realty:bundleRelease :app-seller:bundleRelease :app-bid:bundleRelease   # Play 업로드용 AAB
```

디버그 빌드에서는 프리미엄 시트 하단의 "디버그: 프리미엄 켜기"로 결제 없이 유료 화면을 점검할 수 있다(릴리스 빌드에는 나타나지 않는다).

## 릴리스 서명

업로드 키를 한 번 만든다(분실하면 안 되므로 따로 백업, git 에는 올라가지 않는다).

```bash
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

`android-apps/keystore.properties`:

```properties
storeFile=upload.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

## Play Console 출시 체크리스트

1. 개발자 계정 등록($25, 1회). 개인 계정은 비공개 테스트(테스터 12명·14일)를 거쳐야 프로덕션 신청이 열린다. 사업자(조직) 계정은 이 조건이 없다.
2. 앱 3개 생성 → 내부 테스트 트랙에 AAB 업로드.
3. 수익 창출 > 상품에서 **코드와 같은 ID**로 등록
   - 인앱 상품 `premium_lifetime` (평생 이용권)
   - 정기 결제 `premium_monthly` + 기본 요금제(월간, 자동 갱신)
4. 판매자 계정(결제 프로필)·사업자 정보·세금 정보 입력.
5. 라이선스 테스터에 본인 Gmail 추가 → 내부 테스트 링크로 설치해 결제·복원 확인.
6. 스토어 등록정보(아이콘 512px, 그래픽 1024×500, 스크린샷), 개인정보처리방침 URL, 데이터 보안 양식("수집 데이터 없음"), 콘텐츠 등급.
7. 프로덕션 출시 검토 요청.

## 알아둘 점

- 채널 수수료(`calc/.../Margin.kt` 의 `defaultChannels`)는 추정 기본값이다. 출시 전 각 마켓의 현재 요율표로 맞추고, 사용자는 앱에서 직접 수정할 수 있다.
- 중개보수는 주택 상한요율(2021.10 시행) 기준이다. 요율이 개정되면 `calc/.../Brokerage.kt` 표만 고치면 된다.
- 프리미엄 권한은 기기에서 Play 구매 내역으로 판정한다. 매출이 커지면 서버에서 구매 토큰을 검증하는 단계를 추가하는 것이 안전하다.
- 입찰공고 검색은 조달청 API의 공고명 검색(`bidNtceNm`)을 쓴다. 공고명에 키워드가 없는 공고는 잡히지 않는다. 세부품명번호 기반 검색은 다음 단계 후보다.
- 입찰알리미 알림은 기기에서 주기적으로 확인하는 방식이라 수 시간 늦을 수 있다. 분 단위 알림이 필요해지면 서버 푸시(FCM)로 바꿔야 한다.
