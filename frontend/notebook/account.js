// サーバー版は、本人確認が終わるまで手帳や下書きを開かない。
const guestKey="hibi.guest.v1";
const tokenKey = "hibi.auth.v1";
let token = "", account = null;
function clearSession(discard=false) {
  sessionStorage.removeItem(tokenKey);
  for (const key of Object.keys(sessionStorage)) {
    if (discard && key.startsWith(storePrefix)) sessionStorage.removeItem(key);
  }
  document.body.replaceChildren();
  location.reload();
}
function signIn(register=false, warning="", reset=false) {
  const fresh=register||reset;
  document.body.classList.add("locked");
  const panel = $("#loginPanel");
  panel.hidden = false;
  panel.innerHTML = `<div class="brand">${icon("brand",30)}日々のノート</div>
    <h1>${reset?"パスワードの再設定":register?"自分の手帳をつくる":"ログイン"}</h1>
    <p class="muted">${reset?"設定で発行した使い切りの復旧コードが必要です。":register?"登録後、設定から復旧コードを発行してください。ユーザー名とパスワードは忘れないように控えてください。":"自分の日記を開いて、続きを書きましょう。"}</p>
    ${server?"":'<p class="hint">このブラウザ専用です。保存した日記と用件を暗号化します。サーバー版とは同期しません。</p>'}
    <form class="stack" id="credentials">
    <label>ユーザー名<input name="username" autocomplete="username" required pattern="[A-Za-z0-9_\\-]{3,40}" maxlength="40" autocapitalize="none" placeholder="半角英数字・_・- で3〜40文字"></label>
    ${reset?'<label>復旧コード<input name="code" autocapitalize="none" autocomplete="off" required pattern="[a-fA-F0-9]{32}"></label>':""}
    <label>${reset?"新しい":""}パスワード<input type="password" name="password" minlength="10" maxlength="128" required autocomplete="${fresh?'new':'current'}-password" placeholder="10文字以上"></label>
    ${fresh?'<label>パスワードを再入力<input name="confirm" type="password" autocomplete="new-password" required></label>':""}
    <div id="loginError" role="alert" class="danger">${esc(warning)}</div>
    <button class="primary" type="submit">${reset?"変更してログイン画面へ":register?"登録して手帳を開く":"ログイン"}</button>
    </form><button class="textButton" id="switchAuth">${fresh?"ログインに戻る":"初めての方はこちら · 新規登録"}</button>
    ${fresh?"":'<button class="textButton" id="forgot">パスワードを忘れた方</button><button class="secondary" hidden id="googleAuth">Google でログイン</button>'}
    ${server?"":'<button id="guest" class="quiet">以前の手帳を開く（共有・暗号化なし）</button>'}`;
  if($("#guest"))$("#guest").onclick=()=>{sessionStorage.setItem(guestKey,"1"); location.reload();};
  $("#switchAuth").onclick=()=>signIn(!fresh);
  if(!fresh){
    $("#forgot").onclick=()=>signIn(false,"",true);
    const google=$("#googleAuth");
    if(server && !window.notebookRequest){
      google.onclick=()=>location.assign("/auth/google/start");
      api("/auth/google/status").then(data=>google.hidden=!data.enabled).catch(()=>{});
    }
  }
  const form=$("#credentials");
  form.onsubmit=async event=>{
    event.preventDefault();
    const {username,password,confirm}=form.elements;
    if(fresh && password.value!==confirm.value){
      $("#loginError").textContent="パスワードが一致しません。";return;
    }
    for(const b of $$("button",panel)) b.disabled=true;
    try {
      if(reset){
        const code=form.elements.code.value.toLowerCase();
        if(server)await api("/auth/reset","POST",{username:username.value,code,password:password.value});
        else await unlockLocal(username.value.toLowerCase(),password.value,false,code);
        return signIn(false,"変更しました。新しいパスワードでログインし、復旧コードを再発行してください。");
      }
      if(!server){
        await unlockLocal(username.value.toLowerCase(),password.value,register);
        password.value="";
        return await startNotebook();
      }
      const reply=await api(register?"/auth/register":"/auth/login","POST",{username:username.value,password:password.value});
      if(reply.token)sessionStorage.setItem(tokenKey,reply.token);
      password.value="";
      await startNotebook();
    } catch(error){
      $("#loginError").textContent=error.message;
      for(const b of $$("button",panel)) b.disabled=false;
    }
  };
}
async function startNotebook(){
  if(!server && !vault){
    try { if(sessionStorage.getItem(guestKey)!=="1")return signIn(); }
    catch { return signIn(false,"このブラウザでは保存が制限されています。通常のブラウザで開いてください。"); }
  }
  if(server){
    try {
      if(window.notebookRequest){
        token=sessionStorage.getItem(tokenKey)||"";
        if(!token)return signIn();
      }else{
        sessionStorage.removeItem(tokenKey);
        if(location.search==="?login=failed"){
          history.replaceState(null,"",location.pathname);
          return signIn(false,"Google でログインできませんでした。もう一度お試しください。");
        }
      }
      account=await api("/auth/me");
    } catch(error){
      if(error.status===401) return signIn();
      return signIn(false,error.message);
    }
  }
  if(account){
    storePrefix="hibi.techo.v1:"+(server?"server":"vault")+":user-"+account.id+":";

    $("#loginPanel").hidden=true;
    $("#loginPanel").replaceChildren();
    document.body.classList.remove("locked");
    if(server){
      function checkExpiry(){
        const remaining=account.expires*1000-Date.now();
        if(remaining<=0)return clearSession();
        setTimeout(checkExpiry,Math.min(86400000,remaining));
      }
      checkExpiry();
      document.addEventListener("visibilitychange",()=>{
        if(!document.hidden)api("/auth/me").catch(()=>{});
      });
    }
  }
  greet();
  await loadData();
}
let endAll=false;
const loginChannel=server && !window.notebookRequest && window.BroadcastChannel ? new BroadcastChannel("hibi.session") : null;
if(loginChannel)loginChannel.onmessage=e=>{if(account && e.data===account.binding)clearSession(true);};
actions({ "leave-guest":()=>{sessionStorage.removeItem(guestKey);location.reload();}, logout:()=>commands["confirm-end"](false),
  "logout-all":()=>commands["confirm-end"](true),
  "confirm-end":async(all)=>{
  endAll=all;
  if(state.drafts.size || state.busy.size){
    openModal("ログアウトする前に",'<p>保存前の内容があります。ログアウトするとこのタブの下書きは消えます。</p><div class="buttonRow"><button class="secondary" data-cmd="drafts">下書きを確認</button><button class="primary" data-cmd="end-session">破棄してログアウト</button></div>');
  }else await commands["end-session"]();
}, "end-session":async()=>{
  if(vault)return clearSession(true);
  try{await api(endAll?"/auth/logout-all":"/auth/logout","POST",{});}
  catch(error){if(error.status!==401)return toast("ログアウトできません。接続を確認してください。");}
  loginChannel?.postMessage(account.binding);
  clearSession(true);
}});
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload();});
actions({recovery:()=>{
  openModal("復旧コードを発行",`<form id="issueCode" class="stack">
    <p>以前のコードは無効になります。コードは他人に教えないでください。</p>
    <label>現在のパスワード<input required type="password" autocomplete="current-password"></label>
    <p class="dialogError danger" role="alert"></p><button class="primary">発行する</button></form>`);
  const form=$("#issueCode");
  form.onsubmit=async event=>{
    event.preventDefault();
    const password=$("input",form).value;
    $("input",form).value="";
    $("button",form).disabled=true;
    try{
      const {code}=vault ? await issueLocalRecovery(password) : await api("/auth/recovery","POST",{password});
      if(!modal.open || !form.isConnected)return;
      openModal("使い切りの復旧コード",`<p>この画面を閉じると再表示できません。安全な場所に保存してください。</p>
        <code id="issuedCode">${esc(code)}</code><button id="saveCode" class="secondary">テキストで保存</button>`);
      $("#saveCode").onclick=()=>download(code,"text/plain","hibi-recovery.txt");
      modal.addEventListener("close",()=>$("#issuedCode")?.parentElement.replaceChildren(),{once:true});
    }catch(e){if(form.isConnected)modalError(e.message);}
    finally{$("button",form).disabled=false;}
  };
}});
