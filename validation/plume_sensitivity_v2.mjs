// 배출가스 엔진 민감도 분석 — v2(지금 서비스 모델) 기준 (11/29). 11/21판 plume_sensitivity.mjs는 v1(500kW·비제어) 기준이라 따로 남겨둠.
// 실행: node validation/plume_sensitivity_v2.mjs [격자간격m=25]
// 기준: 발전차 5대(DOME 상한) × 발전기 2대 × 238.6kW, 인증(Tier 4 Final 0.40 g/kWh), 부하율 0.43 — engine/plume_v2.js의 expandTrucksV2로 펼친 뒤
// 엔진 함수 calcExhaustAtReceiver를 그대로 호출(= calcExhaustAtReceiverV2와 같은 경로). 부하율·가정만 바꿀 때 펼친 값을 조정해요.
//
//
// 무엇을 보나: 기준 입력에서 값 하나만 바꿨을 때, 지도 격자칸의 단계(강·중·약·없음)가
// 얼마나 바뀌는지. 통과/실패는 정하지 않고 그대로 기록해요(CLAUDE.md 8번).
//
// 기준 입력(전부 시연용 — 실제 공연 사양 아님):
//  - 발전차 5대: KSPO DOME 최대 4~5대 제한(기관 답변 VB0000130509, 2026-03-03)의 상한.
//    위치는 아직 미확인이라 DOME 중심점에서 동서로 10m 간격 한 줄로 둠(시연용 가정).
//  - 엔진 출력 500kW(시험값, 실제 사양 아님), 가정 '기본추정'(11/21~): 부하율 0.43(EPA 기본값)·ARM2·배기구 3m.
//    DOME 옆 발전차라 건물옆(기본) → 연기 상승 제외. 기온은 시험값 11월 10℃·7월 25℃.
//  - 기상 3가지: 11월 저녁 맑음 약풍 / 11월 저녁 흐림 / 7월 저녁 맑음. 바람은 서풍(270°).
//  - 엔진 함수 calcExhaustAtReceiver를 그대로 써요(부채꼴 ±22.5°, 2.5° 간격 포함).

import { calcExhaustAtReceiver, classifyExhaustLevel, stabilityFromForecast, windSpeedAtHeight, noxEmissionFactorGPerKWh, DEFAULT_LOAD_FACTOR_NONROAD } from "../engine/plume.js";
import { generateGridPoints } from "../engine/combine.js";
import { expandTrucksV2, V2_ASSUMPTIONS } from "../engine/plume_v2.js";

const cell = Number(process.argv[2] || 25);
const grid = generateGridPoints(cell);
const DOME = { lat: 37.519163, lon: 127.127359 };
const M_PER_DEG_LAT = 111320;
const mLon = M_PER_DEG_LAT * Math.cos((DOME.lat * Math.PI) / 180);
const kst = (s) => new Date(s.replace(" ", "T") + ":00+09:00");

function trucks({ n = 5, gens: ng, grade, load, dxM = 0, dyM = 0, 건물옆 }) {
  const t = [];
  for (let i = 0; i < n; i++) {
    const ex = (i - (n - 1) / 2) * 10 + dxM;
    t.push({ lat: DOME.lat + dyM / M_PER_DEG_LAT, lon: DOME.lon + ex / mLon, 정보출처: "시연용가정", ...(ng === undefined ? {} : { 발전기수: ng }), ...(건물옆 === undefined ? {} : { 건물옆 }) });
  }
  const r = expandTrucksV2(t, grade ?? "인증");
  if (r.error) throw new Error(r.error);
  // 부하율 바꾸기: v2는 '실효 부하율'(0.43 × 목표계수 ÷ v1계수)을 넘기므로 같은 비율로 곱해요.
  return load === undefined ? r.generators : r.generators.map((g) => ({ ...g, loadFactor: g.loadFactor * (load / V2_ASSUMPTIONS.부하율) }));
}

function levelOf(r) {
  if (r.value === null) return r.flags.includes("약풍미표시") ? "약풍" : "계산불가";
  if (r.flags.includes("근거리불확실")) return "근거리";
  return classifyExhaustLevel(r.value) ?? "없음";
}

function runMap({ gens, sky, t, ws, vec = 270, scenario = "기본", adv10 = false, 가정 = "기본추정", tempC }) {
  const st = stabilityFromForecast({ sky, wsd10m: ws, lat: DOME.lat, lon: DOME.lon, dateUtc: kst(t), scenario });
  // '이류 풍속 10m 그대로' 비교: 농도는 풍속에 반비례하므로, 엔진 코드는 그대로 두고
  // 배출량에 (배기구 3m 풍속 ÷ 10m 풍속)을 곱해 같은 효과를 내요(가정값 문서가 지정한 민감도 항목).
  if (adv10 && ws >= 1) {
    const k = windSpeedAtHeight(ws, st.stability, 3) / ws;
    gens = gens.map((g) => ({ ...g, loadFactor: (g.loadFactor ?? DEFAULT_LOAD_FACTOR_NONROAD) * k }));
  }
  const levels = new Array(grid.length);
  for (let i = 0; i < grid.length; i++) {
    const p = grid[i];
    levels[i] = levelOf(calcExhaustAtReceiver({ generators: gens, receiverLat: p.lat, receiverLon: p.lon, stability: st.stability, wsd10m: ws, windVecFromDeg: vec, 가정, 대기온도_C: tempC }));
  }
  return { levels, stability: st.stability };
}

const RANK = { 없음: 0, 약: 1, 중: 2, 강: 3 };
function summarize(base, alt) {
  const count = (arr, lv) => arr.filter((x) => x === lv).length;
  let changed = 0, considered = 0, up = 0, down = 0;
  for (let i = 0; i < base.length; i++) {
    const a = base[i], b = alt[i];
    if (!(a in RANK) || !(b in RANK)) continue; // 근거리·약풍·계산불가 칸은 비교에서 뺌
    if (a === "없음" && b === "없음") continue; // 둘 다 영향 없음인 칸은 분모에서 뺌
    considered++;
    if (a !== b) { changed++; RANK[b] > RANK[a] ? up++ : down++; }
  }
  return {
    강: count(alt, "강"), 중: count(alt, "중"), 약: count(alt, "약"),
    changedPct: considered ? (100 * changed) / considered : 0, up, down, considered,
  };
}

const CASES = [
  { name: "11월 저녁 맑음 2m/s", sky: "맑음", t: "2026-11-21 19:00", ws: 2, tempC: 10 },
  { name: "11월 저녁 흐림 4m/s", sky: "흐림", t: "2026-11-21 19:00", ws: 4, tempC: 10 },
  { name: "7월 저녁 맑음 3m/s", sky: "맑음", t: "2026-07-15 19:00", ws: 3, tempC: 25 },
];

// 흔들 항목: 로드맵 7번 표 중 배출가스에 해당하는 것 + 가정값 문서가 민감도로 지정한 것
const VARIANTS = [
  { name: "배출계수 비인증(AP-42 비제어 평균 18.8 g/kWh)", g: { grade: "비인증" } },
  { name: "부하율 100% (최대 부하)", g: { load: 1.0 } },
  { name: "부하율 25%", g: { load: 0.25 } },
  { name: "대수 1대 (기본 대수, DOME 외)", g: { n: 1 } },
  { name: "대수 4대 (제한 하한)", g: { n: 4 } },
  { name: "대수 8대 (2026년 2월 이전 상한)", g: { n: 8 } },
  { name: "발전차 1대 = 발전기 1대", g: { gens: 1 } },
  { name: "위치 북쪽 50m", g: { dyM: 50 } },
  { name: "위치 남쪽 50m", g: { dyM: -50 } },
  { name: "위치 동쪽 50m", g: { dxM: 50 } },
  { name: "위치 서쪽 50m", g: { dxM: -50 } },
  { name: "풍속 +1m/s", w: (c) => ({ ws: c.ws + 1 }) },
  { name: "풍속 −1m/s", w: (c) => ({ ws: c.ws - 1 }) },
  { name: "하늘상태 한 단계 흐리게", w: (c) => ({ sky: c.sky === "맑음" ? "구름많음" : "흐림" }), skipIf: (c) => c.sky === "흐림" },
  { name: "하늘상태 한 단계 맑게", w: (c) => ({ sky: c.sky === "흐림" ? "구름많음" : "맑음" }), skipIf: (c) => c.sky === "맑음" },
  { name: "이류 풍속 10m 그대로(3m 보정 안 함)", w: () => ({ adv10: true }) },
  { name: "개방된 곳으로 보고 연기 상승 적용", g: { 건물옆: false } },
  { name: "전량 NO2 전환 민감도", w: () => ({ 가정: "전량NO2" }) },
];

const t0 = Date.now();
console.log(`격자 ${cell}m, ${grid.length}칸. 기준(v2 인증): 발전차 5대×발전기 2대×238.6kW·Tier 4 Final 0.40 g/kWh·부하율 0.43·ARM2·배기구 3m·건물옆 상승 제외·DOME 중심(시연용), 서풍.`);
console.log("변화율 = (기준 또는 변경 후 '약' 이상인 칸 중 단계가 달라진 칸) ÷ (그 칸 수). 근거리(풍하 100m 이내)·약풍 칸은 제외.\n");
const rows = [];
for (const c of CASES) {
  const base = runMap({ gens: trucks({}), ...c });
  const bs = summarize(base.levels, base.levels);
  console.log(`## ${c.name} — 안정도 ${base.stability} | 기준 강 ${bs.강} · 중 ${bs.중} · 약 ${bs.약}칸`);
  rows.push({ case: c.name, variant: "기준", stab: base.stability, ...bs, changedPct: 0 });
  for (const v of VARIANTS) {
    if (v.skipIf && v.skipIf(c)) continue;
    const w = { ...c, ...(v.w ? v.w(c) : {}) };
    if (w.ws < 0) continue;
    const alt = runMap({ gens: trucks(v.g || {}), ...w });
    const s = summarize(base.levels, alt.levels);
    const note = alt.levels.every((x) => x === "약풍") ? " (전부 약풍 — 지도에 안 그림)" : "";
    console.log(`  ${v.name.padEnd(26)} 안정도 ${alt.stability} | 강 ${s.강} 중 ${s.중} 약 ${s.약} | 변화 ${s.changedPct.toFixed(1)}% (↑${s.up} ↓${s.down})${note}`);
    rows.push({ case: c.name, variant: v.name, stab: alt.stability, ...s, note });
  }
  console.log("");
}
console.log(`(계산 ${((Date.now() - t0) / 1000).toFixed(0)}초)`);

// 결과 표를 파일로도 남겨요
import { writeFileSync } from "node:fs";
const md = ["| 기상 | 바꾼 값 | 안정도 | 강 | 중 | 약 | 단계 변화율 | 올라감/내려감 |", "| --- | --- | --- | --- | --- | --- | --- | --- |"];
for (const r of rows) md.push(`| ${r.case} | ${r.variant}${r.note || ""} | ${r.stab} | ${r.강} | ${r.중} | ${r.약} | ${r.variant === "기준" ? "—" : r.changedPct.toFixed(1) + "%"} | ${r.variant === "기준" ? "—" : `${r.up}/${r.down}`} |`);
writeFileSync(new URL(`./plume_sensitivity_v2_result_${cell}m.md`, import.meta.url), `# 배출가스 민감도 결과 — v2 인증 기준 (격자 ${cell}m, ${grid.length}칸)\n\n` + md.join("\n") + "\n");
