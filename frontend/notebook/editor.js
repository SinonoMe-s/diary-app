function weatherLabel(page) {
  const kind = page.weather || "";
  const symbol = /雨|雪/.test(kind) ? "rain" : /曇|くもり|雲/.test(kind) ? "cloud" : /晴|快晴/.test(kind) ? "sun" : "partly";
  const values = [kind, page.pressure_hpa == null ? null : page.pressure_hpa + " hPa"].filter(Boolean);
  const labels = values.length ? values.map(s => `<span>${esc(s)}</span>`).join("") : "<span>天気・気圧</span>";
  return `${icon(symbol,21)}<span class="conditions">${labels}</span>${icon(values.length ? "pencil" : "plus",15)}`;
}
function dayHeader() {
  const day = state.day;
  const isToday = day === today();
  return `<div class="dayHead">
    <div class="dayPicker">
      ${iconButton("prev-day","left","前日",day <= earliestDay ? "disabled" : "")}
      <h1><button data-cmd="calendar" class="dateTitle" aria-label="${fullDay(day)}、月カレンダーを開く">
        <span class="dateNumber">${+day.slice(5,7)}</span>月<span class="dateNumber">${+day.slice(8)}</span>日
        <span class="weekday">${weekday(day)}<span>曜日</span></span>${icon("calendar",19)}
      </button></h1>
      ${iconButton("next-day","right","翌日",isToday ? "disabled" : "")}
    </div>
    <div class="dayTools">
      ${!isToday ? `<button class="today" data-cmd="today">今日</button>` : ""}
      <button id="weatherButton" class="quiet" data-cmd="weather" title="天気・気圧を記録">${weatherLabel(editable(day))}</button>
    </div>
  </div>`;
}
function checkInHTML() {
  const hourOptions = Array.from({length:25}, (_,i) => [i,pad(i)]);
  const minuteOptions = Array.from({length:60}, (_,i) => [i,pad(i)]);
  return `<div class="checkIn">
    <div class="measure moodRow" role="group" aria-label="気分を1から10で選択">
      <span class="measureLabel">${icon("smile",20)}気分</span>
      <div id="moodTrack" class="moodTrack">
        ${Array.from({length:10}, (_, i) => `<button type="button" data-mood="${i+1}" aria-label="気分 ${i+1}" title="${i+1} / 10　同じ数字でもう一度押すと解除"><span>${i+1}</span></button>`).join("")}
      </div>
    </div>
    <div class="measure sleepRow" role="group" aria-label="睡眠時間、起きた日の記録">
      <span class="measureLabel">${icon("moon",20)}<span>睡眠<small class="sleepDay">起床日</small></span></span>
      <div class="sleepControls">
        ${iconButton("sleep-minus","minus","睡眠を15分減らす")}
        <div class="timePair">
          <label><select id="hours" aria-label="睡眠の時間"><option value="">—</option>${options(hourOptions,null)}</select>時間</label>
          <label><select id="minutes" aria-label="睡眠の分"><option value="">—</option>${options(minuteOptions,null)}</select>分</label>
        </div>
        ${iconButton("sleep-plus","plus","睡眠を15分増やす")}
        ${iconButton("sleep-clear","close","睡眠を空欄に戻す")}
      </div>
      <button class="quiet" data-cmd="repeat-sleep" hidden></button>
      <span class="wakeDay">起きた日で記録</span>
    </div>
  </div>`;
}
function renderHome() {
  const day = state.day;
  const page = editable(day);
  const back = state.returnTo;
  try { sessionStorage.setItem(keyFor("last"),day); } catch {}
  main.innerHTML = `<article class="editor">
    ${dayHeader()}
    <div id="mobileGreeting" class="mobileGreeting"><span>${icon("feather",16)}</span><span id="mobilePrompt">${esc(day === today() ? state.greeting : fullDay(day) + "の記録")}</span>
    ${day !== today() ? '<button class="textButton" data-cmd="today">今日に戻る</button>' : ""}</div>
    <div class="writing">
      <textarea id="diary" aria-label="${fullDay(day)}の本文" maxlength="200000" rows="6"
        spellcheck="false" autocomplete="off" placeholder="${day === today() ? "今日のことを書く…" : "この日のことを書く…"}"></textarea>
    </div>
    <div class="editorTools">
      <span id="count"></span>
      <div class="toolGroup">
        ${state.records.has(shift(day,-1)) ? `<button class="quiet" data-cmd="previous-note" title="前日の振り返り">${icon("book",16)}${day === today() ? "昨日" : "前日"}<span>のまとめ</span></button>` : ""}
        <button class="quiet" data-cmd="tasks" id="taskButton">${taskLabel()}</button>
        <button class="quiet" data-cmd="timestamp" title="カーソル位置に現在時刻を挿入">${icon("clock",16)}時刻を挿入</button>
        <button class="quiet" data-cmd="focus" id="focusButton">${icon("expand",16)}集中</button>
      </div>
    </div>
    ${checkInHTML()}
    <div class="saveBar">
      <div class="saveInfo">
        <div id="saveStatus" role="status"></div>
        <div id="saveError" role="alert"></div>
        ${back ? `<button class="textButton back" data-cmd="return">${icon("left",14)}${back.tab==="mentor"?"メンター":"振り返り"}に戻る</button>` : ""}
      </div>
      <button class="quiet more" data-cmd="page-options" aria-label="この日のメニュー" title="この日のメニュー"><span>•••</span></button>
      <button class="primary save" data-cmd="save" id="save">${icon("check")}保存する</button>
    </div>
  </article>`;
  const input = $("#diary");
  input.value = page.diary_text;
  input.oninput = () => {
    editPage(day, {diary_text:input.value});
  };
  bindMood();
  for (const selector of ["#hours","#minutes"]) {
    $(selector).onchange = event => {
      const h = +$("#hours").value;
      const m = +$("#minutes").value;
      setSleep(event.target.value === "" ? null : h * 60 + m);
    };
  }
  syncMeasures();
  updateStatus();
}
function updateStatus() {
  if (state.tab !== "home" || !$("#save")) return;
  const day = state.day;
  const input = $("#diary");
  const draft = state.drafts.get(day);
  const saved = state.records.get(day);
  const pending = state.busy.has(day);
  const conflict = draft && revision(saved) !== draft.base;
  const button = $("#save");
  const stamp = day === today() ? "今日" : (day.slice(0,4) !== today().slice(0,4) ? day.slice(0,4) + "年" : "") + dayText(day);
  $("#count").textContent = server && vault ? "暗号化手帳" : server && account?.sealed ? "通常手帳" : chars(input.value) + " 文字";
  button.disabled = pending || Boolean(state.loadError);
  button.innerHTML = pending ? "保存中…" : `${icon("check",18)}${saved && draft ? "更新する" : "保存する"}`;
  $("#saveStatus").innerHTML = draft
    ? `<span class="dirty">${esc(stamp)}<span> ・ </span><span>${server && vault ? "この画面のみ" : unsynced.has(day) ? "下書き未保存" : "下書き保存済み"}</span></span>`
    : saved ? `<span class="done">${icon("check",15)}<span>${esc(stamp)} ・ 保存済み</span><time>${esc((saved.updated_at || "").slice(11,16))}</time></span>`
    : `<span class="unsaved">${icon("bookmark",15)}${esc(stamp)}の記録</span>`;
  let msg = state.errors.get(day);
  if (volatileStorage || unsynced.size) msg ||= "この端末に下書きを保存できません。";
  $("#saveError").innerHTML = conflict
    ? '<button class="textButton" data-cmd="conflict">更新の競合を確認</button>' : esc(msg || "");
  const row = $(".dateCell.picked");
  if (row) row.title = row.getAttribute("aria-label");
}
function syncMeasures() {
  const page = editable(state.day);
  for (const button of $$("[data-mood]")) {
    button.setAttribute("aria-pressed", String(+button.dataset.mood === page.self_mood));
  }
  const n = page.sleep_minutes;
  $("#hours").value = n == null ? "" : Math.floor(n/60);
  $("#minutes").value = n == null ? "" : n % 60;
  $("#minutes").disabled = n === 1440;
  $('[data-cmd="sleep-clear"]').disabled = n == null;
  $('[data-cmd="sleep-plus"]').disabled = n === 1440;
  $('[data-cmd="sleep-minus"]').disabled = n === 0;
  const previous = previousSleep();
  const repeat = $('[data-cmd="repeat-sleep"]');
  repeat.hidden = n != null || !previous;
  if (!repeat.hidden) {
    repeat.innerHTML = '前回<span>の' + sleepText(previous.sleep_minutes) + '</span>';
    repeat.title = repeat.ariaLabel = dayText(previous.entry_date) + "と同じ" + sleepText(previous.sleep_minutes) + "を入力";
  }
  const weather = $("#weatherButton");
  weather.innerHTML = weatherLabel(page);
  const values = $$(".conditions span",weather).map(el=>el.textContent);
  weather.setAttribute("aria-label", values[0]==="天気・気圧" ? "天気・気圧を記録" : [...values, "天気・気圧を記録"].join("、"));
}
function bindMood() {
  const track = $("#moodTrack");
  let dragging = null, skipClick = false;
  function mark(n) {
    editPage(state.day,{self_mood:n});
    syncMeasures();
    announce(n == null ? "気分を空欄に戻しました" : "気分 " + n);
  }
  track.onclick = event => {
    if (skipClick && event.detail) return;
    const btn = event.target.closest("[data-mood]");
    if (!btn) return;
    const number = +btn.dataset.mood;
    mark(editable(state.day).self_mood === number ? null : number);
  };
  track.onkeydown = event => {
    const n = editable(state.day).self_mood || +event.target.dataset.mood;
    const value = {ArrowLeft:n-1, ArrowDown:n-1, ArrowRight:n+1, ArrowUp:n+1, Home:1, End:10, Delete:null, Backspace:null}[event.key];
    if (value === undefined) return;
    event.preventDefault();
    const next = value == null ? null : Math.min(10, Math.max(1,value));
    mark(next);
    if (next) $(`[data-mood="${next}"]`).focus();
  };
  track.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    skipClick = false;
    dragging = {x:event.clientX, id:event.pointerId};
  };
  track.onpointermove = event => {
    if (!dragging || dragging.id !== event.pointerId || (!skipClick && Math.abs(event.clientX - dragging.x)<6)) return;
    if (!skipClick) track.setPointerCapture(event.pointerId);
    skipClick = true;
    const box = track.getBoundingClientRect();
    const n = Math.max(1,Math.min(10,Math.floor((event.clientX - box.left) / box.width * 10)+1));
    if (n !== editable(state.day).self_mood) mark(n);
  };
  track.onpointerup = track.onpointercancel = () => { dragging = null; };
}
function setSleep(n) {
  const minutes = n == null ? null : Math.max(0,Math.min(1440,n));
  editPage(state.day,{sleep_minutes:minutes});
  syncMeasures();
  announce(minutes == null ? "睡眠を空欄に戻しました" : "睡眠 " + sleepText(minutes));
}
function previousSleep() {
  return sortedEntries().find(row => row.entry_date < state.day && row.sleep_minutes != null);
}
function stepSleep(n) {
  const last = previousSleep();
  const base = last?.sleep_minutes ?? 420;
  const prev = editable(state.day).sleep_minutes;
  setSleep((prev ?? base)+n);
  if (prev == null) toast(`${last ? "前回の" : "基準の"}${sleepText(base)}から15分${n>0?"増やし":"減らし"}ました。`);
}
function focusWriting(on) {
  state.extended = on;
  $("#book").classList.toggle("focused", on);
  $("#focusButton").innerHTML = on ? icon("shrink",16) + "戻る" : icon("expand",16) + "集中";
  $("#diary").focus({preventScroll:true});
}
function insertTime() {
  const field = $("#diary");
  const before = field.value.slice(0, field.selectionStart);
  const stamp = (before && !before.endsWith("\n") ? "\n" : "") + clock() + "　";
  if (field.value.length + stamp.length > field.maxLength) return;
  field.setRangeText(stamp,field.selectionStart,field.selectionStart,"end");
  field.dispatchEvent(new Event("input"));
  field.focus();
}
actions({
  "repeat-sleep": () => {const prev = previousSleep(); if (prev) setSleep(prev.sleep_minutes);},
  "sleep-minus": () => stepSleep(-15), "sleep-plus": () => stepSleep(15), "sleep-clear": () => setSleep(null),
  timestamp: insertTime, focus: () => focusWriting(!state.extended),
});
