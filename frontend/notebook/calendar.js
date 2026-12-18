// ホームを開き直したときだけ、時間帯に合わせて前回以外の一言を選ぶ。
const generalPrompts = [
  "今日の調子はどう？", "今日、印象に残ったことはあった？", "ひとことで言うと、どんな一日？",
  "おかえり。今日もこのページで会えたね。", "ひと息つける場所があると、ちょっといいね。",
  "何も書かずに、ページを眺めるだけの日もある。", "今の気分にタイトルを付けるなら？",
  "ひとことだけの日も、ちゃんと一日分。", "誰かとの会話で、心に残った言葉はある？",
  "急がなくていいよ。ここは自分のペースで。", "覚えておきたいことが一つあるなら、何だろう？",
  "また来たね。少しのんびりしていって。"
];
const timelyPrompts = [
  ["おはよう。起きたとき、どんな感じだった？", "今日はどんなふうに過ごしたい？",
   "おはよう。まだ一日は始まったばかり。", "今朝、最初に頭に浮かんだことは何だった？"],
  ["ひと息つけた？　ここまでのことを少し残していく？", "今日の前半、思ったよりうまくいったことはあった？",
   "おつかれさま。ここでちょっと休憩。", "さっきの出来事、忘れないうちに書いておく？"],
  ["おつかれさま。今日を一場面だけ残すなら、どこ？", "朝の自分と比べて、今はどんな感じ？",
   "おかえり。今日も一日、おつかれさま。", "夜のノートは、いつもより少し静か。"]
];
function greet() {
  const h = +clock().slice(0,2);
  let last = state.greeting;
  try { last ||= localStorage.getItem(keyFor("greeting")); } catch {}
  const lines = [...generalPrompts, ...timelyPrompts[h >= 5 && h < 11 ? 0 : h >= 11 && h < 18 ? 1 : 2]];
  const isQuestion = Math.random() >= 0.4;
  const pool = lines.filter(x => x !== last && x.endsWith("？") === isQuestion);
  state.greeting = pool[Math.floor(Math.random()*pool.length)];
  try { localStorage.setItem(keyFor("greeting"), state.greeting); } catch {}
  $("#prompt").textContent = state.greeting;
  if ($("#mobilePrompt")) $("#mobilePrompt").textContent = state.greeting;
}
function calendarHTML() {
  const first = state.month, now = today();
  const offset = (asDate(first).getUTCDay() + 6) % 7;
  const start = shift(first, -offset);
  const next = moveMonth(first,1);
  const total = offset + +shift(next,-1).slice(8);
  const days = Math.max(35, Math.ceil(total/7)*7);
  let html = `<div class="calendarHead">
    <button class="monthName" data-cmd="pick-month" aria-label="${first.slice(0,4)}年${+first.slice(5,7)}月、年月を選ぶ">
      <span>${first.slice(0,4)}年</span> <b>${+first.slice(5,7)}</b>月${icon("down", 15)}
    </button>
    <div class="monthMoves">
      ${iconButton("prev-month","left","前の月",first <= earliestDay ? "disabled" : "")}
      <button class="today" data-cmd="today">今日</button>
      ${iconButton("next-month","right","次の月",next > now ? "disabled" : "")}
    </div>
  </div>
  <div class="calendar" role="group" aria-label="${first.slice(0,4)}年${+first.slice(5,7)}月">
    ${[..."月火水木金土日"].map(w => `<span class="week">${w}</span>`).join("")}`;
  for (let i=0; i<days; i++) {
    const day = shift(start,i);
    const selected = state.day === day, other = day < first || day >= next;
    const saved = state.records.has(day), draft = state.drafts.has(day);
    const label = [fullDay(day), day === now ? "今日" : "", saved ? "記録あり" : "", draft ? "下書きあり" : ""].filter(Boolean).join("、");
    html += datedButton(day, `<span>${+day.slice(8)}</span>`,
      `dateCell${other ? " outside" : ""}${saved ? " recorded" : ""}${draft ? " drafted" : ""}${selected ? " picked" : ""}`,
      `aria-label="${esc(label)}" title="${esc(label)}" aria-pressed="${selected}" ${day === now ? 'aria-current="date"' : ""} ${day>now || day<earliestDay ? "disabled" : ""}`);
  }
  const draftCount = state.drafts.size;
  return html + `</div><div class="legend">
    <span class="savedDot">記録あり</span>
    <button class="draftDot" data-cmd="drafts" ${draftCount ? "" : "disabled"}>下書き${draftCount ? " " + draftCount + "件" : ""}</button>
  </div>`;
}
function renderCalendar() {
  const html = calendarHTML();
  $("#month").innerHTML = html;
  if (modal.open && $("#modalCalendar")) $("#modalCalendar").innerHTML = html;
}
function calendarModal() {
  openModal("日付を選ぶ", `<div id="modalCalendar">${calendarHTML()}</div>
    <button class="rowLink" data-cmd="search">${icon("search")}日記を検索する${icon("right",16)}</button>`, "calendarModal");
}
function jumpMonth() {
  const now = today();
  openModal("年月を選ぶ", `<form id="monthForm" class="stack">
    <label>年月<input type="month" name="date" value="${state.month.slice(0,7)}" max="${now.slice(0,7)}" min="0001-01" required></label>
    <button class="primary">この月を開く</button></form>`, "smallDialog", "input");
  $("#monthForm").onsubmit = event => {
    event.preventDefault();
    const target = event.target.elements.date.value + "-01";
    if (validDay(target) && target <= now && target >= earliestDay) {
      state.month = target;
      renderCalendar();
      calendarModal();
    }
  };
}
function listRow(day, page, sub = "", draft = false) {
  const text = trimText(contentOf(page),100);
  return datedButton(day, `<span class="rowDate">${dayText(day)}<small>（${weekday(day)}）</small></span>
    <span class="rowText">${esc(text)}${sub ? `<small>${esc(sub)}</small>` : ""}</span>
    ${draft ? '<small class="draftTag">下書き</small>' : ""}${icon("right",16)}`, "listRow",
    `title="${fullDay(day)}を開く"`);
}
function searchModal(draftsOnly = false) {
  openModal(draftsOnly ? "下書き" : "日記を検索", `<label class="searchField">${icon("search")}<input id="query" type="search" aria-label="日記の検索語" placeholder="言葉や日付で検索" autocomplete="off" value="${esc(state.search)}"></label>
    <div class="searchLabels"><span id="hitCount" role="status"></span><button class="textButton" data-cmd="${draftsOnly ? "search" : "drafts"}">${draftsOnly ? "すべての記録" : "下書きのみ"}</button></div>
    <div id="results"></div>`, "searchModal", "#query");
  const query = $("#query");
  function refresh() {
    const norm = str => str.toLocaleLowerCase().normalize("NFKC");
    const term = norm(query.value.trim());
    state.search = query.value;
    const dates = [...new Set([...(draftsOnly ? [] : state.records.keys()), ...state.drafts.keys()])].sort().reverse();
    const matches = dates.filter(day => norm([day, fullDay(day), shortDay(day), contentOf(editable(day)), editable(day).weather || "",
      state.records.get(day)?.diary_text || "", state.records.get(day)?.ai_summary || ""].join(" ")).includes(term));
    $("#hitCount").textContent = (term ? "検索結果" : "最近の記録") + "　" + matches.length + "件";
    $("#results").innerHTML = matches.map(day => listRow(day,editable(day),day.slice(0,4) + "年",state.drafts.has(day))).join("") ||
      `<p class="blank">${term ? "一致する記録はありません。" : draftsOnly ? "下書きはありません。" : "日記や睡眠を記録すると、ここから探せます。"}</p>`;
  }
  query.oninput = refresh;
  refresh();
}
actions({
  greeting: greet, calendar: calendarModal, "pick-month": jumpMonth,
  search: () => { state.search = ""; searchModal(); },
  drafts: () => { state.search = ""; searchModal(true); },
  "prev-month": () => { state.month = moveMonth(state.month,-1); renderCalendar(); },
  "next-month": () => { state.month = moveMonth(state.month,1); renderCalendar(); },
  today: () => showDay(today()),
  "prev-day": () => showDay(shift(state.day,-1)),
  "next-day": () => showDay(shift(state.day,1)),
});
