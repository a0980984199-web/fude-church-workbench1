const {test}=require('node:test'),assert=require('node:assert/strict'),draft=require('../fude-draft.js');
const store=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const base={weeks:{a:{r:['A']}},tasks:[{id:'1',title:'old',owner:'A'}],bulletins:{a:{title:'old'},b:{title:'other'}}};
const edited=structuredClone(base);edited.bulletins.a.title='draft';
test('journal saves changed sections only, exact private session, expires and clears',()=>{
 const s=store(),r=draft.make(base,edited,'binding','staff',1,1000);
 assert.deepEqual(Object.keys(r.changes),['bulletins']);
 assert(draft.write(s,r));assert.deepEqual(draft.read(s,'binding','staff',1001),r);
 assert.equal(draft.read(s,'different','staff',1001),null);assert.equal(s.getItem(draft.KEY),null);
 draft.write(s,r);assert.equal(draft.read(s,'binding','staff',1000+draft.TTL),null);
 draft.write(s,r);assert.equal(draft.read(s,'binding','leader',1001),null);
});
test('automatic recovery merges disjoint edits and refuses same-field overwrite',()=>{
 const r=draft.make(base,edited,'binding','staff',1),remote=structuredClone(base);
 remote.bulletins.b.title='remote';let result=draft.recover(r,remote);
 assert.deepEqual(result.conflicts,[]);assert.equal(result.data.bulletins.a.title,'draft');assert.equal(result.data.bulletins.b.title,'remote');
 remote.bulletins.a.title='competing';result=draft.recover(r,remote);
 assert(result.conflicts.length);assert.equal(remote.bulletins.a.title,'competing');
});
test('already committed edits are not restored again',()=>{
 const r=draft.make(base,edited,'binding','staff',1);assert.equal(draft.recover(r,edited).changed,false);
});
test('leader journal includes only authorized roster; no remember binding no journal',()=>{
 assert.equal(draft.make(base,edited,'binding','leader',1),null);assert.equal(draft.make(base,edited,'','staff',1),null);
 const own=structuredClone(edited);own.weeks.a.r=['B'];assert.deepEqual(Object.keys(draft.make(base,own,'binding','leader',1).changes),['weeks']);
});
test('quota or oversize journal fails safely rather than retaining stale draft',()=>{
 const s=store();draft.write(s,draft.make(base,edited,'binding','staff',1));
 assert.equal(draft.write(s,{oversized:'a'.repeat(draft.MAX+1)}),false);assert.equal(s.getItem(draft.KEY),null);
});
test('renaming exact owners updates tasks and calendar without guessing names',()=>{
 const d={tasks:[{owner:'甲'},{owner:'甲乙'}],calendarEvents:{a:{owner:'甲',tasks:{x:{owner:'甲'},y:{owner:'甲乙'}}}},departmentOwners:{a:'甲',b:'同工甲'}};
 draft.renameOwners(d,'甲','甲新');assert.deepEqual(d.tasks,[{owner:'甲新'},{owner:'甲乙'}]);assert.equal(d.calendarEvents.a.owner,'甲新');assert.equal(d.calendarEvents.a.tasks.x.owner,'甲新');assert.equal(d.calendarEvents.a.tasks.y.owner,'甲乙');assert.equal(d.departmentOwners.a,'甲新');assert.equal(d.departmentOwners.b,'同工甲');
});
