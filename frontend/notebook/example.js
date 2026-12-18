// 説明用の読み取り専用データ。日記の保存・共有・集計には加えない。
const exampleWeek = [
  [6,400,1011,"晴れ","朝は久しぶりにゆっくりコーヒーをいれた。"],
  [4,305,1006,"雨","昨夜は本を読んでいて遅くなった。朝の会議が少し眠い。"],
  [7,450,1009,"曇り","仕事を一段落させて、夕方に川沿いを歩いた。"],
  [8,495,1015,"晴れ","朝の散歩で知らない路地を見つけた。あの店にはまた行きたい。"],
  [5,335,1013,"曇り","資料は仕上がった。うれしいけど、今日は早く寝よう。"],
  [6,390,1005,"雨","午前は気持ちが重かった。昼すぎに友達から電話があって、ほっとした。"],
  [8,465,1010,"晴れ","よく眠れた。窓を開けて部屋の空気を入れ替えた。"],
].map(([self_mood,sleep_minutes,pressure_hpa,weather,diary_text],i)=>({
  entry_date:shift("2026-05-11",i),self_mood,sleep_minutes,pressure_hpa,weather,diary_text,
  pressure_site:"見本",pressure_time:"09:00",pressure_source:"manual",
}));
let exampleMetric = "sleep";
function openExample(metric = "sleep") {
  exampleMetric = metric;
  const stats = calculate(exampleWeek,metric);
  openModal("7日分の振り返りの見本",`<p class="muted">架空の記録です。ご自身の日記や集計には入りません。</p>
    ${metricButtons(metric,"example-metric")}
    ${chart(stats,true)}
    ${comparison(stats,false)}`,"example");
}
function exampleDay(el) {
  const p = calculate(exampleWeek,exampleMetric).points.find(p=>p.day === el.dataset.day);
  openModal("見本 ・ " + dayText(p.day),`<p class="muted">${esc(dayDetails(p,exampleMetric))}</p>
    <p class="sampleText">${esc(p.row.diary_text)}</p>
    <button class="textButton" data-cmd="example-back">${icon("left",15)}グラフに戻る</button>`,"example");
}
actions({
  example:()=>openExample(state.metric), "example-back":()=>openExample(exampleMetric),
  "example-metric":el=>openExample(el.dataset.metric), "sample-day":exampleDay,
});
