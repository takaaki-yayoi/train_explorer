// 長い路線を区間に分け、連日の連載にするための計算。
// 区間は trip.part = { index, total } (index は 1 起点)。分けない便には part を付けない。

import { cumulative, projectStation, latLngAt } from "./geo.js";

/** 1区間の駅数の上限。これを超える路線を分ける */
export const MAX_PART_STATIONS = 30;

/**
 * 駅の並びを、上限以下でできるだけ等分した区間に分ける。
 * 境の駅は両方の区間に入れる (前の区間の終わり = 次の区間の始まり)。
 * @param {number} count  駅数
 * @returns {{from:number, to:number}[]}  駅の番号 (0 起点、両端を含む)。上限以下なら1区間
 */
export function splitStations(count, max = MAX_PART_STATIONS) {
  const gaps = count - 1; // 駅間の数。境の駅を共有するので、駅ではなく駅間を等分する
  const total = Math.max(1, Math.ceil(gaps / (max - 1)));
  const edge = (i) => Math.round((i * gaps) / total);
  return Array.from({ length: total }, (_, i) => ({ from: edge(i), to: edge(i + 1) }));
}

/**
 * 全線の駅と線形から、1区間ぶんを切り出す。
 * @param {{name:string,lat:number,lon:number}[]} stations  全線の駅
 * @param {[number,number][]} track  全線の線形
 * @param {number} index  何番目の区間か (1 起点)
 * @returns {{stations:object[], track:[number,number][], km:number, part:{index:number,total:number}}}
 */
export function slicePart(stations, track, index) {
  const parts = splitStations(stations.length);
  const range = parts[index - 1];
  if (parts.length < 2 || !range) {
    throw new Error(`区間 ${index} はありません (${stations.length}駅 / 全${parts.length}区間)`);
  }
  const { cum, total } = cumulative(track);
  // 線形の両端は駅座標まで延長してあるので、路線の端の駅は射影せず線形の端をそのまま使う
  const a = range.from === 0 ? 0 : projectStation(stations[range.from], track, cum).arc;
  const b = range.to === stations.length - 1 ? total : projectStation(stations[range.to], track, cum).arc;
  if (!(b > a)) {
    throw new Error(`線形が駅順に並んでいないため区間を切り出せません: ${stations[range.from].name}→${stations[range.to].name}`);
  }
  const round = ([la, lo]) => [Math.round(la * 1e6) / 1e6, Math.round(lo * 1e6) / 1e6];
  const EPS = 1e-6; // 端の点と重なる頂点を二重に入れない (1mm)
  const inner = track.filter((_, i) => cum[i] > a + EPS && cum[i] < b - EPS);
  return {
    stations: stations.slice(range.from, range.to + 1),
    track: [latLngAt(a, track, cum, total), ...inner, latLngAt(b, track, cum, total)].map(round),
    km: Math.round((b - a) * 10) / 10,
    part: { index, total: parts.length },
  };
}

/**
 * 最新の便が途中の区間なら、次に旅する路線と区間を返す。続きが無ければ null。
 * @param {object|null} latest  最新の便
 * @param {string} date  これから作る便の日付。最新の便より後でなければ続きにしない (過去の日付の穴埋め)
 * @returns {{lineCd:number, index:number, total:number}|null}
 */
export function nextPart(latest, date) {
  const p = latest && latest.part;
  if (!p || p.index >= p.total || !(latest.date < date)) return null;
  return { lineCd: Number(latest.line.line_cd), index: p.index + 1, total: p.total };
}

/**
 * これから作る便の路線と区間を決める。
 * @param {object} p
 * @param {number|null} p.explicitLine  --line の指定
 * @param {boolean} p.force             --force の指定
 * @param {object|null} p.existing      その日付の既存の便
 * @param {object|null} p.latest        最新の便
 * @param {string} p.date
 * @returns {{lineCd:number|null, part:number|null, fixed:boolean}}
 *   lineCd が null なら候補から選ぶ。fixed なら区間も決まっている
 *   (part が null = 分けずに全線)。fixed でなければ、長い路線は 1 区間目から始める
 */
export function decideRoute({ explicitLine, force, existing, latest, date }) {
  // 作り直しでは路線も区間も変えない。選定からやり直すと、元の路線が「訪問済み」として外れ、
  // 同じ日付の便が別の路線に化ける (2026-09-21 は JR八戸線 → 釜石線になった)。
  // 路線ごと変えたいときは --line で明示する。
  const current = existing && existing.line && Number(existing.line.line_cd);
  if (force && current && (!explicitLine || explicitLine === current)) {
    return { lineCd: current, part: existing.part ? existing.part.index : null, fixed: true };
  }
  const next = nextPart(latest, date);
  if (next && (!explicitLine || explicitLine === next.lineCd)) {
    return { lineCd: next.lineCd, part: next.index, fixed: true };
  }
  return { lineCd: explicitLine || null, part: null, fixed: false };
}

/** 表示用の路線名。区間の便には (1/2) を付ける */
export function lineLabel(name, part) {
  return part ? `${name} (${part.index}/${part.total})` : name;
}
