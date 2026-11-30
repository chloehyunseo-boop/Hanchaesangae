// 기관 화면 '공연 추가' → 내보내기 파일 → 시민 화면 반영 검증 (하린 라인, 11/30).
// 실행: node validation/manual_events_export_test.mjs
import { readFileSync } from "node:fs";
import { generatorActivityAtHour } from "../engine/combine.js";
import { stageActiveMinutes } from "../engine/noise.js";

globalThis.L = { Layer: { extend: (o) => o } }; // shared.js가 불러오는 순간 Leaflet을 써서 최소한만 흉내
const { buildManualEventStageSources, buildManualEventGeneratorSources, exportableManualEvents, manualEventTime } = await import("../app/shared.js");

let fails = 0;
const ok = (c, m, extra = "") => { console.log(`${c ? "✓" : "✗"} ${m}${extra ? `  → ${extra}` : ""}`); if (!c) fails++; };
const assumptions = JSON.parse(readFileSync(new URL("../data/assumptions.json", import.meta.url)));
const site = JSON.parse(readFileSync(new URL("../data/site.geojson", import.meta.url)));
const siteByName = new Map(site.features.map((f) => [f.properties.name, f]));

// 기관 화면 localStorage에 있는 모양 그대로(편집 중인 빈 줄 포함)
const local = [
  { id: "e1", title: "겨울 콘서트", site: "KSPO DOME", 날짜: "2026-12-05", 시작: "19:00", 소요분: 150, 셋업: "2026-12-05T13:00" },
  { id: "e2", title: "야외 행사", site: "88잔디마당", 날짜: "2026-12-06", 시작: "18:00", 소요분: null },
  { id: "e3", title: null, site: null, 날짜: null, 시작: null, 소요분: null }, // 아직 저장 안 한 빈 줄
];
const exported = exportableManualEvents(local);
ok(exported.length === 2, "내보내기: 다 채운 공연만 담김(빈 줄 제외)", `${exported.length}`);
ok(exported[0].셋업 === "2026-12-05T13:00" && exported[1].셋업 === null, "셋업 시각도 같이 담김");

// 파일을 JSON으로 썼다 읽은 것처럼(시민 화면이 받는 값)
const citizen = JSON.parse(JSON.stringify({ trucks: [], 미사용: [], 공연: exported })).공연;

const h = "2026-12-05T20:00:00+09:00";
const stages = buildManualEventStageSources(citizen, siteByName, "기본", assumptions, h);
ok(stages.length === 1 && stageActiveMinutes(stages[0], h).activeMinutes > 0, "시민 화면 소음: 12/5 20시 KSPO DOME 공연 반영");
ok(buildManualEventStageSources(citizen, siteByName, "기본", assumptions, "2026-12-04T20:00:00+09:00").length === 0, "다른 날엔 음원 없음");

const gens = buildManualEventGeneratorSources({ manualEvents: citizen, truckRecords: [], noGeneratorDays: [], siteByName, assumptions });
const dome = gens.filter((g) => g.site === "KSPO DOME");
ok(dome.length === 5, "시민 화면 발전차: KSPO DOME 기본 5대", `${dome.length}`);
ok(generatorActivityAtHour(dome[0], "2026-12-05T14:00:00+09:00") === "active", "셋업 13:00 → 14시 가동");
ok(generatorActivityAtHour(dome[0], "2026-12-05T12:00:00+09:00") !== "active", "셋업 전 12시는 가동 안 함");
const t2 = manualEventTime(citizen[1], siteByName, assumptions);
ok(t2.end === new Date("2026-12-06T21:00:00+09:00").toISOString(), "소요 비우면 3시간(18→21시)", t2.end);

const entered = buildManualEventGeneratorSources({ manualEvents: citizen, truckRecords: [{ site: "KSPO DOME", 날짜: "2026-12-05" }], noGeneratorDays: [{ site: "88잔디마당", 날짜: "2026-12-06" }], siteByName, assumptions });
ok(entered.length === 0, "발전차를 직접 입력했거나 '사용 안 함'이면 기본 대수 안 넣음", `${entered.length}`);

const legacy = buildManualEventGeneratorSources({ manualEvents: undefined, truckRecords: [], noGeneratorDays: [], siteByName, assumptions });
ok(legacy.length === 0, "예전 파일(공연 칸 없음)도 오류 없이 빈 목록");

console.log(fails ? `\n실패 ${fails}건` : "\n전체 통과");
process.exit(fails ? 1 : 0);
