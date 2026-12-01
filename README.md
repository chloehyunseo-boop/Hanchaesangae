# 올팍 바람지도

한국체육산업개발(KSPO&CO) 공공데이터 활용 경진대회 출품작. 기상청 예보와 공연 일정으로
올림픽공원의 공연 소음과 발전차 배출가스가 몇 시에 어디로 퍼질지 72시간 앞서
강·중·약 3단계 지도로 예측하는 웹앱이에요. 센서·서버 없이, 공개 데이터와 브라우저
계산만으로 동작해요.

## 배포 링크

| 화면 | 주소 | 이용자 |
| --- | --- | --- |
| 시민 화면 | <https://d0didd0ne.github.io/olpark.windmap/citizen.html> | 올림픽공원을 찾는 시민 |
| 기관 화면 | <https://d0didd0ne.github.io/olpark.windmap/station.html> | 기관 운영 담당자(발전차 입력·예보 기록) |
| 사례 재현 화면 | <https://d0didd0ne.github.io/olpark.windmap/case.html> | 2024-10-12 KSPO DOME 공연 실측 재현 |

## 폴더 구조

- `citizen.html` / `station.html` / `case.html` — 실제 화면 3개. 각각 `app/citizen.js` /
  `app/station.js` / `app/case.js`가 동작시켜요.
- `app/` — 화면 쪽 코드.
  - `shared.js` — 지도 레이어·날짜·공통 데이터 로딩. 세 화면이 전부 같은 계산 엔진을
    쓰도록 여기로 모았어요.
  - `contour_layer.js`·`day_slider.js`·`events_notice.js`·`generator_markers.js`·
    `grid-worker.js` — 위 세 화면이 공통으로 쓰는 지도 등치선 면, 모바일 시간 막대,
    공연 일정 갱신 알림, 발전차 지도 표식, 격자 계산용 Web Worker예요.
  - `main.js`·`agency.js`·`place_view_ui.js` — 초기 데모 화면(`index.html`·`agency.html`)
    전용 코드예요. 두 화면 모두 지금은 `citizen.html`·`station.html`로 자동 이동만
    하고, 실제로는 쓰이지 않아요(이전 버전 참고용으로 남겨둠).
- `engine/` — 계산 엔진(세 화면 공통). `common.js` 공통 규격, `noise.js` 소음(CONCAWE),
  `plume.js`/`plume_v2.js` 배출가스(가우시안 플룸), `weather.js`/`events.js` 기상·공연
  일정 파싱.
- `data/` — 좌표·가정값과, 매시 자동 갱신되는 기상·공연 데이터.
- `docs/` — 계산에 쓴 가정값·공식의 출처를 정리한 근거 문서.
- `validation/` — 검증 스크립트(구현 검증, 민감도 분석, 실제 사례 재현).
- `scripts/` — 데이터 자동 갱신 스크립트(Node, GitHub Actions 전용).
- `.github/workflows/` — 매시 50분 기상·공연 데이터 자동 갱신.

## 로컬에서 실행하는 법

```
python3 scripts/dev-server.py
```

브라우저에서 `http://localhost:8787/citizen.html`을 열면 돼요(파일을 더블클릭해서
직접 여는 건 안 돼요 — 데이터를 불러오는 방식 때문에 꼭 서버로 열어야 해요).
`python3 -m http.server`를 바로 쓰면 캐시 헤더를 안 보내서 코드를 고쳐도 브라우저가
예전 버전을 계속 보여주는 문제가 있어요 — `scripts/dev-server.py`가 이 문제를 고친
버전이에요.
