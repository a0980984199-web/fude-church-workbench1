const {test}=require('node:test');
const assert=require('node:assert/strict');
const access=require('../fude-access.js'),backup=require('../fude-backup.js');
const code='a'.repeat(32);
test('invite link stays on the existing site and carries name/token only in fragment',()=>{
 const url=new URL(access.makeInviteLink('https://example.test/workbench/index.html?x=1',' 測試甲 & 乙 ',code.toUpperCase()));
 assert.equal(url.origin,'https://example.test');assert.equal(url.pathname,'/workbench/');assert.equal(url.search,'');
 assert(!url.href.split('#')[0].includes(code));assert.deepEqual(access.readInvite(url.hash),{kind:'valid',name:'測試甲 & 乙',code});
});
test('missing, malformed or duplicate invite fields cannot trigger sign-in',()=>{
 for(const hash of ['#fude-login=1&name=甲','#fude-login=1&name=甲&invite=short','#fude-login=2&name=甲&invite='+code,'#fude-login=1&name=甲&name=乙&invite='+code,'#fude-login=1&name=%00&invite='+code,'#fude-login=1&name=甲&invite='+code+'&unexpected=x'])assert.equal(access.readInvite(hash).kind,'invalid',hash);
 assert.equal(access.readInvite('#other-link').kind,'none');
 assert.throws(()=>access.makeInviteLink('https://example.test/','',code));
 assert.throws(()=>access.makeInviteLink('https://example.test/','甲','123456'));
});
test('expired link message is simple; migration gate remains explicit',()=>{
 assert.match(access.loginError({status:403}),/索取新的連結/);
 assert.match(access.loginError({status:403,message:'安全登入升級尚未完成。'}),/安全登入升級尚未完成/);
});
function envelope(){return {format:backup.FORMAT,role:'local',version:0,exportedAt:'2026-12-30T00:00:00Z',data:{
 people:[{id:'a',name:'測試甲',active:true,roles:['r'],birthday:''}],roles:[{id:'r',name:'主領',active:true,count:1}],weeks:{'2027-01-03':{r:['測試甲']}},bulletins:{'2027-01-03':{title:'測試'}},
 meetings:[{id:'m',title:'會議',date:'2027-01-01'}],tasks:[{id:'t',title:'待辦',owner:'測試甲',due:'2027-01-03',status:'待處理'}],duties:[],absences:[],groups:['示範小組'],monthThemes:{},departmentOwners:{},
 worshipPlans:{'2027-Q1':{songs:[{id:'s',title:'示範歌名',type:'fast'}],weeks:{'2027-01-03':{fast:'s'}}}},
 calendarEvents:{e:{id:'e',title:'示範行程',date:'2027-01-03',endDate:'2027-01-03',allDay:true,startTime:'',endTime:'',reminder:null,tasks:{}}}
 }}}
const inspect=x=>backup.inspect(JSON.stringify(x));
test('backup validation reports counts without editing the source',()=>{
 const sample=envelope(),before=structuredClone(sample),result=inspect(sample);
 assert.deepEqual(result.counts,{people:1,roles:1,weeks:1,bulletins:1,meetings:1,tasks:1,events:1});
 assert.deepEqual(sample,before);assert.equal(result.role,'local');assert.equal(result.version,0);
});
test('restricted or unidentified role cannot be treated as complete backup',()=>{
 for(const role of ['member','leader','unknown',null]){const e=envelope();e.role=role;assert.throws(()=>inspect(e),/受限權限/);}
 const e=envelope();e.role='admin';assert.equal(inspect(e).role,'admin');
});
test('corrupt, wrong-format, missing section, repeated record IDs fail closed',()=>{
 assert.throws(()=>backup.inspect('{oops'),/有效/);
 const a=envelope();a.format='anything';assert.throws(()=>inspect(a),/不支援/);
 const b=envelope();delete b.data.people;assert.throws(()=>inspect(b),/people/);
 const c=envelope();c.data.people.push(c.data.people[0]);assert.throws(()=>inspect(c),/重複 ID/);
});
test('malformed schedule, date and calendar reminder cannot crash restore rendering',()=>{
 for(const alter of [
  e=>e.data.weeks['2027-01-03'].r='not-array',
  e=>e.data.bulletins['2027-02-30']={},
  e=>delete e.data.calendarEvents.e.reminder,
  e=>{e.data.calendarEvents.e.allDay=false;e.data.calendarEvents.e.startTime='25:00'}
 ]){const e=envelope();alter(e);assert.throws(()=>inspect(e));}
});
test('reject prototype pollution keys and external bulletin image URLs',()=>{
 const a=envelope();a.data.bulletins['2027-01-03'].coverPhoto='https://example.test/photo.jpg';assert.throws(()=>inspect(a),/本機圖檔/);
 const e=envelope();Object.defineProperty(e.data,'__proto__',{value:{injected:true},enumerable:true});assert.throws(()=>inspect(e),/不支援的資料鍵/);
});
