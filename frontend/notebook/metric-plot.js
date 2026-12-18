// 気分と単位の異なる値は縦軸を分離し、同じ日付の列で読み比べる。
function metricPlot(points, metric) {
  const measured = points.filter(p=>p.value!=null);
  const hidden = {base:"",column:()=>""};
  if (!measured.length || points.length < 2) return hidden;
  if (metric === "weather") {
    return {base:"",column:p => {
      const key = /雪|雨/.test(p.value) ? "rain" : /曇|雲|くも/.test(p.value) ? "cloud" : /晴/.test(p.value) ? "sun" : "";
      return `<span class="sky">${key ? icon(key,18) : ""}</span>`;
    }};
  }
  const values = measured.map(p=>p.value);
  const bottom = metric === "pressure" ? Math.floor(Math.min(...values))-1 : metric === "delta"
    ? -Math.max(1,Math.ceil(Math.max(...values.map(v=>Math.abs(v))))) : 0;
  const top = metric === "sleep" ? Math.max(480,Math.ceil(Math.max(...values)/60)*60)
    : metric === "delta" ? -bottom : Math.ceil(Math.max(...values))+1;
  const y = v => 6 + 40*(top-v)/(top-bottom);
  const axis = metric === "delta" ? 0 : bottom;
  const x = i => (i+.5)/points.length*100;
  const line = metric === "pressure" ? points.map((p,i) => {
    const before = points[i-1];
    if (!before || before.value == null || p.value == null || shift(before.day,1) !== p.day) return "";
    return `<line x1="${x(i-1)}%" x2="${x(i)}%" y1="${y(before.value)}" y2="${y(p.value)}"/>`;
  }).join("") : "";
  const base = `<svg class="smallPlot" aria-hidden="true">
    <line x1="0" x2="100%" y1="${y(axis)}" y2="${y(axis)}" class="baseline"/>${line}</svg>`;
  function column(p) {
    let value = "";
    if (p.value != null) {
      const height = Math.max(2,Math.abs(y(axis)-y(p.value)));
      value = metric === "pressure"
        ? `<i class="observation" style="top:${y(p.value)}px"></i>`
        : `<i class="amount" style="top:${Math.min(y(axis),y(p.value))}px;height:${height}px"></i>`;
    }
    return `<span class="smallArea">${value}</span>`;
  }
  return {base,column};
}
