const test=require('node:test'),assert=require('node:assert/strict'),h=require('../fude-home.js')
const state={roles:[{active:true,id:'lead',name:'主領'}],weeks:{'2027-01-03':{lead:['<同工>']}},bulletins:{'2027-01-03':{title:'測試主題'}}}
for(const role of ['admin','member','leader'])test('V26 Taiwan Sunday '+role,()=>{
 const model=h.buildDashboard(state,{role,now:new Date('2027-01-02T16:01:00Z')})
 assert.equal(model.sunday,'2027-01-03')
 const html=h.render(model)
 if(role==='admin'){assert.match(html,/今天主日/);assert.match(html,/&lt;同工&gt;/);assert.match(html,/測試主題/)}
 else{assert.equal(model.team,undefined);assert.doesNotMatch(html,/測試主題|team26|sun26/)}
})
