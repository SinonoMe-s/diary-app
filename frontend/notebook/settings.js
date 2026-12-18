function renderSettings() {
  const profile = state.profile;
  const size = state.preferences.size || "medium";
  main.innerHTML = `<div class="settingsContent">
    <h1>設定</h1>
    ${server ? securitySettings() : ""}
    ${account ? `<div class="settingSection"><div class="settingLine"><b>${account.username.startsWith("google:")?"Google アカウント":esc(account.username)}</b><button class="secondary" data-cmd="logout">ログアウト</button></div><p class="muted">下書きはこのタブだけで利用できます。タブを閉じる前やログアウト前に保存してください。${server?"最終利用から30日間有効です。共有端末では必ずログアウトしてください。":"再読み込み時には再ログインが必要です。"}</p>
      <div class="buttonRow leftButtons">
      ${account.username.startsWith("google:")?"":'<button class="secondary" data-cmd="recovery">復旧コードを発行</button>'}
      ${server?'<button class="quiet" data-cmd="logout-all">全端末でログアウト</button>':""}</div>
      <p class="hint">${account.username.startsWith("google:")?"ログインの復旧は Google で行います。":"パスワードを忘れた場合に備え、復旧コードを別の安全な場所に保管してください。"}</p></div>` : '<button class="secondary" data-cmd="leave-guest">ログイン画面へ</button>'}
    <div class="settingSection">
      <div class="subhead"><h2>本文の文字サイズ</h2></div>
      <div class="segment size" role="group" aria-label="本文の文字サイズ">
        ${[["small","小さめ"],["medium","標準"],["large","大きめ"]].map(([key,title]) =>
        `<button data-cmd="size" data-size="${key}" aria-pressed="${key === size}">${title}</button>`).join("")}
      </div>
      <p class="fontSample">今日は、いつもより少し遠回りをした。</p>
    </div>
    <div class="settingSection">
      <h2>記録の保存先</h2>
      <p class="settingLine">${server ? vault?"暗号化手帳 ・ 端末で暗号化して同期":"通常手帳 ・ サーバー保存" : vault ? "単体版 ・ 暗号化して保存" : "単体版 ・ 共有（暗号化なし）"}　<b>${state.records.size}日分</b></p>
      <p class="muted">${server && vault ? "下書きはメモリ上のみです。閉じる前に保存してください。" : server ? "保存した日記はこのサーバーに残ります。未保存の下書きはこのブラウザだけで保持します。" :
        "日記はこのブラウザ内に残ります。ファイルを移動したり閲覧データを消したりすると、記録を読めなくなることがあります。"}</p>
      <div class="buttonRow leftButtons">
        <button class="secondary" data-cmd="backup">${icon("download",17)}バックアップ</button>
        ${server || vault ? "" : `<button class="secondary" data-cmd="restore">${icon("upload",17)}読み込む</button>
        <input type="file" hidden accept=".json,application/json" id="backupFile">`}
        <button class="quiet" data-cmd="csv">CSVで保存</button>
      </div>
      <p class="hint">バックアップには保存済みの記録と用件、CSVには日記を含みます。どちらも下書きは含みません。書き出したファイルは暗号化されません。JSONは以前の手帳で読み込めます。</p>
      ${state.drafts.size ? `<button data-cmd="drafts" class="textButton">保存前の下書き　${state.drafts.size}件</button>` : ""}
    </div>
    <div class="settingSection">
      <h2>外部サービス</h2>
      <div class="settingLine"><b>Gemini</b><span>${state.services.gemini ? "キー設定済み" : "未接続"}</span></div>
      <p class="muted">${state.services.gemini ? "質問を送ると、選択した記録だけを共有します。一日のまとめを作る場合は、その日の本文全体を送ります。" :
        server && vault ? "暗号化手帳では端末内の検索のみ使えます。" : "メンターでは選んだ記録の原文を検索できます。AIによる質問への回答と一日のまとめには、サーバー版と Gemini のAPIキーが必要です。"}</p>
      <div class="settingLine"><b>OpenWeather</b><span>${state.services.weather ? "キー設定済み" : "未接続"}</span></div>
      <p class="muted">${state.services.weather ? "今日の「天気・気圧」から指定した地点の観測値を取得できます。" :
      server && vault ? "暗号化手帳では手入力のみです。" : "天気と気圧を手入力できます。観測値の取得にはサーバー版と天気のAPIキーが必要です。"}</p>
      ${profile ? `<div class="settingLine"><span>観測地点　${esc(profile.location_name)}</span><button class="textButton" data-cmd="location">変更</button></div>` : ""}
    </div>
    <div class="settingSection">
      ${legalHTML}
      <h2>手帳の使い方</h2>
      <details><summary>記録と下書き</summary>
      <p>本文・気分・睡眠・天気のどれか一つから保存できます。編集中の内容は日ごとに下書きに残り、「保存する」で振り返りに反映されます。保存した内容を訂正するときは、その日を開いて「更新する」を押します。</p></details>
      <details><summary>気分と睡眠の記録</summary>
      <p>気分は1（つらい）〜10（とても良い）の整数です。同じ数字を押すと解除できます。睡眠は起きた日付に記録します。空欄と0時間は別です。＋と−は前回の睡眠、初回は7時間から15分ずつ変わります。</p></details>
      <details><summary>日付と比較の条件</summary>
      <p>日付は日本時間です。振り返りは自己申告の気分だけを集計します。気圧の前日差は、同じ地点・取得元・時台で測った連続2日分の海面気圧が必要です。</p></details>
      <details><summary>キーボード操作</summary>
      <p>Ctrl / ⌘ + S で日記を保存、Ctrl / ⌘ + K で検索。Esc でダイアログや集中表示を閉じられます。</p></details>
    </div>
  </div>`;
  if ($("#backupFile")) $("#backupFile").onchange = importBackup;
}
function locationDialog() {
  const p = state.profile;
  openModal("観測地点の変更", `<form class="stack" id="placeForm">
    <label>地域名<input type="text" name="place" maxlength="100" value="${esc(p.location_name)}" required></label>
    <div class="fieldGrid">
      <label>緯度<input type="number" name="lat" step="any" min="-90" max="90" value="${p.latitude}" required></label>
      <label>経度<input type="number" name="lon" step="any" min="-180" max="180" value="${p.longitude}" required></label>
    </div>
    ${state.services.weather ? '<button type="button" class="secondary" id="geocode">地域名で検索して保存</button>' : ""}
    <p class="hint">過去の日記の観測地点は変更されません。</p>
    <div class="dialogError" role="alert"></div>
    <button class="primary">緯度と経度で保存</button>
  </form>`);
  const form = $("#placeForm");
  const update = async byName => {
    const {place,lat,lon} = form.elements;
    const change = {location_name:place.value.trim()};
    if (!change.location_name) return modalError("地域名を入力してください。");
    if (!byName) Object.assign(change,{latitude:+lat.value,longitude:+lon.value});
    for (const button of $$("button",form)) button.disabled = true;
    try {
      state.profile = await api("/settings","PUT",change);
      if (form.isConnected) closeModal();
      if (state.tab === "settings") renderSettings();
      toast("観測地点を更新しました。");
    } catch (error) {
      if (form.isConnected) modalError(error.message);
      for (const button of $$("button",form)) button.disabled = false;
    }
  };
  form.onsubmit = event => {event.preventDefault();update(false);};
  if ($("#geocode")) $("#geocode").onclick = () => update(true);
}
function download(content, type, filename) {
  const url = URL.createObjectURL(new Blob([content],{type}));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function recoveryDialog(day) {
  const page = editable(day);
  openModal(fullDay(day) + "の下書き", `<div class="stack">
    <p class="muted">この端末に残っている下書きです。接続が戻ったら、再読み込みして編集を続けられます。</p>
    <p class="extract">${esc(page.diary_text || "（本文なし）")}</p>
    <p>気分 ${page.self_mood ?? "—"}　睡眠 ${sleepText(page.sleep_minutes)}　${esc(page.weather)} ${page.pressure_hpa != null ? page.pressure_hpa + " hPa" : ""}</p>
    <div class="buttonRow"><button class="secondary" data-cmd="drafts">下書き一覧</button>
    <button class="primary" id="saveDraftFile">${icon("download",17)}テキストで保存</button></div></div>`);
  $("#saveDraftFile").onclick = () => downloadDay(day);
}
function downloadDay(day = state.day) {
  const p = editable(day);
  const text = [fullDay(day),`気分　${p.self_mood ?? "—"}　睡眠　${sleepText(p.sleep_minutes)}`,
    `天気　${p.weather || "—"}　気圧　${valueText(p.pressure_hpa,"pressure")}`, "",p.diary_text].join("\n");
  download(text,"text/plain;charset=utf-8",day + "-日記.txt");
}
async function backup() {
  if (server || vault) await loadTasks();
  if (tasksUnavailable) return toast("用件を読み込めません。日記のみ保存する場合は「CSVで保存」をお使いください。",5500);
  const entries = sortedEntries().map(row => ({...editorFields(row),entry_date:row.entry_date,
    mood_score:row.mood_score ?? null, mood_label:row.mood_label || null, ai_summary:row.ai_summary || null,
    keywords:row.keywords || [],created_at:row.created_at,updated_at:row.updated_at}));
  download(JSON.stringify({format:"hibi-1",entries,tasks:[...tasks.values()]},null,2),"application/json",`hibi-${today()}.json`);
}
function downloadCSV() {
  const encode = raw => {
    let value = String(raw ?? "");
    if (typeof raw === "string" && /^[\s]*[=+@-]/.test(raw)) value = "'" + value;
    return '"' + value.replace(/"/g,'""') + '"';
  };
  const data = [
    ["日付","本文","本人の気分（1〜10）","睡眠（分）","天気","気圧（hPa）","地点","観測時刻（日本時間）","取得元","前日差（hPa）","旧スコア","旧ラベル","AIまとめ"],
    ...sortedEntries().map(r => [r.entry_date,r.diary_text,r.self_mood,r.sleep_minutes,r.weather,r.pressure_hpa,
      r.location_name,r.pressure_time,r.pressure_source,difference(r,state.records.get(shift(r.entry_date,-1))),
      r.mood_score,r.mood_label,r.ai_summary]),
  ];
  download("\uFEFF"+data.map(row=>row.map(encode).join(",")).join("\r\n"),"text/csv;charset=utf-8",`hibi-${today()}.csv`);
}
function validateBackup(row) {
  const p = editorFields(row);
  if (!validDay(row.entry_date) || row.entry_date > today() || row.entry_date < earliestDay ||
      typeof p.diary_text !== "string" || p.diary_text.length > 200000 ||
      (p.self_mood !== null && !validMood(p)) ||
      (p.sleep_minutes !== null && (!Number.isInteger(p.sleep_minutes) || p.sleep_minutes<0 || p.sleep_minutes>1440)) ||
      (p.pressure_hpa !== null && (!Number.isFinite(p.pressure_hpa) || p.pressure_hpa<800 || p.pressure_hpa>1100)) ||
      [p.weather,p.pressure_site,p.location_name,p.pressure_time,row.ai_summary,row.mood_label].some(v=>v!=null && typeof v!=="string") ||
      (p.pressure_time!=null && !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(p.pressure_time)) ||
      (p.pressure_source!=null && !["manual","openweather"].includes(p.pressure_source)) ||
      (row.mood_score!=null && !Number.isInteger(row.mood_score)) || !hasPage(p)) throw Error();
  return {...p,entry_date:row.entry_date,mood_score:row.mood_score ?? null,mood_label:row.mood_label ?? null,
    keywords:Array.isArray(row.keywords)?row.keywords.filter(x=>typeof x==="string"):[],ai_summary:row.ai_summary ?? null};
}
async function importBackup(event) {
  const file = event.target.files[0];
  if (!file || server) return;
  event.target.value = "";
  let entries, newTasks;
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== "hibi-1" || !Array.isArray(data.entries)) throw Error();
    entries = data.entries.map(validateBackup);
    const items = data.tasks ?? [];
    if (!Array.isArray(items) || !items.every(validTask)) throw Error();
    newTasks = items.filter(t=>!tasks.has(t.id));
    if (new Set(entries.map(e=>e.entry_date)).size !== entries.length) throw Error();
  } catch { return toast("日々のノートのバックアップを読み込めませんでした。"); }
  const fresh = entries.filter(e=>!state.records.has(e.entry_date) && !state.drafts.has(e.entry_date));
  openModal("バックアップを読み込む",`<p>記録を${fresh.length}日分、用件を${newTasks.length}件追加します。既存の記録や下書きと重なる${entries.length-fresh.length}日分は変更しません。</p>
    <div class="buttonRow"><button class="secondary" data-cmd="close">閉じる</button>
    <button class="primary" id="confirmImport" ${fresh.length || newTasks.length?"":"disabled"}>追加する</button></div>`);
  $("#confirmImport").onclick = () => {
    let n = 0;
    try {
      for (const {entry_date:day,...page} of fresh) {
        if (readKey(keyFor("entry",day)) || readKey(keyFor("draft",day))) continue;
        const next = saveLocal(day,page,null,true);
        useRecord(day,next);
        n++;
      }
      let added = 0;
      for (const {id,day,title,done,version} of newTasks) {
        if (readKey(keyFor("task",id))) continue;
        const task = {id,day,title,done,version};
        writeKey(keyFor("task",id),task);
        tasks.set(id,task);
        added++;
      }
      toast(`日記${n}日分と用件${added}件を読み込みました。`);
    } catch { toast(n + "日分を追加後、保存できませんでした。空き容量を確認してください。",5000); }
    closeModal();
    render();
  };
}
actions({
  size:el => {
    state.preferences.size = el.dataset.size;
    document.documentElement.dataset.size = el.dataset.size;
    for (const button of $$('[data-cmd="size"]')) button.setAttribute("aria-pressed",String(button===el));
    try { writeKey(keyFor("prefs"),state.preferences); } catch { toast("文字サイズの設定を保存できませんでした。"); }
  },
  location:locationDialog, "download-page":()=>downloadDay(), backup, restore:()=>$("#backupFile").click(), csv:downloadCSV,
});
