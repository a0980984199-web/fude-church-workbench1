/* V20: bounded, same-tab recovery journal. No credentials, no localStorage, no network. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./fude-sync.js'):root.FudeSync);if(typeof module==='object'&&module.exports)module.exports=api;else root.FudeDraft=api;})(typeof globalThis!=='undefined'?globalThis:this,function(sync){
 'use strict';
 const KEY='fude-tab-draft-v20',MAX=2*1024*1024,TTL=2*60*60*1000;
 const sections=['people','roles','groups','weeks','absences','bulletins','monthThemes','worshipPlans','calendarEvents','meetings','tasks','duties','departmentOwners'];
 function clear(storage){try{storage.removeItem(KEY);}catch{}}
 function make(base,draft,scope,role,version,now=Date.now()){
   if(!scope||!Number.isInteger(version)||version<=0)return null;
   const changes={};for(const k of role==='leader'?['weeks']:sections)if(!sync.same(base[k],draft[k]))changes[k]={before:base[k],after:draft[k]};
   return Object.keys(changes).length?{format:'fude-tab-draft-v20',scope,role,version,at:now,changes}:null;
 }
 function write(storage,record){
   try{if(!record){storage.removeItem(KEY);return true;}const value=JSON.stringify(record);if(value.length>MAX)throw Error('too large');storage.setItem(KEY,value);return true;}
   catch{clear(storage);return false;}
 }
 function read(storage,scope,role,now=Date.now()){
   try{
     const raw=storage.getItem(KEY);if(!raw)return null;
     if(raw.length>MAX)throw Error();
     const r=JSON.parse(raw);
     if(!scope||r.format!=='fude-tab-draft-v20'||r.scope!==scope||r.role!==role||!Number.isInteger(r.version)||r.version<=0||!Number.isFinite(r.at)||r.at>now||now-r.at>=TTL||!r.changes||Array.isArray(r.changes))throw Error();
     const allowed=role==='leader'?['weeks']:sections;
     if(!Object.keys(r.changes).length||!Object.entries(r.changes).every(([k,v])=>allowed.includes(k)&&v&&Object.hasOwn(v,'before')&&Object.hasOwn(v,'after')))throw Error();
     return r;
   }catch{clear(storage);return null;}
 }
 function recover(record,latest){
   const base=structuredClone(latest),own=structuredClone(latest),conflicts=[];
   for(const [k,v] of Object.entries(record.changes)){base[k]=v.before;own[k]=v.after;}
   const data=sync.mergeWorkspace(base,own,latest,conflicts);
   return {data,conflicts,changed:!sync.same(data,latest)};
 }
 function renameOwners(d,old,next){
   if(!old||old===next)return;
   for(const task of d.tasks||[])if(task.owner===old)task.owner=next;
   for(const event of Object.values(d.calendarEvents||{})){
     if(event.owner===old)event.owner=next;
     for(const task of Object.values(event.tasks||{}))if(task.owner===old)task.owner=next;
   }
   for(const k of Object.keys(d.departmentOwners||{}))if(d.departmentOwners[k]===old)d.departmentOwners[k]=next;
 }
 return {KEY,TTL,MAX,make,write,read,clear,recover,renameOwners};
});
