const $ = (sel, node = document) => node.querySelector(sel);
const $$ = (sel, node = document) => [...node.querySelectorAll(sel)];
const main = $("#main");
const modal = $("#modal");
const server = document.documentElement.dataset.mode === "server";
const commands = Object.create(null);
const pad = n => String(n).padStart(2, "0");
const esc = value => String(value ?? "").replace(/[&<>"']/g, x => (
  {"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[x]
));
const jpWeek = "日月火水木金土";
const tokyo = () => new Date(Date.now() + 9 * 3600000).toISOString();
const today = () => tokyo().slice(0, 10);
const clock = () => tokyo().slice(11, 16);
const asDate = day => new Date(day + "T12:00:00Z");
const dateOf = date => date.toISOString().slice(0, 10);
function shift(day, n) {
  const date = asDate(day);
  date.setUTCDate(date.getUTCDate() + n);
  return dateOf(date);
}
function moveMonth(day, n) {
  const date = asDate(day.slice(0, 7) + "-01");
  date.setUTCMonth(date.getUTCMonth() + n);
  return dateOf(date);
}
function validDay(day) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !isNaN(asDate(day)) && dateOf(asDate(day)) === day;
}
const weekday = day => jpWeek[asDate(day).getUTCDay()];
const dayText = day => `${+day.slice(5,7)}月${+day.slice(8)}日`;
const fullDay = day => `${day.slice(0,4)}年${dayText(day)}（${weekday(day)}）`;
const shortDay = day => `${+day.slice(5,7)}/${+day.slice(8)}`;
const sleepText = n => n == null ? "—" : `${Math.floor(n/60)}時間${n%60 ? pad(n%60) + "分" : ""}`;
const chars = s => [...s].length;
const trimText = (s, max = 64) => {
  const str = String(s || "").trim().replace(/\s+/g, " ");
  return chars(str) > max ? [...str].slice(0, max).join("") + "…" : str;
};
const earliestDay = "0001-01-01";
const state = {
  tab: "home", day: today(), month: today().slice(0, 7) + "-01",
  records: new Map(), drafts: new Map(), busy: new Set(), errors: new Map(),
  services: {gemini: false, weather: false}, loaded: false, loadError: "",
  days: 30, metric: "sleep", end: today(), chosen: new Set(), question: "",
  answer: null, sourceKey: "", asking: false, requestId: 0, greeting: "",
  returnTo: null, extended: false, search: "", preferences: {}, profile: null,
};
function actions(object) {
  Object.assign(commands, object);
}
const datedButton = (day, body, cls = "", attrs = "", command="open-day") =>
  `<button type="button" class="${cls}" data-cmd="${command}" data-day="${day}" ${attrs}>${body}</button>`;
function iconButton(command, symbol, label, extra = "") {
  return `<button type="button" class="iconButton" data-cmd="${command}" title="${esc(label)}" aria-label="${esc(label)}" ${extra}>${icon(symbol)}</button>`;
}
function options(items, selected) {
  return items.map(([value, label]) =>
    `<option value="${esc(value)}"${String(value) === String(selected) ? " selected" : ""}>${esc(label)}</option>`
  ).join("");
}
let clearToast;
function toast(message, duration = 2800) {
  const el = $("#toast");
  clearTimeout(clearToast);
  el.textContent = message;
  el.classList.add("on");
  clearToast = setTimeout(() => el.classList.remove("on"), duration);
}
function announce(message) {
  $("#notice").textContent = message;
}
function openModal(title, content, type = "", focus = "") {
  modal.className = type;
  modal.innerHTML = `<div class="dialogHead"><h2 id="modalTitle">${esc(title)}</h2>${iconButton("close", "close", "閉じる")}</div>
    <div class="dialogBody">${content}</div>`;
  if (!modal.open) modal.showModal();
  $(".dialogBody", modal).scrollTop = 0;
  if (focus) $(focus, modal)?.focus({preventScroll:true});
}
function closeModal() {
  if (modal.open) modal.close();
}
function modalError(message) {
  const el = $(".dialogError", modal);
  if (el) {
    el.textContent = message;
    el.scrollIntoView({block:"nearest"});
  } else toast(message);
}
function showDay(day, origin = null) {
  if (!validDay(day) || day > today() || day < earliestDay) return;
  if (state.loadError) {
    if (state.drafts.has(day)) return recoveryDialog(day);
    return toast("記録を再読み込みしてから日付を選んでください。");
  }
  const leaving = state.tab;
  closeModal();
  state.returnTo = origin || (["review","mentor"].includes(leaving) ? {tab:leaving, scroll:main.scrollTop} : null);
  state.day = day;
  state.month = day.slice(0,7) + "-01";
  goTab("home");
  const record = state.records.get(day);
  if (state.returnTo && record && state.drafts.has(day)) {
    openModal(dayText(day) + "の保存済みの記録", `<p class="muted">振り返りやメンターが参照した内容です。この日には編集中の下書きもあります。</p>
      <p class="extract">${esc(record.diary_text || "（本文なし）")}</p>
      <p>気分 ${record.self_mood ?? "—"}　睡眠 ${sleepText(record.sleep_minutes)}　${esc(record.weather)} ${record.pressure_hpa != null ? record.pressure_hpa + " hPa" : ""}</p>
      <div class="buttonRow"><button class="secondary" data-cmd="return">戻る</button>
      <button class="primary" data-cmd="close">下書きを開く</button></div>`);
  }
  announce(fullDay(day) + "の日記");
}
function goTab(tab) {
  if (!["home","review","mentor","settings"].includes(tab)) return;
  if (tab === "home" && state.tab !== "home") greet();
  if (tab !== "home") state.returnTo = null;
  if (state.extended) focusWriting(false);
  closeModal();
  state.tab = tab;
  render();
}
actions({
  close: closeModal,
  "open-day": el => showDay(el.dataset.day),
  "return": () => {
    const back = state.returnTo;
    if (!back) return;
    goTab(back.tab);
    main.scrollTop = back.scroll;
  },
});
