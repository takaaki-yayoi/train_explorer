// 旅の当日の天気を Open-Meteo の予報から取る (API キー不要)。
// https://open-meteo.com/en/docs の日別の天気コード (daily=weather_code, WMO コード) を使う。
// 日別のコードは「その日でいちばん悪い天気」なので、一時的な雨の日も「雨」になる。
//
// 利用条件 (2026-12-16 に確認): 無料枠は非商用のみ。広告や課金 (サブスクリプション) を
// 入れると商用扱いになるので、そのときは有料プランへの切り替えなど条件の見直しが要る。
// データは CC BY 4.0。天気を表示する所の近くに Open-Meteo へのリンクを出すこと。

const ENDPOINT = "https://api.open-meteo.com/v1/forecast";
const TIMEOUT_MS = 10000;

/** trip.meta.weather_via に入れる印。ビューアはこれを見てクレジットを出す */
export const WEATHER_VIA = "open-meteo";

// WMO 天気コード → 日本語
const LABELS = new Map([
  [0, "晴れ"], [1, "晴れ"], [2, "晴れ"], // 快晴 / おおむね晴れ / 所々に雲
  [3, "くもり"],
  [45, "霧"], [48, "霧"],
  [51, "霧雨"], [53, "霧雨"], [55, "霧雨"],
  [56, "雨"], [57, "雨"], // 着氷性の霧雨
  [61, "雨"], [63, "雨"], [65, "雨"], [66, "雨"], [67, "雨"],
  [71, "雪"], [73, "雪"], [75, "雪"], [77, "雪"],
  [80, "にわか雨"], [81, "にわか雨"], [82, "にわか雨"],
  [85, "にわか雪"], [86, "にわか雪"],
  [95, "雷雨"], [96, "雷雨"], [97, "雷雨"], [99, "雷雨"],
]);

/** WMO 天気コードを日本語の短い語にする。知らないコードは null */
export function weatherLabel(code) {
  return LABELS.get(code) ?? null;
}

/**
 * 旅する駅の中間の駅の、その日の天気を返す。
 * 取得の失敗、予報の範囲外の日付 (API が 400 を返す) は null。「晴れ」で埋めない。
 * @param {{lat:number,lon:number}[]} stations  旅する駅
 * @param {string} date  YYYY-MM-DD (日本時間)
 * @param {{fetch?:typeof fetch}} [opts]  通信の差し替え (テスト用)
 * @returns {Promise<string|null>}
 */
export async function fetchWeather(stations, date, opts = {}) {
  const st = stations[Math.floor(stations.length / 2)];
  if (!st) return null;
  const q = new URLSearchParams({
    latitude: st.lat,
    longitude: st.lon,
    daily: "weather_code",
    timezone: "Asia/Tokyo",
    start_date: date,
    end_date: date,
  });
  try {
    const res = await (opts.fetch || fetch)(`${ENDPOINT}?${q}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!res.ok) return null;
    const { daily } = await res.json();
    const i = daily.time.indexOf(date);
    return i < 0 ? null : weatherLabel(daily.weather_code[i]);
  } catch {
    return null;
  }
}
