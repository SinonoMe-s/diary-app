// 振り返りとメンターは同じ集計とグラフを使用する。
let chartPage = 0;
let groupFilter = "";
function periodHeader(title) {
  return `<div class="viewTitle"><h1>${title}</h1>
    <div class="segment periods" role="group" aria-label="期間を選択">
      ${[7,30,90].map(num => `<button data-cmd="period" data-days="${num}" aria-pressed="${state.days === num}">${num}日間</button>`).join("")}
    </div></div>
    <div class="range">${iconButton("earlier","left","前の期間")}
      <button class="periodText" data-cmd="end-day">${esc(periodText())}${icon("calendar",16)}</button>
      ${iconButton("later","right","次の期間",state.end >= today() ? "disabled" : "")}
      ${state.end !== today() ? '<button class="today" data-cmd="latest">直近</button>' : ""}</div>`;
}
function metricButtons(active=state.metric, command="metric") {
  return `<div class="segment metrics" role="group" aria-label="気分との比較項目">
    ${Object.entries(metrics).map(([key,meta]) => `<button data-cmd="${command}" data-metric="${key}" aria-pressed="${active === key}">${icon(meta.icon,16)}${meta.label}</button>`).join("")}
    </div>`;
}
function totals(stats) {
  const value = (name, text) => `<div><dt>${name}</dt><dd>${text}</dd></div>`;
  const minutes = stats.sleep == null ? null : Math.round(stats.sleep);
  return `<dl class="totals">
    ${value("記録した日",`${stats.points.length}<small> 日</small>`)}
    ${value("気分の中央値",`${stats.mood ?? "—"}<small> / 10</small>`)}
    ${value("睡眠の中央値",minutes == null ? "—" : `${Math.floor(minutes/60)}<small> 時間 </small>${pad(minutes%60)}<small> 分</small>`)}
    </dl>`;
}
function noPairs(stats) {
  if (!stats.moodCount) return "気分を1〜10で選ぶと、ここに変化が現れます。旧尺度とAI推定は集計に含めません。";
  if (!stats.paired.length) {
    if (stats.metric === "delta") return "気圧を比べられる連続した記録がありません。";
    return "同じ日に気分と" + metrics[stats.metric].title + "を記録すると、比較できます。";
  }
  if (stats.paired.length < 3) return "まだ記録が少ないため、日ごとの値を表示しています。";
  if (stats.grouped.length < 2) return "記録は同じ区分に集まっています。別の条件の日が増えると比較できます。";
  return "";
}
function chart(stats, example = false) {
  if (!stats.points.length) return "";
  const metric = stats.metric, meta = metrics[metric];
  const total = stats.points.length;
  const perPage = example ? 7 : Math.min(7, Math.max(4, Math.floor((main.clientWidth-18)/41)));
  const maxPage = Math.ceil(total/perPage)-1;
  if (!example) chartPage = Math.min(maxPage,Math.max(chartPage,0));
  const end = total - perPage*(example ? 0 : chartPage);
  const begin = Math.max(0,end-perPage);
  const points = stats.points.slice(begin,end);
  const secondary = metricPlot(points,metric);
  const n = points.length;
  const toY = mood => 12 + (10 - mood)*12;
  const toX = i => 100*(i+.5)/n;
  const label = p => `${fullDay(p.day)}、気分 ${p.mood ?? "空欄"}、${meta.title} ${valueText(p.value,metric)}、日記を開く`;
  const grid = [1, 4, 7, 10].map(k => `<div class="gridLine" style="top:${toY(k)}px"><small>${k}</small></div>`).join("");
  const lines = points.map((p,i) => {
    const last = points[i-1];
    if (!last || p.mood == null || last.mood == null || shift(last.day,1) !== p.day) return "";
    return `<line x1="${toX(i-1)}%" x2="${toX(i)}%" y1="${toY(last.mood)}" y2="${toY(p.mood)}" stroke="currentColor" stroke-width="2"/>`;
  }).join("");
  const columns = points.map(p => {
    const point = p.mood == null ? "" : `<span class="mark" style="top:${toY(p.mood)}px">${p.mood}</span>`;
    const value = valueText(p.value,metric,true);
    return datedButton(p.day, `<span class="pointArea">${point}</span>${secondary.column(p)}
      <span class="chartMetric" title="${esc(value)}">${esc(value)}</span>
      <span class="chartDate">${shortDay(p.day)}</span>`, "chartDay",
      `aria-label="${esc(label(p))}" title="${esc(label(p))}"`,example ? "sample-day" : "open-day");
  }).join("");
  const detail = noPairs(stats);
  return `<figure class="trend">
    <figcaption><span class="chartLegend"><strong>本人の気分</strong><span>${meta.title}${metric === "sleep" ? "（時・分）" : meta.unit ? "（" + meta.unit + "）" : ""}</span></span>
    ${maxPage ? `<span class="chartMove">${iconButton("older-chart","left","古い記録を表示",chartPage>=maxPage?"disabled":"")}${begin+1}–${end} / ${total}${iconButton("newer-chart","right","新しい記録を表示",chartPage<=0?"disabled":"")}</span>`: ""}</figcaption>
    <div class="plot" style="--count:${n}">
      ${grid}<svg class="links" aria-hidden="true">${lines}</svg>${secondary.base}${columns}
    </div>
    <p class="hint">日付や点を押すと、元の日記を開けます。線は連続した日のみです。</p>
    ${detail ? `<p class="inlineTip">${esc(detail)}</p>` : ""}
    ${stats.metric === "delta" ? `<p class="hint">${meta.help}</p>` : ""}
  </figure>`;
}
function comparison(stats, interactive) {
  if (!stats.paired.length) return "";
  const meta = metrics[stats.metric];
  const list = stats.grouped.map((g,i) => {
    const tag = interactive ? "button" : "div";
    return `<${tag} class="compareRow" ${interactive ? `data-cmd="group" data-group="${i}" aria-pressed="${g.label === groupFilter}"` : ""}>
      <span>${esc(g.label)}</span><span class="bar"><i style="width:${10*g.mid}%"></i></span>
      <b>${g.mid}</b><small>${g.items.length}日</small>${interactive?icon("right",14):""}</${tag}>`;
  }).join("");
  return `<div class="comparisons">
    <div class="subhead"><h3>${meta.title}別の気分の中央値</h3><small>${stats.paired.length}日分</small></div>
    ${list}<p class="hint">${stats.metric === "pressure" ? "単位は hPa。":""}${interactive?"行を押すと該当する日を絞り込めます。":""}記録の重なりだけで原因は判断できません。</p>
  </div>`;
}
function dayDetails(p, metric) {
  const row = p.row;
  const parts = [];
  if (p.mood != null) parts.push("気分 " + p.mood);
  else if (row.mood_score != null) parts.push("旧尺度 " + row.mood_score + "（" + (row.mood_label || "不明") + "）");
  if (metric === "delta" && p.value != null) parts.push("前日差 " + signed(p.value) + " hPa");
  if (row.sleep_minutes != null) parts.push("睡眠 " + sleepText(row.sleep_minutes));
  if (row.weather) parts.push(row.weather);
  if (row.pressure_hpa != null) parts.push(row.pressure_hpa + " hPa");
  return parts.join(" ・ ");
}
function reviewList(stats) {
  let entries = stats.points;
  const group = stats.grouped.find(g => g.label === groupFilter);
  if (group) entries = group.items;
  const items = [...entries].sort((a,b)=>b.day.localeCompare(a.day)).map(p =>
    listRow(p.day,p.row,dayDetails(p,stats.metric),state.drafts.has(p.day))).join("");
  return `<div class="reviewList"><div class="subhead"><h2>${group ? esc(group.label) + "の記録" : "この期間の記録"}</h2>
    ${group ? '<button data-cmd="clear-group" class="textButton">絞り込みを解除</button>' :
    '<button class="quiet" data-cmd="search">'+icon("search",16)+'すべてを検索</button>'}</div>${items}</div>`;
}
function renderReview() {
  const rows = periodRows();
  const stats = calculate(rows,state.metric);
  const meta = metrics[state.metric];
  const onlyOld = rows.filter(r=>r.mood_score!=null && !validMood(r)).length;
  const drafts = [...state.drafts.keys()].filter(d=>d<=state.end && d>=shift(state.end,1-state.days));
  const recent = sortedEntries()[0];
  main.innerHTML = `<div class="review">
    ${periodHeader("振り返る")}
    ${drafts.length ? `<p class="draftNotice">保存済みの記録を集計しています。 <button class="textButton" data-cmd="drafts">下書き ${drafts.length}件</button></p>` : ""}
    ${rows.length ? `${totals(stats)}
      <div class="subhead"><h2>気分と${meta.title}</h2><small>両方の記録　${stats.paired.length}日</small></div>
      ${metricButtons()}
      ${chart(stats)}
      ${onlyOld ? `<p class="hint">旧尺度・AI推定のみの${onlyOld}日分は気分の集計から除いています。</p>` : ""}
      ${comparison(stats,true)}
      <div class="talkLink">${rows.length < 3 ? '<button class="textButton" data-cmd="example">7日分の見本</button>' : ""}
        <button class="secondary" data-cmd="to-mentor">${icon("mentor",18)}この期間の記録をメンターで選ぶ${icon("right",15)}</button></div>
      ${reviewList(stats)}` :
      `<div class="emptyReview">${icon("book",38)}
        <h2>この期間の記録はまだありません</h2>
        <p>気分と睡眠を同じ日に記録すると、ここで一緒に振り返れます。本文は後からでも書けます。</p>
        <div class="buttonRow">${recent ? `<button class="secondary" data-cmd="last-record">最新の記録を見る</button>`:""}
          <button class="primary" data-cmd="today">${icon("pencil",17)}今日の記録へ</button></div>
        <button class="textButton" data-cmd="example">7日分の見本で試す</button>
      </div>`}
  </div>`;
}
function refreshReport() {
  if (state.tab === "review") renderReview();
  if (state.tab === "mentor") renderMentor();
}
function changePeriod(days, end) {
  if (end > today() || end < shift(earliestDay,days) || !validDay(end)) return;
  if (days !== state.days || end !== state.end) {
    state.days = days;
    state.end = end;
    state.chosen = new Set();
    clearAnswer();
    groupFilter = "";
    chartPage = 0;
  }
  refreshReport();
  main.scrollTop = 0;
}
function endDay() {
  openModal("振り返りの最終日", `<form id="dateForm" class="stack"><label>この日までの${state.days}日間
    <input type="date" name="end" min="${shift(earliestDay,state.days)}" max="${today()}" value="${state.end}" required></label>
    <div class="buttonRow"><button type="button" class="secondary" data-cmd="latest">今日まで</button>
    <button class="primary">期間を変更</button></div></form>`,"smallDialog");
  $("#dateForm").onsubmit = event => {
    event.preventDefault();
    closeModal();
    changePeriod(state.days,event.target.elements.end.value);
  };
}
actions({
  period:el => changePeriod(+el.dataset.days,state.end),
  earlier:() => changePeriod(state.days,shift(state.end,-state.days)),
  later:() => {const next=shift(state.end,state.days);changePeriod(state.days,next>today()?today():next);},
  latest:() => {closeModal();changePeriod(state.days,today());},
  "last-record":() => changePeriod(state.days,sortedEntries()[0].entry_date),
  "end-day":endDay,
  metric:el => {
    if (el.dataset.metric === state.metric) return;
    state.metric = el.dataset.metric;
    clearAnswer();
    chartPage = 0;
    groupFilter = "";
    refreshReport();
  },
  "older-chart":() => {chartPage++;refreshReport();},
  "newer-chart":() => {chartPage--;refreshReport();},
  group:el => {
    const group = calculate(periodRows(),state.metric).grouped[+el.dataset.group];
    groupFilter = group.label === groupFilter ? "" : group.label;
    renderReview();
    $(".reviewList").scrollIntoView({block:"start"});
  },
  "clear-group":() => {groupFilter = "";renderReview();},
  "to-mentor":() => {
    chartPage = 0;
    goTab("mentor");
  },
});
