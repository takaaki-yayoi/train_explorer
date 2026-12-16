// lib/weather.js のテスト。通信は差し替える。
import { test } from "node:test";
import assert from "node:assert/strict";
import { weatherLabel, fetchWeather } from "../lib/weather.js";

const stations = [{ lat: 1, lon: 11 }, { lat: 2, lon: 12 }, { lat: 3, lon: 13 }];
const DATE = "2026-12-17";
const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

test("天気コードを日本語にする", () => {
  const cases = { 0: "晴れ", 2: "晴れ", 3: "くもり", 45: "霧", 51: "霧雨", 63: "雨", 75: "雪", 81: "にわか雨", 86: "にわか雪", 95: "雷雨", 99: "雷雨" };
  for (const [code, label] of Object.entries(cases)) assert.equal(weatherLabel(Number(code)), label);
});

test("公式ドキュメントにあるコードはすべて変換できる", () => {
  const all = [0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 97, 99];
  for (const c of all) assert.ok(weatherLabel(c), `コード ${c}`);
});

test("知らないコードと欠損は null", () => {
  assert.equal(weatherLabel(42), null);
  assert.equal(weatherLabel(null), null);
});

test("中間の駅の位置と日付で問い合わせる", async () => {
  let asked;
  const fake = async (url) => {
    asked = new URL(url).searchParams;
    return reply({ daily: { time: [DATE], weather_code: [71] } })();
  };
  assert.equal(await fetchWeather(stations, DATE, { fetch: fake }), "雪");
  assert.equal(asked.get("latitude"), "2");
  assert.equal(asked.get("longitude"), "12");
  assert.equal(asked.get("daily"), "weather_code");
  assert.equal(asked.get("timezone"), "Asia/Tokyo");
  assert.equal(asked.get("start_date"), DATE);
  assert.equal(asked.get("end_date"), DATE);
});

test("取れないときは null: 通信の失敗、範囲外の日付 (400)、壊れた応答、値なし", async () => {
  const bad = [
    async () => { throw new Error("network"); },
    reply({ error: true, reason: "out of allowed range" }, false),
    reply({}),
    reply({ daily: { time: [DATE], weather_code: [null] } }),
    reply({ daily: { time: ["2026-12-18"], weather_code: [0] } }),
  ];
  for (const fake of bad) assert.equal(await fetchWeather(stations, DATE, { fetch: fake }), null);
});
