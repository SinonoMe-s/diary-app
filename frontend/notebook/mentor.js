function clearAnswer() {
  state.requestId++;
  state.asking = false;
  state.answer = null;
}
const questions = {
  sleep:"睡眠が短かった日には、どんなことを書いていた？",
  pressure:"気圧が低めの日に感じていたことを読み返したい。",
  delta:"気圧が下がった日は、どんなふうに過ごしていた？",
  weather:"雨の日に書いたことを教えて。",
};
const localFilters = {
  sleep:{label:"睡眠が6時間未満の日",test:p => p.value!=null && p.value < 360},
  pressure:{label:"気圧が1013 hPa未満の日",test:p => p.value!=null && p.value < 1013},
  delta:{label:"気圧が下がった日",test:p => p.value!=null && p.value < 0},
  weather:{label:"雨の日",test:p => /雨/.test(p.value || "")},
};
function selectedRows() {
  return periodRows().filter(row => state.chosen.has(row.entry_date));
}
function chooseSources() {
  const rows = periodRows();
  const list = rows.map(row => `<div class="sourceChoice">
      <label><input type="checkbox" name="picked" value="${row.entry_date}" ${state.chosen.has(row.entry_date)?"checked":""}>
      <span><b>${dayText(row.entry_date)}（${weekday(row.entry_date)}）</b>
        ${row.self_mood != null? "気分 " + row.self_mood : ""}
        <small>${esc(trimText(contentOf(row),56))}</small></span></label>
      ${row.diary_text.trim() ? `<details><summary>本文を確認</summary>
        <p class="extract">${esc([...row.diary_text].slice(0,2000).join(""))}</p></details>` : '<small>本文なし・グラフのみ</small>'}
    </div>`).join("");
  openModal("参照する記録を選ぶ", `<p class="muted">${periodText()}</p>
    <p class="hint">${state.services.gemini ? "選択した保存済みの本文（各日先頭2,000文字）と日付・気分・比較項目を、質問を送るときだけ Gemini に共有します。本文のない日はグラフにのみ使います。" : "選択した日の保存済みの記録を、この端末で読み返します。外部送信はありません。"}</p>
    <div class="selectAll">
      <button class="textButton" data-cmd="choose-all">すべて選択</button>
      <button class="textButton" data-cmd="choose-none">すべて解除</button>
    </div><div class="choiceList">${list}</div>
    <div class="selectionFoot"><span id="choiceCount"></span><button class="primary" data-cmd="set-choices">選択を反映</button></div>`,"choiceModal");
  $(".choiceList").onchange = countChoices;
  countChoices();
}
function countChoices() {
  $("#choiceCount").textContent = $$('input[name="picked"]:checked').length + "日を選択中";
}
function selectAll(on) {
  for (const box of $$('input[name="picked"]')) box.checked = on;
  countChoices();
}
function setChoices() {
  const dates = $$('input[name="picked"]:checked').map(el => el.value);
  if (dates.length !== state.chosen.size || dates.some(d => !state.chosen.has(d))) {
    state.chosen = new Set(dates);
    clearAnswer();
    chartPage = 0;
  }
  closeModal();
  renderMentor();
}
function citedHTML(answer) {
  if (!answer) return "";
  const points = answer.points || [];
  return `<section class="answer" aria-live="polite">
    <div class="subhead"><h2>${answer.gemini ? "メンターから" : "記録の抜粋"}</h2>
      <small>${esc(answer.gemini ? "Gemini" : "端末内の検索")}</small></div>
    <p class="asked">${esc(answer.question)}</p>
    ${answer.error ? `<p class="danger">${esc(answer.error)}</p>` : ""}
    ${points.length ? points.map(p => `<div class="citation">
      ${p.note ? `<p class="note">${esc(p.note)}</p>` : ""}
      <blockquote>${esc(p.quote)}</blockquote>
      ${datedButton(p.day, `${icon("book",16)}${dayText(p.day)}（${weekday(p.day)}）の日記へ${icon("right",14)}`,"textButton")}
      </div>`).join("") : !answer.error ? `<p class="blank">${answer.gemini ?
        "選んだ本文から、出典を確認できる回答は得られませんでした。" : "選んだ日の本文に一致する箇所がありません。参照する日か検索語を変えてみてください。"}</p>` : ""}
    ${answer.gemini && points.length ? '<p class="hint">原文に一致する引用を表示しています。解釈はAIによるもので、医学的な診断ではありません。</p>' : ""}
  </section>`;
}
function renderMentor() {
  const selected = selectedRows();
  const rows = periodRows();
  const withText = selected.filter(r => r.diary_text.trim());
  const stats = calculate(selected,state.metric);
  const online = state.services.gemini;
  const scope = selected.map(r=>r.entry_date+":"+r.updated_at).join("|");
  if (scope !== state.sourceKey) {
    state.sourceKey = scope;
    clearAnswer();
  }
  const title = metrics[state.metric].title;
  const hint = online ? "選んだ本文（各日先頭2,000文字）と日付・気分・比較項目だけを、質問と一緒に Gemini に送ります。" :
    server && vault ? "暗号化手帳はAIに送信しません。選んだ日記を端末内で検索できます。" : server ? "Gemini のキーが未設定です。選んだ本文をこの端末で検索し、該当する箇所を表示できます。" :
    "単体版は Gemini 未接続です。選んだ本文をこの端末で検索できます。外部送信はありません。";
  main.innerHTML = `<div class="mentor">
    ${periodHeader("メンター")}
    <p class="mentorIntro">${esc(hint)}</p>
    ${rows.length ? `<div class="scopeTools">
      <div class="subhead"><h2>参照する記録<small>　${selected.length} / ${rows.length}日</small></h2>
        <button data-cmd="choose-sources" class="secondary">${icon("book",16)}${selected.length ? "選び直す" : "記録を選ぶ"}</button></div>
      ${selected.length ? `<div class="chosenDays">${selected.slice(0,6).map(r => datedButton(r.entry_date,shortDay(r.entry_date),"dayChip")).join("")}
        ${selected.length>6 ? `<button data-cmd="choose-sources" class="dayChip">ほか${selected.length-6}日</button>` : ""}</div>` :
        `<p class="muted">質問に使う日を、自分で選べます。下書きは含みません。</p>`}
    </div>
    <h3>気分と比べる項目</h3>
    ${metricButtons()}
    <div class="questionBlock">
      <label for="question">${online ? "聞きたいこと" : "本文から探す言葉"}</label>
      <textarea rows="2" id="question" maxlength="1200" placeholder="${online ? questions[state.metric] : "例　散歩、仕事、ほっとした"}"></textarea>
      <div class="buttonRow">
        <button class="textButton" data-cmd="suggest" ${state.asking ? "disabled" : ""}>${online ? "質問例を使う" : localFilters[state.metric].label}</button>
        <button class="primary" id="ask" data-cmd="ask" ${state.asking ? "disabled" : ""}>
          ${icon(online?"mentor":"search",17)}${state.asking ? "確認中…" : online ? "質問を送る" : "記録を探す"}</button>
      </div>
      ${selected.length && !withText.length ? '<p class="inlineTip">本文のある日を選ぶと、言葉を読み返せます。選択した数値は下のグラフで確認できます。</p>' : ""}
      <div id="mentorError" class="dialogError" role="alert"></div>
    </div>
    ${citedHTML(state.answer)}
    ${selected.length ? `<div class="subhead"><h2>参照した記録と気分</h2><small>${esc(title)} ・ ${selected.length}日</small></div>
      ${chart(stats)}${comparison(stats,false)}
      <div class="sourceList">${stats.points.slice().reverse().map(p=>listRow(p.day,p.row,dayDetails(p,state.metric))).join("")}</div>` : ""}` :
      `<div class="emptyReview">${icon("mentor",38)}<h2>この期間にはまだ記録がありません</h2>
        <p>本文を書いた日を選ぶと、元の日記を確認しながら読み返せます。</p>
        <div class="buttonRow">${state.records.size ? '<button class="secondary" data-cmd="last-record">最新の記録を見る</button>' : ""}
          <button class="primary" data-cmd="today">今日の記録へ</button></div></div>`}
  </div>`;
  const field = $("#question");
  if (field) {
    field.value = state.question;
    field.oninput = () => { state.question = field.value; };
  }
}
function localExcerpts(rows, query, filter = null) {
  const stats = calculate(rows,state.metric);
  const words = query.split(/[、,\s　]+/u).filter(Boolean).map(x=>x.toLocaleLowerCase());
  const results = [];
  for (const p of [...stats.points].reverse()) {
    const text = p.row.diary_text;
    if (!text.trim() || (filter && !filter.test(p))) continue;
    const at = filter ? 0 : words.map(w=>text.toLocaleLowerCase().indexOf(w)).filter(i=>i>=0).sort((a,b)=>a-b)[0];
    if (at == null) continue;
    const start = Math.max(0,at-45), end = Math.min(text.length,at+105);
    results.push({day:p.day,quote:(start?"…":"")+text.slice(start,end)+(end<text.length?"…":"")});
  }
  return results;
}
async function ask(filter = null) {
  if (state.asking) return;
  const rows = selectedRows();
  if (!rows.length) return chooseSources();
  if (!rows.some(r=>r.diary_text.trim())) {
    $("#mentorError").textContent = "本文のある日を選択してください。";
    return;
  }
  const question = filter ? filter.label : state.question.trim();
  if (!question) {
    $("#mentorError").textContent = state.services.gemini ? "質問を入力してください。" : "本文から探す言葉を入力してください。";
    $("#question").focus();
    return;
  }
  const requestId = ++state.requestId;
  const result = {question,gemini:state.services.gemini,points:[]};
  if (state.services.gemini) {
    state.asking = true;
    state.answer = null;
    renderMentor();
    try {
      const response = await api("/notebook/mentor","POST",{
        question,metric:state.metric,sources:rows.map(r=>({id:r.id,updated_at:r.updated_at})),
      });
      result.points = response.points.filter(p=> rows.some(r=>p.day===r.entry_date && p.quote?.trim() &&
        [...r.diary_text].slice(0,2000).join("").includes(p.quote)));
    } catch (error) { result.error = error.message; }
  } else {
    result.points = localExcerpts(rows,question,filter);
  }
  if (requestId !== state.requestId) return;
  state.asking = false;
  state.answer = result;
  if (state.tab === "mentor") {
    renderMentor();
    $(".answer")?.scrollIntoView({block:"start"});
  }
}
actions({
  "choose-sources":chooseSources,
  "choose-all":()=>selectAll(true), "choose-none":()=>selectAll(false), "set-choices":setChoices,
  ask:()=>ask(),
  suggest:()=>{
    if (!state.services.gemini) return ask(localFilters[state.metric]);
    state.question = questions[state.metric];
    $("#question").value = state.question;
    $("#question").focus();
  },
});
