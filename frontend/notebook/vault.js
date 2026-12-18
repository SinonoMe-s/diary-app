// 単体版の保存済みページと用件はアカウントごとに暗号化する。
// パスワードも復号鍵もストレージに保存しない。
let vault = null;
const encoder = new TextEncoder();
const randomBytes = n => crypto.getRandomValues(new Uint8Array(n));
async function unlockLocal(name,password,create) {
  if(!crypto.subtle) throw Error("暗号化に対応したブラウザで開いてください。");
  const storageKey="hibi.private.v1:"+name;
  const raw=localStorage.getItem(storageKey);
  if(create && raw)throw Error("このユーザー名は使われています。");
  const denied="ユーザー名またはパスワードを確認してください。";
  if(!create && !raw)throw Error(denied);
  const salt=raw ? new Uint8Array(JSON.parse(raw).salt) : randomBytes(16);
  const seed=await crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);
  const key=await crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",iterations:600000,salt},seed,
    {name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
  const config=iv=>({name:"AES-GCM",iv,additionalData:encoder.encode(storageKey)});
  async function read(raw) {
    const record=JSON.parse(raw);
    const bytes=Uint8Array.from(atob(record.data),c=>c.charCodeAt(0));
    const clear=await crypto.subtle.decrypt(config(new Uint8Array(record.iv)),key,bytes);
    return JSON.parse(new TextDecoder().decode(clear));
  }
  async function commit(data,base) {
    const iv=randomBytes(12);
    const bytes=new Uint8Array(await crypto.subtle.encrypt(config(iv),key,encoder.encode(JSON.stringify(data))));
    let binary="";
    for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
    if(localStorage.getItem(storageKey)!==base)throw Error("別のタブで変更されました。再試行してください。");
    localStorage.setItem(storageKey,JSON.stringify({salt:[...salt],iv:[...iv],data:btoa(binary)}));
  }
  if(create)await commit({entries:{},tasks:{}},null);
  else try{await read(raw);}catch{throw Error(denied);}
  let queue=Promise.resolve();
  async function execute(path,method,payload) {
    const base=localStorage.getItem(storageKey);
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
  account={username:name,id:[...salt].join("-")};
}
