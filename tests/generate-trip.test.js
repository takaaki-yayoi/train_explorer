// generateTrip の保存まわりのテスト。通信・LLM・保存はすべて差し替える。
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateTrip, INCOMPLETE_DIARY } from "../scripts/generate-trip.js";
import { getLine } from "../lib/stations.js";

const LINE = 32005; // 南海加太線 (9駅)

// 差し替え一式。saved に保存された便が入る
function fakes(gen) {
  const saved = { daily: [], line: [] };
  const deps = {
    getOrBuildTrack: async (line, stations) => ({
      track: stations.map((s) => [s.lat, s.lon]),
      km: 12.1,
      via: "test",
      validation: { ok: true },
    }),
    collectSpots: async (line, stations) => ({ lineInfo: null, stationSpots: stations.map((s) => ({ name: s.name })) }),
    generateDiary: async () => gen,
    saveTrip: (t) => (saved.daily.push(t), "daily"),
    saveLineTrip: (t) => (saved.line.push(t), "line"),
  };
  return { deps, saved };
}

const entry = (st) => ({ t: "10:00", st, type: "stop", text: "本文" });
const N = getLine(LINE).stations.length;
const complete = { diary: getLine(LINE).stations.map((_, i) => entry(i)), model: "fake", attempts: 1, deadLinks: [] };
const incomplete = { diary: [entry(0), entry(1)], model: "fake", attempts: 3, deadLinks: [], incomplete: true };

const run = (gen, opts) => {
  const { deps, saved } = fakes(gen);
  return { saved, result: generateTrip({ lineCd: LINE, date: "2026-12-17", weather: "晴れ", deps, ...opts }) };
};

test("未完走: 連載 (daily) では保存せず、終点まで書けなかったと分かるエラーになる", async () => {
  const { saved, result } = run(incomplete, { store: "daily" });
  await assert.rejects(result, (e) => e.code === INCOMPLETE_DIARY && /終点 加太 まで完走しませんでした/.test(e.message));
  assert.deepEqual(saved, { daily: [], line: [] });
});

test("未完走: 1件も書けていなくても同じエラーになる", async () => {
  const { saved, result } = run({ ...incomplete, diary: [] }, { store: "daily" });
  await assert.rejects(result, { code: INCOMPLETE_DIARY });
  assert.equal(saved.daily.length, 0);
});

test("未完走: 路線指定 (line) では保存し、meta.incomplete が付く", async () => {
  const { saved, result } = run(incomplete, { store: "line" });
  await result;
  assert.equal(saved.line.length, 1);
  assert.equal(saved.line[0].meta.incomplete, true);
  assert.equal(saved.line[0].meta.attempts, 3);
});

test("完走: 保存され、incomplete と空の dead_links は付かない", async () => {
  const { saved, result } = run(complete, { store: "daily" });
  await result;
  const { meta, stations } = saved.daily[0];
  assert.equal(stations.length, N);
  assert.equal(meta.attempts, 1);
  assert.ok(!("incomplete" in meta));
  assert.ok(!("dead_links" in meta));
});

test("天気: 指定が無ければ予報を取り、出どころを meta に残す", async () => {
  const { deps, saved } = fakes(complete);
  deps.fetchWeather = async (stations, date) => (assert.equal(stations.length, N), assert.equal(date, "2026-12-17"), "雪");
  await generateTrip({ lineCd: LINE, date: "2026-12-17", deps });
  assert.equal(saved.daily[0].weather, "雪");
  assert.equal(saved.daily[0].meta.weather_via, "open-meteo");
});

test("天気: 取れなければ null のまま (晴れにしない)", async () => {
  const { deps, saved } = fakes(complete);
  deps.fetchWeather = async () => null;
  await generateTrip({ lineCd: LINE, date: "2026-12-17", deps });
  assert.equal(saved.daily[0].weather, null);
  assert.ok(!("weather_via" in saved.daily[0].meta));
});

test("天気: 指定があれば予報を取りに行かない", async () => {
  const { deps, saved } = fakes(complete);
  deps.fetchWeather = async () => assert.fail("呼ばれないはず");
  await generateTrip({ lineCd: LINE, date: "2026-12-17", weather: "雨", deps });
  assert.equal(saved.daily[0].weather, "雨");
});

test("差し替えた記事名があれば meta.dead_links に残る", async () => {
  const { saved, result } = run({ ...complete, deadLinks: ["無い記事"] }, { store: "daily" });
  await result;
  assert.deepEqual(saved.daily[0].meta.dead_links, ["無い記事"]);
});

test("区間: 駅・線形・km・天気・素材が区間のものになり、part が付く", async () => {
  const all = getLine(11204).stations; // JR五能線 (43駅)
  const { deps, saved } = fakes({ ...complete, diary: [entry(0)] });
  const asked = [];
  deps.fetchWeather = async (stations) => (asked.push(stations.length), "雪");
  const collect = deps.collectSpots;
  deps.collectSpots = async (line, stations) => (asked.push(stations.length), collect(line, stations));
  await generateTrip({ lineCd: 11204, date: "2026-12-18", part: 2, deps });
  const t = saved.daily[0];
  assert.deepEqual(t.part, { index: 2, total: 2 });
  assert.equal(t.stations.length, 22);
  assert.equal(t.stations[0].name, all[21].name);
  assert.equal(t.stations.at(-1).name, all.at(-1).name);
  assert.deepEqual(asked, [22, 22]);
  assert.ok(t.line.km > 0 && t.track.length === 22);
});

test("区間の指定が無ければ part は付かず、全線を旅する", async () => {
  const { saved, result } = run(complete, { store: "daily" });
  await result;
  assert.ok(!("part" in saved.daily[0]));
});
