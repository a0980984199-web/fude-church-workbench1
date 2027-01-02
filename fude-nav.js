(()=>{
const art={
 home:'M3 10 12 3l9 7v11h-7v-7h-4v7H3Z',
 schedule:'M3 6h18v15H3ZM7 3v6m10-6v6M3 11h18m-13 5 3 2 5-4',
 calendar:'M3 6h18v15H3ZM7 3v5m10-5v5M3 11h18M8 15h1m4 0h2m-7 3h1',
 more:'M3 5h7l2 3h9v12H3ZM4 11h16',
 me:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0Z',
 worship:'M9 17V5l11-2v12M9 8l11-2M9 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm11-2a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
 bulletin:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'};
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+art[k]+'"/></svg>';
const nav=moreViews.parentElement,tab=k=>nav.querySelector('[data-v="'+k+'"]');
for(const [k,label] of Object.entries({home:'首頁',schedule:'輪值',calendar:'教會'})){
 const b=tab(k);b.firstChild.textContent='';b.insertAdjacentHTML('afterbegin','<span class="wide25">'+({home:'我的服事',schedule:'主日輪值',calendar:'教會行事曆'})[k]+'</span><span class="mini25">'+icon(k)+label+'</span>');
}
const me=document.createElement('button');me.id='me25';me.type='button';me.innerHTML=icon('me')+'我的';nav.append(me);
const panel=document.createElement('dialog');panel.id='profile25';panel.setAttribute('aria-label','我的設定');
panel.innerHTML='<form method="dialog"><strong>我的設定</strong><button class="btn secondary">關閉</button></form><h2></h2><button type="button" class="btn" id="size25"></button><button type="button" class="btn secondary" id="mine25">查看我的服事</button>';
$('workArea').append(panel);
const size=()=>$('size25').textContent=$('displaySize').textContent;
$('size25').onclick=()=>{$('displaySize').click();size()};
$('mine25').onclick=()=>{panel.close();openView('home');document.querySelector('.home-service')?.scrollIntoView({block:'start'})};
me.onclick=()=>{toggleViews(false);size();panel.querySelector('h2').textContent=document.querySelector('.home-hero h2')?.textContent||'平安！';panel.showModal()};
if($('demoLoginStart')){
 document.body.classList.add('demo25');
 const tools=document.querySelector('.workbench-utility');tools.before($('localSaveStatus'));
 panel.append(tools,$('backupPanel'));
 $('demoLoginStart').addEventListener('click',()=>{panel.close();window.scrollTo(0,0)});
 document.querySelector('header').insertAdjacentHTML('afterend','<div id="notice25">V26 私人測試 · 請勿輸入真實個資 <button type="button">體驗登入</button></div>');
 $('notice25').querySelector('button').onclick=()=>$('demoLoginStart').click();
}
const intro=document.createElement('div');intro.className='intro25';
intro.innerHTML='<small>福德浸信會　 /　 2027</small><strong>安息與恩典</strong><span>同心同行，在愛中彼此建立。</span>';
$('home').prepend(intro);
function shortcuts(){
 const card=document.querySelector('.home-service');if(!card)return;
 const keys=['schedule','worship','bulletin','calendar'].filter(k=>!tab(k).hidden);
 const old=$('quick25');if(old?.dataset.keys===keys.join())return;
 old?.remove();if(keys.length<2)return;
 const box=document.createElement('div');box.id='quick25';box.dataset.keys=keys.join();
 for(const k of keys){const b=document.createElement('button');b.type='button';b.innerHTML=icon(k)+({schedule:'主日輪值',worship:'敬拜歌單',bulletin:'週報編輯',calendar:'行事曆'})[k];b.onclick=()=>openView(k);box.append(b)}
 card.after(box);
}
new MutationObserver(shortcuts).observe($('homeContent'),{childList:true});
new MutationObserver(shortcuts).observe(nav,{subtree:true,attributes:true,attributeFilter:['hidden']});shortcuts();
})();
toggleViews(false);

(()=>{
const root=document.documentElement;
let easy=false;
try{easy=localStorage.getItem('fude-easy26')==='1'}catch{}
function paint(){
 root.classList.toggle('easy26',easy);
 const b=$('easy26');if(!b)return;
 b.setAttribute('aria-pressed',String(easy));b.textContent=easy?'回到完整模式':'簡易模式';
}
$('homeContent').addEventListener('click',e=>{
 if(e.target.id==='easy26'){
  easy=!easy;paint();try{localStorage.setItem('fude-easy26',easy?'1':'0')}catch{}
 }
 if(e.target.id==='sun26'){
  const section=document.querySelector('.sunday26');
  section?.focus({preventScroll:true});section?.scrollIntoView({block:'start'});
 }
});
new MutationObserver(paint).observe($('homeContent'),{childList:true});paint();
const banner=document.querySelector('.intro25');
const slides=[...banner.childNodes];let index=0,posters=[];
const controls=document.createElement('div');controls.className='pager26';banner.after(controls);
function draw(){
 banner.replaceChildren();controls.replaceChildren();
 if(!index)banner.append(...slides);
 else{const img=document.createElement('img');img.src=posters[index-1];img.alt='活動海報 '+index;banner.append(img)}
 if(posters.length){
  for(let n=0;n<=posters.length;n++){
   const b=document.createElement('button');b.textContent=n?'海報 '+n:'主題';
   b.setAttribute('aria-pressed',String(index===n));b.onclick=()=>{index=n;draw();controls.children[n].focus()};controls.append(b)
  }
 }
}
if($('demoLoginStart')){
 const box=document.createElement('details');box.className='poster26';
 box.innerHTML='<summary>預覽活動海報</summary><p>選 1–3 張 JPG、PNG 或 WebP，每張最多 5 MB。只在這個分頁預覽，重新整理後清除。</p><input type="file" multiple accept="image/jpeg,image/png,image/webp" aria-label="選擇活動海報"><p role="status"></p><button type="button" class="btn secondary">清除海報</button>';
 $('profile25').append(box);
 const input=box.querySelector('input'),status=box.querySelector('[role=status]');
 const clear=()=>{posters.forEach(url=>URL.revokeObjectURL(url));posters=[];index=0;draw();input.value='';status.textContent='已清除預覽'};
 box.querySelector('button').onclick=clear;
 input.onchange=async()=>{
  const files=[...input.files];if(!files.length)return;
  if(files.length>3||files.some(f=>!['image/jpeg','image/png','image/webp'].includes(f.type)||f.size>5242880)){status.textContent='請確認張數、格式和檔案大小。';return}
  const urls=files.map(f=>URL.createObjectURL(f));input.disabled=true;box.querySelector('button').disabled=true;
  try{await Promise.all(urls.map(url=>{const img=new Image();img.src=url;return img.decode()}));clear();posters=urls;index=1;draw();status.textContent='預覽已更新';$('profile25').close();openView('home')}
  catch{urls.forEach(url=>URL.revokeObjectURL(url));status.textContent='圖片無法開啟，請重新選擇。'}
  finally{input.disabled=false;box.querySelector('button').disabled=false}
 };
}
})();
