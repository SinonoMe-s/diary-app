function render() {
  renderCalendar();
  for (const tab of $$("[data-tab]")) {
    if (tab.dataset.tab === state.tab) tab.setAttribute("aria-current","page");
    else tab.removeAttribute("aria-current");
  }
  if (!state.loaded) return;
  document.documentElement.dataset.size = state.preferences.size || "medium";
  main.className = "view-" + state.tab;
  main.scrollTop = 0;
  if (state.loadError) {
    main.innerHTML = `<div class="empty"><h1>記録を読み込めませんでした</h1>
      <p>${esc(state.loadError)} 既存の記録を守るため、書き込みは保留しています。</p>
      <button class="primary" data-cmd="retry-load">再読み込み</button>
      ${state.drafts.size ? '<button class="secondary" data-cmd="drafts">下書きを確認</button>' : ""}</div>`;
    return;
  }
  if (state.tab === "home") renderHome();
  else if (state.tab === "review") renderReview();
  else if (state.tab === "mentor") renderMentor();
  else renderSettings();
}
document.addEventListener("click", async event => {
  const tab = event.target.closest("[data-tab]");
  if (tab && !modal.open) {
    if (tab.dataset.tab === state.tab && state.tab === "home") return;
    goTab(tab.dataset.tab);
    return;
  }
  const action = event.target.closest("[data-cmd]");
  if (!action || action.disabled) return;
  const handler = commands[action.dataset.cmd];
  if (handler) await handler(action,event);
});
modal.addEventListener("click", event => {
  if (event.target !== modal) return;
  const r = modal.getBoundingClientRect();
  if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) closeModal();
});
document.addEventListener("keydown", event => {
  if (!state.loaded || event.isComposing || modal.open) return;
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s" && $("#diary")) {
    event.preventDefault();
    saveCurrent();
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    searchModal();
  }
  if (event.key === "Escape" && state.extended) focusWriting(false);
});
window.addEventListener("beforeunload", event => {
  if (unsynced.size || (server && vault && state.drafts.size)) {
    event.preventDefault();
    event.returnValue = "";
  }
});
window.addEventListener("storage", event => {
  if (server || !event.key?.startsWith(keyFor("entry"))) return;
  const day = event.key.slice(-10);
  if (!validDay(day)) return;
  try {
    const next = readKey(event.key);
    useRecord(day, next);
    if (state.drafts.has(day)) persistDraft(day);
    renderCalendar();
    if (state.day === day && state.tab === "home" && !modal.open) {
      if (state.drafts.has(day)) updateStatus();
      else renderHome();
    } else if (state.tab === "review" && !modal.open) renderReview();
    else if (state.tab === "mentor" && !modal.open) renderMentor();
  } catch { toast("別の画面での変更を確認できませんでした。"); }
});
let currentDay = today();
function checkDay() {
  if (currentDay === today()) return;
  if (state.end === currentDay) {
    state.end = today();
    state.chosen.clear();
    clearAnswer();
    chartPage = 0;
    groupFilter = "";
    if (state.loaded && !state.loadError && !modal.open) refreshReport();
  }
  currentDay = today();
  renderCalendar();
  if (state.tab === "home" && $("#diary")) {
    const tools = $(".dayHead");
    if (tools) tools.outerHTML = dayHeader();
    syncMeasures();
    refreshTaskLabel();
    if ($("#mobilePrompt")) $("#mobilePrompt").textContent = fullDay(state.day) + "の記録";
    $("#diary").placeholder = "この日のことを書く…";
    updateStatus();
    toast("日付が変わりました。記入中のページはそのままです。「今日」で移動できます。",6000);
  }
}
window.addEventListener("focus",checkDay);
setInterval(checkDay, 60000);
startNotebook();
