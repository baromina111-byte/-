# SCENT BRIDGE — 한국 공장과 일본 브랜드를 잇는 매칭 서비스

한국의 향 제품·화장품·양말·의류 공장과 일본의 소규모 브랜드를 연결한다. 지금은 **사람이 직접 연결하는 단계**이고, 조사와 문서 작업은 에이전트가 맡는다. 2026년 11월에 시작했고 아직 성사된 거래는 없다.

## 주소
| 주소 | 누구에게 알려 주나 |
|---|---|
| https://scent-bridge.vercel.app/ | 일본 브랜드 (3D 서랍장 첫 화면) |
| https://scent-bridge.vercel.app/start | 일본 브랜드 (제작 의뢰서, 가장 중요한 접수 창구) |
| https://scent-bridge.vercel.app/guide | 일본 브랜드 (수입 실무 가이드) |
| https://scent-bridge.vercel.app/ko/makers | 한국 공장 |
| https://scent-bridge.vercel.app/admin | 대표만 |

Vercel 프로젝트 `scent-bridge`가 이 저장소의 `kj-oem-bridge/site` 폴더를 배포한다.

## 폴더 안내
| 폴더 | 내용 |
|---|---|
| `ROUTINE.md` | 월·목에 무엇을 하는지 (먼저 읽기) |
| `ops/site-guide.md` | 사이트 고치는 규칙, **쓸 수 있는 숫자와 쓰면 안 되는 말** |
| `ops/platform-guide.md` | 관리자 화면 사용법, 알림·백업·삭제 요청 처리 |
| `agents/` | 에이전트 5명의 지시문 |
| `data/` | 한국 공장, 일본 브랜드, 연락 기록 |
| `reports/` | 규제 가이드, 주간 시장 리포트, 비교표 |
| `outbox/` | 보낼 글 초안 (발송은 대표가 직접). 일본 홍보와 국내 홍보 세트는 `2026-12-26-…` 폴더 |
| `site/` | 배포되는 사이트. `site/ko/`는 자동으로 만들어진다 |
| `scene/` | 첫 화면 3D 서랍장의 원본 코드 |

## 명령
| 명령 | 하는 일 |
|---|---|
| `node scripts/build-site.mjs` | 공용 머리글·바닥글·한국어판을 다시 만든다 |
| `node scripts/serve-site.mjs 4300` | 내 컴퓨터에서 열어 본다 (실서버 저장소를 쓰지 않는다) |
| `node scripts/build-directory.mjs` | 공장 자료를 공개용 데이터(`site/data.js`)로 바꾼다 |
| `node scripts/check-site.mjs` | 끊긴 링크, 빠진 이미지, 금지 표현을 찾는다 |
| `node scripts/test-api.mjs` | 접수·로그인·권한이 제대로 되는지 시험한다 |
| `node scripts/make-images.mjs` | 아이콘과 공유 이미지를 다시 만든다. 홈 두 장은 `ops/site-guide.md` 3장의 방법으로 만든다 |
| `scene/README.md`에 적은 명령 | 3D 서랍장과 정지 그림을 다시 만든다 |

## 주의
- 자료의 값은 각 회사 홈페이지에 적힌 내용이다. 인증서와 수출 실적 원본은 검증하지 않았다.
- 규제 내용은 `reports/regulation-guide.md` 기준이며, "미확인" 항목은 고객에게 단정하지 않는다.
