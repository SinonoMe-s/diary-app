// 集計は保存済みの自己申告だけを使う。旧尺度とAI推定には触れない。
const metrics = {
  sleep:{label:"睡眠", title:"睡眠時間", icon:"moon", unit:"時間", help:"睡眠は起きた日の記録です。空欄は除き、0時間は含めます。"},
  pressure:{label:"気圧", title:"気圧", icon:"pressure", unit:"hPa", help:"当日の海面気圧を比較します。時刻が違う観測値も含みます。"},
  delta:{label:"前日差", title:"気圧の前日差", icon:"chart", unit:"hPa", help:"連続した2日が対象内にあり、地点・取得元・観測時台（日本時間）が同じ場合に、当日から前日を引きます。"},
  weather:{label:"天気", title:"天気", icon:"partly", unit:"", help:"天気は記録の表記ごとに分けます。"},
};
const validMood = r => Number.isInteger(r?.self_mood) && r.self_mood >= 1 && r.self_mood <= 10;
const oneDecimal = n => Math.sign(n)*Math.round(Math.abs(n)*10+1e-9)/10;
const signed = n => (n>0 ? "+" : "") + oneDecimal(n);
const labelTime = n => `${Math.floor(n/60)}:${pad(n%60)}`;
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b)=>a-b);
  const i = Math.floor(sorted.length/2);
  return (sorted[i] + sorted[sorted.length-1-i]) / 2;
}
function difference(row, previous) {
  if (!previous || shift(row.entry_date,-1) !== previous.entry_date) return null;
  if (![row,previous].every(r => Number.isFinite(r.pressure_hpa) && r.pressure_source &&
      r.pressure_site?.trim() && /^([01]\d|2[0-3]):[0-5]\d$/.test(r.pressure_time))) return null;
  if (row.pressure_site.trim() !== previous.pressure_site.trim() ||
      row.pressure_source !== previous.pressure_source ||
      row.pressure_time.slice(0,2) !== previous.pressure_time.slice(0,2)) return null;
  return oneDecimal(row.pressure_hpa - previous.pressure_hpa);
}
function metricValue(row, metric, map) {
  switch (metric) {
    case "sleep": return row.sleep_minutes;
    case "pressure": return row.pressure_hpa;
    case "weather": return row.weather || null;
    case "delta": return difference(row,map.get(shift(row.entry_date,-1)));
  }
}
function valueText(value, metric, compact = false) {
  if (value == null) return "—";
  if (metric === "weather") return value;
  if (metric === "sleep") return compact ? labelTime(value) : sleepText(value);
  return (metric === "delta" ? signed(value) : oneDecimal(value)) + (compact ? "" : " hPa");
}
function groupOf(value, metric) {
  if (metric === "sleep") return value < 360 ? "6時間未満" : value < 480 ? "6〜8時間未満" : "8時間以上";
  if (metric === "pressure") return value < 1000 ? "1000未満" : value < 1013 ? "1000〜1013未満" : "1013以上";
  if (metric === "delta") return value < 0 ? "下がった日" : value > 0 ? "上がった日" : "同じ日";
  return value;
}
function calculate(rows, metric) {
  const map = new Map(rows.map(r => [r.entry_date,r]));
  const points = [...rows].sort((a,b) => a.entry_date.localeCompare(b.entry_date)).map(row => ({
    row, day:row.entry_date, mood:validMood(row) ? row.self_mood : null, value:metricValue(row,metric,map),
  }));
  const moods = points.map(p => p.mood).filter(m => m!=null);
  const paired = points.filter(p => p.mood!=null && p.value!=null);
  const groups = new Map();
  const ordered = [...paired].sort((a,b)=>metric==="weather" ? 0 : a.value-b.value);
  for (const point of ordered) {
    const label = groupOf(point.value,metric);
    if (!groups.has(label)) groups.set(label,[]);
    groups.get(label).push(point);
  }
  const grouped = [...groups].map(([label,items]) => ({
    label, items, mid:median(items.map(p=>p.mood)),
  }));
  return {points,paired,grouped,mood:median(moods),moodCount:moods.length,
          sleep:median(rows.map(r=>r.sleep_minutes).filter(n=>n!=null)), metric};
}
function periodRows() {
  const first = shift(state.end,1-state.days);
  return sortedEntries().filter(r => r.entry_date >= first && r.entry_date <= state.end);
}
function periodText() {
  const start = shift(state.end,1-state.days);
  const ends = start.slice(0,4) === state.end.slice(0,4) ? "" : state.end.slice(0,4)+"年";
  return start.slice(0,4)+"年"+dayText(start)+" 〜 "+ends+dayText(state.end);
}
