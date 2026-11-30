// app/shared.js — 시민 화면(main.js)·기관 화면(station.js)이 같이 쓰는 지도·날짜·데이터
// 로딩 코드예요. "기관 화면: 시민 화면과 같은 엔진"(CLAUDE.md 4번)이라서, 지도를 그리고
// 날씨를 엔진 입력으로 바꾸는 부분까지 똑같이 맞추려고 여기로 뽑았어요(원래 main.js에만
// 있었어요, 11/24 기관 화면 작업 때 뽑음 — 로직은 안 바꿨어요).

import { mapDisplayFor } from "../engine/common.js";
import { skyCodeToName, stabilityFromForecast } from "../engine/plume.js";
import { applyVolumePreset, CONCAWE_BANDS_HZ } from "../engine/noise.js";
import { generateGridPoints } from "../engine/combine.js";
import { buildRealEventGeneratorSources, generatorPosition, defaultGeneratorCount, venueOfSite } from "../engine/event_generators.js";

export const PARK_CENTER = { lat: 37.5203, lon: 127.1268 };

// 11/29 친구 요청: GPS가 없어서 지도에서 한 번 길을 잃으면 올림픽공원으로 되돌아오기 힘들어요.
// 확대·축소 버튼 바로 아래(topleft)에 같은 스타일로 "공원으로 돌아가기" 버튼을 둬요.
// onClick은 호출하는 쪽(citizen.js/station.js)이 이미 가진 "처음 지도 맞춤" 로직을 그대로 넘겨요.
export function addHomeButton(map, onClick) {
  const HomeControl = L.Control.extend({
    options: { position: "topleft" },
    onAdd() {
      const div = L.DomUtil.create("div", "leaflet-bar leaflet-control-home");
      const a = L.DomUtil.create("a", "", div);
      a.href = "#";
      a.title = "올림픽공원으로 돌아가기";
      a.setAttribute("role", "button");
      a.setAttribute("aria-label", "올림픽공원으로 돌아가기");
      // 11/29 친구 지적: 집 모양은 "올림픽공원"이랑 안 이어져서 헷갈려요 — 지도에서
      // "이 장소로 이동"을 뜻하는 핀(마커) 모양으로 바꿔요.
      a.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 6.5-9 12.5-9 12.5S3 16.5 3 10a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';
      L.DomEvent.disableClickPropagation(div);
      L.DomEvent.on(a, "click", (e) => {
        L.DomEvent.preventDefault(e);
        onClick();
      });
      return div;
    },
  });
  new HomeControl().addTo(map);
}

// 데모 음원(공연마다 실제 음량·스펙트럼을 아직 못 받아서 쓰는 가정값, decisions.md 11/21).
// 시민 화면(main.js)·기관 화면(station.js)이 "같은 엔진"(CLAUDE.md 4번)을 쓰도록 여기로
// 뽑았어요 — 두 화면이 같은 함수를 불러서 로직이 갈라질 일이 없게 해요.
// ⚠️ 여전히 가정값이에요(기관이 실제 발전차·음향 장비 사양을 못 준다고 11/26 공식 답변) —
// 다만 11/22 사용자 결정의 데드라인(11/26)이 지나 "문헌 기반 가정값"으로 넘어가요. 65dB은
// 실측값이 아니라 **기관 기준**(옥외 행사 소음 65dB(A) 상한)이에요 — 완전 임의의 숫자가
// 아니라, 이 기준을 "편익동 쪽으로 정확히 부는 순풍(풍속 3m/s, 안정도 D=중립 대기, 소프트
// 지면)" 조건에서 거꾸로 풀어 "이 조건에서 기준(65dB)을 넘지 않는 음량"을 구한 값이에요
// (무대(88잔디마당 무대)·편익동(할리스커피점 추정 좌표, decisions.md 11/26) 실제 좌표로
// 거리 493.4m 계산, `lwFromTargetDbConcawe()` 역산 → 134.97dB, 반올림 135). 이 조건은
// "최악"이 아니라 "소리가 평소보다 잘 퍼지는 쪽" 조건 중 하나예요(하린 11/26 지적) — 더
// 극단적인 조건(더 강한 바람·다른 안정도)에선 기준을 지키려면 더 작은 음량이어야 할 수도
// 있어요. 편익동 좌표 자체도 추정치라 이 숫자 자체가 가정 사슬의 끝이 아니에요.
// 큰공연 preset: 역산값(135)을 "기본"으로 직접 써요 — 이전엔 "큰공연=역산값, 기본=−3dB"로
// 거꾸로 둬서 그 3dB에 근거가 없었는데(하린 11/26 지적), 지금은 역산값 자체가 기본이고
// "조용한(−3)·큰공연(+3)"은 공연 크기별 실제 차이를 측정한 게 아니라 화면에서 음량을
// 비교해볼 수 있게 만든 **데모 비교용** 상대 눈금일 뿐이에요(화면 안내 문구 참고).
export const DEMO_BASE_LW_DB = 135;
export const DEMO_GROUND = { groundType: "soft", dSoftM: 300, hs: 1.5 };
// "0dB씩 7밴드"는 "균등 배분"이 아니라서(각 밴드가 전체 LW를 독립으로 받음), 화면 데모는
// 에너지를 7밴드에 고르게 나누는 상대비율(−10·log10(7))을 써요.
const EQUAL_SPLIT_OFFSET_DB = -10 * Math.log10(CONCAWE_BANDS_HZ.length);
export const DEMO_SPECTRUM = Object.fromEntries(CONCAWE_BANDS_HZ.map((f) => [f, EQUAL_SPLIT_OFFSET_DB]));
const ALWAYS_ON_TIME = { start: "2026-01-01T00:00:00+09:00", end: "2026-12-31T23:00:00+09:00", 출처: "데모" };

// 11/26: 하린이 `data/assumptions.json`의 `실내공연장_외피`를 처음엔 engine 식 재료(Lp·R·S
// 따로)로 줬다가, 저녁(18:59)에 공연장별 최종 확정값(`공연장.[name].엔진입력_lwDb`)으로
// 구조를 바꿨어요 — C_d(−6→−5)·핸드볼 지붕/벽 분리 합산·A가중 변환까지 전부 끝난 값이라,
// engine/noise.js의 `indoorFacadeSourcePowerLevel(Lp,R,S)`로 우리가 다시 계산하면 그 변환이
// 중복/누락돼 값이 달라져요 — 그래서 이제 그 식은 안 쓰고, 확정값을 그대로 `lwDb`에 넣어요
// (다른 야외 음원과 입력 모양이 같아져서 combine.js를 더 안 바꿔도 돼요). S가 없는 곳
// (올림픽홀·K아트홀, 3D 미확보)·아직 하린이 확정값을 안 넣은 곳은 lwDb가 undefined가 되고
// combine.js가 그대로 "음원세기미확인"으로 빼요(지어내지 않음, CLAUDE.md 2번).
// ⚠️ 이 `엔진입력_lwDb`(예: 103.0)는 엔진 내부 규약값이에요 — 화면·기획서에 숫자로 보여줄
// 땐 반드시 하린이 같이 준 L_WA(A가중, re 1pW) 값을 써야 해요(docs/실내공연장_외피.md).
const INDOOR_VENUE_NAMES = new Set([
  "KSPO DOME", "티켓링크 라이브 아레나(SK올림픽핸드볼경기장)", "올림픽홀", "우리금융아트홀", "올림픽공원 K아트홀",
]);

/** 장소 이름 하나를 "그 장소라면 쓸 음원 세기·스펙트럼·지면"(time 제외)으로 바꿔요 — 데모
 * 체크박스(buildDemoStageSources)·실제 공연 일정(buildRealEventStageSources)이 공통으로
 * 써요(11/26, 둘 다 "장소당 LW를 정하는 규칙"은 같고 "언제 가동하나"만 다름). */
function venueSourceParams(name, siteByName, volumePreset, assumptions) {
  const feature = siteByName.get(name);
  if (!feature) return null;
  // 11/30 하린: 계산 대상 표(assumptions.기본안_계산대상)에서 소음_포함:false인 곳(K아트홀·테니스경기장·벨로드롬)은
  // 공연이 수집돼도 음원으로 넣지 않아요. 전에는 이 표를 안 봐서, 테니스경기장·벨로드롬 공연이 올라오면 옥외 음량으로 계산될 수 있었어요.
  const target = assumptions?.기본안_계산대상?.venues?.find((v) => v.site === name);
  if (target && target.소음_포함 === false) return null;
  const [lon, lat] = feature.geometry.coordinates;
  if (INDOOR_VENUE_NAMES.has(name)) {
    const confirmed = assumptions?.실내공연장_외피?.공연장?.[name];
    const lwDb = Number.isFinite(confirmed?.엔진입력_lwDb) ? confirmed.엔진입력_lwDb : undefined;
    return { lat, lon, lwDb, ...DEMO_GROUND, spectrumRatiosDb: DEMO_SPECTRUM };
  }
  const lwDb = applyVolumePreset(DEMO_BASE_LW_DB, volumePreset);
  return { lat, lon, lwDb, ...DEMO_GROUND, spectrumRatiosDb: DEMO_SPECTRUM };
}

/** 고른 장소들을 데모 음원(가정 음량·스펙트럼)으로 바꿔요. assumptions가 있으면 실내
 * 공연장은 preset 대신 하린이 확정한 엔진입력_lwDb를 그대로 써요. */
export function buildDemoStageSources(selectedVenues, siteByName, volumePreset, assumptions) {
  const sources = [];
  for (const name of selectedVenues) {
    const params = venueSourceParams(name, siteByName, volumePreset, assumptions);
    if (!params) continue;
    sources.push({ ...params, time: ALWAYS_ON_TIME });
  }
  return sources;
}

// 11/26 친구 요청: "데모 체크박스 말고 실제 배포 화면"을 보고 싶다고 해서, 스크래핑한 기관
// 일정 페이지(data/events.json의 "기관일정페이지" 항목, engine/events.js)로 그 시각에 실제
// 열리는 공연을 찾아 자동으로 음원에 반영해요. 공연 일정 자체(언제·어디서 하는지)는 확인된
// 사실이지만, 공식 API가 시작 시각·소요시간을 늘 안 줘서(요일마다 다른 자유문장, CLAUDE.md
// §5) 몇 겹의 가정이 더 필요해요 — 전부 아래에 적어요.
// 소요시간(끝나는 시각)은 공공데이터에 없어서(소요분 항상 null) "평균 공연 3시간"을 가정값으로
// 써요(CLAUDE.md §5가 이미 "종료는 런타임 추정"이라고 정해둔 설계). 옥외 무대(88잔디마당 등)는
// 기관 11/26 공식 답변의 "21:30 종료(옥외 무대만)" 규정이 있어서, 3시간 가정보다 21:30이
// 먼저 오면 21:30에서 끊어요(실내는 이 규정이 없어서 3시간 그대로).
const PERFORMANCE_ASSUMED_DURATION_MS = 3 * 3600 * 1000;
const OUTDOOR_CUTOFF_HHMM = "21:30:00";

/** 그 시각(hourIso)에 실제로 열리는 공연을 data/events.json에서 찾아 음원으로 바꿔요.
 * 날짜는 맞는데 그날 시작 시각을 "일자별시작"에서 못 찾으면(원문이 요일별 자유문장이라 파싱이
 * 안 된 날) 상시가동으로 보거나 조용히 빼지 않고 time.출처:"미확인"으로 넣어요 — 엔진이
 * 이걸 자동으로 "일부음원제외"(일부만 모름)로 표시해요(noise.js stageActiveMinutes, 새로
 * 만든 로직 없음). excludeVenues에 있는 장소는 건너뛰어요(데모 체크박스로 이미 켜둔 장소와
 * 음원이 두 번 겹쳐 들어가지 않게). */
// 날짜 문자열("YYYY-MM-DD")의 요일(0=일~6=토). engine/events.js의 weekdayOf와 같은 규칙
// (JS Date.getUTCDay()) — 요일만 적힌 자유문장을 펼친 공연(ev.공연요일)이 그 날짜에 실제로
// 하는지 확인할 때 써요(11/27, expandWeekdayScheduleToDates와 짝).
function weekdayOfDateStr(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function buildRealEventStageSources(events, siteByName, volumePreset, assumptions, hourIso, excludeVenues = new Set()) {
  const sources = [];
  if (!events?.공연) return sources;
  const { y, m, d } = kstParts(new Date(hourIso));
  const dateStr = `${y}-${m}-${d}`;
  for (const ev of events.공연) {
    if (ev.출처 !== "기관일정페이지") continue; // 기관API(과거 기록)는 예보에 안 씀(CLAUDE.md §5)
    if (!ev.기간시작 || !ev.기간끝) continue;
    if (dateStr < ev.기간시작 || dateStr > ev.기간끝) continue; // 이 날짜엔 안 하는 공연
    // 11/27: 요일만 적힌 원문을 펼친 공연(공연요일)은, 글에 없는 요일이면 "확인된 휴무"예요
    // (모름이 아니라 아예 이 날짜엔 공연이 없음 — expandWeekdayScheduleToDates 주석 참고).
    if (Array.isArray(ev.공연요일) && !ev.공연요일.includes(weekdayOfDateStr(dateStr))) continue;
    if (excludeVenues.has(ev.site)) continue;
    const params = venueSourceParams(ev.site, siteByName, volumePreset, assumptions);
    if (!params) continue; // 장소를 모르거나(매칭 실패) site.geojson에 없음 — 지어내지 않음

    const startTimeStr = ev.일자별시작?.[dateStr];
    const startMs = startTimeStr ? new Date(`${dateStr}T${startTimeStr}:00+09:00`).getTime() : NaN;
    if (!startTimeStr || !Number.isFinite(startMs)) {
      // 그날 하는 건 맞는데 몇 시에 하는지 몰라요 — "모름"으로 넣어요(상시가동 아님, 빼지도 않음)
      sources.push({ ...params, time: { start: null, end: null, 출처: "미확인" } });
      continue;
    }
    // 11/27: 하루에 공연이 여러 번이면(예: 토 15시·19시) 일자별최종공연시작에 마지막 공연
    // 시작시각이 따로 있어요 — 가동 시작은 첫 공연(startMs) 기준이지만, 종료 가정은 "마지막
    // 공연 시작 + 3시간"으로 잡아야 과소평가가 안 돼요.
    const lastShowStr = ev.일자별최종공연시작?.[dateStr] ?? startTimeStr;
    const lastShowMs = new Date(`${dateStr}T${lastShowStr}:00+09:00`).getTime();
    let endMs = (Number.isFinite(lastShowMs) ? lastShowMs : startMs) + PERFORMANCE_ASSUMED_DURATION_MS;
    if (!INDOOR_VENUE_NAMES.has(ev.site)) {
      const cutoffMs = new Date(`${dateStr}T${OUTDOOR_CUTOFF_HHMM}+09:00`).getTime();
      if (Number.isFinite(cutoffMs)) endMs = Math.min(endMs, cutoffMs);
    }
    sources.push({
      ...params,
      time: {
        start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(),
        출처: "기관일정페이지_종료시각가정(마지막 공연+3시간 또는 21:30 중 먼저)",
      },
    });
  }
  return sources;
}

// 11/26 기관 화면(최종판, station.js) 요청: agency.html의 "공연 일정 — 수동 입력" 표는
// 지금까지 "보기+입력"만 하고 실제 계산엔 안 들어갔는데(§5 참고), 이제 연결해요. 수동 입력은
// 기관이 직접 날짜·시작·소요분을 넣으니 스크래핑 자유문장보다 더 정확해요 — 소요분이 있으면
// 그대로 쓰고, 없을 때만 buildRealEventStageSources와 같은 가정(3시간/21:30)을 써요.
export function buildManualEventStageSources(manualEvents, siteByName, volumePreset, assumptions, hourIso) {
  const sources = [];
  if (!manualEvents?.length) return sources;
  const { y, m, d } = kstParts(new Date(hourIso));
  const dateStr = `${y}-${m}-${d}`;
  for (const ev of manualEvents) {
    if (!ev.site || !ev.날짜 || ev.날짜 !== dateStr) continue;
    const params = venueSourceParams(ev.site, siteByName, volumePreset, assumptions);
    if (!params) continue;
    const startMs = ev.시작 ? new Date(`${dateStr}T${ev.시작}:00+09:00`).getTime() : NaN;
    if (!ev.시작 || !Number.isFinite(startMs)) {
      sources.push({ ...params, time: { start: null, end: null, 출처: "미확인" } });
      continue;
    }
    const durationMs = Number.isFinite(ev.소요분) && ev.소요분 > 0 ? ev.소요분 * 60000 : PERFORMANCE_ASSUMED_DURATION_MS;
    let endMs = startMs + durationMs;
    if (!INDOOR_VENUE_NAMES.has(ev.site)) {
      const cutoffMs = new Date(`${dateStr}T${OUTDOOR_CUTOFF_HHMM}+09:00`).getTime();
      if (Number.isFinite(cutoffMs)) endMs = Math.min(endMs, cutoffMs);
    }
    sources.push({
      ...params,
      time: {
        start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString(),
        출처: Number.isFinite(ev.소요분) && ev.소요분 > 0 ? "기관화면수동입력" : "기관화면수동입력_종료시각가정(3시간 또는 21:30 중 먼저)",
      },
    });
  }
  return sources;
}

// 11/30 하린: 기관 화면에서 직접 추가한 공연을 시민 화면에도 반영하려고, station.js 안에 있던
// "직접 추가 공연 → 가동 시간·기본 대수 발전차" 계산을 여기로 옮겼어요(로직은 그대로). 기관 화면과
// 시민 화면이 같은 함수를 써서 두 화면 결과가 어긋나지 않아요.
/** 직접 추가한 공연 하나의 가동 시간 {start, end, setupStart?, 출처}. 소음 음원과 같은 규칙. */
export function manualEventTime(ev, siteByName, assumptions) {
  if (!ev?.날짜) return { start: null, end: null, 출처: "미확인" };
  const noon = `${ev.날짜}T12:00:00+09:00`;
  let time = buildManualEventStageSources([ev], siteByName, "기본", assumptions, noon)[0]?.time ?? null;
  if (!time && ev.시작) {
    const s0 = new Date(`${ev.날짜}T${ev.시작}:00+09:00`).getTime();
    const dur = Number.isFinite(ev.소요분) && ev.소요분 > 0 ? ev.소요분 * 60000 : 3 * 3600e3;
    time = { start: new Date(s0).toISOString(), end: new Date(s0 + dur).toISOString(), 출처: "공연시각_종료가정" };
  }
  if (!time) return { start: null, end: null, 출처: "미확인" };
  if (time.start && ev.셋업) time = { ...time, setupStart: `${ev.셋업}:00+09:00` };
  return time;
}
/** 직접 추가한 공연의 기본 대수 발전차. 그 공연장·날짜에 발전차를 입력했거나 '사용 안 함'이면 넣지 않아요. */
export function buildManualEventGeneratorSources({ manualEvents, truckRecords, noGeneratorDays, siteByName, assumptions }) {
  const entered = new Set((truckRecords ?? []).filter((r) => r.site && r.날짜).map((r) => `${r.site}|${r.날짜}`));
  const noGen = new Set((noGeneratorDays ?? []).filter((r) => r.site && r.날짜).map((r) => `${r.site}|${r.날짜}`));
  const out = [];
  for (const ev of manualEvents ?? []) {
    if (!(ev.title && ev.site && ev.날짜 && ev.시작)) continue;
    if (entered.has(`${ev.site}|${ev.날짜}`) || noGen.has(`${ev.site}|${ev.날짜}`)) continue;
    const n = defaultGeneratorCount(ev.site, assumptions);
    const feature = siteByName.get(ev.site);
    if (!n || !feature) continue;
    const pos = generatorPosition(ev.site, feature, assumptions);
    const time = manualEventTime(ev, siteByName, assumptions);
    const 대수근거 = assumptions.발전차_기본대수?.공연장별?.[venueOfSite(ev.site)] ? "기관확인값" : "확인된최소";
    for (let i = 0; i < n; i++) out.push({ lat: pos.lat, lon: pos.lon, 위치출처: pos.위치출처, site: ev.site, 정보출처: "공연일정자동_대수가정", 대수근거, time });
  }
  return out;
}
/** 내보내기 파일에 넣을 직접 추가 공연(계산에 필요한 칸만). */
export function exportableManualEvents(manualEvents) {
  return (manualEvents ?? []).filter((e) => e.title && e.site && e.날짜 && e.시작)
    .map(({ id, title, site, 날짜, 시작, 소요분, 셋업 }) => ({ id, title, site, 날짜, 시작, 소요분: 소요분 ?? null, 셋업: 셋업 ?? null }));
}

/** 화면에 "자동으로 반영된 실제 공연 일정"을 보여줄 목록(제목·장소·그날 상태)을 만들어요 —
 * buildRealEventStageSources와 같은 날짜·제외 규칙을 쓰지만, 엔진 입력이 아니라 사람이 읽을
 * 텍스트만 돌려줘요(11/26). */
export function listTodaysRealEvents(events, hourIso, excludeVenues = new Set()) {
  if (!events?.공연) return [];
  const { y, m, d } = kstParts(new Date(hourIso));
  const dateStr = `${y}-${m}-${d}`;
  const out = [];
  for (const ev of events.공연) {
    if (ev.출처 !== "기관일정페이지") continue;
    if (!ev.기간시작 || !ev.기간끝) continue;
    if (dateStr < ev.기간시작 || dateStr > ev.기간끝) continue;
    if (Array.isArray(ev.공연요일) && !ev.공연요일.includes(weekdayOfDateStr(dateStr))) continue; // 확인된 휴무일
    if (excludeVenues.has(ev.site)) continue;
    const startTimeStr = ev.일자별시작?.[dateStr];
    out.push({
      title: ev.title, site: ev.site, startTimeStr: startTimeStr ?? null,
      // 요일만 적힌 자유문장에서 날짜별로 펼친 시각이면, 원문 자체가 "변동 있음"일 수 있다고
      // 적어둔 경우가 많아서 화면에 그대로 알려요(지어낸 확정 시각처럼 안 보이게, 11/27).
      요일추정: Array.isArray(ev.공연요일),
    });
  }
  return out;
}

// <input type="datetime-local"> 값("YYYY-MM-DDTHH:mm", 시간대 정보 없음)을 KST로 못박아
// ISO로 바꿔요(agency.js에 있던 걸 11/26에 여기로 옮김 — 시민 화면도 같은 변환이 필요해서).
export function localInputToIso(value) {
  return value ? `${value}:00+09:00` : null;
}

/** 기관 화면(agency.html)에서 입력한 트럭 레코드 → combine.js가 받는 generatorSources.
 * agency.js·citizen.js가 공통으로 써요(11/26, agency.js에 있던 buildGeneratorSourcesFromTrucks를
 * 여기로 옮겨 파라미터화함 — 로직은 안 바꿨어요). 공란은 undefined로 보내서 plume_v2.js가
 * 대표모델 가정값을 쓰고 '가정' 꼬리표를 붙이게 해요. */
const TRUCK_ALWAYS_ON_TIME = { start: "2026-01-01T00:00:00+09:00", end: "2026-12-31T23:00:00+09:00", 출처: "데모" };
export function buildGeneratorSourcesFromTruckRecords(trucks, siteByName, assumptions) {
  const out = [];
  for (const t of trucks ?? []) {
    const feature = siteByName.get(t.site);
    if (!feature) continue; // 위치를 아직 안 고른 트럭은 계산에서 빼요
    // 11/27 하린: 기관이 알려준 공연장별 발전차 위치가 있으면 그 좌표(assumptions.발전차_위치)
    const pos = generatorPosition(t.site, feature, assumptions);
    const { lat, lon } = pos;
    out.push({
      lat, lon, site: t.site, 위치출처: pos.위치출처, 기관입력: true, // site·위치출처·기관입력은 지도 표시용(11/28), 계산엔 안 씀
      ...(Number.isFinite(t.발전기수) ? { 발전기수: t.발전기수 } : {}),
      ...(t.인증등급 && t.인증등급 !== "모름" ? { 인증등급: t.인증등급 } : {}),
      ...(Number.isFinite(t.엔진출력_kW) ? { 엔진출력_kW: t.엔진출력_kW } : {}),
      // 11/28: 기관 화면은 발전차마다 '어느 공연'을 고르고, 시작·셋업·종료는 그 공연에서 가져와요.
      // 공연 시각을 모르면(시간미확인) 상시 가동이 아니라 '모름'으로 둬요.
      time: t.시간미확인
        ? { start: null, end: null, 출처: "미확인" }
        : t.시작시각
        ? { start: localInputToIso(t.시작시각), ...(t.셋업시작 ? { setupStart: localInputToIso(t.셋업시작) } : {}),
            ...(t.종료시각 ? { end: localInputToIso(t.종료시각) } : {}), 출처: "기관화면입력" }
        : TRUCK_ALWAYS_ON_TIME,
    });
  }
  return out;
}

// 11/26 친구: 기관이 agency.html에서 발전차를 입력해 "내보내기"한 파일(data/generator_inputs.json)이
// 있으면 시민 화면도 실제 값을 그대로 써요. 11/27 하린: 입력이 없는 공연은 기본 대수로 자동 생성
// (예전엔 "모름" 표시만 넣어서 배출가스 지도 전체가 비었음). 파일의 `미사용` 목록은 기관이
// '발전차 사용 안 함'으로 표시한 공연장·날짜예요.
export function buildCitizenGeneratorSources({ events, truckRecords, noGeneratorDays, siteByName, assumptions, hourIso }) {
  // 11/27 하린: 기관 입력이 없는 공연은 "모름" 대신 기본 대수(assumptions.발전차_기본대수 —
  // KSPO DOME 5대, 나머지 최소 1대)로 자동 생성해요(engine/event_generators.js). 기관이 실제로
  // 입력한 공연장·날짜는 그 입력이 우선이고, '발전차 사용 안 함'으로 표시한 공연장·날짜는 빼요.
  const realTrucks = buildGeneratorSourcesFromTruckRecords(truckRecords, siteByName, assumptions);
  const enteredDays = [];
  const enteredAllDaysSites = [];
  for (const t of truckRecords ?? []) {
    if (!t.site) continue;
    if (t.날짜 || t.시작시각) enteredDays.push({ site: t.site, 날짜: t.날짜 ?? String(t.시작시각).slice(0, 10) });
    else enteredAllDaysSites.push(t.site); // 날짜 없는 입력 = 상시 가동(데모) → 그 공연장은 자동 생성 안 함
  }
  const autoGens = buildRealEventGeneratorSources(events, siteByName, assumptions, hourIso, {
    noGeneratorDays, enteredDays, enteredAllDaysSites,
  });
  return [...realTrucks, ...autoGens];
}

export const NOISE_PALETTE = { 강: "rgba(198,40,40,0.72)", 중: "rgba(251,140,0,0.62)", 약: "rgba(253,216,53,0.5)", uncertain: "rgba(120,120,120,0.45)" };
export const EXHAUST_PALETTE = { 강: "rgba(106,27,154,0.72)", 중: "rgba(171,71,188,0.6)", 약: "rgba(206,147,216,0.48)", uncertain: "rgba(120,120,120,0.45)" };

export function kstParts(date) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = parts.hour === "24" ? "00" : parts.hour;
  return { y: parts.year, m: parts.month, d: parts.day, h: hour };
}

export function hourSlotIso(date) {
  const { y, m, d, h } = kstParts(date);
  return `${y}-${m}-${d}T${h}:00:00+09:00`;
}

export function weatherKey(date) {
  const { y, m, d, h } = kstParts(date);
  return `${y}${m}${d}${h}`;
}

export function buildWeatherByHour(forecastItems) {
  const byHour = new Map();
  for (const it of forecastItems) {
    const key = it.fcstDate + it.fcstTime.slice(0, 2);
    const rec = byHour.get(key) || {};
    rec[it.category] = it.value;
    byHour.set(key, rec);
  }
  return byHour;
}

/** weather.json의 한 시각 기록(TMP·REH·VEC·WSD·SKY) → combine.js가 받는 weather 모양. */
export function toEngineWeather(rec, hourIso) {
  // 11/28: 단기예보 기온(TMP)이 없으면 같은 시각 초단기예보 기온(T1H)을 써요 — 둘 다 그 시각 기온(°C).
  const tmp = rec?.TMP ?? rec?.T1H;
  if (!rec || tmp === undefined || rec.REH === undefined || rec.VEC === undefined || rec.WSD === undefined || rec.SKY === undefined) {
    return null; // 자료 부족 — 지어내지 않음(CLAUDE.md 2번)
  }
  const tempC = Number(tmp);
  const rhPercent = Number(rec.REH);
  const windVecFromDeg = Number(rec.VEC);
  const wsd10m = Number(rec.WSD);
  if (![tempC, rhPercent, windVecFromDeg, wsd10m].every(Number.isFinite)) return null;
  let stability;
  try {
    const sky = skyCodeToName(rec.SKY);
    const r = stabilityFromForecast({ sky, wsd10m, lat: PARK_CENTER.lat, lon: PARK_CENTER.lon, dateUtc: new Date(hourIso) });
    stability = r.stability;
  } catch {
    return null;
  }
  return { tempC, rhPercent, windVecFromDeg, wsd10m, stability, tmp: tempC, 기온출처: rec.TMP !== undefined ? "단기예보TMP" : "초단기예보T1H" };
}

// 11/25 하린 결정: 그 시각 한 레이어의 칸이 "전부" 모름(unknown, 예: 약풍이라 발전차
// 확산을 계산 못 함)이면 지도 전체가 회색 점무늬로 덮여 고장처럼 보여요 — 칸을 칠하지
// 말고 띠(배너)로 "왜 못 그렸는지"를 말로 알려줘요. 일부만 모름인 경우(시간미확인 등)는
// 지금처럼 칸으로 보여줘요(이건 전체가 모름일 때만 — 5차 외부 검토의 "모름≠빈칸" 원칙은
// 띠 문구로 그대로 지켜져요).
export function allCellsUnknown(cells) {
  return Array.isArray(cells) && cells.length > 0 && cells.every((c) => mapDisplayFor(c).mode === "unknown");
}

const UNIFORM_UNKNOWN_LAYER_LABEL = { exhaust: "배출가스가", noise: "소음이" };
const LAYER_NAME_PLAIN = { exhaust: "배출가스", noise: "소음" }; // 11/28 회의: 띠 문구 개조식

/** 전체-모름 띠에 넣을 문구. 원인이 약풍이면 그 시각 실제 풍속을 넣어서 말해요. */
export function uniformUnknownMessage(layerKey, cells, weather) {
  const flags = cells[0]?.flags ?? [];
  if (flags.includes("약풍미표시")) {
    const wsd = typeof weather?.wsd10m === "number" ? `${weather.wsd10m}m/s` : "거의 없음";
    return `약풍(풍속 ${wsd}), ${LAYER_NAME_PLAIN[layerKey] ?? layerKey} 확산 방향 계산 불가. 발전차 주변에 고일 수 있음`;
  }
  return `이 시간 ${LAYER_NAME_PLAIN[layerKey] ?? layerKey} 계산 불가`;
}

export function hourSlotDate(offsetHours) {
  // 11/28 최종 점검: 예전엔 브라우저 '로컬' 정시로 잘랐는데, 인도(+5:30)처럼 30분 단위 시차인 시간대에서는
  // KST 0~29분 동안 '지금' 칸이 한 시간 전으로 밀렸어요(validation/timezone_slot_test.mjs). KST(+9)는 정시 단위
  // 시차라서 UTC 정시로 자르면 KST 정시와 같고, 시간대·서머타임과 무관해요.
  return new Date(Math.floor(Date.now() / 3600e3) * 3600e3 + offsetHours * 3600e3);
}

export function formatSlotLabel(date) {
  const { m, d, h } = kstParts(date);
  return `${m}/${d} ${h}시`;
}

export async function loadCommonData() {
  // 11/29 하린 지적: GitHub Pages가 모든 파일에 10분 캐시(max-age=600)를 붙이는데, 이 data/*.json은
  // ?v= 버전 번호 없이 불러서 최대 10분 동안 옛 파일을 그대로 쓰고 있었어요(사파리는 강력
  // 새로고침으로도 안 풀림). cache:"no-cache"는 매번 서버에 "바뀌었나"만 물어보고(안 바뀌었으면
  // 304라 거의 공짜), 바뀌었으면 바로 새 걸 받아요 — 수정·매시 자동 갱신이 바로 보여요.
  const [weather, site, assumptions, concaweData, lessons, events] = await Promise.all([
    fetch("./data/weather.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("./data/site.geojson", { cache: "no-cache" }).then((r) => r.json()),
    fetch("./data/assumptions.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("./data/concawe_4_81.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("./data/lessons.json", { cache: "no-cache" }).then((r) => r.json()),
    fetch("./data/events.json", { cache: "no-cache" }).then((r) => r.json()),
  ]);
  const siteByName = new Map();
  for (const f of site.features) siteByName.set(f.properties.name, f);
  return {
    weatherByHour: buildWeatherByHour(weather.예보 ?? []),
    weatherSavedAt: weather.저장시각 ?? null, // 11/28: 갱신 멈춤 경고용
    site, siteByName, assumptions, concaweData, lessons, events,
  };
}

// 11/28 회의 결정: 자동 갱신(GitHub Actions)이 멈추면 옛 예보로 그린 지도가 최신처럼 보여요.
// 헤더에 실제 갱신 시각을 적고, 3시간 넘게 멈추면 헤더 아래에 눈에 띄는 띠를 띄워요.
// 페이지를 오래 열어 두면 10분마다 서버의 weather.json을 다시 확인해, 새 예보가 올라왔으면
// '새로고침하면 반영'으로 바꿔 말해요(멈춘 게 아니니까).
const STALE_AFTER_MS = 3 * 3600 * 1000;
function fmtKstShort(iso) {
  const { m, d, h } = kstParts(new Date(iso));
  const mm = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", minute: "2-digit" }).format(new Date(iso)).padStart(2, "0");
  return `${Number(m)}/${Number(d)} ${h}:${mm}`;
}
export function setupWeatherFreshness(savedIso, { metaEl, metaPrefix = "기상청 단기예보", metaSuffix = "" } = {}) {
  if (!savedIso || !Number.isFinite(Date.parse(savedIso))) return;
  if (metaEl) metaEl.textContent = `${metaPrefix} · 갱신 ${fmtKstShort(savedIso)}${metaSuffix}`;
  const header = document.querySelector("header.top");
  let bar = null;
  const show = (text) => {
    if (!bar) {
      bar = document.createElement("div");
      bar.className = "stale-banner";
      bar.setAttribute("role", "status");
      bar.style.cssText = "background:#FFF3DC;border-bottom:1px solid #F0B45A;color:#6B4300;font-size:13.5px;font-weight:600;padding:9px 20px;text-align:center;line-height:1.45";
      header?.insertAdjacentElement("afterend", bar);
    }
    bar.textContent = text;
  };
  const check = async () => {
    try {
      const latest = (await fetch(`./data/weather.json?t=${Date.now()}`, { cache: "no-store" }).then((r) => r.json())).저장시각;
      if (latest && Date.parse(latest) > Date.parse(savedIso)) { show(`새 기상 예보가 올라옴(${fmtKstShort(latest)}). 새로고침하면 반영`); return; }
    } catch { /* 확인 실패 — 아래 시간 기준으로만 판단 */ }
    if (Date.now() - Date.parse(savedIso) > STALE_AFTER_MS) show(`기상 예보가 ${fmtKstShort(savedIso)} 이후 갱신되지 않음. 최신 예보가 아닐 수 있음`);
  };
  if (Date.now() - Date.parse(savedIso) > STALE_AFTER_MS) show(`기상 예보가 ${fmtKstShort(savedIso)} 이후 갱신되지 않음. 최신 예보가 아닐 수 있음`);
  setInterval(check, 10 * 60 * 1000);
}

/** 격자 전체를 Leaflet 도형 대신 캔버스 하나에 그려요(24,178개 셀, 11/22 성능 결정). */
export const CanvasCellLayer = L.Layer.extend({
  initialize(options) {
    L.setOptions(this, options);
    this._cells = [];
    this._halfLatDeg = 0;
    this._halfLonDeg = 0;
  },
  onAdd(map) {
    this._map = map;
    // 11/26: Safari(하린 화면)에서 확인됨 — 칸 색을 흐리는 걸 Canvas 2D의 `ctx.filter =
    // blur(...)`로 했더니 Safari는 이걸 조용히 무시해서(에러 없이) 블러 없이 색 경계가
    // 칼같이 또렷한 "원형 과녁판"처럼 보였어요(크롬만 잘 보임). Canvas 2D context.filter
    // 대신 "표준 CSS filter"(모든 브라우저가 훨씬 오래 안정적으로 지원)를 캔버스 엘리먼트
    // 자체에 걸어서 흐리고, 빗금·점무늬(모름 표시, 흐려지면 안 됨)는 그 위에 CSS filter가
    // 안 걸린 투명한 캔버스를 따로 겹쳐 또렷하게 그려요 — 두 캔버스를 따로 둬서 "칠(흐림)"과
    // "무늬(또렷)"가 서로 영향을 안 주게 했어요.
    // "leaflet-zoom-animated"를 줘야 지도 자체 줌 애니메이션 CSS 전환(0.25s)을 같이 타요
    // (11/26 친구 요청: 확대/축소할 때 반경이 줌 속도를 못 따라오고 끝나고서야 다시 그려지는
    // 문제 — Leaflet의 다른 레이어는 전부 zoomanim을 따라가는데 이 캔버스만 안 그랬어요).
    this._fillCanvas = L.DomUtil.create("canvas", "olpak-cell-canvas-fill leaflet-zoom-animated");
    this._overlayCanvas = L.DomUtil.create("canvas", "olpak-cell-canvas-overlay leaflet-zoom-animated");
    for (const c of [this._fillCanvas, this._overlayCanvas]) {
      c.style.position = "absolute";
      c.style.pointerEvents = "none";
      c.style.transformOrigin = "0 0";
    }
    map.getPanes().overlayPane.appendChild(this._fillCanvas);
    map.getPanes().overlayPane.appendChild(this._overlayCanvas); // 무늬가 칠 위에 오게 나중에 붙여요
    map.on("moveend zoomend resize", this._reset, this);
    map.on("zoomanim", this._animateZoom, this);
    // 11/28 하린 발견(휴대폰 카톡·사파리): 두 손가락으로 확대·축소(핀치)하는 동안 Leaflet은
    // zoomanim 대신 'zoom' 이벤트만 계속 보내요. 이걸 안 받아서 손을 뗄 때까지 칸 그림이 옛 배율로
    // 남아 지도 위에서 미끄러졌어요. 'zoom'마다 같은 방식(배율·위치 CSS transform)으로 따라가요.
    map.on("zoom", this._onZoom, this);
    this._reset();
  },
  _onZoom() {
    if (!this._map || !this._topLeftLatLng || this._zoomAtReset === undefined) return;
    const zoom = this._map.getZoom();
    const scale = this._map.getZoomScale(zoom, this._zoomAtReset);
    const newTopLeft = this._map._latLngToNewLayerPoint(this._topLeftLatLng, zoom, this._map.getCenter());
    L.DomUtil.setTransform(this._fillCanvas, newTopLeft, scale);
    L.DomUtil.setTransform(this._overlayCanvas, newTopLeft, scale);
  },
  onRemove(map) {
    map.getPanes().overlayPane.removeChild(this._fillCanvas);
    map.getPanes().overlayPane.removeChild(this._overlayCanvas);
    map.off("moveend zoomend resize", this._reset, this);
    map.off("zoomanim", this._animateZoom, this);
    map.off("zoom", this._onZoom, this);
  },
  // 줌 애니메이션 도중(끝나기 전) 호출돼요 — 이미 그려둔 래스터(캔버스 둘 다)를 목표 줌·중심에
  // 맞는 자리로 옮기고 배율만 CSS transform으로 미리 맞춰서, 다른 Leaflet 레이어(타일 등)와
  // 같은 속도로 "주르륵" 커지거나 작아지게 해요. 다 끝나면 zoomend에서 _reset()이 실제 셀
  // 좌표로 다시 그려서 흐려 보이던 배율 확대/축소를 또렷하게 바꿔요.
  _animateZoom(e) {
    if (!this._map || !this._topLeftLatLng) return;
    const scale = this._map.getZoomScale(e.zoom, this._zoomAtReset ?? this._map.getZoom());
    const newTopLeft = this._map._latLngToNewLayerPoint(this._topLeftLatLng, e.zoom, e.center);
    L.DomUtil.setTransform(this._fillCanvas, newTopLeft, scale);
    L.DomUtil.setTransform(this._overlayCanvas, newTopLeft, scale);
  },
  setCells(cells, cellSizeM) {
    this._cells = cells;
    const midLatRad = (this._map ? this._map.getCenter().lat : PARK_CENTER.lat) * (Math.PI / 180);
    this._halfLatDeg = cellSizeM / 2 / 111320;
    this._halfLonDeg = this._halfLatDeg / Math.cos(midLatRad);
    this._redraw();
  },
  _reset() {
    if (!this._map) return;
    const topLeft = this._map.containerPointToLayerPoint([0, 0]);
    // 전에 걸린 줌 애니메이션 배율을 1로 되돌려요
    L.DomUtil.setTransform(this._fillCanvas, topLeft, 1);
    L.DomUtil.setTransform(this._overlayCanvas, topLeft, 1);
    this._topLeftLatLng = this._map.containerPointToLatLng([0, 0]); // 다음 줌 애니메이션이 따라갈 기준점
    this._zoomAtReset = this._map.getZoom(); // 그린 시점의 줌(핀치·애니메이션 배율 기준)
    const size = this._map.getSize();
    this._fillCanvas.width = size.x;
    this._fillCanvas.height = size.y;
    this._overlayCanvas.width = size.x;
    this._overlayCanvas.height = size.y;
    this._redraw();
  },
  // 칸(fill) 색은 흐리게 섞어서 "자연스럽게 퍼지는" 느낌을 주되, 빗금·점무늬(불확실·모름
  // 표시)는 흐리면 신호 자체가 흐려져 버려서(이 프로젝트에서 가장 중요한 "모름과 빈칸을
  // 구분" 규칙과 충돌) 또렷하게 따로 그려요 — 색은 분위기, 무늬는 사실이라고 생각하면 돼요.
  _redraw() {
    if (!this._map || !this._fillCanvas || !this._overlayCanvas) return;
    const w = this._fillCanvas.width, h = this._fillCanvas.height;
    if (w === 0 || h === 0) return; // 지도가 아직 자리를 못 잡았을 때(폭·높이 0, 11/25 발견)
    const fctx = this._fillCanvas.getContext("2d");
    const octx = this._overlayCanvas.getContext("2d");
    fctx.clearRect(0, 0, w, h);
    octx.clearRect(0, 0, w, h);

    const overlays = [];
    let cellPx = 25;
    for (const cell of this._cells) {
      const style = this._styleFor(cell);
      if (!style) continue;
      const nw = this._map.latLngToContainerPoint([cell.y + this._halfLatDeg, cell.x - this._halfLonDeg]);
      const se = this._map.latLngToContainerPoint([cell.y - this._halfLatDeg, cell.x + this._halfLonDeg]);
      const cw = Math.max(1, se.x - nw.x);
      const ch = Math.max(1, se.y - nw.y);
      cellPx = cw;
      fctx.fillStyle = style.fill;
      fctx.fillRect(nw.x, nw.y, cw, ch);
      if (style.hatch || style.dotted) overlays.push({ nw, se, w: cw, h: ch, style });
    }

    // 흐림 반경은 칸 크기(줌 배율)에 맞춰요 — 너무 흐리면 등급 경계가 안 보이고,
    // 너무 또렷하면 예전처럼 네모가 그대로 보여요. Canvas 2D의 ctx.filter 대신 표준 CSS
    // filter를 캔버스 엘리먼트에 거는 이유는 위 onAdd 주석(Safari에서 ctx.filter가 조용히
    // 무시되던 문제) 참고.
    const blurPx = Math.max(2, Math.min(14, cellPx * 0.6));
    this._fillCanvas.style.filter = `blur(${blurPx}px)`;

    for (const { nw, se, w: cw, h: ch, style } of overlays) {
      if (style.hatch) {
        octx.save();
        octx.beginPath();
        octx.rect(nw.x, nw.y, cw, ch);
        octx.clip();
        octx.strokeStyle = style.hatchColor ?? "rgba(60,60,60,0.55)";
        octx.lineWidth = 1;
        for (let off = -Math.max(cw, ch); off < Math.max(cw, ch); off += 5) {
          octx.beginPath();
          octx.moveTo(nw.x + off, nw.y);
          octx.lineTo(nw.x + off + ch, nw.y + ch);
          octx.stroke();
        }
        octx.restore();
      }
      if (style.dotted) {
        octx.save();
        octx.beginPath();
        octx.rect(nw.x, nw.y, cw, ch);
        octx.clip();
        octx.fillStyle = "rgba(60,60,60,0.6)";
        for (let yy = nw.y + 3; yy < se.y; yy += 6) {
          for (let xx = nw.x + 3; xx < se.x; xx += 6) {
            octx.beginPath();
            octx.arc(xx, yy, 1, 0, Math.PI * 2);
            octx.fill();
          }
        }
        octx.restore();
      }
    }
  },
  _styleFor(cell) {
    const disp = mapDisplayFor(cell);
    if (disp.mode === "blank") return null;
    const palette = this.options.palette;
    if (disp.mode === "unknown") return { fill: palette.uncertain, dotted: true };
    if (disp.mode === "hatch") {
      const hatchColor = cell.하한등급 ? (palette[cell.하한등급] ?? palette.uncertain) : "rgba(60,60,60,0.55)";
      return { fill: palette.uncertain, hatch: true, hatchColor };
    }
    if (disp.hideLevel) return { fill: palette.uncertain, hatch: true };
    if (!cell.level) return null;
    return { fill: palette[cell.level], hatch: false };
  },
});

// 11/26 친구 요청: 계산이 느려서(부채꼴 성능 개선 뒤에도 시간당 수 초) 슬라이더를 드래그하면
// 뚝뚝 끊겨 보여요. 격자 24,178칸은 칸끼리 서로 안 건드리는 독립 계산이라(combine.js의
// computeHourOutputCells가 grid를 한 칸씩 순서대로 돌 뿐), 기기 코어 수만큼 Worker를 여러 개
// 띄우고 격자를 나눠 동시에 돌리면 수식은 그대로인데 걸리는 시간만 코어 수에 가깝게 줄어요.
const GRID_WORKER_POOL_SIZE = Math.max(1, Math.min(8, (typeof navigator !== "undefined" && navigator.hardwareConcurrency) || 4));

/** 격자를 Worker 개수만큼 나눠요(칸 순서는 안 가려요 — 어차피 지도에 흩뿌려 그릴 뿐이에요). */
function sliceGrid(points, n) {
  const size = Math.ceil(points.length / n);
  const slices = [];
  for (let i = 0; i < n; i++) {
    const slice = points.slice(i * size, (i + 1) * size);
    if (slice.length > 0) slices.push(slice);
  }
  return slices.length > 0 ? slices : [points];
}

/** 계산용 Web Worker '풀'을 만들어요(시민 화면·기관 화면이 각자 하나씩 가져요). 한 시각
 * 계산 요청을 받으면 격자를 풀 크기만큼 나눠 모든 Worker에 동시에 보내고, 전부 끝나면
 * 합쳐서 돌려줘요 — 호출하는 쪽(main.js 등)에서 보기엔 Worker 한 개짜리였을 때와 똑같은
 * 모양(Promise<{cells}|{error}>)이라 바꿀 일이 없어요. */
export function createGridWorker() {
  const workers = Array.from({ length: GRID_WORKER_POOL_SIZE },
    () => new Worker(new URL("./grid-worker.js", import.meta.url), { type: "module" }));
  const pendingByWorker = workers.map(() => new Map());
  workers.forEach((worker, idx) => {
    worker.onmessage = (ev) => {
      const { requestId, ok, cells, error } = ev.data;
      const resolve = pendingByWorker[idx].get(requestId);
      pendingByWorker[idx].delete(requestId);
      if (resolve) resolve(ok ? { cells } : { error });
    };
  });

  let gridSliceCache = null; // cellSizeM(없으면 "default") -> 나눈 격자 조각들
  function getGridSlices(cellSizeM) {
    const key = cellSizeM ?? "default";
    if (!gridSliceCache) gridSliceCache = new Map();
    if (!gridSliceCache.has(key)) {
      const points = cellSizeM ? generateGridPoints(cellSizeM) : generateGridPoints();
      gridSliceCache.set(key, sliceGrid(points, workers.length));
    }
    return gridSliceCache.get(key);
  }

  let requestSeq = 0;
  return function computeHourInWorker(payload) {
    const requestId = ++requestSeq;
    const slices = getGridSlices(payload.cellSizeM);
    const promises = slices.map((grid, i) => new Promise((resolve) => {
      pendingByWorker[i].set(requestId, resolve);
      workers[i].postMessage({ requestId, ...payload, grid });
    }));
    return Promise.all(promises).then((results) => {
      const failed = results.find((r) => r.error);
      if (failed) return { error: failed.error };
      return { cells: results.flatMap((r) => r.cells) };
    });
  };
}

// 기상청 레이더 화면처럼 탭으로 나눠서 한 번에 보이는 글자를 줄여요(11/27).
// defaultTab을 안 주면 첫 번째 탭이 기본으로 열려요. onShow(tab)은 탭을 눌러 열 때마다 호출돼요
// (지도가 들어있는 탭이면 L.Map#invalidateSize()를 그 안에서 불러 크기를 다시 맞춰요).
export function initTabs({ defaultTab, onShow } = {}) {
  const buttons = [...document.querySelectorAll(".tab-btn")];
  const panels = [...document.querySelectorAll(".tab-panel")];
  function show(tab) {
    for (const b of buttons) b.classList.toggle("active", b.dataset.tab === tab);
    for (const p of panels) p.hidden = p.dataset.tab !== tab;
    onShow?.(tab);
  }
  for (const b of buttons) b.addEventListener("click", () => show(b.dataset.tab));
  show(defaultTab ?? buttons[0]?.dataset.tab);
}
