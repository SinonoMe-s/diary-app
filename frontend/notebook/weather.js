const skies = ["晴れ","曇り","雨","雪","晴れ時々曇り","曇り時々雨","雷雨","霧","その他"];
function weatherModal() {
  const day = state.day;
  const page = editable(day);
  const choices = [...new Set(["",...skies,...(page.weather ? [page.weather] : [])])];
  const hasService = state.services.weather;
  const status = hasService
    ? (day === today() ? "現在の観測値を取得できます。" : "過去の記録には、その日の観測値を入力してください。")
    : server && vault ? "暗号化手帳では地点を送信せず、天気と気圧は手入力します。" : server ? "天気のAPIキーが未設定のため、手入力で記録できます。" : "単体版は手入力です。自動取得にはサーバー版と天気のAPIキーが必要です。";
  const previous = sortedEntries().find(r => r.entry_date<day && r.pressure_source === "manual" && r.location_name);
  openModal(dayText(day) + "の天気・気圧", `<form class="stack" id="weatherForm">
    <div class="fieldGrid">
      <label>天気<select name="weather">${options(choices.map(v=>[v,v || "—"]),page.weather || "")}</select></label>
      <label>気圧（hPa）<input name="pressure" type="number" min="800" max="1100" step="any" inputmode="decimal" placeholder="例 1013" value="${esc(page.pressure_hpa)}"></label>
    </div>
    <div class="fieldGrid">
      <label>観測地点<input name="site" maxlength="100" list="places" placeholder="例 京都市" autocomplete="off" value="${esc(page.location_name)}"></label>
      <datalist id="places">${previous ? options([[previous.location_name,previous.location_name]],"") : ""}</datalist>
      <label>観測時刻（日本時間）<input type="time" name="time" value="${esc(page.pressure_time)}"></label>
    </div>
    <p class="hint">気圧は海面気圧を入力してください。前日差を出すには、同じ地点と取得元で、前日と同じ時台に観測した値を使います。</p>
    <div class="serviceLine"><p class="muted" id="weatherMsg">${esc(status)}</p>
    ${hasService && day === today() ? `<button class="secondary" type="button" id="fetchWeather">${icon("refresh",16)}${esc(state.profile.location_name)}の天気を取得</button>` : ""}</div>
    <div class="dialogError" role="alert"></div>
    <div class="buttonRow"><button class="quiet" type="button" id="clearWeather">空欄に戻す</button>
    <button class="primary">${icon("check",17)}日記に反映</button></div>
  </form>`);
  const form = $("#weatherForm");
  const {weather, pressure, site, time} = form.elements;
  let observed = null, edited = false;
  let editCount = 0;
  function invalidate() { observed = null; edited = true; editCount++; }
  weather.onchange = () => { editCount++; };
  for (const input of [pressure,site,time]) input.oninput = invalidate;
  $("#clearWeather").onclick = () => {
    weather.value = pressure.value = site.value = time.value = "";
    invalidate();
  };
  const fetchBtn = $("#fetchWeather");
  if (fetchBtn) fetchBtn.onclick = async () => {
    fetchBtn.disabled = true;
    const before = editCount;
    const message = $("#weatherMsg");
    message.textContent = "観測値を確認しています…";
    try {
      const reading = await api("/settings/weather");
      if (form !== $("#weatherForm") || !modal.open) return;
      if (editCount !== before) {
        message.textContent = "取得中に手入力した内容を残しました。";
        return;
      }
      if (!reading.observed_at || reading.observed_at.slice(0,10) !== day) {
        throw Error("今日の観測時刻を確認できないため、反映しませんでした。");
      }
      if (![...weather.options].some(opt => opt.value === reading.weather)) weather.add(new Option(reading.weather, reading.weather));
      weather.value = reading.weather;
      site.value = reading.location_name;
      pressure.value = reading.pressure_hpa;
      time.value = reading.observed_at.slice(11,16);
      observed = reading;
      message.textContent = `OpenWeather ・ ${site.value}　${time.value} 観測`;
    } catch (error) {
      message.textContent = error.status === 502 ? "天気を取得できませんでした。手入力で記録できます。" : error.message;
    } finally { fetchBtn.disabled = false; }
  };
  form.onsubmit = event => {
    event.preventDefault();
    const pressure_hpa = pressure.value === "" ? null : Number(pressure.value);
    const location_name = site.value.trim() || null;
    const source = observed ? "openweather" : edited ? "manual" : page.pressure_source;
    const pressure_site = observed?.pressure_site || (edited ? location_name : page.pressure_site);
    editPage(day, {
      weather:weather.value || null, pressure_hpa,
      pressure_time:pressure_hpa == null ? null : time.value || null,
      pressure_source:pressure_hpa == null ? null : source,
      pressure_site:pressure_hpa == null ? null : pressure_site,
      location_name:weather.value || pressure_hpa != null ? location_name : null,
    });
    closeModal();
    syncMeasures();
  };
}
function pageOptions() {
  const day = state.day;
  const draft = state.drafts.has(day);
  const row = state.records.get(day);
  const legacy = row?.mood_score != null;
  const oldScale = row?.mood_label === "本人の記録" && Math.abs(row.mood_score) <= 2 ? "旧尺度（5段階）" : "旧尺度（−5〜＋5）";
  const canAnalyze = row?.diary_text.trim() && !draft && state.services.gemini;
  openModal(fullDay(day), `<div class="stack">
    <p class="muted">睡眠は起きた日の記録です。昨夜からの睡眠をこの日付に残せます。</p>
    ${legacy ? `<p>${oldScale}　${esc(row.mood_score)} ・ ${esc(row.mood_label || "出所不明")}<br><span class="hint">本人の気分（1〜10）とは別に保管します。</span></p>` : ""}
    ${row?.ai_summary ? `<h3>AIによる一日のまとめ</h3><p>${esc(row.ai_summary)}</p>${draft ? '<p class="hint">保存済みの本文に対するまとめです。</p>' : ""}` : ""}
    ${row && row.diary_text.trim() ? `<div class="serviceLine">
      ${canAnalyze ? `<button class="secondary" data-cmd="analyze">${icon("sparkles",17)}一日のまとめを${row.ai_summary ? "更新" : "作成"}</button>
      <p class="hint">この日の保存済み本文を Gemini に送信します。</p>` :
      `<p class="hint">${!state.services.gemini ? "Gemini 未接続のため、AIによるまとめは利用できません。" : "保存すると、更新した本文でまとめを作れます。"}</p>`}
    </div>` : ""}
    <div class="dialogError" role="alert"></div>
    <button class="rowLink" data-cmd="search">${icon("search")}日記を検索する${icon("right",16)}</button>
    <button class="rowLink" data-cmd="download-page">${icon("download")}この日の記録を保存（テキスト）</button>
    ${draft ? '<button class="rowLink danger" data-cmd="discard">下書きを破棄する</button>' : ""}
    ${row && !draft ? `<button class="rowLink danger" data-cmd="delete">${icon("trash")}この記録を削除する</button>` : ""}
  </div>`);
}
function confirmErase(removeEntry) {
  const day = state.day;
  const version = revision(state.records.get(day));
  const originalDraft = state.drafts.get(day);
  const name = removeEntry ? "記録を削除" : "下書きを破棄";
  openModal(dayText(day) + "の" + name, `<p>${removeEntry ? "この日の本文と気分・睡眠・天気の記録を削除します。元に戻せません。" :
    state.records.has(day) ? "入力中の内容を破棄し、前回保存した記録に戻します。" : "この日の入力中の内容を破棄します。"}</p>
    <div class="dialogError" role="alert"></div>
    <div class="buttonRow"><button class="secondary" data-cmd="close">キャンセル</button>
      <button class="primary destructive" id="confirmErase">${name}する</button></div>`, "smallDialog");
  $("#confirmErase").onclick = async event => {
    const btn = event.currentTarget;
    btn.disabled = true;
    try {
      if (state.busy.has(day)) throw Error("保存完了後にお試しください。");
      if (removeEntry) {
        const row = state.records.get(day);
        if (!row || revision(row) !== version) throw Error("記録が変更されたため削除を中止しました。");
        if (server || vault) {
          state.busy.add(day);
          try {
            await api(`/notebook/pages/${day}?version=${encodeURIComponent(row.updated_at)}`,"DELETE");
          } finally { state.busy.delete(day); }
        }
        else {
          if (revision(readKey(keyFor("entry",day))) !== revision(row)) throw Error("別の画面で変更されました。読み直してください。");
          localStorage.removeItem(keyFor("entry",day));
        }
        useRecord(day,null);
      }
      const currentDraft = state.drafts.get(day);
      if (currentDraft && currentDraft !== originalDraft) {
        // 通信待ちにダイアログを閉じ、書き直した場合は新しい下書きを残す。
        currentDraft.base = revision(state.records.get(day));
        persistDraft(day);
      } else removeDraft(day);
      state.errors.delete(day);
      if (btn.isConnected) closeModal();
      if (state.day === day) render();
      toast(dayText(day) + (removeEntry ? "の記録を削除しました。" : "の下書きを破棄しました。"));
    } catch (error) {
      btn.disabled = false;
      if (btn.isConnected && modal.open) modalError(error.message);
      else toast(error.message);
      if (state.day === day) updateStatus();
    }
  };
}
async function analyze(button) {
  const day = state.day, row = state.records.get(day);
  if (!row || state.drafts.has(day) || !state.services.gemini) return;
  button.disabled = true;
  button.textContent = "まとめています…";
  try {
    const result = asRecord(await api(`/entries/${row.id}/analysis?version=${encodeURIComponent(row.updated_at)}`,"POST"));
    if (state.records.get(day)?.updated_at === row.updated_at) useRecord(day,result);
    if (button.isConnected && modal.open) pageOptions();
    else toast(dayText(day) + "のまとめを作成しました。");
  } catch (error) {
    button.disabled = false;
    button.textContent = "もう一度試す";
    if (button.isConnected && modal.open) modalError(error.message);
    else toast(error.message);
  }
}
actions({
  weather:weatherModal, "page-options":pageOptions, discard:() => confirmErase(false),
  delete:() => confirmErase(true), analyze,
});
