// 保存済みページと下書きは別々のキーに置く。サーバー版の保存先は同一オリジンのみ。
let storePrefix = "hibi.techo.v1:" + (server ? "server" : "local") + ":";
const keyFor = (kind, day = "") => storePrefix + kind + ":" + day;
const readKey = key => JSON.parse(localStorage.getItem(key) || "null");
const writeKey = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const revision = rec => rec?.updated_at ?? null;
const emptyPage = () => ({
  diary_text: "", self_mood: null, sleep_minutes: null, weather: null, pressure_hpa: null,
  pressure_time: null, pressure_source: null, pressure_site: null, location_name: null,
});
const fields = Object.keys(emptyPage());
const editorFields = source => Object.fromEntries(fields.map(k => [k, source?.[k] ?? (k === "diary_text" ? "" : null)]));
const samePage = (a,b) => fields.every(k => a[k] === b[k]);
const hasPage = p => Boolean(p.diary_text.trim() || p.self_mood != null || p.sleep_minutes != null || p.weather || p.pressure_hpa != null);
const editable = day => state.drafts.get(day)?.page ?? editorFields(state.records.get(day));
const contentOf = record => record.diary_text || [
  record.self_mood && "気分 " + record.self_mood, record.sleep_minutes != null && "睡眠 " + sleepText(record.sleep_minutes),
  record.weather, record.pressure_hpa != null && record.pressure_hpa + " hPa",
].filter(Boolean).join("  ·  ") || "本文なし";
const sortedEntries = () => [...state.records.values()].sort((a,b) => b.entry_date.localeCompare(a.entry_date));
const asRecord = row => ({...row, sleep_minutes: row.sleep_hours == null ? null : Math.round(row.sleep_hours*60)});
let volatileStorage = false;
const unsynced = new Set();
function localData() {
  const records = new Map(), drafts = new Map();
  let unreadable = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(storePrefix)) continue;
      const day = key.slice(-10);
      if (!validDay(day)) continue;
      try {
        if (key === keyFor("draft",day)) {
          const draft = readKey(key);
          if (typeof draft?.page?.diary_text !== "string") throw Error();
          drafts.set(day, draft);
        } else if (!server && !vault && key === keyFor("entry",day)) {
          const record = readKey(key);
          if (record?.entry_date !== day || typeof record.diary_text !== "string") throw Error();
          records.set(day, record);
        }
      } catch { unreadable++; }
    }
    state.preferences = readKey(keyFor("prefs")) || {};
  } catch { volatileStorage = true; }
  if(server && vault)return;
  // 同じ日を別タブで保存しても、このタブの未保存文を再読み込みで失わない。
  try {
    for (let i=0;i<sessionStorage.length;i++) {
      const key = sessionStorage.key(i);
      if (!key?.startsWith(keyFor("tab-draft"))) continue;
      const day = key.slice(-10);
      const draft = JSON.parse(sessionStorage.getItem(key));
      if (validDay(day) && typeof draft?.page?.diary_text === "string") drafts.set(day,draft);
    }
  } catch {}
  state.drafts = drafts;
  if (!server && !vault) state.records = records;
  if (unreadable) toast("一部の保存データを読み込めませんでした。該当日の上書きは保留します。", 6000);
}
async function api(path, method = "GET", data = null) {
  if (vault && !path.startsWith("/auth/")) return vault(path,method,data);
  if (!server) throw Error("単体版では外部連携を利用できません。");
  if (window.notebookRequest) {
    try {const result=await window.notebookRequest(path,method,data,token); if(account)account.expires=Date.now()/1000+30*86400; return result;}
    catch(error){if(error.status===401 && account) clearSession();throw error;}
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), path.includes("mentor") || path.includes("analysis") ? 40000 : 10500);
  try {
    const response = await fetch(path, {
      method, cache: "no-store", signal: controller.signal,
      headers: {"X-Notebook":account?.binding || "open", ...(data ? {"Content-Type":"application/json"} : {}), ...(token ? {Authorization:"Bearer "+token} : {})},
      body: data ? JSON.stringify(data) : undefined,
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      const error = Error(typeof payload.detail === "string" ? payload.detail :
        response.status === 422 ? "入力した値と日付を確認してください。" : "サーバーに接続できませんでした。");
      error.status = response.status;
      throw error;
    }
    if(account)account.expires=Date.now()/1000+30*86400;
    return response.status === 204 ? null : await response.json();
  } catch (error) {
    if(error.status===401 && account) clearSession();
    if (error.status) throw error;
    throw Error("通信できませんでした。接続を確認し、もう一度お試しください。");
  } finally { clearTimeout(timer); }
}
async function loadData() {
  if (!state.loaded) localData();
  const retry = $('[data-cmd="retry-load"]');
  if (retry) {
    retry.disabled = true;
    retry.textContent = "読み込み中…";
  }
  if (server || vault) {
    try {
      const [rows, flags, profile] = await Promise.all([
        api("/entries"), server && !vault?api("/notebook/services"):state.services, server && !vault?api("/settings"):null,
      ]);
      state.services = flags;
      state.profile = profile;
      state.records = new Map(rows.map(row => [row.entry_date, asRecord(row)]));
      state.loadError = "";
    } catch (error) {
      state.loadError = error.message;
    }
  }
  state.loaded = true;
  // 用件の取得が遅くても、書き始められるようにする。
  if (!state.loadError) loadTasks().then(refreshTaskLabel);
  for (const [day, draft] of state.drafts) {
    if (state.records.has(day) && samePage(draft.page, state.records.get(day))) removeDraft(day);
  }
  try {
    const last = sessionStorage.getItem(keyFor("last"));
    if (last && validDay(last) && last <= today() && (state.drafts.has(last) ||
        performance.getEntriesByType("navigation")[0]?.type === "reload")) {
      state.day = last;
      state.month = last.slice(0,7) + "-01";
    }
  } catch {}
  render();
}
function persistDraft(day, previous = null) {
  if(server && vault)return;
  const current = state.drafts.get(day);
  try {
    if (current) sessionStorage.setItem(keyFor("tab-draft",day),JSON.stringify(current));
    else sessionStorage.removeItem(keyFor("tab-draft",day));
  } catch {if(server || vault) unsynced.add(day);}
  try {
    if(server || vault) return;
    if (current) writeKey(keyFor("draft",day), current);
    else {
      const shared = readKey(keyFor("draft",day));
      if (shared && previous && shared.base === previous.base && samePage(shared.page,previous.page)) {
        localStorage.removeItem(keyFor("draft",day));
      }
    }
    unsynced.delete(day);
  } catch {
    unsynced.add(day);
    volatileStorage = true;
  }
}
function removeDraft(day) {
  const previous = state.drafts.get(day);
  state.drafts.delete(day);
  persistDraft(day,previous);
}
function editPage(day, patch) {
  const existed = state.drafts.has(day);
  const saved = state.records.get(day);
  const previous = state.drafts.get(day);
  const draft = {base:previous ? previous.base : revision(saved),page:{...(previous?.page ?? editorFields(saved)),...patch}};
  if (samePage(draft.page, editorFields(saved)) && !state.busy.has(day)) state.drafts.delete(day);
  else state.drafts.set(day, draft);
  persistDraft(day,previous);
  state.errors.delete(day);
  if (existed !== state.drafts.has(day)) renderCalendar();
  if (state.day === day && state.tab === "home") updateStatus();
}
function saveLocal(day, page, base, importing = false) {
  const recordKey = keyFor("entry",day);
  const current = readKey(recordKey);
  if (revision(current) !== base) {
    const error = Error("別の画面で記録が変わりました。");
    error.status = 409;
    throw error;
  }
  // 同一ミリ秒で更新されても、別のタブで開いたときの版と区別する。
  const clockTime = tokyo().slice(0,23);
  const now = current?.updated_at >= clockTime
    ? new Date(Date.parse(current.updated_at + "Z")+1).toISOString().slice(0,23) : clockTime;
  const next = {...(current || {}), ...page, entry_date:day, id:day, created_at:current?.created_at || now, updated_at:now};
  if (!importing && page.diary_text !== current?.diary_text) {
    next.keywords = [];
    next.ai_summary = null;
  }
  writeKey(recordKey, next);
  return next;
}
async function latestPage(day) {
  if (!server && !vault) return readKey(keyFor("entry",day));
  const rows = await api(`/entries?start_date=${day}&end_date=${day}`);
  return rows.length ? asRecord(rows[0]) : null;
}
function useRecord(day, record) {
  if (record) state.records.set(day, record);
  else state.records.delete(day);
  // 選択した記録の変更後、以前の回答を新しい本文と結び付けない。
  if (state.chosen.has(day)) clearAnswer();
}
async function saveCurrent() {
  const day = state.day;
  if (state.busy.has(day) || state.tab !== "home") return;
  if (state.loadError) return toast("記録の読み込みに失敗したため保存を保留しました。");
  const draft = state.drafts.get(day);
  if (!draft) return toast(state.records.has(day) ? "変更はありません。" : "本文・気分・睡眠・天気のどれかを記録できます。");
  if (!hasPage(draft.page)) {
    if (!state.records.has(day)) return toast("本文か、残しておきたい記録を入力してください。");
    if (draft.base !== revision(state.records.get(day))) return showConflict(day);
    return confirmErase(true);
  }
  const page = {...draft.page};
  const base = draft.base;
  state.busy.add(day);
  state.errors.delete(day);
  updateStatus();
  try {
    let next;
    try {
      next = server || vault
        ? asRecord(await api("/notebook/pages/" + day, "PUT", {...page, expected_updated_at:base}))
        : saveLocal(day, page, base);
    } catch (error) {
      if (error.status !== 409) throw error;
      const current = await latestPage(day);
      useRecord(day, current);
      if (current && samePage(page, current)) next = current;
      else {
        state.errors.set(day, "別の画面で更新されています。");
        if (state.tab === "home" && state.day === day && !modal.open) showConflict(day);
        return;
      }
    }
    useRecord(day, next);
    const latest = state.drafts.get(day);
    if (latest && samePage(latest.page, page)) removeDraft(day);
    else if (latest) {
      latest.base = next.updated_at;
      persistDraft(day);
    }
    announce(dayText(day) + "の記録を保存しました。");
    if (state.tab !== "home" || state.day !== day) toast(dayText(day) + "を保存しました。");
  } catch (error) {
    state.errors.set(day, error.status === 422 ? error.message : "保存できませんでした。入力は残っています。");
    if (day !== state.day || state.tab !== "home") toast(dayText(day) + "の保存に失敗しました。下書きを確認してください。");
  } finally {
    state.busy.delete(day);
    renderCalendar();
    if (state.tab === "home" && state.day === day) updateStatus();
    if (state.tab === "review") renderReview();
    if (state.tab === "mentor") renderMentor();
  }
}
function showConflict(day) {
  const latest = state.records.get(day), draft = state.drafts.get(day);
  if (!draft) return;
  const compare = p => p ? `<div class="extract">${esc(p.diary_text || "（本文なし）")}</div>
    <p class="muted">気分 ${p.self_mood ?? "—"}　睡眠 ${sleepText(p.sleep_minutes)}　${esc(p.weather)} ${p.pressure_hpa != null ? p.pressure_hpa + " hPa" : ""}</p>` : "<p>記録なし</p>";
  openModal(dayText(day) + "の変更を確認", `<p>別の画面で更新されました。残したい内容を確認してください。</p>
    <h3>新しい保存内容</h3>${compare(latest)}
    <h3>この画面の下書き</h3>${compare(draft.page)}
    <div class="buttonRow"><button class="secondary" data-cmd="use-current">下書きを破棄</button>
    <button class="primary" data-cmd="keep-draft" data-version="${esc(revision(latest))}">下書きで上書き</button></div>`);
}
actions({
  save: saveCurrent,
  "retry-load": loadData,
  "conflict": () => showConflict(state.day),
  "keep-draft": button => {
    const draft = state.drafts.get(state.day);
    if (!draft) return;
    if (button.dataset.version !== (revision(state.records.get(state.day)) || "")) return showConflict(state.day);
    draft.base = revision(state.records.get(state.day));
    persistDraft(state.day);
    closeModal();
    return saveCurrent();
  },
  "use-current": () => {
    removeDraft(state.day);
    state.errors.delete(state.day);
    closeModal();
    render();
  },
});
