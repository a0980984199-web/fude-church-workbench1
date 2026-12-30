/* V19: private single-use link, no new backend permission or session mechanism. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FudeAccess=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const validName=name=>typeof name==='string'&&name.trim().length>=1&&name.trim().length<=80&&!/[\u0000-\u001f\u007f]/.test(name);
 const validCode=code=>typeof code==='string'&&/^[0-9a-f]{32}$/i.test(code);
 function makeInviteLink(href,name,code){
  if(!validName(name)||!validCode(code))throw new Error('登入連結資料不完整，請重新產生。');
  const u=new URL('./',href);
  if(!['https:','http:'].includes(u.protocol))throw new Error('登入網址不正確。');
  u.search='';u.hash=new URLSearchParams({'fude-login':'1',name:name.trim(),invite:code.toLowerCase()}).toString();
  return u.href;
 }
 function readInvite(hash){
  const raw=String(hash||'').replace(/^#/,'');
  const p=new URLSearchParams(raw);
  if(!p.has('fude-login'))return {kind:'none'};
  if(Array.from(p.keys()).length!==3||p.getAll('fude-login').length!==1||p.get('fude-login')!=='1'||p.getAll('name').length!==1||p.getAll('invite').length!==1||!validName(p.get('name'))||!validCode(p.get('invite')))return {kind:'invalid'};
  return {kind:'valid',name:p.get('name').trim(),code:p.get('invite').toLowerCase()};
 }
 function loginError(error){
  if(error?.code==='PGRST202')return '登入服務尚未啟用，請聯絡管理員。';
  if(/安全登入升級尚未完成/.test(error?.message||''))return error.message;
  if(error?.status===401||error?.status===403||error?.code==='42501')return '這個登入連結或驗證碼可能已使用、過期或失效。請向管理員索取新的連結。';
  return error?.message||'無法登入，請稍後再試。';
 }
 return {makeInviteLink,readInvite,validName,validCode,loginError};
});
