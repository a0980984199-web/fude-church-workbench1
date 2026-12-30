/* V21: freeze only the data needed to render a published bulletin; never store HTML. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FudeBulletin=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const record=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
 const str=v=>typeof v==='string';
 const validDate=v=>str(v)&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 function defaultPrayer(day){
  if(!validDate(day))return '';
  const date=new Date(day+'T00:00:00Z'),offset=(3-date.getUTCDay()+7)%7||7;
  date.setUTCDate(date.getUTCDate()+offset);
  return date.getUTCMonth()+1+'/'+date.getUTCDate()+'（三）晚上 7 點';
 }
 function context(d,day){
  if(!validDate(day))throw new Error('請選擇正確週報日期。');
  const roles=(d.roles||[]).filter(r=>r.active).map(r=>({id:String(r.id),name:String(r.name)}));
  const source=d.weeks?.[day]||{};
  const ids=[...new Set([...roles.map(r=>r.id),'r3','r9','r10','r11'])];
  const week=Object.fromEntries(ids.map(id=>[id,Array.isArray(source[id])?source[id].filter(str).filter(Boolean):[]]));
  const birthdayText=(d.people||[]).filter(p=>!p.archived&&str(p.birthday)&&p.birthday.startsWith(day.slice(5,7)+'-')).sort((a,b)=>a.birthday.localeCompare(b.birthday)).map(p=>p.birthday.slice(3)+'日 '+p.name).join('、');
  return {roles,week,birthdayText,theme:String(d.monthThemes?.[day.slice(0,7)]||'')};
 }
 function validPublication(p,day){
  const c=p?.context;
  return record(p)&&p.schema===1&&p.date===day&&validDate(day)&&str(p.at)&&Number.isFinite(Date.parse(p.at))&&record(c)&&Array.isArray(c.roles)&&c.roles.every(r=>record(r)&&str(r.id)&&str(r.name))&&new Set(c.roles.map(r=>r.id)).size===c.roles.length&&record(c.week)&&Object.values(c.week).every(a=>Array.isArray(a)&&a.every(str))&&c.roles.every(r=>Object.hasOwn(c.week,r.id))&&str(c.birthdayText)&&str(c.theme);
 }
 function finalize(d,form,now=new Date()){
  if(!validDate(form.date)||!String(form.title||'').trim())throw new Error('請先填寫日期與證道主題。');
  if(d.bulletins?.[form.date]?.publication)throw new Error('這份週報已定稿，請先解除定稿。');
  const result={...structuredClone(form),publication:{schema:1,date:form.date,at:now.toISOString(),context:context(d,form.date)}};
  return result;
 }
 function view(d,day){
  const saved=d.bulletins?.[day];
  if(saved?.publication!=null){
   if(!validPublication(saved.publication,day))return {status:'invalid',context:null};
   const live=context(d,day),frozen=saved.publication.context;
   // Roster order is meaningful; week key order is stable for matching roles.
   const changed=JSON.stringify(live)!==JSON.stringify(frozen);
   return {status:'final',context:frozen,changed};
  }
  return {status:'draft',context:context(d,day),changed:false};
 }
 function reopen(bulletin){
  if(!bulletin||!bulletin.publication)throw new Error('沒有已定稿的週報。');
  const copy=structuredClone(bulletin);delete copy.publication;return copy;
 }
 return {validDate,defaultPrayer,context,validPublication,finalize,view,reopen};
});
