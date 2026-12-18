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
function signIn(register=false, warning="") {
  document.body.classList.add("locked");
  const panel = $("#loginPanel");
  panel.hidden = false;
  panel.innerHTML = `<div class="brand">${icon("brand",30)}日々のノート</div>
    <h1>${register?"自分の手帳をつくる":"ログイン"}</h1>
    <p class="muted">${register?"ユーザー名とパスワードは忘れないように控えてください。":"自分の日記を開いて、続きを書きましょう。"}</p>
    ${server?"":'<p class="hint">このブラウザ専用です。保存した日記と用件を暗号化します。サーバー版とは同期しません。</p>'}
    <form class="stack" id="credentials">
    <label>ユーザー名<input name="username" autocomplete="username" required pattern="[A-Za-z0-9_\\-]{3,40}" maxlength="40" autocapitalize="none" placeholder="半角英数字・_・- で3〜40文字"></label>
    <label>パスワード<input type="password" name="password" minlength="10" maxlength="128" required autocomplete="${register?'new':'current'}-password" placeholder="10文字以上"></label>
    ${register?'<label>パスワードを再入力<input name="confirm" type="password" autocomplete="new-password" required></label>':""}
    <div id="loginError" role="alert" class="danger">${esc(warning)}</div>
    <button class="primary" type="submit">${register?"登録して手帳を開く":"ログイン"}</button>
    </form><button class="textButton" id="switchAuth">${register?"ログインに戻る":"初めての方はこちら · 新規登録"}</button>
    ${server?"":'<button id="guest" class="quiet">以前の手帳を開く（共有・暗号化なし）</button>'}`;
  if($("#guest"))$("#guest").onclick=()=>{sessionStorage.setItem(guestKey,"1"); location.reload();};
  $("#switchAuth").onclick=()=>signIn(!register);
  const form=$("#credentials");
  form.onsubmit=async event=>{
    event.preventDefault();
    const {username,password,confirm}=form.elements;
    if(register && password.value!==confirm.value){
      $("#loginError").textContent="パスワードが一致しません。";return;
    }
    for(const b of $$("button",panel)) b.disabled=true;
    try {
      if(!server){
        await unlockLocal(username.value.toLowerCase(),password.value,register);
        password.value="";
        return await startNotebook();
      }
      const reply=await api(register?"/auth/register":"/auth/login","POST",{username:username.value,password:password.value});
      sessionStorage.setItem(tokenKey,reply.token);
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
      token=sessionStorage.getItem(tokenKey)||"";
      if(!token)return signIn();
      account=await api("/auth/me");
    } catch(error){
      if(error.status===401) return clearSession();
      return signIn(false,error.message);
    }
  }
  if(account){
    storePrefix="hibi.techo.v1:"+(server?"server":"vault")+":user-"+account.id+":";

    $("#loginPanel").hidden=true;
    $("#loginPanel").replaceChildren();
    document.body.classList.remove("locked");
    if(server)setTimeout(clearSession,Math.max(0,account.expires*1000-Date.now()));
  }
  greet();
  await loadData();
}
actions({ "leave-guest":()=>{sessionStorage.removeItem(guestKey);location.reload();}, logout:async()=>{
  if(state.drafts.size || state.busy.size){
    openModal("ログアウトする前に",'<p>保存前の内容があります。ログアウトするとこのタブの下書きは消えます。</p><div class="buttonRow"><button class="secondary" data-cmd="drafts">下書きを確認</button><button class="primary" data-cmd="end-session">破棄してログアウト</button></div>');
  }else await commands["end-session"]();
}, "end-session":async()=>{
  if(vault)return clearSession(true);
  try{await api("/auth/logout","POST",{});}
  catch(error){if(error.status!==401)return toast("ログアウトできません。接続を確認してください。");}
  clearSession(true);
}});
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload();});
