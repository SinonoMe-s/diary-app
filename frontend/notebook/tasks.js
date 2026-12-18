// 用件は独立した記録。日記の本文・気分集計・メンターへの共有に含めない。
const tasks = new Map();
const taskDrafts = new Map();
let tasksUnavailable = false;
function validTask(row) {
  return row && typeof row.id === "string" && /^[\da-f]{32}$/.test(row.id) &&
    validDay(row.day) && row.day <= today() && typeof row.title === "string" && row.title.trim() &&
    row.title.length<=200 && typeof row.done === "boolean" && Number.isInteger(row.version) && row.version > 0;
}
async function loadTasks() {
  try {
    const rows = [];
    if (server || vault) rows.push(...await api("/notebook/tasks"));
    else {
      for (let i=0;i<localStorage.length;i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(keyFor("task"))) rows.push(readKey(key));
      }
    }
    tasks.clear();
    for (const row of rows) if (validTask(row)) tasks.set(row.id,row);
    tasksUnavailable = false;
  } catch { tasksUnavailable = true; }
}
function taskId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,"0")).join("");
}
function tasksFor(day) {
  return [...tasks.values()].filter(t=>t.day === day || (day === today() && t.day<day && !t.done))
    .sort((a,b)=>Number(a.done)-Number(b.done) || b.day.localeCompare(a.day));
}
function taskLabel() {
  const count = tasksFor(state.day).filter(t=>!t.done).length;
  return icon("tasks",16) + "用件" + (count ? `<small>${count}</small>` : "");
}
function refreshTaskLabel() {
  if ($("#taskButton")) $("#taskButton").innerHTML = taskLabel();
}
async function updateTask(item, deleting = false) {
  const {id,...payload} = item;
  let next;
  if (server || vault) {
    const path = "/notebook/tasks/"+id;
    next = deleting ? await api(path+"?version="+item.version,"DELETE") : await api(path,"PUT",payload);
  } else {
    const key = keyFor("task",id);
    const current = readKey(key);
    if ((current?.version || 0) !== item.version) throw Error("別の画面で変更されています。用件を開き直してください。");
    if (deleting) localStorage.removeItem(key);
    else {
      next = {...item,version:item.version+1};
      writeKey(key,next);
    }
  }
  if (deleting) tasks.delete(id);
  else tasks.set(id,next);
  refreshTaskLabel();
}
function taskList(day) {
  const rows = tasksFor(day);
  return rows.map(t=>`<div class="taskItem ${t.done ? "completed" : ""}">
    <button class="taskCheck" type="button" data-task="${t.id}" data-action="check" aria-pressed="${t.done}">
      <span>${t.done ? icon("check",15) : ""}</span><span>${esc(t.title)}
      ${t.day !== day ? `<small>${dayText(t.day)}から持ち越し</small>` : ""}</span></button>
    <button class="iconButton" type="button" data-task="${t.id}" data-action="edit" aria-label="${esc(t.title)}の編集">${icon("pencil",16)}</button>
    </div>`).join("") || '<p class="blank">用件はまだありません。</p>';
}
function taskDialog(editId = "") {
  const day = state.day;
  const edit = tasks.get(editId);
  const formTitle = edit ? dayText(edit.day) + "の用件を編集" : dayText(day) + "の用件";
  openModal(formTitle, `<form id="taskForm">
    <p class="muted">${day === today() ? "前日までの未完了の用件も表示します。" : "未完了の用件は今日の一覧にも表示されます。"}日記とは別に保存されます。</p>
    <div class="newTask"><input name="title" aria-label="用件の内容" maxlength="200" autocomplete="off" placeholder="やることを一つ" required value="${esc(edit?.title ?? taskDrafts.get(day))}">
      <button class="primary">${edit ? "更新" : "追加"}</button></div>
    <div class="dialogError" role="alert"></div>
    ${edit ? `<div class="buttonRow"><button type="button" class="quiet danger" data-action="delete">削除する</button>
        <button type="button" class="secondary" data-action="back">一覧へ戻る</button></div>` :
      `<div class="taskList">${taskList(day)}</div>`}
    </form>`,"taskModal",edit ? "input" : "");
  const form = $("#taskForm");
  const input = form.elements.title;
  if (!edit) input.oninput = () => taskDrafts.set(day,input.value);
  if (tasksUnavailable) {
    modalError("用件を読み込めませんでした。閉じてから開き直してください。");
    form.querySelector(".primary").disabled = true;
    $(".taskList").replaceChildren();
    return;
  }
  async function commit(item, deleting=false, adding=false) {
    const buttons = $$("button",form);
    for (const button of buttons) button.disabled = true;
    input.disabled = true;
    try {
      await updateTask(item,deleting);
      if (adding) taskDrafts.delete(day);
      if (form.isConnected && modal.open) {
        taskDialog();
        if (adding) $("#taskForm input").focus();
      }
    } catch (error) {
      if (form.isConnected && modal.open) {
        for (const button of buttons) button.disabled = false;
        input.disabled = false;
        modalError(error.status || /別の画面/.test(error.message) ? error.message : "用件を保存できませんでした。");
      } else toast("用件を保存できませんでした。");
    }
  }
  form.onsubmit = event => {
    event.preventDefault();
    const title = input.value.trim();
    if (!title) return modalError("用件を入力してください。");
    const item = edit ? {...edit,title} : {id:taskId(),title,day,done:false,version:0};
    commit(item,false,!edit);
  };
  form.onclick = event => {
    const btn = event.target.closest("[data-action]");
    if (!btn || btn.disabled) return;
    const task = tasks.get(btn.dataset.task);
    if (btn.dataset.action === "check" && task) commit({...task,done:!task.done});
    if (btn.dataset.action === "edit" && task) taskDialog(task.id);
    if (btn.dataset.action === "back") taskDialog();
    if (btn.dataset.action === "delete") {
      btn.textContent = "削除を確定";
      btn.dataset.action = "confirm";
    } else if (btn.dataset.action === "confirm") commit(edit,true);
  };
}
function previousDayNote() {
  const day = shift(state.day,-1);
  const row = state.records.get(day);
  if (!row) return;
  const tasksOpen = [...tasks.values()].filter(t=>t.day === day && !t.done);
  const delta = difference(row,state.records.get(shift(day,-1)));
  const parts = row.diary_text.trim().split(/\n+|(?<=[。！？])/u).map(x=>x.trim()).filter(s=>s && !/^(?:---|\d\d:\d\d)$/.test(s));
  const lines = parts.length > 2 ? [parts[0],parts.at(-1)] : parts;
  openModal(dayText(day) + "の振り返り", `<div class="stack">
    <div class="serviceLine">${esc(dayDetails({row,mood:row.self_mood,value:delta},"delta") || "数値の記録はありません。")}</div>
    ${row.ai_summary ? `<h3>AIによるまとめ</h3><p>${esc(row.ai_summary)}</p>` : ""}
    ${lines.length ? `<h3>保存した本文から</h3><div class="extract">${esc(lines.map(l=>trimText(l,145)).join(parts.length>2 ? "\n…\n" : "\n"))}</div>` : ""}
    ${tasksOpen.length ? `<p class="muted">この日の未完了の用件　${tasksOpen.length}件</p>` : ""}
    <div class="buttonRow">${datedButton(day,icon("book",17)+"この日を開く","primary")}</div></div>`);
}
actions({
  tasks: async () => {
    const day = state.day;
    if (tasksUnavailable || server || vault) await loadTasks();
    if (state.day===day && state.tab==="home" && !modal.open) taskDialog();
  },
  "previous-note":previousDayNote,
});
window.addEventListener("storage",async event => {
  if (!server && event.key?.startsWith(keyFor("task"))) {
    await loadTasks();
    refreshTaskLabel();
  }
});
