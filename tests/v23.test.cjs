const test=require('node:test'),assert=require('node:assert/strict'),B=require('../fude-backup.js');
const model=()=>({people:[{id:'1',name:'甲',roles:['r']}],roles:[{id:'r'}],weeks:{day:{r:['甲','']}},tasks:[],meetings:[],absences:[],worshipPlans:{},bulletins:{day:{publication:{}}}});
test('preflight is read only and ignores unassigned slots',()=>{const d=model(),before=structuredClone(d);assert.deepEqual(B.readiness(d),{issues:[],finalized:1});assert.deepEqual(d,before)});
test('preflight identifies ambiguous names and missing references without exposing names',()=>{
 const d=model();d.people.push({id:'2',name:' 甲 ',roles:['removed']});d.weeks.day.old=['乙'];d.absences.push({personId:'999'});d.tasks.push({meetingId:'missing'});d.worshipPlans.q={songs:[],weeks:{day:{fast:'deleted'}}};
 const a=B.readiness(d);assert.equal(a.issues.length,7);assert(!JSON.stringify(a).includes('甲'));
});
