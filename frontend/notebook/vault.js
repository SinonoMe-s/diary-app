// 単体版の保存済みページと用件はアカウントごとに暗号化する。
// パスワードも復号鍵もストレージに保存しない。
let vault = null;
const encoder = new TextEncoder();
const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
let issueLocalRecovery;
async function vaultKey(password,salt,exportable=false) {
  const seed=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);
  return crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:600000,salt},seed,
    {name:"AES-GCM",length:256},exportable,["encrypt","decrypt"]);
}
async function unlockLocal(name,password,create,resetCode="") {
  if(!crypto.subtle) throw Error("暗号化に対応したブラウザで開いてください。");
  const storageKey="hibi.private.v1:"+name;
  let version=0;
  async function fetchBook(){
    if(!server)return localStorage.getItem(storageKey);
    const book=await api("/auth/sealed");
    version=book.version;
    return book.blob;
  }
  async function saveBook(base,value){
    if(server){
      await api("/auth/sealed","PUT",{version,blob:value});
      return;
    }
    if(localStorage.getItem(storageKey)!==base)throw Error("別のタブで変更されました。再試行してください。");
    localStorage.setItem(storageKey,value);
  }
  const raw=await fetchBook();
  if(create && raw)throw Error("このユーザー名は使われています。");
  const denied="ユーザー名またはパスワードを確認してください。";
  if(!create && !raw)throw Error(denied);
  const salt=raw && !resetCode ? new Uint8Array(JSON.parse(raw).salt) : randomBytes(16);
  const key=await vaultKey(password,salt);
  const config=iv=>({name:"AES-GCM",iv,additionalData:encoder.encode(storageKey)});
  async function read(raw,reader=key) {
    const record=JSON.parse(raw);
    const bytes=Uint8Array.from(atob(record.data),c=>c.charCodeAt(0));
    const clear=await crypto.subtle.decrypt(config(new Uint8Array(record.iv)),reader,bytes);
    return JSON.parse(new TextDecoder().decode(clear));
  }
  async function commit(data,base) {
    const iv=randomBytes(12);
    const bytes=new Uint8Array(await crypto.subtle.encrypt(config(iv),key,encoder.encode(JSON.stringify(data))));
    let binary="";
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    await saveBook(base,JSON.stringify({recovery:base && !resetCode ? JSON.parse(base).recovery : undefined,salt:[...salt],iv:[...iv],data:btoa(binary)}));
  }
  if(resetCode){
    let data;
    try{
      const record=JSON.parse(raw);
      const wrapping=await vaultKey(resetCode,new Uint8Array(record.salt));
      const unwrapped=await crypto.subtle.decrypt(config(new Uint8Array(record.recovery.iv)),wrapping,new Uint8Array(record.recovery.wrapped));
      const oldKey=await crypto.subtle.importKey("raw",unwrapped,"AES-GCM",false,["decrypt"]);
      data=await read(raw,oldKey);
    }catch{throw Error("ユーザー名と復旧コードを確認してください。");}
    return commit(data,raw);
  }
  if(!server)issueLocalRecovery=async current=>{
    const base=await fetchBook();
    const candidate=await vaultKey(current,salt,true);
    try{await read(base,candidate);}catch{throw Error("現在のパスワードを確認してください。");}
    const code=Array.from(randomBytes(16),n=>n.toString(16).padStart(2,"0")).join("");
    const wrapping=await vaultKey(code,salt);
    const iv=randomBytes(12);
    const wrapped=await crypto.subtle.encrypt(config(iv),wrapping,await crypto.subtle.exportKey("raw",candidate));
    if(localStorage.getItem(storageKey)!==base)throw Error("記録が変更されました。もう一度お試しください。");
    localStorage.setItem(storageKey,JSON.stringify({...JSON.parse(base),recovery:{iv:[...iv],wrapped:[...new Uint8Array(wrapped)]}}));
    return {code};
  };
  if(create)await commit({entries:{},tasks:{}},null);
  else try{await read(raw);}catch{throw Error(denied);}
  let queue=Promise.resolve();
  async function execute(path,method,payload) {
    const base=await fetchBook();
    const db=await read(base);
    const url=new URL(path,"https://local.invalid");
    const id=url.pathname.split("/").pop();
    if(url.pathname==="/entries"){
      const day=url.searchParams.get("start_date");
      return Object.values(db.entries).filter(r=>!day || r.entry_date===day);
    }
    if(path==="/notebook/tasks")return Object.values(db.tasks);
    const conflict=()=>{throw Object.assign(Error("別の画面で変更されています。"),{status:409});};
    let result;
    if(path.startsWith("/notebook/pages/")){
      const current=db.entries[id];
      const version=method==="DELETE"?url.searchParams.get("version"):payload.expected_updated_at;
      if((current?.updated_at??null)!==version)conflict();
      if(method==="DELETE")delete db.entries[id];
      else{
        const time=tokyo().slice(0,23);
        const updated_at=current?.updated_at>=time?new Date(Date.parse(current.updated_at+"Z")+1).toISOString().slice(0,23):time;
        result={...editorFields(payload),id,entry_date:id,created_at:current?.created_at||time,updated_at,
          sleep_hours:payload.sleep_minutes==null?null:payload.sleep_minutes/60};
        db.entries[id]=result;
      }
    }else if(path.startsWith("/notebook/tasks/")){
      const current=db.tasks[id];
      const version=method==="DELETE"?Number(url.searchParams.get("version")):payload.version;
      if((current?.version??0)!==version)conflict();
      if(method==="DELETE")delete db.tasks[id];
      else result=db.tasks[id]={...payload,id,version:version+1};
    }else throw Error("単体版では利用できません。");
    await commit(db,base);
    return result;
  }
  vault=(...args)=>{
    const job=queue.then(()=>execute(...args));
    queue=job.catch(()=>{});
    return job;
  };
  if(server)return;
  window.addEventListener("storage",event=>{
    if(event.key===storageKey && JSON.parse(event.newValue)?.salt?.join("-")!==account.id)clearSession(true);
  });
  account={username:name,id:[...salt].join("-")};
}
