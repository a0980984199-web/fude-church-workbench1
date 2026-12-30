/* V19: local-only backup examination. This module performs no storage or network operations. */
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FudeBackup=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const FORMAT='fude-workbench-backup-v1',MAX_BYTES=20*1024*1024;
 const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const string=v=>typeof v==='string';
 const id=v=>string(v)&&v.length>0&&v.length<=200;
 const nonempty=v=>string(v)&&v.trim().length>0;
 const date=v=>string(v)&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 const time=v=>string(v)&&/^([01]\d|2[0-3]):[0-5]\d$/.test(v);
 const strArray=v=>Array.isArray(v)&&v.every(string);
 const optional=(v,check)=>v===undefined||v===null||check(v);
 const uniqueIds=items=>items.every(x=>record(x)&&id(x.id))&&new Set(items.map(x=>x.id)).size===items.length;
 const allowedRoles=new Set(['local','admin','pastor','deacon','staff']);
 function check(ok,message){if(!ok)throw new Error(message);}
 function safeTree(root){
  let nodes=0;
  function visit(v,depth){
   check(++nodes<=500000&&depth<=25,'備份結構過大或過深。');
   if(v!==null&&typeof v==='object')for(const k of Object.keys(v)){
    check(!['__proto__','prototype','constructor'].includes(k),'備份含有不支援的資料鍵。');
    visit(v[k],depth+1);
   }
  }
  visit(root,0);
 }
 function inspect(text){
  check(string(text)&&text.length>0&&text.length<=MAX_BYTES,'請選擇 20 MB 以下的 JSON 備份檔。');
  let envelope;try{envelope=JSON.parse(text);}catch{throw new Error('這不是有效的 JSON 備份。');}
  safeTree(envelope);
  check(record(envelope)&&envelope.format===FORMAT&&record(envelope.data),'不支援的備份格式。請使用工作台下載的 JSON 資料備份。');
  check(allowedRoles.has(envelope.role),'這是受限權限或未辨識來源的備份，不可用於完整工作台復原。');
  check(Number.isInteger(envelope.version)&&envelope.version>=0&&string(envelope.exportedAt)&&Number.isFinite(Date.parse(envelope.exportedAt)),'備份日期或版本不正確。');
  const d=envelope.data;
  for(const key of ['people','roles','meetings','tasks','duties','absences','groups'])check(Array.isArray(d[key]),'備份缺少 '+key+' 清單。');
  for(const key of ['weeks','bulletins','monthThemes','worshipPlans','calendarEvents','departmentOwners'])check(record(d[key]),'備份缺少 '+key+' 資料。');
  check(uniqueIds(d.people)&&d.people.every(p=>nonempty(p.name)&&typeof p.active==='boolean'&&strArray(p.roles)&&optional(p.birthday,string)&&optional(p.group,string)&&optional(p.rpg,string)),'同工名單結構不完整或有重複 ID。');
  check(uniqueIds(d.roles)&&d.roles.every(r=>nonempty(r.name)&&typeof r.active==='boolean'&&Number.isInteger(+r.count)&&+r.count>=1&&+r.count<=20),'崗位資料不完整或有重複 ID。');
  check(strArray(d.groups),'小組資料不正確。');
  for(const [day,week] of Object.entries(d.weeks))check(date(day)&&record(week)&&Object.values(week).every(strArray),'排班日期或崗位資料不正確。');
  for(const [day,b] of Object.entries(d.bulletins)){
   check(date(day)&&record(b),'週報日期或資料不正確。');
   for(const k of ['title','scripture','closingPrayer','notes','verse','practice','announcements','prayers','times','coverPhoto','prayerNotice'])check(optional(b[k],string),'週報欄位格式不正確。');
   if(b.publication!=null){const B=typeof module==='object'&&module.exports?require('./fude-bulletin.js'):globalThis.FudeBulletin;check(B?.validPublication(b.publication,day),'週報定稿資料格式不正確。');}
   check(!b.coverPhoto||/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(b.coverPhoto),'週報圖片不是支援的本機圖檔格式。');
  }
  check(uniqueIds(d.meetings)&&d.meetings.every(m=>date(m.date)&&nonempty(m.title)&&optional(m.notes,string)),'會議紀錄格式不正確。');
  check(uniqueIds(d.tasks)&&d.tasks.every(t=>nonempty(t.title)&&optional(t.owner,string)&&optional(t.dept,string)&&optional(t.meetingId,string)&&optional(t.due,string)&&optional(t.status,string)),'追蹤事項格式不正確。');
  check(d.duties.every(t=>record(t)&&optional(t.dept,string)&&optional(t.text,string)&&optional(t.source,string)),'部門職掌格式不正確。');
  check(d.absences.every(a=>record(a)&&date(a.date)&&optional(a.personId,string)&&optional(a.person,string)&&optional(a.changes,strArray)),'請假資料格式不正確。');
  check(Object.values(d.monthThemes).every(string)&&Object.values(d.departmentOwners).every(string),'主題或部門負責人格式不正確。');
  for(const [q,plan] of Object.entries(d.worshipPlans)){
   check(/^\d{4}-Q[1-4]$/.test(q)&&record(plan)&&Array.isArray(plan.songs)&&uniqueIds(plan.songs)&&record(plan.weeks),'敬拜季歌單結構不正確。');
   check(plan.songs.every(s=>nonempty(s.title)&&['fast','taiwanese','slow'].includes(s.type)),'敬拜曲目資料不正確。');
   for(const [day,w] of Object.entries(plan.weeks))check(date(day)&&record(w)&&Object.values(w).every(string),'敬拜歌單日期或曲目格式不正確。');
  }
  for(const [eventId,e] of Object.entries(d.calendarEvents)){
   check(record(e)&&e.id===eventId&&date(e.date)&&date(e.endDate)&&e.endDate>=e.date&&nonempty(e.title)&&typeof e.allDay==='boolean'&&string(e.startTime)&&string(e.endTime)&&(e.allDay||time(e.startTime))&&(!e.endTime||time(e.endTime)),'行事曆日期或時間不正確。');
   check(e.reminder===null||(Number.isFinite(e.reminder)&&e.reminder>=0),'行事曆提醒格式不正確。');
   check(record(e.tasks)&&Object.entries(e.tasks).every(([key,t])=>record(t)&&t.id===key&&nonempty(t.title)&&optional(t.owner,string)&&optional(t.status,string)&&optional(t.due,string)),'行事曆待辦格式不正確。');
  }
  return {data:d,role:envelope.role,version:envelope.version,exportedAt:envelope.exportedAt,counts:{people:d.people.length,roles:d.roles.length,weeks:Object.keys(d.weeks).length,bulletins:Object.keys(d.bulletins).length,meetings:d.meetings.length,tasks:d.tasks.length,events:Object.keys(d.calendarEvents).length}};
 }
 // Read-only section comparison, not a merge or restore. Keyed records compare identity
 // and exact content (including published bulletin snapshots); arrays preserve order.
 const equal=(a,b)=>{
  if(a===b)return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>equal(v,b[i]));
  if(record(a)&&record(b)){const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));}
  return false;
 };
 function compare(current,backup){
  const sections=[['people','同工',true],['roles','崗位',true],['weeks','輪值日期',false],['bulletins','週報',false],['worshipPlans','季度歌單',false],['meetings','會議',true],['tasks','交辦',true],['calendarEvents','行事曆',false],['monthThemes','每月主題',false],['departmentOwners','部門負責人',false],['groups','小組',null],['duties','部門職掌',null],['absences','請假',null]];
  // Lists without stable IDs are compared as exact-content multisets, including duplicates.
  const canonical=v=>Array.isArray(v)?v.map(canonical):record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
  const map=(data,key,keyed)=>{
   if(keyed===null){const found=new Map(),counts=new Map();for(const value of (Array.isArray(data?.[key])?data[key]:[])){const signature=JSON.stringify(canonical(value));const n=(counts.get(signature)||0)+1;counts.set(signature,n);found.set(signature+'#'+n,value);}return found;}
   return keyed?new Map((Array.isArray(data?.[key])?data[key]:[]).map(x=>[x.id,x])):new Map(Object.entries(record(data?.[key])?data[key]:{}));
  };
  return sections.map(([key,label,keyed])=>{
   const a=map(current,key,keyed),b=map(backup,key,keyed);
   return {key,label,current:a.size,backup:b.size,added:[...b.keys()].filter(k=>!a.has(k)).length,removed:[...a.keys()].filter(k=>!b.has(k)).length,changed:[...b.keys()].filter(k=>a.has(k)&&!equal(a.get(k),b.get(k))).length};
  });
 }
 function readiness(d){
  const names=new Map(),roles=new Set(d.roles.map(r=>r.id)),people=new Set(d.people.map(p=>p.id));
  const clean=n=>String(n||'').normalize('NFKC').trim().toLowerCase();
  for(const p of d.people){const n=clean(p.name);names.set(n,(names.get(n)||0)+1);}
  const counts={
   '同名或空白姓名':d.people.filter(p=>!clean(p.name)||names.get(clean(p.name))>1).length,
   '找不到崗位的同工':d.people.filter(p=>p.roles.some(id=>!roles.has(id))).length,
   '無法唯一對應的輪值人次':0,'找不到崗位的輪值欄位':0,
   '找不到同工的請假紀錄':d.absences.filter(a=>a.personId?!people.has(a.personId):names.get(clean(a.person))!==1).length,
   '找不到會議的交辦事項':0,'找不到曲目的歌序欄位':0
  };
  const meetings=new Set(d.meetings.map(m=>m.id));
  for(const t of d.tasks)if(t.meetingId&&!meetings.has(t.meetingId))counts['找不到會議的交辦事項']++;
  for(const week of Object.values(d.weeks))for(const [id,slots] of Object.entries(week)){
   if(!roles.has(id)&&slots.some(Boolean))counts['找不到崗位的輪值欄位']++;
   for(const n of slots)if(clean(n)&&names.get(clean(n))!==1)counts['無法唯一對應的輪值人次']++;
  }
  for(const plan of Object.values(d.worshipPlans)){
   const ids=new Set(plan.songs.map(s=>s.id));
   for(const w of Object.values(plan.weeks))for(const id of Object.values(w))if(id&&!ids.has(id))counts['找不到曲目的歌序欄位']++;
  }
  const issues=Object.entries(counts).filter(([,n])=>n).map(([label,n])=>label+' '+n);
  return {issues,finalized:Object.values(d.bulletins).filter(b=>b.publication!=null).length};
 }
 return {FORMAT,MAX_BYTES,inspect,compare,readiness};
});
