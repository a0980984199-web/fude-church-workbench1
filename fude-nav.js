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
 document.querySelector('header').insertAdjacentHTML('afterend','<div id="notice25">V25 私人測試 · 請勿輸入真實個資 <button type="button">體驗登入</button></div>');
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
