# CloverOrder 정적 웹 앱

약품 목록, 거래처 배정 규칙과 주문 대기를 관리하고 Edge 확장프로그램으로 거래처 장바구니에 전달합니다. 브라우저의 로컬 저장소와 Supabase 동기화를 사용하며, 별도 웹 서버 로직은 없습니다.

## 확인과 빌드

Node.js 22 이상에서 `web/` 디렉터리 기준으로 실행합니다. 빌드와 테스트에 추가 패키지 설치는 필요 없습니다.

```sh
npm run check
npm test
node ../extension/tests/matcher.test.js
npm run build
```

배포·미리보기 대상은 `dist/`입니다. `app.js`는 시작 코드이고, `src/`와 합쳐진 완성 스크립트는 빌드할 때 `dist/app.js`로 생성됩니다. 소스 디렉터리의 `index.html`을 직접 실행하지 않습니다.

`main` 브랜치의 `web/` 변경은 [Pages 워크플로](../.github/workflows/pages.yml)에서 같은 검사와 빌드를 거쳐 GitHub Pages에 게시됩니다.

## 코드 구성

| 파일 | 역할 |
| --- | --- |
| `app.js` | 이벤트 연결과 앱 시작 |
| `src/state.js`, `src/helpers.js` | 설정 키·공유 상태와 공통 도구 |
| `src/catalog.js`, `src/prices.js` | 약품 매칭·규격과 규격별 약가 |
| `src/supplier-settings.js` | 거래처 우선순위·지정 규칙·설정 |
| `src/storage.js`, `src/sync.js` | 로컬 저장·미전송 주문·삭제 기록과 Supabase 동기화 |
| `src/order-entry.js`, `src/orders.js` | 직접 추가·중복 주문 처리와 주문 변경·삭제 |
| `src/orders-view.js`, `src/catalog-view.js` | 주문·약품 목록 화면 |
| `src/barcode.js` | 바코드·시리얼 스캐너 |
| `src/extension.js`, `src/history.js` | 확장 통신·결과 처리와 처리 내역 |
| `scripts/app-source.cjs` | 위 파일을 하나의 브라우저 스크립트로 조립 |
| `style.css` | 공통 스타일과 화면 폭별 스타일 |

파일을 나누되 기존 공유 스코프와 상태 초기화 순서를 유지합니다. 함수가 초기 상태 로딩보다 먼저 정의되는 기존 동작도 보존합니다. 새 소스 파일을 추가하면 `scripts/app-source.cjs` 목록에도 등록해야 하며, `npm run check`가 누락을 검사합니다.

## 정리 내역과 유지 기준

- 동일 선택자·같은 조건에서 뒤 선언에 덮이던 CSS 선언 279개와 빈 규칙 44개를 제거했습니다. 서로 다른 화면 폭 조건과 선택자 우선순위는 유지했습니다.
- 직접 추가와 바코드 추가의 공통 규칙 적용·확정 처리는 `prepareIncomingOrder`로 모았습니다.
- 참조가 없는 `formatWon`과 제거한 배경 이미지 파일을 삭제했습니다. 동적 이벤트나 확장에서 사용하는 함수는 유지했습니다.
- 보험코드 정규화, 규격별 약가 조회와 거래처 배정은 기존 공통 함수를 계속 사용합니다. 규격이 다르면 대체하거나 주문을 합치지 않습니다.
- 대기·완료 삭제 대상, 하단 숫자와 지정 거래처 규칙은 `tests/aselion.test.cjs`에서 함께 검증합니다. 거래처 오류·재고 구분과 규격 일치 가드는 확장 테스트에서 검증합니다.
- 최종 주문 확정·결제 버튼은 자동으로 누르지 않습니다.

## 동기화

같은 Supabase URL과 동기화 코드(`room_key`)를 사용하는 브라우저끼리 약품·주문·설정을 공유합니다. 접속 설정은 앱의 설정 화면에서 입력하며, 인증 정보는 저장소에 커밋하지 않습니다.

약칭·바코드·제약사 메타데이터에는 [supabase-master-metadata.sql](./supabase-master-metadata.sql), 거래처 설정 동기화에는 [supabase-settings.sql](./supabase-settings.sql)을 참고하세요. 기존 데이터베이스를 코드 정리 때문에 변경할 필요는 없습니다.

## 0.1.70 동기화 보강

기존 DB는 행 단위 upsert와 hard delete를 사용했습니다. 서버 시각 기준 `updated_at`과 `deleted_at` 소프트 삭제를 활성화하려면 [supabase-sync-hardening.sql](./supabase-sync-hardening.sql)을 기존 Supabase SQL 편집기에서 한 번 실행하고 양쪽 기기의 앱을 새로고침하세요. 스키마가 적용되기 전에는 기존 삭제 방식으로 동작합니다. SQL은 기존 행을 지우거나 새 테이블을 만들지 않습니다. 삭제된 ID는 오프라인 기기의 오래된 upsert로 부활하지 않도록 서버 트리거가 보존합니다.

앱은 탭 복귀·온라인 복구·SUBSCRIBED 때 중복을 합쳐 재조회하고, 상단 배지는 실제 채널 상태를 표시합니다. upsert 응답의 서버 타임스탬프를 로컬에도 반영합니다. DB 관리 연결이 없는 환경에서 코드 배포만으로 SQL이 자동 적용되지는 않습니다.

## 거래처 규칙 보존

규칙은 공유 설정 안의 `supplierRuleStates`에 키워드별 변경 버전과 명시적 삭제를 함께 기록합니다. 바코드·단가 설정을 저장할 때도 서버의 최신 규칙을 먼저 합치며, 오래된 전체 설정에서 빠진 규칙을 삭제로 취급하지 않습니다. 이 수정은 추가 SQL 없이 동작합니다. 두 기기의 웹 앱을 모두 새로고침해 적용합니다.
