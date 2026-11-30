// 계산 대상 표에서 소음 제외인 공연장(K아트홀·테니스경기장·벨로드롬)은 공연이 수집돼도 음원에 안 들어가는지 (하린 라인, 11/30)
// 실행: node validation/excluded_venues_test.mjs
import { readFileSync } from "node:fs";
globalThis.L = { Layer: { extend: (o) => o } };
const { buildRealEventStageSources, buildManualEventStageSources } = await import("../app/shared.js");
const assumptions = JSON.parse(readFileSync(new URL("../data/assumptions.json", import.meta.url)));
const site = JSON.parse(readFileSync(new URL("../data/site.geojson", import.meta.url)));
const siteByName = new Map(site.features.map((f) => [f.properties.name, f]));
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "✓" : "✗"} ${m}`); if (!c) fails++; };
const day = "2026-12-05", h = `${day}T20:00:00+09:00`;
const ev = (s) => ({ 출처: "기관일정페이지", site: s, 기간시작: day, 기간끝: day, 일자별시작: { [day]: "19:00" } });
for (const s of ["올림픽공원 테니스경기장", "올림픽공원 벨로드롬", "올림픽공원 K아트홀"]) {
  ok(buildRealEventStageSources({ 공연: [ev(s)] }, siteByName, "기본", assumptions, h).length === 0, `${s}: 자동 수집 공연 → 음원 없음`);
  ok(buildManualEventStageSources([{ site: s, 날짜: day, 시작: "19:00" }], siteByName, "기본", assumptions, h).length === 0, `${s}: 직접 추가 공연 → 음원 없음`);
}
for (const s of ["KSPO DOME", "88잔디마당", "장미광장"]) ok(buildRealEventStageSources({ 공연: [ev(s)] }, siteByName, "기본", assumptions, h).length === 1, `${s}: 계산 대상은 그대로`);
console.log(fails ? `\n실패 ${fails}건` : "\n전체 통과");
process.exit(fails ? 1 : 0);
