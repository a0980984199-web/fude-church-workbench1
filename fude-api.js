(() => {
  const {projectUrl='',publishableKey=''}=window.FUDE_CONFIG||{};
  const url=projectUrl.trim().replace(/\/$/,'');
  const key=publishableKey.trim();
  const configured=/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url)&&key.startsWith('sb_publishable_');
  const storageKey='fude-v7-session:'+url;
  let session;
  try {session=JSON.parse(sessionStorage.getItem(storageKey));} catch {}
  let refreshing;
  let enrollmentVerified=false;
  const nameKey='fude-name-session:'+url+':'+new URL('./',location.href).pathname;
  function readName(storage) {
    try {return JSON.parse(storage.getItem(nameKey));} catch {return null;}
  }
  let nameSession=session?null:(readName(sessionStorage)||readName(localStorage));

  function clearName() {
    for(const storage of [sessionStorage,localStorage]) {
      try {
        storage.removeItem(nameKey);
      } catch {}
    }
    nameSession=null;
  }
  function nameAccess(action,payload={},accessToken) {
    return request('/rest/v1/rpc/fude_name_access',{action,payload},accessToken);
  }
  async function securityReady(force=false) {
    if(enrollmentVerified&&!force)return true;
    enrollmentVerified=false;
    try{
      const status=await nameAccess('security_status');
      enrollmentVerified=status?.inviteRequired===true&&status.version===16;
      return enrollmentVerified;
    }catch(error){
      if([401,403,404].includes(error.status)||['42501','PGRST202'].includes(error.code))return false;
      throw error;
    }
  }
  async function requireEnrollment(force=false) {
    if(!await securityReady(force)){
      throw Object.assign(new Error('安全登入升級尚未完成。請聯絡管理員；舊版姓名登入不再用於此版本。'),{status:403});
    }
  }
  async function request(path, data, accessToken) {
    if(!configured) throw new Error('請先設定教會的 Supabase 專案。');
    const headers={apikey:key,'Content-Type':'application/json'};
    if(accessToken) headers.Authorization='Bearer '+accessToken;
    let response;
    try {
      response=await fetch(url+path,{method:'POST',headers,body:JSON.stringify(data),cache:'no-store',
        referrerPolicy:'no-referrer',signal:AbortSignal.timeout?.(15000)});
    } catch {
      throw new Error('目前連不上共用資料，請確認網路後再試。');
    }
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
    hasSession:()=>Boolean(session||nameSession),
    isNameSession:()=>Boolean(nameSession&&!session),
    securityReady,
    // Recovery is restricted to an explicitly remembered name session. A digest
    // binds the tab journal to that exact session without storing its credential.
    async draftBinding(){
      if(session||!nameSession||!crypto.subtle)return '';
      try {
        if(readName(localStorage)?.token!==nameSession.token)return '';
        const value=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(url+'|'+nameSession.token));
        return [...new Uint8Array(value)].map(x=>x.toString(16).padStart(2,'0')).join('');
      }catch{return '';}
    },
    async loginName(name,remember,invite) {
      await requireEnrollment(true);
      const data=await nameAccess('open',{name,remember,invite:String(invite||'').trim().toLowerCase()});
      if(!data?.token) throw new Error('沒有收到登入資料，請再試一次。');
      clearName();
      nameSession={token:data.token,name:data.name};
      try {(remember?localStorage:sessionStorage).setItem(nameKey,JSON.stringify(nameSession));}
      catch {}
    },
    async loginAdmin(email,password) {
      const data=await request('/auth/v1/token?grant_type=password',{email,password});
      clearName();keep(data);
    },
    async logout() {
      if(nameSession&&!session) {
        try {await nameAccess('logout',{token:nameSession.token});} finally {clearName();}
        return;
      }
      try {if(session) await request('/auth/v1/logout?scope=local',{},await token());} finally {keep(null);clearName();}
    },
    async admin(action,payload={}) {
      return nameAccess(action,payload,await token());
    },
    async workspace(action,payload={}) {
      if(nameSession&&!session) {
        try {await requireEnrollment(action==='status');return await nameAccess(action,{...payload,token:nameSession.token});}
        catch(error) {
          if(action==='status'&&(error.status===401||error.status===403||error.code==='42501')) clearName();
          throw error;
        }
      }
      const path='/rest/v1/rpc/fude_workbench';
      try {return await request(path,{action,payload},await token());}
      catch(error) {if(error.status!==401) throw error;return request(path,{action,payload},await token(true));}
    },
    publicProgress:link_key=>request('/rest/v1/rpc/fude_public_progress',{link_key})
  };
})();
