// 従来のStreamlit経由では、ブラウザから非公開のAPIホストに直接接続しない。
(() => {
  "use strict";
  const pending = [];
  let active = null;
  let ready = false;
  let sequence = 0;
  const session = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
  function post(type, params) {
    parent.postMessage({isStreamlitMessage:true, type:"streamlit:"+type, ...params}, location.origin);
  }
  function send() {
    if (active || !pending.length || !ready) return;
    active = pending.shift();
    active.timeout = setTimeout(() => {
      const current = active;
      active = null;
      current.reject(Error("接続を確認し、もう一度お試しください。"));
      send();
    }, 42000);
    post("setComponentValue",{dataType:"json",value:active.value});
  }
  window.addEventListener("message", event => {
    if (event.source !== parent || event.origin !== location.origin || event.data?.type !== "streamlit:render") return;
    const result = event.data.args?.response;
    if (!ready) {
      ready = true;
      post("setFrameHeight",{height:window.innerHeight});
    }
    if (active && result?.id === active.value.id) {
      clearTimeout(active.timeout);
      if (result.status >= 200 && result.status < 300) active.resolve(result.body);
      else {
        const error = Error(typeof result.body?.detail === "string" ? result.body.detail : "記録を確認できません。入力と接続をご確認ください。");
        error.status = result.status;
        active.reject(error);
      }
      active = null;
    }
    send();
  });
  window.notebookRequest = (path,method,data,token) => new Promise((resolve,reject) => {
    const value = {id:session+"-"+(++sequence),path,method,data,token};
    pending.push({value,resolve,reject});
    send();
  });
  post("componentReady",{apiVersion:1});
})();
