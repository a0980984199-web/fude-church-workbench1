/* V17: read-only personal dashboard from the already authorized workspace snapshot. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;else root.FudeHome=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const fullRoles=new Set(['admin','pastor','deacon','staff','local']);
 const norm=x=>typeof x==='string'?x.trim().replace(/\s+/g,' ').toLowerCase():'';
 const text=x=>typeof x==='string'?x:'';
 const array=x=>Array.isArray(x)?x:[];
 const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)?x:{};
 const sameName=(x,y)=>Boolean(norm(y))&&norm(x)===norm(y);
 const validDate=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 function todayTaipei(now=new Date()){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
 }
 function addDays(date,n){return new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);}
 function nextSunday(date){return addDays(date,(7-new Date(date+'T00:00:00Z').getUTCDay())%7);}
 function quarterKey(date){return date.slice(0,4)+'-Q'+Math.ceil(Number(date.slice(5,7))/3);}
 function displayDate(date){return validDate(date)?date.slice(0,4)+'/'+date.slice(5,7)+'/'+date.slice(8,10)+'（'+['日','一','二','三','四','五','六'][new Date(date+'T00:00:00Z').getUTCDay()]+'）':'';}
 function choices(state){
  const people=array(state?.people),counts=new Map();
  for(const p of people){const n=norm(p?.name);if(n)counts.set(n,(counts.get(n)||0)+1);}
  return people.filter(p=>p&&!p.archived&&norm(p.name)&&counts.get(norm(p.name))===1)
   .map(p=>text(p.name)).sort((a,b)=>a.localeCompare(b,'zh-Hant'));
 }
 // Read-only checks: a completed checklist is not a publication or human confirmation.
 function buildReadiness(state,date){
  const roleList=array(state.roles).filter(r=>r&&r.active),people=array(state.people).filter(Boolean);
  const roster=object(object(state.weeks)[date]),roles=new Map(roleList.map(r=>[r.id,r]));
  const allNames=Object.values(roster).flatMap(a=>array(a).map(norm).filter(Boolean));
  let required=0,filled=0;const rosterIssues=[];
  if(!roleList.length)rosterIssues.push('尚未設定啟用崗位');
  for(const r of roleList){
   const label=text(r.name)||'未命名崗位',count=Number.isInteger(+r.count)&&+r.count>=1&&+r.count<=20?+r.count:1;
   const names=array(roster[r.id]);required+=count;let missing=0;
   for(let i=0;i<count;i++){
    const name=text(names[i]).trim();
    if(!name){missing++;continue;}
    filled++;
    const matches=people.filter(p=>sameName(p.name,name)),person=matches.length===1?matches[0]:null;
    if(!person||!person.active||person.archived||!array(person.roles).includes(r.id))rosterIssues.push(label+'：'+name+'（姓名或服事資格待核對）');
    if(person&&array(state.absences).some(a=>a?.date===date&&(a.personId?a.personId===person.id:sameName(a.person,name))))rosterIssues.push(label+'：'+name+'（已請假）');
    if(allNames.filter(n=>n===norm(name)).length>1)rosterIssues.push(label+'：'+name+'（同日重複安排）');
   }
   if(missing)rosterIssues.push(label+' 缺 '+missing+' 人');
   if(names.slice(count).some(n=>norm(n)))rosterIssues.push(label+' 超過設定人數');
  }
  for(const [rid,names] of Object.entries(roster))if(!roles.has(rid)&&array(names).some(n=>norm(n)))rosterIssues.push('停用或未辨識崗位仍有排班');
  const plan=object(object(state.worshipPlans)[quarterKey(date)]),week=object(object(plan.weeks)[date]);
  const songIssues=[],seen=new Set();let songsFilled=0;
  for(const [slot,label,type] of [['fast','快歌','fast'],['taiwanese','台語','taiwanese'],['slow1','慢歌 1','slow'],['slow2','慢歌 2','slow']]){
   const id=week[slot],matches=array(plan.songs).filter(s=>s&&s.id===id&&norm(s.title)),song=matches.length===1?matches[0]:null;
   if(!song){songIssues.push(label+' 尚未安排或歌曲已不存在');continue;}
   songsFilled++;
   if(song.type!==type)songIssues.push(label+' 的歌曲類型待核對');
   const n=norm(song.title);if(seen.has(n))songIssues.push(label+' 重複曲目');seen.add(n);
  }
  const bulletin=object(object(state.bulletins)[date]),bulletinIssues=[];
  const fields=[['title','證道主題'],['scripture','證道經文']];
  for(const [field,label] of fields)if(!norm(bulletin[field]))bulletinIssues.push(label+' 尚未填寫');
  const checks=[
   {key:'schedule',label:'主日輪值',summary:filled+' / '+required+' 格已安排',issues:rosterIssues},
   {key:'worship',label:'敬拜歌單',summary:songsFilled+' / 4 首已安排',issues:songIssues},
   {key:'bulletin',label:'週報基本資料',summary:(fields.length-bulletinIssues.length)+' / '+fields.length+' 欄已填',issues:bulletinIssues}
  ];
  return {checks,complete:checks.filter(c=>!c.issues.length).length};
 }
 // Meeting task filters use the same exact-owner convention as the personal dashboard.
 function filterTasks(tasks,options={}){
  const today=options.today||todayTaipei(),status=options.status||'open',dept=options.dept||'',
   query=norm(options.query),mine=options.mine===true,identity=options.identity||'';
  const items=array(tasks).filter(t=>t&&typeof t==='object');
  const open=items.filter(t=>t.status!=='已完成');
  const overdue=t=>t.status!=='已完成'&&validDate(t.due)&&t.due<today;
  const incomplete=t=>t.status!=='已完成'&&(!norm(t.owner)||!validDate(t.due));
  const matching=items.filter(t=>{
   if(status==='open'&&t.status==='已完成'||status==='done'&&t.status!=='已完成'||status==='overdue'&&!overdue(t)||status==='incomplete'&&!incomplete(t))return false;
   if(dept&&t.dept!==dept||mine&&!sameName(t.owner,identity))return false;
   return !query||[t.title,t.owner,t.dept].some(v=>norm(v).includes(query));
  }).sort((a,b)=>Number(a.status==='已完成')-Number(b.status==='已完成')||
   (validDate(a.due)?a.due:'9999-12-31').localeCompare(validDate(b.due)?b.due:'9999-12-31')||
   text(a.title).localeCompare(text(b.title),'zh-Hant'));
  return {items:matching,open:open.length,overdue:open.filter(overdue).length,incomplete:open.filter(incomplete).length,done:items.length-open.length};
 }
 function buildDashboard(state,options={}){
  state=object(state);
  const role=options.role||'',full=fullRoles.has(role),calendar=full&&options.calendarAvailable!==false;
  const local=role==='local',today=todayTaipei(options.now??new Date()),sunday=nextSunday(today),end60=addDays(today,59),end30=addDays(today,29);
  const identity=text(local?options.localName:options.identity).trim();
  const matches=array(state.people).filter(p=>p&&sameName(p.name,identity));
  const ambiguous=matches.length>1,identified=Boolean(norm(identity))&&!ambiguous;
  const person=matches.length===1?matches[0]:null;
  const roles=new Map(array(state.roles).filter(Boolean).map(r=>[r.id,r]));
  const assignments=[];
  if(identified){
   for(const [date,week] of Object.entries(object(state.weeks))){
    if(!validDate(date)||date<today)continue;
    const slots=[];
    for(const [id,names] of Object.entries(object(week))){
     if(!array(names).some(n=>sameName(n,identity)))continue;
     const r=roles.get(id);
     slots.push({label:text(r?.name)||'未辨識崗位',warning:!r||r.active===false||array(names).filter(n=>sameName(n,identity)).length>1});
    }
    if(!slots.length)continue;
    const absent=role!=='member'&&array(state.absences).some(a=>a?.date===date&&(a.personId&&person?.id?a.personId===person.id:sameName(a?.person,identity)));
    assignments.push({date,slots,needsReview:absent||slots.length>1||slots.some(s=>s.warning)});
   }
  }
  assignments.sort((a,b)=>a.date.localeCompare(b.date));
  const inPeriod=assignments.filter(x=>x.date<=end60);
  const result={role,full,calendar,local,today,sunday,identity,ambiguous,identified,
   group:full&&identified?text(person?.group):'',next:assignments[0]??null,assignments:inPeriod.slice(0,5),assignmentCount:inPeriod.length};
  if(!full)return result; // Never put full-role-only content into a restricted-role view model.
  result.readiness=buildReadiness(state,sunday);
  const sundayWeek=object(object(state.weeks)[sunday]);
  result.team=[...roles.values()].filter(r=>r.active).map(r=>({
    name:text(r.name),people:array(sundayWeek[r.id]).map(n=>text(n).trim()).filter(Boolean)
  }));
  const tasks=[];
  function pushTask(t,source,eventId=''){
   if(!identified||!t||!sameName(t.owner,identity)||t.status==='已完成'||!text(t.title).trim())return;
   const due=validDate(t.due)?t.due:'';
   tasks.push({id:text(t.id),title:text(t.title),source,eventId,due,overdue:Boolean(due&&due<today),status:text(t.status)||'待處理'});
  }
  array(state.tasks).forEach(t=>pushTask(t,text(t?.dept)||'執事會'));
  const events=[];
  if(calendar){
   for(const [id,event] of Object.entries(object(state.calendarEvents))){
    if(!event||!validDate(event.date))continue;
    const end=validDate(event.endDate)&&event.endDate>=event.date?event.endDate:event.date;
    // Outstanding assigned tasks remain visible even after the event ends.
    Object.values(object(event.tasks)).forEach(t=>pushTask(t,text(event.title)||'教會行事曆',id));
    if(end<today||event.date>end30||!text(event.title).trim())continue;
    events.push({id,date:event.date,endDate:end,title:text(event.title),startTime:event.allDay?'':text(event.startTime),allDay:Boolean(event.allDay),place:text(event.place),mine:identified&&sameName(event.owner,identity)});
   }
  }
  tasks.sort((a,b)=>(a.due||'9999-12-31').localeCompare(b.due||'9999-12-31')||a.title.localeCompare(b.title,'zh-Hant'));
  events.sort((a,b)=>Math.max(Date.parse(a.date),Date.parse(today))-Math.max(Date.parse(b.date),Date.parse(today))||(a.startTime||'').localeCompare(b.startTime||'')||a.title.localeCompare(b.title,'zh-Hant'));
  result.taskCount=tasks.length;result.overdueCount=tasks.filter(t=>t.overdue).length;result.tasks=tasks.slice(0,4);
  result.eventCount=events.length;result.events=events.slice(0,4);
  const plan=object(object(state.worshipPlans)[quarterKey(sunday)]);
  const songs=new Map(array(plan.songs).filter(Boolean).map(song=>[song.id,text(song.title)]));
  const week=object(object(plan.weeks)[sunday]);
  result.songs=[['fast','快歌'],['taiwanese','台語'],['slow1','慢歌 1'],['slow2','慢歌 2']].map(([id,label])=>({label,title:songs.get(week[id])||''}));
  const bulletin=object(object(state.bulletins)[sunday]);
  result.bulletin={exists:Object.hasOwn(object(state.bulletins),sunday),title:text(bulletin.title),scripture:text(bulletin.scripture)};
  return result;
 }
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const btn=(action,label,date='',id='',extra='')=>'<button type="button" class="home-link '+extra+'" data-home-action="'+esc(action)+'"'+(date?' data-home-date="'+esc(date)+'"':'')+(id?' data-home-id="'+esc(id)+'"':'')+'>'+esc(label)+' <span aria-hidden="true">›</span></button>';
 function dateTitle(date){return esc(displayDate(date));}
 function renderReadiness(m){
  const r=m.readiness;if(!r)return '';
  return '<article class="home-card readiness-card"><div class="home-card-head"><h3>本週主日整備</h3><span class="home-count">'+esc(displayDate(m.sunday))+'</span></div>'+
   '<div class="readiness-summary"><strong>'+r.complete+' / '+r.checks.length+'</strong><span>項資料檢查通過</span></div>'+
   '<div class="readiness-track" role="progressbar" aria-label="主日資料檢查" aria-valuemin="0" aria-valuemax="'+r.checks.length+'" aria-valuenow="'+r.complete+'"><span style="width:'+Math.round(100*r.complete/r.checks.length)+'%"></span></div>'+
   '<div class="readiness-list">'+r.checks.map(c=>'<div class="readiness-item"><div><strong>'+esc(c.label)+'</strong><small>'+esc(c.summary)+'</small>'+
    (c.issues.length?'<details><summary>'+c.issues.length+' 項待確認</summary><ul>'+c.issues.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>':'<span class="readiness-ok">資料檢查通過</span>')+'</div>'+
    '<button type="button" class="home-link" data-readiness-action="'+esc(c.key)+'" data-readiness-date="'+esc(m.sunday)+'">查看</button></div>').join('')+'</div>'+
   '<p class="home-note">僅檢查已登記資料；實際人員確認、講道內容及週報校稿仍需負責同工確認。</p></article>';
 }
 function render(model,localChoices=[],version=0){
  const m=model;
  const who=m.identity?'<h2>'+esc(m.identity)+'，平安！</h2>':'<h2>平安！</h2>';
  const localSelect=m.local?'<label class="home-preview-label">本機預覽身分<select id="homePreviewName" class="input" aria-label="本機預覽身分"><option value="">選擇同工</option>'+localChoices.map(n=>'<option value="'+esc(n)+'"'+(n===m.identity?' selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>':'';
  const summary='<div class="home-hero"><div class="home-hero-main"><span class="home-date">'+dateTitle(m.today)+' · 台灣時間</span>'+who+'<p>同心服事，在愛中彼此建立。'+(m.group?' <span class="home-group">'+esc(m.group)+'</span>':'')+'</p></div><div class="home-hero-tools">'+(m.local?localSelect:btn('refresh','更新資料'))+'<small>'+ (m.local?'本機預覽，不代表登入身分':version>0?'目前已載入版本 '+esc(version):'尚無已載入的共用資料')+'</small></div></div>';
  let issue='';
  if(m.ambiguous)issue='<p class="home-warning" role="status">名單中有同名資料，暫不比對個人服事及待辦；請管理員核對姓名。</p>';
  else if(!m.identified)issue='<p class="home-empty">'+(m.local?'請選擇上方的本機預覽身分，查看個人服事。':'目前無法辨識登入姓名，請向管理員核對；仍可查看完整班表。')+'</p>';
  const upcoming=m.next?'<div class="home-next"><span class="home-kicker">下次服事'+(m.next.date===m.today?' · 今天':'')+'</span><h3>'+dateTitle(m.next.date)+'</h3><div class="home-chips">'+m.next.slots.map(s=>'<span class="home-chip">'+esc(s.label)+'</span>').join('')+'</div>'+(m.next.needsReview?'<p class="home-warning">此安排可能有請假、重複崗位或停用崗位，請向負責同工確認。</p>':'')+'</div>':'<p class="home-empty">'+(m.identified?'目前沒有找到符合登入姓名的未來輪值；若你有服事安排，請確認班表姓名是否相同。':'尚未顯示個人輪值。')+'</p>';
  const other=m.assignments.filter(a=>a.date!==m.next?.date);
  const service='<article class="home-card home-service"><div class="home-card-head"><h3>我的服事</h3><span class="home-count">60 天內 '+m.assignmentCount+' 場</span></div>'+issue+upcoming+
   (other.length?'<div class="home-list">'+other.map(a=>'<div class="home-list-row"><div><strong>'+dateTitle(a.date)+'</strong><small>'+esc(a.slots.map(s=>s.label).join('、'))+(a.needsReview?' · 待核對':'')+'</small></div>'+btn('schedule','查看',a.date)+'</div>').join('')+'</div>':'')+
   '<div class="home-card-foot">'+btn('schedule','查看主日輪值',m.next?.date||m.sunday)+(m.assignmentCount>m.assignments.length?'<small>另有 '+(m.assignmentCount-m.assignments.length)+' 場，請查看完整輪值。</small>':'')+'</div><p class="home-note">依完整登入姓名比對，實際服事以最新輪值表為準。</p></article>';
  let cards=service;
  if(m.full){
   cards+='<section class="sunday26" tabindex="-1" aria-label="主日專區"><div class="sunTitle"><h2>'+(m.today===m.sunday?'今天主日':'主日專區')+'</h2><strong>'+dateTitle(m.sunday)+'</strong></div>'+
    '<article class="home-card"><div class="home-card-head"><h3>服事團隊</h3>'+btn('schedule','查看輪值表',m.sunday)+'</div><div class="team26">'+
    array(m.team).map(r=>'<div><span>'+esc(r.name)+'</span><strong>'+esc(r.people.join('、')||'待安排')+'</strong></div>').join('')+'</div></article>';
   cards+='<article class="home-card"><div class="home-card-head"><h3>本週敬拜歌單</h3><span class="home-count">'+esc(m.sunday.slice(5).replace('-','/'))+' 主日</span></div><div class="home-song-list">'+m.songs.map(s=>'<div><span>'+esc(s.label)+'</span><strong>'+esc(s.title||'未安排')+'</strong></div>').join('')+'</div><div class="home-card-foot">'+btn('worship','查看本季歌單',m.sunday)+'</div></article>';
   cards+='<article class="home-card"><div class="home-card-head"><h3>本週週報</h3><span class="home-count">'+esc(m.sunday.slice(5).replace('-','/'))+' 主日</span></div>'+
    (m.bulletin.exists?'<div class="home-bulletin"><strong>'+esc(m.bulletin.title||'尚未填寫證道主題')+'</strong><p>'+esc(m.bulletin.scripture||'尚未填寫經文')+'</p></div>':'<p class="home-empty">本週週報尚未建立。</p>')+
    '<div class="home-card-foot">'+btn('bulletin','開啟本週週報',m.sunday)+'</div></article>';
   cards+=renderReadiness(m)+'</section>';
   cards+='<article class="home-card"><div class="home-card-head"><h3>我的待辦</h3><span class="home-count">'+m.taskCount+' 件未完成</span></div>'+
    (m.overdueCount?'<p class="home-warning">'+m.overdueCount+' 件已逾期</p>':'')+
    (m.tasks.length?'<div class="home-list">'+m.tasks.map(t=>'<div class="home-list-row"><div><strong>'+esc(t.title)+'</strong><small>'+esc(t.source)+' · '+esc(t.due?displayDate(t.due):'未設定期限')+(t.overdue?' · 逾期':'')+'</small></div>'+btn(t.eventId?'calendar':'meetings','查看','',t.eventId||t.id)+'</div>').join('')+'</div>':'<p class="home-empty">'+(m.identified?'沒有以你的姓名登記的未完成事項。':'尚未比對個人待辦。')+'</p>')+
    '<div class="home-card-foot">'+btn('meetings','查看執事會追蹤')+'</div></article>';
   if(m.calendar)cards+='<article class="home-card"><div class="home-card-head"><h3>近期教會行程</h3><span class="home-count">30 天內 '+m.eventCount+' 場</span></div>'+
    (m.events.length?'<div class="home-list">'+m.events.map(e=>'<div class="home-list-row"><div><strong>'+esc(e.title)+(e.mine?' · 我負責':'')+'</strong><small>'+dateTitle(e.date)+(e.endDate!==e.date?' ～ '+dateTitle(e.endDate):'')+' · '+esc(e.allDay?'全天':e.startTime||'時間未設定')+(e.place?' · '+esc(e.place):'')+'</small></div>'+btn('calendar','查看','',e.id)+'</div>').join('')+'</div>':'<p class="home-empty">未來 30 天沒有已登記的行程。</p>')+
    '<div class="home-card-foot">'+btn('calendar','查看完整行事曆')+'</div></article>';

  }
  return summary+'<div class="jump26">'+(m.full?'<button type="button" id="sun26">主日專區　↓</button>':btn('schedule','本週輪值',m.sunday))+'<button type="button" id="easy26">簡易模式</button></div><div class="home-grid">'+cards+'</div>';
 }
 return {todayTaipei,addDays,nextSunday,quarterKey,displayDate,validDate,choices,buildDashboard,render,filterTasks};
});
