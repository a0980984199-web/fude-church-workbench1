const {test}=require('node:test');
const assert=require('node:assert/strict');
const home=require('../fude-home.js');
const now=new Date('2026-12-29T16:30:00Z');
const day='2027-01-03';
const base=()=>({
 people:[{id:'p1',name:'測試甲',group:'懷恩小組',active:true},{id:'p2',name:'測試乙',group:'真愛小組',active:true}],
 roles:[{id:'r1',name:'主領',active:true},{id:'r2',name:'司琴',active:true},{id:'r3',name:'招待',active:false}],
 weeks:{'2026-12-27':{r1:['測試甲']},[day]:{r1:['測試甲'],r2:['測試乙']},'2027-01-06':{r2:['測試甲']},'2027-04-04':{r1:['測試甲']}},
 absences:[],tasks:[{id:'t1',title:'我的逾期事項',owner:'測試甲',due:'2026-12-29',status:'待處理',dept:'崇拜部'},{id:'t2',title:'他人的事',owner:'測試乙',status:'待處理'},{id:'t3',title:'已完成',owner:'測試甲',status:'已完成'},{id:'t4',title:'同名前綴',owner:'測試甲乙',status:'待處理'},{id:'t5',title:'無期限',owner:'測試甲',due:'oops',status:'進行中'}],
 calendarEvents:{e1:{id:'e1',title:'近期行程',date:'2027-01-05',endDate:'2027-01-05',allDay:true,owner:'測試甲',tasks:{ct1:{id:'ct1',title:'行程待辦',owner:'測試甲',due:'2027-01-02',status:'待處理'}}},e2:{id:'e2',title:'跨日進行中',date:'2026-12-28',endDate:'2026-12-31',allDay:true,notes:'不應呈現在首頁'},e3:{id:'e3',title:'過去行程',date:'2026-12-20',endDate:'2026-12-21',tasks:{pending:{id:'pending',title:'過去行程未完成事項',owner:'測試甲',due:'2026-12-21',status:'待處理'}}},e4:{id:'e4',title:'太遠',date:'2027-02-05',endDate:'2027-02-05'}},
 worshipPlans:{'2027-Q1':{songs:[{id:'f',title:'測試快歌'},{id:'t',title:'測試台語'},{id:'s',title:'測試慢歌'}],weeks:{[day]:{fast:'f',taiwanese:'t',slow1:'s',slow2:'missing'}}}},
 bulletins:{[day]:{title:'測試證道',scripture:'詩篇23',prayers:'內部代禱內容'},'2026-12-27':{title:'過往週報'}}
});
const model=(state=base(),extra={})=>home.buildDashboard(state,{role:'staff',identity:'測試甲',now,...extra});
test('Taiwan date and next Sunday across UTC midnight and year boundary',()=>{
 assert.equal(home.todayTaipei(now),'2026-12-30');assert.equal(home.nextSunday('2026-12-30'),day);
 assert.equal(home.nextSunday(day),day);assert.equal(home.quarterKey(day),'2027-Q1');
 assert.equal(home.addDays('2028-02-28',1),'2028-02-29');assert(!home.validDate('2027-02-29'));
});
test('personal service matches only exact normalized login name and counts 60-day dates without mutating',()=>{
 const s=base(),copy=structuredClone(s),m=model(s,{identity:'  測試甲  '});
 assert.equal(m.next.date,day);assert.equal(m.assignmentCount,2);assert.deepEqual(m.assignments.map(x=>x.date),[day,'2027-01-06']);assert.equal(m.group,'懷恩小組');
 assert.equal(m.next.slots[0].label,'主領');assert.deepEqual(s,copy);
 assert.equal(model(s,{identity:'測試'}).assignmentCount,0);
});
test('next service beyond 60 days stays visible without inflating the count',()=>{
 const s=base();s.weeks={'2027-04-04':s.weeks['2027-04-04']};
 const m=model(s);assert.equal(m.next.date,'2027-04-04');assert.equal(m.assignmentCount,0);assert.deepEqual(m.assignments,[]);
});
test('duplicate names are not treated as a personal identity',()=>{
 const s=base();s.people.push({id:'dup',name:' 測試甲 '});const m=model(s);
 assert(m.ambiguous);assert.equal(m.next,null);assert.equal(m.taskCount,0);assert.equal(m.group,'');assert(!home.choices(s).includes('測試甲'));
});
test('retained assignment with absence, inactive role, duplicate slots or unknown role is flagged',()=>{
 const s=base();s.weeks[day]={r1:['測試甲','測試甲'],r3:['測試甲'],unknown:['測試甲']};s.absences=[{date:day,personId:'p1',person:'測試甲'}];
 const m=model(s);assert(m.next.needsReview);assert.equal(m.next.slots.length,3);assert(m.next.slots.every(x=>x.warning));
});
test('member and leader cannot surface internal content even if caller provides a full snapshot',()=>{
 for(const role of ['member','leader']){
  const m=model(base(),{role});const html=home.render(m);
  for(const key of ['tasks','taskCount','events','songs','bulletin'])assert(!Object.hasOwn(m,key));
  assert.equal(m.group,'');assert(m.next);
  for(const value of ['我的逾期事項','近期行程','測試快歌','測試證道','懷恩小組','data-home-action="bulletin"','data-home-action="meetings"'])assert(!html.includes(value),value);
 }
});
test('a member can derive name-only roster without person list; no fuzzy match or choosing local identity',()=>{
 const s=base();s.people=[];
 const m=model(s,{role:'member',identity:'測試乙',localName:'測試甲'});
 assert.equal(m.next.slots[0].label,'司琴');assert.equal(m.group,'');
 assert(!home.render(m,['測試甲']).includes('homePreviewName'));
});
test('only exact-owner outstanding tasks count, overdue first, including past event tasks',()=>{
 const m=model();assert.equal(m.taskCount,4);assert.equal(m.overdueCount,2);
 assert.deepEqual(m.tasks.map(x=>x.title),['過去行程未完成事項','我的逾期事項','行程待辦','無期限']);
 assert.equal(m.tasks[0].eventId,'e3');
 assert(!home.render(m).includes('他人的事'));
});
test('ongoing and next 30 days calendar entries shown without internal notes',()=>{
 const m=model();assert.equal(m.eventCount,2);assert.equal(m.events[0].id,'e2');assert(m.events[1].mine);
 assert(!home.render(m).includes('不應呈現在首頁'));assert(!home.render(m).includes('太遠'));
 const noCalendar=model(base(),{calendarAvailable:false});assert.equal(noCalendar.events.length,0);assert(!home.render(noCalendar).includes('近期教會行程'));
});
test('weekly songs and bulletin use exact next Sunday, never create draft or display prayers',()=>{
 const s=base(),before=structuredClone(s),m=model(s);
 assert.deepEqual(m.songs.map(x=>x.title),['測試快歌','測試台語','測試慢歌','']);
 assert.equal(m.bulletin.title,'測試證道');assert(!home.render(m).includes('內部代禱內容'));assert.deepEqual(s,before);
});
test('local preview is explicit and may not impersonate a cloud identity',()=>{
 const m=model(base(),{role:'local',identity:'測試乙',localName:''});assert.equal(m.next,null);assert(!m.identified);
 const preview=model(base(),{role:'local',localName:'測試甲'});assert.equal(preview.next.date,day);assert(home.render(preview,home.choices(base())).includes('本機預覽'));
});
test('all user-provided strings in markup are escaped',()=>{
 const s=base();s.people[0].group='<script>evil()</script>';s.tasks[0].title='<img src=x onerror=evil()>';
 s.calendarEvents.e1.title='"><svg onload=evil()>';s.weeks[day]={r1:['測試甲']};
 const html=home.render(model(s));
 assert(!html.includes('<script>evil'));assert(!html.includes('<img src=x'));assert(!html.includes('<svg onload=evil'));assert(html.includes('&lt;script&gt;'));
});
test('empty snapshots and invalid old records render safely without writes',()=>{
 const m=model({weeks:{'2027-99-03':{r:['測試甲']},'2027-01-03':null},people:[null],roles:[null],calendarEvents:{a:null}});
 assert.equal(m.next,null);assert.equal(m.eventCount,0);assert.equal(m.taskCount,0);
 assert(home.render(m).includes('目前沒有找到符合登入姓名'));
});
