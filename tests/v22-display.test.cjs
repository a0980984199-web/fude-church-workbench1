const test=require('node:test'),assert=require('node:assert/strict');
const display=require('../fude-display.js'),backup=require('../fude-backup.js');
test('V22 font preference is local, recoverable, and handles storage errors',()=>{
 const store=new Map(),btn={setAttribute(k,v){this[k]=v}},doc={documentElement:{dataset:{}},getElementById(id){return id==='displaySize'?btn:null}};
 const getter=()=>({getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)});
 display.mount(doc,getter);assert.equal(btn.textContent,'放大文字');assert.equal(btn['aria-pressed'],'false');
 btn.onclick();assert.equal(doc.documentElement.dataset.fudeFont,'large');assert.equal(store.get(display.KEY),'large');
 display.mount(doc,getter);assert.equal(btn['aria-pressed'],'true');
 display.mount(doc,()=>{throw Error('blocked')});btn.onclick();assert.equal(doc.documentElement.dataset.fudeFont,'large');
});
test('V22 sync messages distinguish pending and attention while maintaining original text',()=>{
 assert.equal(display.classify('尚未同步 · 等候自動儲存'),'pending');
 assert.equal(display.classify('自動儲存已暫停'),'attention');
 assert.equal(display.classify('已儲存到雲端'),'normal');
});
test('V22 backup comparison counts changed records, additions and deletions, without modifying existing data',()=>{
 const current={people:[{id:'a',name:'甲'},{id:'b',name:'乙'}],bulletins:{'2027-01-03':{title:'原本',publication:{at:'old'}}}};
 const incoming={people:[{id:'a',name:'更新'},{id:'c',name:'丙'}],bulletins:{'2027-01-03':{title:'原本',publication:{at:'new'}}}};
 const before=structuredClone(current),next=structuredClone(incoming);
 const result=backup.compare(current,incoming);
 assert.deepEqual(result.find(x=>x.key==='people'),{key:'people',label:'同工',current:2,backup:2,added:1,removed:1,changed:1});
 assert.equal(result.find(x=>x.key==='bulletins').changed,1);
 assert.deepEqual(current,before);assert.deepEqual(incoming,next);
});
test('V22 comparison treats duplicate records and key-order changes correctly',()=>{
 const a={duties:[{dept:'行政',text:'提醒'},{dept:'行政',text:'提醒'}],groups:['甲','乙']};
 const b={duties:[{text:'提醒',dept:'行政'}],groups:['乙','丙']};
 const r=backup.compare(a,b);
 assert.deepEqual(r.find(x=>x.key==='duties'),{key:'duties',label:'部門職掌',current:2,backup:1,added:0,removed:1,changed:0});
 assert.equal(r.find(x=>x.key==='groups').removed,1);
});
