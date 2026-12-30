const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto');
const planner=require('../fude-planner.js'),sync=require('../fude-sync.js');
const dir=path.join(__dirname,'..');
const p=(id,name,roles,active=true)=>({id,name,roles,active});
const r=(id,count=1)=>({id,name:id,count,active:true});
const state=(people,roles,weeks={},absences=[])=>({people,roles,weeks,absences});
const day='2027-01-03',days=planner.dates('2027-01');
test('scarce qualification is matched even if flexible person appears first',()=>{
 const input=state([p('a','甲',['rA','rB']),p('b','乙',['rA'])],[r('rA'),r('rB')]);
 const out=planner.buildSchedule(input,[day]);assert.equal(out.missing,0);assert.deepEqual(out.weeks[day],{rA:['乙'],rB:['甲']});assert.deepEqual(input.weeks,{});
});
test('maximum cardinality agrees with brute force in deterministic synthetic cases',()=>{
 let seed=42,random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 function brute(slots,people,idx=0,used=new Set()){
  if(idx===slots.length)return 0;
  let max=brute(slots,people,idx+1,used);
  for(const person of people)if(!used.has(person.id)&&person.roles.includes(slots[idx].id)){
   used.add(person.id);max=Math.max(max,1+brute(slots,people,idx+1,used));used.delete(person.id);
  }
  return max;
 }
 for(let i=0;i<250;i++){
  const roles=Array.from({length:1+Math.floor(random()*4)},(_,j)=>r('r'+j,1+Math.floor(random()*2)));
  const people=Array.from({length:1+Math.floor(random()*6)},(_,j)=>p('p'+j,'人'+j,roles.filter(()=>random()>.45).map(x=>x.id)));
  const slots=roles.flatMap(x=>Array(planner.count(x)).fill(x));
  const result=planner.buildSchedule(state(people,roles),[day]);
  assert.equal(result.filled,brute(slots,people),'case '+i);
  assert.equal(result.issues.length,0);
 }
});
test('13 Sundays, special event inclusion, leap dates and year boundary',()=>{
 assert.equal(days.length,13);assert.equal(days[0],day);
 assert(planner.dates('2027-01',{'2027-01-06':{},'2027-02-30':{},'2026-12-30':{}},true).includes('2027-01-06'));
 assert(!planner.dates('2027-01',{'2027-01-06':{}},false).includes('2027-01-06'));
 assert(planner.validDate('2028-02-29'));assert(!planner.validDate('2027-02-29'));assert(!planner.validDate('2027-99-99'));
 assert(planner.dates('2026-12').every(d=>d.startsWith('2026-')));
});
test('existing assignment, inactive roles and explicit gaps preserved on fill',()=>{
 const input=state([p('a','甲',['r1']),p('b','乙',['r1']),p('c','丙',['r2'])],[r('r1',2),r('r2')],{[day]:{r1:['','乙'],legacy:['原資料']},'2026-12-20':{legacy:['先前']}});
 const out=planner.buildSchedule(input,[day]);
 assert.deepEqual(out.weeks[day].r1,['甲','乙']);assert.deepEqual(out.weeks[day].legacy,['原資料']);assert.deepEqual(out.weeks['2026-12-20'],input.weeks['2026-12-20']);
});
test('absent, unqualified, disabled and duplicated names cannot be automatically assigned',()=>{
 const roles=[r('r1',3)],people=[p('a','甲',['r1']),p('b','乙',[]),p('c','丙',['r1'],false),p('d','同名',['r1']),p('e','同名',['r1']),p('f','丁',['r1'])];
 const out=planner.buildSchedule(state(people,roles,{},[{date:day,personId:'a',person:'甲'}]),[day]);
 assert.deepEqual(out.weeks[day].r1,['丁']);assert.equal(out.missing,2);
});
test('manual assignment validation rejects absence, duplicate and empty qualification',()=>{
 const input=state([p('a','甲',['r1','r2']),p('b','乙',[]),p('c','丙',['r2'])],[r('r1'),r('r2')],{[day]:{r1:['甲']}},[{date:day,person:'丙'}]);
 assert.match(planner.manualError(input,day,'r2',0,'甲'),/其他崗位/);
 assert.match(planner.manualError(input,day,'r2',0,'乙'),/資格/);
 assert.match(planner.manualError(input,day,'r2',0,'丙'),/請假/);
 assert.equal(planner.manualError(input,day,'r1',0,'甲'),'');
});
test('previous-week penalty avoids repeat when alternative equally qualified',()=>{
 const input=state([p('a','甲',['r1']),p('b','乙',['r1'])],[r('r1')],{'2026-12-27':{r1:['甲']}});
 const w=planner.buildSchedule(input,days).weeks;assert.equal(w[day].r1[0],'乙');
 for(let i=1;i<days.length;i++)assert.notEqual(w[days[i]].r1[0],w[days[i-1]].r1[0]);
});
test('targeted leave replacement cannot fill unrelated slots',()=>{
 const input=state([p('a','甲',['r1','r2']),p('b','乙',['r1']),p('c','丙',['r2'])],[r('r1'),r('r2')],{[day]:{r1:[''],r2:[]}},[{date:day,personId:'a'}]);
 const out=planner.buildSchedule(input,[day],{onlySlots:[{date:day,role:'r1',slot:0}]});
 assert.deepEqual(out.weeks[day],{r1:['乙'],r2:[]});
});
const song=(id,title,type)=>({id,title,type});
const plan={songs:[song('f','快歌','fast'),song('t','台語歌','taiwanese'),song('s1','慢歌一','slow'),song('s2','慢歌二','slow'),song('s3','慢歌三','slow')],weeks:{}};
test('13 Sunday playlist has distinct slow songs on every date',()=>{
 const out=planner.planSongs(plan,days);assert.equal(out.missing,0);assert.equal(out.added,52);
 for(const entry of Object.values(out.weeks))assert.notEqual(entry.slow1,entry.slow2);
 assert.deepEqual(plan.weeks,{});
});
test('insufficient song pool reports gaps instead of repeating titles',()=>{
 const out=planner.planSongs({...plan,songs:plan.songs.slice(0,3)},days);assert.equal(out.missing,13);
 for(const entry of Object.values(out.weeks)){assert.equal(entry.slow1,'s1');assert(!entry.slow2);}
});
test('existing song choices are preserved, same-title & wrong type blocked manually',()=>{
 const one={...plan,weeks:{[day]:{slow1:'s3'}}};
 const out=planner.planSongs(one,[day]);assert.equal(out.weeks[day].slow1,'s3');assert.notEqual(out.weeks[day].slow2,'s3');
 assert.match(planner.songError(one,day,'slow2','s3'),/重複/);assert.match(planner.songError(one,day,'slow2','f'),/類型/);
});
test('replan retains weeks outside selected dates',()=>{
 const one={...plan,weeks:{'2026-12-27':{slow1:'s1'},[day]:{slow1:'s3'}}};
 const out=planner.planSongs(one,[day],{replace:true});assert.deepEqual(out.weeks['2026-12-27'],one.weeks['2026-12-27']);
});
test('concurrent updates to different uniquely identified people merge safely',()=>{
 const base={people:[{id:'a',name:'甲'},{id:'b',name:'乙'}]},own={people:[{id:'a',name:'甲改'},{id:'b',name:'乙'}]},remote={people:[{id:'a',name:'甲'},{id:'b',name:'乙改'}]},conflicts=[];
 assert.deepEqual(sync.mergeWorkspace(base,own,remote,conflicts),{people:[{id:'a',name:'甲改'},{id:'b',name:'乙改'}]});assert.deepEqual(conflicts,[]);
});
test('same field conflict and delete-versus-edit are detected',()=>{
 let conflicts=[];sync.mergeWorkspace({people:[{id:'a',name:'甲'}]},{people:[{id:'a',name:'甲改'}]},{people:[{id:'a',name:'乙改'}]},conflicts);assert.equal(conflicts.length,1);
 conflicts=[];sync.mergeWorkspace({people:[{id:'a',name:'甲'}]},{people:[]},{people:[{id:'a',name:'乙改'}]},conflicts);assert.equal(conflicts.length,1);
});
test('primitive assignment arrays and conflicting explicit reordering do not overwrite quietly',()=>{
 let conflicts=[];sync.mergeWorkspace({w:['a','b']},{w:['a','c']},{w:['d','b']},conflicts);assert.equal(conflicts.length,1);
 conflicts=[];const a={id:'a'},b={id:'b'},c={id:'c'};
 sync.mergeWorkspace([a,b,c],[b,a,c],[a,c,b],conflicts);assert.equal(conflicts.length,1);
});
function fakeAPI(ready){
 const calls=[],storage=()=>({map:new Map(),getItem(k){return this.map.get(k)||null},setItem(k,v){this.map.set(k,v)},removeItem(k){this.map.delete(k)}});
 const ctx={URL,AbortSignal,Date,JSON,sessionStorage:storage(),localStorage:storage(),location:{href:'https://sandbox.invalid/'},fetch:async(_url,options)=>{
  const data=JSON.parse(options.body);calls.push(data);
  if(data.action==='security_status')return {ok:ready,status:ready?200:403,json:async()=>ready?{inviteRequired:true,version:16}:{message:'unsupported'}};
  if(data.action==='open')return {ok:true,json:async()=>({token:'fake-token',name:'測試'})};
  return {ok:true,json:async()=>({status:'approved'})};
 },console};
 ctx.window=ctx;ctx.FUDE_CONFIG={projectUrl:'https://fakeproject.supabase.co',publishableKey:'sb_publishable_fake'};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(dir,'fude-api.js'),'utf8'),ctx);return {api:ctx.fudeApi,calls,ctx};
}
test('older schema blocks login and never invokes name session open',async()=>{
 const {api,calls}=fakeAPI(false);
 await assert.rejects(api.loginName('測試',true,'a'.repeat(32)),/升級尚未完成/);
 assert.deepEqual(calls.map(c=>c.action),['security_status']);
});
test('verified-schema enrollment uses one-time invite; subsequent status uses just session',async()=>{
 const {api,calls,ctx}=fakeAPI(true);
 await api.loginName('測試',true,'A'.repeat(32));
 assert.equal(calls[1].payload.invite,'a'.repeat(32));assert.equal(api.hasSession(),true);
 await api.workspace('status');assert.equal(calls[2].action,'security_status');assert.equal(calls[3].payload.token,'fake-token');
 assert(!('invite' in calls[3].payload));assert(![...ctx.localStorage.map.values()].join('').includes('a'.repeat(32)));
});
test('inline script compiles and all statically referenced element IDs exist',()=>{
 const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
 const inlines=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 const markup=html.slice(0,html.indexOf('<script src='));
 const ids=[...markup.matchAll(/\sid="([^"]+)"/g)].map(m=>m[1]),set=new Set(ids);
 assert.equal(ids.length,set.size,'duplicate element IDs');
 for(const [,code] of inlines){
  new vm.Script(code);
  for(const [,id] of code.matchAll(/\$\('([A-Za-z0-9_-]+)'\)/g))assert(set.has(id),'missing element '+id);
 }
});
function syncHarness(apiFn){
 const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
 const snippet=html.slice(html.indexOf('function stopForCollision('),html.indexOf('function downloadCloudDraft()'));
 const elements=new Map(),get=id=>{if(!elements.has(id))elements.set(id,{});return elements.get(id);};
 const ctx={window:{FudeSync:sync},structuredClone,Date,Number,Error,console,
  cloudAutoBlocked:false,cloudAutoPaused:false,cloudVersion:1,cloudRole:'admin',cloudEditSeq:0,cloudDirty:true,cloudBase:{a:0,b:0},d:{a:1,b:0},
  $:get,cancelAutosave(){},persistDraftJournal(){},clearDraftJournal(){},draftConflictBase:null,cloudMessage(msg){ctx.message=msg;},normalizeState:x=>x,renderCloudData:x=>{ctx.d=x;},api:{workspace:apiFn}};
 vm.createContext(ctx);vm.runInContext(snippet,ctx);return ctx;
}
test('edits made during autosave remain dirty and are not lost',async()=>{
 let resolve;const ctx=syncHarness(async()=>new Promise(r=>{resolve=r}));
 const pending=ctx.sendCloud(ctx.d);ctx.d.b=2;ctx.cloudEditSeq++;
 resolve({version:2,updatedAt:'2027-01-01T00:00:00Z'});await pending;
 assert.deepEqual(ctx.d,{a:1,b:2});assert.deepEqual(ctx.cloudBase,{a:1,b:0});assert.equal(ctx.cloudDirty,true);assert.equal(ctx.cloudVersion,2);
});
test('conflicting edits pause autosave without another save request',async()=>{
 const calls=[];let ctx=syncHarness(async(action,payload)=>{calls.push(action);return action==='read'?{role:'admin',data:{a:9,b:0},version:2}:{conflict:true}});
 await ctx.sendCloud(ctx.d);assert.deepEqual(calls,['save','read']);assert.equal(ctx.cloudAutoBlocked,true);assert.equal(ctx.d.a,1);
});
test('disjoint cloud updates are merged and saved using latest revision',async()=>{
 const calls=[];const ctx=syncHarness(async(action,payload)=>{calls.push({action,payload});if(action==='read')return {role:'admin',data:{a:0,b:2},version:2};return calls.length===1?{conflict:true}:{version:3,updatedAt:'2027-01-01T00:00:00Z'}});
 await ctx.sendCloud(ctx.d);assert.equal(calls[2].payload.version,2);assert.equal(calls[2].payload.data.a,1);assert.equal(calls[2].payload.data.b,2);assert.equal(ctx.cloudDirty,false);
});
test('local-mode inline startup and real UI handler smoke test with a minimal synthetic document',()=>{
 const html=fs.readFileSync(path.join(dir,'index.html'),'utf8'),markup=html.slice(0,html.indexOf('<script src='));
 const values=new Map();
 const make=()=>({value:'',hidden:false,disabled:false,dataset:{},options:[{},{}],innerHTML:'',textContent:'',querySelectorAll:()=>[],querySelector:()=>null,replaceChildren(){},classList:{toggle(){}},addEventListener(){},click(){this.onclick?.();}});
 for(const [,id] of markup.matchAll(/\sid="([^"]+)"/g))values.set(id,make());
 const document={getElementById:id=>values.get(id),querySelectorAll:()=>[],querySelector:()=>make(),addEventListener(){}};
 let n=0;const localStorage={getItem:()=>null,setItem(){n++}};
 const context={document,localStorage,structuredClone,Date,URL,Blob,Map,Set,Math,JSON,crypto:crypto.webcrypto,confirm:()=>true,alert:()=>{},prompt:()=>null,navigator:{},setTimeout,clearTimeout,console,addEventListener(){},FudePlanner:planner,FudeSync:sync,FudeHome:require('../fude-home.js'),FudeAccess:require('../fude-access.js'),FudeBackup:require('../fude-backup.js'),FudeBulletin:require('../fude-bulletin.js'),FudeWord:require('../fude-word.js'),fudeApi:{configured:false,hasConfig:false}};
 context.window=context;
 vm.createContext(context);
 const code=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
 vm.runInContext(code,context);
 assert.equal(values.get('workArea').hidden,false);assert.equal(values.get('localBackup').hidden,false);
 assert(values.get('table').innerHTML.includes('未安排'));
 const sample=vm.runInContext(`d=normalizeState({roles:[{id:'rA',name:'A',active:true,count:1},{id:'rB',name:'B',active:true,count:1}],people:[{id:'a',name:'甲',active:true,roles:['rA','rB']},{id:'b',name:'乙',active:true,roles:['rA']}],weeks:{},bulletins:{}});$('month').value='2099-01';$('generate').onclick();JSON.stringify(d.weeks)`,context);
 assert(Object.values(JSON.parse(sample)).every(w=>w.rA[0]==='乙'&&w.rB[0]==='甲'));assert(n>0);
});
test('bulletin cover crop preserves both zero and maximum positions',()=>{
 const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
 const snippet=html.slice(html.indexOf("let coverPhoto=''"),html.indexOf('function preview()'));
 const values={photoX:{value:'0'},photoY:{value:'100'},photoScale:{value:'100'}};
 const ctx={$:name=>values[name]||{value:''}};
 vm.createContext(ctx);vm.runInContext(snippet,ctx);
 const result=ctx.form();
 assert.equal(result.photoX,0);assert.equal(result.photoY,100);
 values.photoX.value='100';values.photoY.value='0';assert.equal(ctx.form().photoX,100);assert.equal(ctx.form().photoY,0);
});
