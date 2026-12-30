/* Conservative three-way merge for concurrent cooperative edits. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.FudeSync=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
 function same(a,b){
  if(a===b)return true;
  if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((v,i)=>same(v,b[i]));
  if(!record(a)||!record(b))return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
 }
 const keyed=a=>Array.isArray(a)&&a.every(x=>record(x)&&typeof x.id==='string'&&x.id.length>0)&&new Set(a.map(x=>x.id)).size===a.length;
 const ordered=(original,changed)=>same(original.filter(x=>changed.includes(x)),changed.filter(x=>original.includes(x)));
 function mergeWorkspace(base,draft,latest,conflicts,path=[]){
  function merge(original,own,other,level){
   if(same(original,own))return other;
   if(same(original,other)||same(own,other))return own;
   // A published bulletin is one atomic record: concurrent editing must not silently alter a finalized copy.
   if(level.length===2&&level[0]==="bulletins"&&[original,own,other].some(v=>v?.publication!=null)){conflicts.push(level.join("／"));return own;}
   if(record(original)&&record(own)&&record(other)){
    const keys=new Set([...Object.keys(original),...Object.keys(own),...Object.keys(other)]);
    return Object.fromEntries([...keys].map(k=>[k,merge(Object.hasOwn(original,k)?original[k]:undefined,Object.hasOwn(own,k)?own[k]:undefined,Object.hasOwn(other,k)?other[k]:undefined,[...level,k])]).filter(([,v])=>v!==undefined));
   }
   if(keyed(original)&&keyed(own)&&keyed(other)){
    const ids=a=>a.map(x=>x.id),b=ids(original),o=ids(own),t=ids(other);
    // Simultaneous explicit reordering is not safe to guess. Most app edits append records.
    if(ordered(b,o)&&ordered(b,t)){
     const old=new Map(original.map(x=>[x.id,x])),mine=new Map(own.map(x=>[x.id,x])),theirs=new Map(other.map(x=>[x.id,x]));
     return [...new Set([...t,...o,...b])].map(id=>merge(old.get(id),mine.get(id),theirs.get(id),[...level,id])).filter(x=>x!==undefined);
    }
   }
   conflicts.push(level.join('／'));return own;
  }
  return merge(base,draft,latest,path);
 }
 return {same,mergeWorkspace};
});
