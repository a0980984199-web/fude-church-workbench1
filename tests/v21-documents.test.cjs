const test=require('node:test'),assert=require('node:assert/strict');
const B=require('../fude-bulletin.js'),W=require('../fude-word.js'),S=require('../fude-sync.js');
const day='2027-01-03';
function model(){return {roles:[{id:'r1',name:'司會',active:true}],people:[{name:'同工甲',birthday:'01-03'}],weeks:{[day]:{r1:['同工甲']}},monthThemes:{'2027-01':'恩典'},bulletins:{}};}
test('V21 freezes dated roster, birthday and theme independently of later edits',()=>{
 const d=model(),form={date:day,title:'安息',prayerNotice:'',notes:'原版'};
 d.bulletins[day]=B.finalize(d,form,new Date('2027-01-03T00:00:00Z'));
 const frozen=structuredClone(B.view(d,day).context);
 d.weeks[day].r1[0]='同工乙';d.roles[0].name='更新崗位';d.people[0].name='改名';d.monthThemes['2027-01']='更新主題';
 assert.deepEqual(B.view(d,day),{status:'final',context:frozen,changed:true});
 assert.equal(d.bulletins[day].prayerNotice,'');
 assert.throws(()=>B.finalize(d,form),/已定稿/);
 d.bulletins[day]=B.reopen(d.bulletins[day]);
 assert.equal(B.view(d,day).context.theme,'更新主題');
 assert.equal(B.view(d,day).status,'draft');
});
test('V21 date boundaries and invalid snapshot are explicit',()=>{
 assert.equal(B.defaultPrayer('2026-12-30'),'1/6（三）晚上 7 點');
 assert.equal(B.defaultPrayer('2027-01-03'),'1/6（三）晚上 7 點');
 assert.equal(B.validDate('2027-02-30'),false);
 assert.throws(()=>B.finalize(model(),{date:day,title:' '}),/主題/);
 const d=model();d.bulletins[day]={publication:{schema:1}};
 assert.equal(B.view(d,day).status,'invalid');
});
test('V21 concurrent draft and publication changes require review, other dates merge',()=>{
 const base=model();base.bulletins[day]={date:day,title:'安息'};
 const own=structuredClone(base),other=structuredClone(base);
 own.bulletins[day]=B.finalize(own,own.bulletins[day]);
 other.bulletins[day].title='另個人改過';
 const conflicts=[];S.mergeWorkspace(base,own,other,conflicts);
 assert.deepEqual(conflicts,['bulletins／'+day]);
 other.bulletins[day]=base.bulletins[day];other.bulletins['2027-01-10']={title:'下週'};
 const ok=[];const merged=S.mergeWorkspace(base,own,other,ok);
 assert.equal(ok.length,0);assert(merged.bulletins[day].publication);assert.equal(merged.bulletins['2027-01-10'].title,'下週');
});
test('V21 Word package has ZIP signature, valid CRC and escaped XML with role chunks',()=>{
 const roles=Array.from({length:8},(_,i)=>({id:'r'+i,name:'崗位&'+i}));
 const m={title:'週表 <確認>',dates:[day],roles,weeks:{[day]:{r0:['同工甲']}},themes:{'2027-01':'恩典'},people:['同工甲','同工乙']};
 const xml=W.documentXML(m);assert(xml.includes('週表 &lt;確認&gt;'));assert(xml.includes('崗位&amp;0'));assert(xml.includes('崗位分組 2 / 2'));assert(xml.includes('季度服事次數統計'));
 const bytes=W.build(m);assert.equal(new DataView(bytes.buffer).getUint32(0,true),0x04034b50);assert.equal(W.crc32(new TextEncoder().encode('123456789')),0xcbf43926);
});
