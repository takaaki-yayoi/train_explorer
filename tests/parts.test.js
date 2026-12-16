// 長い路線を区間に分ける計算のテスト
import { test } from "node:test";
import assert from "node:assert/strict";
import { splitStations, slicePart, nextPart, decideRoute, lineLabel, MAX_PART_STATIONS } from "../lib/parts.js";
import { coverage } from "../lib/trips-store.js";
import { trackLengthKm } from "../lib/geo.js";
import { buildPrompt } from "../lib/diary.js";

const sizes = (n) => splitStations(n).map((p) => p.to - p.from + 1);

test("区間の分け方: 31 / 60 / 85 駅", () => {
  assert.deepEqual(sizes(30), [30]);
  assert.deepEqual(sizes(31), [16, 16]);
  assert.deepEqual(sizes(60), [21, 20, 21]);
  assert.deepEqual(sizes(85), [29, 29, 29]);
});

test("どの駅数でも: 上限以下、境の駅を共有、全駅を覆う、駅数の差は1以内", () => {
  for (let n = 2; n <= 200; n++) {
    const parts = splitStations(n);
    assert.equal(parts[0].from, 0);
    assert.equal(parts.at(-1).to, n - 1);
    for (let i = 1; i < parts.length; i++) assert.equal(parts[i].from, parts[i - 1].to);
    const s = sizes(n);
    assert.ok(Math.max(...s) <= MAX_PART_STATIONS, `${n}駅`);
    assert.ok(Math.max(...s) - Math.min(...s) <= 1, `${n}駅`);
  }
});

// 東西にまっすぐな31駅。駅の間にも線形の頂点がある
const stations = Array.from({ length: 31 }, (_, i) => ({ name: `駅${i}`, lat: 35, lon: 135 + i * 0.01 }));
const track = Array.from({ length: 101 }, (_, i) => [35, 135 + i * 0.003]);

test("線形の切り出し: 端が境の駅に一致し、区間の km を足すと全線になる", () => {
  const a = slicePart(stations, track, 1);
  const b = slicePart(stations, track, 2);
  assert.deepEqual(a.part, { index: 1, total: 2 });
  assert.equal(a.stations.at(-1).name, "駅15");
  assert.equal(b.stations[0].name, "駅15");
  assert.deepEqual(a.track[0], track[0]);
  assert.deepEqual(a.track.at(-1), [35, 135.15]);
  assert.deepEqual(b.track[0], [35, 135.15]);
  assert.deepEqual(b.track.at(-1), [35, 135.3]);
  assert.ok(Math.abs(a.km + b.km - trackLengthKm(track)) <= 0.1);
  // 東向きに進み続ける (重複や逆行が無い)
  for (const t of [a.track, b.track]) for (let i = 1; i < t.length; i++) assert.ok(t[i][1] > t[i - 1][1]);
});

test("切り出せない指定はエラー: 範囲外の区間、分けない路線、駅順と逆の線形", () => {
  assert.throws(() => slicePart(stations, track, 3), /区間 3 はありません/);
  assert.throws(() => slicePart(stations.slice(0, 10), track, 1), /区間 1 はありません/);
  assert.throws(() => {
    const s = stations.slice();
    s[15] = { ...s[0], name: "支線の駅" };
    slicePart(s, track, 1);
  }, /切り出せません/);
});

const trip = (date, index, total, cd = 11204) => ({ date, line: { line_cd: cd }, ...(total ? { part: { index, total } } : {}) });

test("最新が (1/2) なら次は同じ路線の (2/2)、最後の区間なら続きは無い", () => {
  assert.deepEqual(nextPart(trip("2026-12-17", 1, 2), "2026-12-18"), { lineCd: 11204, index: 2, total: 2 });
  assert.deepEqual(nextPart(trip("2026-12-17", 1, 2), "2026-12-20"), { lineCd: 11204, index: 2, total: 2 }); // 間が空いても続ける
  assert.equal(nextPart(trip("2026-12-17", 2, 2), "2026-12-18"), null);
  assert.equal(nextPart(trip("2026-12-17"), "2026-12-18"), null);
  assert.equal(nextPart(null, "2026-12-18"), null);
  assert.equal(nextPart(trip("2026-12-17", 1, 2), "2026-12-10"), null); // 過去の日付の穴埋め
});

test("路線と区間の決め方", () => {
  const latest = trip("2026-12-17", 1, 2);
  const base = { explicitLine: null, force: false, existing: null, latest, date: "2026-12-18" };
  assert.deepEqual(decideRoute(base), { lineCd: 11204, part: 2, fixed: true });
  // --line で別の路線を指定したら、そちらを優先する
  assert.deepEqual(decideRoute({ ...base, explicitLine: 32005 }), { lineCd: 32005, part: null, fixed: false });
  // 最新が区間の便でなければ候補から選ぶ
  assert.deepEqual(decideRoute({ ...base, latest: trip("2026-12-17") }), { lineCd: null, part: null, fixed: false });
  // --force の作り直しは路線と区間を据え置く
  const force = { ...base, force: true, existing: latest, date: "2026-12-17" };
  assert.deepEqual(decideRoute(force), { lineCd: 11204, part: 1, fixed: true });
  assert.deepEqual(decideRoute({ ...force, existing: trip("2026-12-17") }), { lineCd: 11204, part: null, fixed: true });
  assert.deepEqual(decideRoute({ ...force, explicitLine: 32005 }), { lineCd: 32005, part: null, fixed: false });
});

test("路線名の表示", () => {
  assert.equal(lineLabel("JR五能線", { index: 1, total: 2 }), "JR五能線 (1/2)");
  assert.equal(lineLabel("JR五能線", undefined), "JR五能線");
});

test("累計 km は同じ路線の区間を足し、路線数は line_cd で数える", () => {
  const e = (cd, km, part) => ({ line: { line_cd: cd, km }, ...(part ? { part: { index: part, total: 2 } } : {}) });
  assert.deepEqual(coverage([e(1, 70.5, 2), e(1, 76.6, 1), e(2, 10)]), { lines: 2, km: 157.1 });
  assert.deepEqual(coverage([e(1, 70, 1), e(1, 71, 1)]), { lines: 1, km: 70 }); // 同じ区間は1回
  assert.deepEqual(coverage([e(2, 10), e(2, 11)]), { lines: 1, km: 10 }); // 分けない路線は今までどおり
  assert.deepEqual(coverage([e(1, 70, 1), e(1, 147)]), { lines: 1, km: 147 }); // 全線の便があればそれだけ
});

test("プロンプト: 区間の便にだけ、路線の端ではないことを書く", () => {
  const ctx = (part) => ({
    line: { name: "JR五能線", company: "JR東日本", km: 70 }, persona: {}, date: "2026-12-18", weather: "雪", part,
    stations: [{ name: "甲" }, { name: "乙" }], spots: { stationSpots: [{ name: "甲" }, { name: "乙" }] },
  });
  const first = buildPrompt(ctx({ index: 1, total: 2 })).user;
  assert.match(first, /乙 はこの便の区切りで、路線の終点ではない/);
  assert.doesNotMatch(first, /甲 は前の便が終わった駅/);
  const last = buildPrompt(ctx({ index: 2, total: 2 })).user;
  assert.match(last, /甲 は前の便が終わった駅/);
  assert.doesNotMatch(last, /路線の終点ではない/);
  assert.doesNotMatch(buildPrompt(ctx(undefined)).user, /本の便に分けた/);
});
