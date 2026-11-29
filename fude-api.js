(() => {
  const {projectUrl='',publishableKey=''}=window.FUDE_CONFIG||{};
  const url=projectUrl.trim().replace(/\/$/,'');
  const key=publishableKey.trim();
  const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)&&key.startsWith('sb_publishable_');
  const storageKey='fude-v7-session:'+url;
  let session;
  try {session=JSON.parse(sessionStorage.getItem(storageKey));} catch {}
  let refreshing;
  async function request(path, data, accessToken) {
    if(!configured) throw new Error('請先設定教會的 Supabase 專案。');
    const headers={apikey:key,'Content-Type':'application/json'};
    if(accessToken) headers.Authorization='Bearer '+accessToken;
    const response=await fetch(url+path,{method:'POST',headers,body:JSON.stringify(data),cache:'no-store',referrerPolicy:'no-referrer'});
    const body=await response.json().catch(()=>null);
    if(!response.ok) {
      const error=new Error(body?.msg||body?.message||body?.error_description||'連線失敗');
      error.status=response.status;
      error.code=body?.error_code||body?.code;
      throw error;
    }
    return body;
  }
  function keep(data) {
    session=data?.access_token?{access:data.access_token,refresh:data.refresh_token,expires:Date.now()+data.expires_in*1000}:null;
    try {
      if(session) sessionStorage.setItem(storageKey,JSON.stringify(session));
      else sessionStorage.removeItem(storageKey);
    } catch {}
  }
  async function token(force=false) {
    if(!session) throw new Error('請先登入。');
    if(!force&&session.expires>Date.now()+30000) return session.access;
    if(!refreshing) refreshing=request('/auth/v1/token?grant_type=refresh_token',{refresh_token:session.refresh})
      .then(data=>{keep(data);return session.access;})
      .catch(error=>{if(error.status>=400&&error.status<500) keep(null);throw error;})
      .finally(()=>{refreshing=null;});
    return refreshing;
  }
  window.fudeApi={
    configured,
    hasConfig:Boolean(url||key),
    hasSession:()=>Boolean(session),
    async login(email,password) {keep(await request('/auth/v1/token?grant_type=password',{email,password}));},
    async signup(email,password) {
      const back=new URL('./',location.href);
      return request('/auth/v1/signup?redirect_to='+encodeURIComponent(back.href),{email,password});
    },
    async logout() {
      try {if(session) await request('/auth/v1/logout?scope=local',{},await token());} finally {keep(null);}
    },
    async workspace(action,payload={}) {
      const path='/rest/v1/rpc/fude_workbench';
      try {return await request(path,{action,payload},await token());}
      catch(error) {if(error.status!==401) throw error;return request(path,{action,payload},await token(true));}
    },
    publicProgress:link_key=>request('/rest/v1/rpc/fude_public_progress',{link_key})
  };
})();
