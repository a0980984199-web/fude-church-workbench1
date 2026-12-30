const {test}=require('node:test');
const assert=require('node:assert/strict');
const home=require('../fude-home.js');
const day='2027-01-03',now=new Date('2026-12-30T02:00:00Z');
const fixture=()=>({
 roles:[{id:'r1',name:'主領',active:true,count:1},{id:'r2',name:'配唱',active:true,count:2}],
 people:[{id:'a',name:'甲',active:true,roles:['r1']},{id:'b',name:'乙',active:true,roles:['r2']},{id:'c',name:'丙',active:true,roles:['r2']}],
 weeks:{[day]:{r1:['甲'],r2:['乙','丙']}},absences:[],
 worshipPlans:{'2027-Q1':{songs:[{id:'f',title:'快歌甲',type:'fast'},{id:'t',title:'台語乙',type:'taiwanese'},{id:'s1',title:'慢歌丙',type:'slow'},{id:'s2',title:'慢歌丁',type:'slow'}],weeks:{[day]:{fast:'f',taiwanese:'t',slow1:'s1',slow2:'s2'}}}},
 bulletins:{[day]:{title:'示範講題',scripture:'詩篇 23'}}
});
const model=(s,role='staff')=>home.buildDashboard(s,{role,identity:'甲',now});
test('all three checks pass only with valid roster, four distinct typed songs, and both bulletin fields; no writes',()=>{
 const state=fixture(),before=structuredClone(state),m=model(state);
 assert.equal(m.readiness.complete,3);assert.deepEqual(state,before);
 assert(home.render(m).includes('3 / 3'));
});
test('missing or invalid roster records, duplicates, absence, archived and inactive roles must be flagged',()=>{
 const s=fixture();s.people[0].archived=true;s.weeks[day].r2=['甲',''];s.weeks[day].old=['丙'];s.absences=[{date:day,personId:'a'}];
 const r=model(s).readiness.checks[0];assert.equal(r.summary,'2 / 3 格已安排');
 for(const fragment of ['姓名或服事資格','已請假','重複安排','缺 1 人','停用或未辨識'])assert(r.issues.some(i=>i.includes(fragment)),fragment);
});
test('empty structure is not falsely marked complete',()=>{
 const m=model({});assert.equal(m.readiness.complete,0);assert(m.readiness.checks[0].issues.includes('尚未設定啟用崗位'));
});
test('dangling, wrong-type and duplicate-title songs are not ready',()=>{
 const s=fixture(),p=s.worshipPlans['2027-Q1'];p.songs[3].title='慢歌丙';p.weeks[day].taiwanese='f';p.weeks[day].fast='unknown';
 const r=model(s).readiness.checks[1];assert(r.issues.some(v=>v.includes('不存在')));assert(r.issues.some(v=>v.includes('類型')));assert(r.issues.some(v=>v.includes('重複')));
});
test('bulletin missing date or whitespace scripture is not ready',()=>{
 const s=fixture();s.bulletins[day].scripture=' ';assert.equal(model(s).readiness.complete,2);
 s.bulletins={'2027-01-10':s.bulletins[day]};assert.equal(model(s).readiness.checks[2].issues.length,2);
});
test('readiness never enters member or leader home model or markup',()=>{
 for(const role of ['member','leader','']){const m=model(fixture(),role);assert(!Object.hasOwn(m,'readiness'));assert(!home.render(m).includes('本週主日整備'));}
});
test('unsafe roster text and role names are escaped',()=>{
 const s=fixture();s.roles[0].name='<img src=x onerror=evil()>';s.weeks[day].r1=['<script>bad()</script>'];
 const html=home.render(model(s));assert(!html.includes('<img src=x'));assert(!html.includes('<script>bad()'));assert(html.includes('&lt;img'));
});
const tasks=[{id:'a',title:'驗收設備',dept:'總務',owner:'甲',due:'2026-12-29',status:'進行中'},{id:'b',title:'週報',dept:'行政',owner:'甲乙',due:'2026-12-30',status:'待處理'},{id:'c',title:'排班',dept:'崇拜部',owner:'',due:'oops',status:'待處理'},{id:'d',title:'經費',dept:'財務',owner:'甲',due:'2026-12-01',status:'已完成'}];
const filter=o=>home.filterTasks(tasks,{today:'2026-12-30',...o});
test('metrics, deadline filter, incomplete records, today and completed are distinguished',()=>{
 const m=filter({});assert.deepEqual([m.open,m.overdue,m.incomplete,m.done],[3,1,1,1]);assert.deepEqual(filter({status:'overdue'}).items.map(t=>t.id),['a']);assert.deepEqual(filter({status:'incomplete'}).items.map(t=>t.id),['c']);assert.deepEqual(filter({status:'done'}).items.map(t=>t.id),['d']);
});
test('combined task filters match exact owner, search and department without mutating records',()=>{
 const before=structuredClone(tasks);assert.deepEqual(filter({status:'all',mine:true,identity:' 甲 ',query:'驗收',dept:'總務'}).items.map(t=>t.id),['a']);assert.deepEqual(filter({mine:true,identity:''}).items,[]);assert.deepEqual(filter({mine:true,identity:'甲'}).items.map(t=>t.id),['a']);assert.deepEqual(tasks,before);
});
