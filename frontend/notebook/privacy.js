const legalHTML=`<div class="policies">
<details><summary>プライバシーポリシー（試用版）</summary>
<p>日々のノートは、認証・保存・同期・振り返りのために、利用者が登録した情報を使います。試用期間中は機微な実データの入力を避けてください。</p>
<p>単体版はこのブラウザで保存します。以前の共有手帳と書き出したファイルは暗号化されません。通常手帳の本文・健康記録・用件・地域はサーバーに保存され、管理者が読める形式です。下書きは端末内に残ることがあります。</p>
<p>暗号化手帳は保存前に端末で暗号化し、サーバーに合言葉を送りません。利用者ID、通信日時、データ量は隠れません。端末の不正利用や配信プログラムの改変までは防げません。</p>
<p>サーバー版はユーザー名、パスワードのハッシュ、認証済みメール、またはGoogleの識別子から作るIDを管理します。認証Cookieは最終利用から30日です。メール送信事業者に宛先と確認コードを渡します。</p>
<p>通常手帳で相談すると、質問と選択した記録の一部がGoogle Geminiに送られます。一日のまとめでは当日の本文を送ります。天気取得時は地域や座標をOpenWeatherへ送ります。各社のサービスでは国外で情報を処理する場合があります。</p>
<p>保存した記録は削除するまで残ります。端末の書き出しデータはご自身で管理してください。退会、バックアップの保持期限、管理者の連絡先は一般公開前に確定します。試用中の問い合わせは招待元にお願いします。</p></details>
<details><summary>利用規約（試用版）</summary>
<p>個人の記録と振り返りを目的とする試用サービスです。本人の記録を扱い、第三者の権利を侵害する投稿、不正アクセス、認証情報の共有、運営を妨げる行為は禁止します。</p>
<p>日記の権利は利用者に帰属します。サービス提供に必要な範囲で保存・処理します。AIの回答には誤りがあり得ます。集計や回答は医療上の診断に使えません。</p>
<p>試用中は機能変更・停止やデータ消失の可能性があります。重要な記録をバックアップし、合言葉と復旧コードを安全に保管してください。規約の重要な変更は適用前にお知らせします。</p></details></div>`;

const emailResetHTML=`<details class="policies"><summary>メールで再設定コードを受け取る</summary>
<form id="mailReset" class="stack"><label>ユーザー名<input required name="mailUser" autocomplete="username"></label>
<label>確認済みメール<input required name="email" type="email" autocomplete="email"></label>
<button class="secondary">コードを送信</button><p role="status"></p></form></details>`;

function bindReset(){
  const form=$("#mailReset");
  form.onsubmit=async e=>{
    e.preventDefault();
    const payload=Object.fromEntries(new FormData(form));
    $("button",form).disabled=true;
    try{
      await api("/auth/email/request","POST",{username:payload.mailUser,email:payload.email});
      $("#credentials [name=username]").value=payload.mailUser;
      $("p",form).textContent="登録情報が一致すれば届きます。15分以内に下の復旧コード欄に入力してください。";
    }catch(error){$("p",form).textContent=error.message;}
    finally{$("button",form).disabled=false;}
  };
}

function securitySettings(){
  const mail=account.username.startsWith("google:")?"":account.email?`<p>確認済み　${esc(account.email)}</p>`:
    account.email_enabled?'<button class="secondary" data-cmd="email-bind">復旧用メールを確認</button>':'<p class="hint">メール送信は運営者側で未設定です。復旧コードを保管してください。</p>';
  return `<div class="settingSection"><h2>手帳の保護</h2>
    <p class="hint">${vault?"暗号化手帳を使用中。合言葉はログイン用の復旧コードやメールでは戻せません。":"通常手帳の内容はサーバー管理者が読める形式です。暗号化手帳は別冊で、既存の記録は移りません。"}</p>
    ${window.notebookRequest?"暗号化手帳はブラウザ直結版で利用できます。":`<button class="secondary" data-cmd="switch-book">${vault?"手帳をロック":account.sealed?"暗号化手帳を開く":"暗号化手帳を作る"}</button>`}
    ${mail}</div>`;
}

actions({
  "switch-book":()=>{
    if(state.drafts.size || state.busy.size)return toast("切り替える前に下書きを保存してください。");
    if(!account.sealed)location.hash="create-private";
    location.reload();
  },
  "email-bind":()=>{
    openModal("復旧用メール",`<form id="verifyEmail" class="stack"><p>確認後のアドレス変更は未対応です。ご本人専用のメールを指定してください。</p>
      <label>メールアドレス<input name="email" type="email" required autocomplete="email"></label>
      <label>現在のパスワード<input name="password" type="password" autocomplete="current-password" required></label>
      <button class="primary">確認コードを送信</button></form>
      <form id="checkEmail" class="stack"><label>確認コード（15分間有効）<input name="code" autocomplete="one-time-code" required maxlength="32"></label>
      <button class="secondary">登録を完了</button></form><p class="dialogError" role="status"></p>`);
    for(const [id,path] of [["verifyEmail","start"],["checkEmail","confirm"]]){
      const form=$("#"+id);
      form.onsubmit=async e=>{
        e.preventDefault();
        const payload=Object.fromEntries(new FormData(form));
        if(path==="start")form.elements.password.value="";
        $("button",form).disabled=true;
        try{
          await api("/auth/email/"+path,"POST",payload);
          if(path==="start")modalError("確認コードを送信しました。");
          else{account=await api("/auth/me");closeModal();render();toast("メールを確認しました。");}
        }catch(error){modalError(error.message);}
        finally{$("button",form).disabled=false;}
      };
    }
    modal.addEventListener("close",()=>{$("#checkEmail")?.reset();$("#verifyEmail")?.reset();},{once:true});
  }
});

function unlockPanel(create){
  document.body.classList.add("locked");
  const panel=$("#loginPanel");
  panel.hidden=false;
  panel.innerHTML=`<div class="brand">${icon("brand",30)}日々のノート</div>
    <h1>暗号化手帳を${create?"作成":"開く"}</h1>
    <p>日記・気分・睡眠・用件を端末で暗号化し、別冊として同期します。AI送信と天気の自動取得は無効です。</p>
    <p class="hint">ログインとは異なる長い合言葉を使ってください。忘れた場合は運営者も復元できません。</p>
    <form id="unlockBook" class="stack">
    <label>手帳の合言葉<input name="phrase" type="password" required minlength="14" maxlength="256" autocomplete="off"></label>
    ${create?'<label>もう一度入力<input name="again" type="password" required autocomplete="off"></label>':""}
    <p role="alert" class="danger"></p><button class="primary">${create?"新しい別冊を作成":"暗号化手帳を開く"}</button></form>
    <button class="textButton" id="ordinary">通常手帳を開く（サーバーで読める形式）</button>
    <button class="quiet" data-cmd="end-session">ログアウト</button>`;
  $("#ordinary").onclick=enterBook;
  const form=$("#unlockBook");
  form.onsubmit=async e=>{
    e.preventDefault();
    const pass=form.elements.phrase.value;
    if(create && pass!==form.elements.again.value){$("p",form).textContent="合言葉が一致しません。";return;}
    for(const b of $$("button",panel))b.disabled=true;
    try{
      await unlockLocal("sealed-"+account.id,pass,create);
      account.sealed=true;
      form.reset();
      await enterBook();
    }catch(error){
      $("p",form).textContent=error.message.includes("ユーザー名または")?"合言葉を確認してください。":error.message;
      for(const b of $$("button",panel))b.disabled=false;
    }
  };
}
