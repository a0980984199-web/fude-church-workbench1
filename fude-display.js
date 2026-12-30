/* Local non-personal display preference and clear sync status classification. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else {root.FudeDisplay=api;api.mount(root.document,()=>root.localStorage);}
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const KEY='fude-display-font-v1';
 const size=value=>value==='large'?'large':'normal';
 const classify=text=>/^未同步|失敗|衝突|暫停|錯誤|無法|未完成|尚未初始化|重新登入|離線/.test(String(text))?'attention':/尚未同步|待儲存|正在|等候/.test(String(text))?'pending':'normal';
 function mount(doc,storageGetter){
  const btn=doc?.getElementById('displaySize'),html=doc?.documentElement;
  if(!btn||!html)return;
  let pref='normal';try{pref=size(storageGetter().getItem(KEY));}catch{}
  function render(){html.dataset.fudeFont=pref;btn.textContent=pref==='large'?'恢復一般文字':'放大文字';btn.setAttribute('aria-pressed',String(pref==='large'));}
  btn.onclick=()=>{pref=pref==='large'?'normal':'large';try{storageGetter().setItem(KEY,pref);}catch{}render();};
  render();
 }
 return {KEY,size,classify,mount};
});
