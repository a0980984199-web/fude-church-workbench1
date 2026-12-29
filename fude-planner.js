/* Pure planning and validation functions. No network or storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FudePlanner=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const nameOf=p=>String(p?.name??'').trim();
  const validDate=k=>/^\d{4}-\d{2}-\d{2}$/.test(k)&&Number.isFinite(Date.parse(k+'T00:00:00Z'))&&new Date(k+'T00:00:00Z').toISOString().slice(0,10)===k;
  const dateKey=x=>[x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-');
  function dates(value,weeks={},special=false){
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))return [];
    const [year,mo]=value.split('-').map(Number),start=Math.floor((mo-1)/3)*3;
    const first=new Date(year,start,1),end=new Date(year,start+3,1),keys=new Set();
    for(let day=new Date(first);day<end;day.setDate(day.getDate()+1))if(day.getDay()===0)keys.add(dateKey(day));
    if(special)for(const k of Object.keys(weeks))if(validDate(k)&&k>=dateKey(first)&&k<dateKey(end))keys.add(k);
    return [...keys].sort();
  }
  const count=r=>Number.isInteger(+r.count)&&+r.count>=1&&+r.count<=20?+r.count:1;
  const eligible=(person,role)=>!!person?.active&&Array.isArray(person.roles)&&person.roles.includes(role.id);
  const isAbsent=(state,date,person)=>(state.absences||[]).some(a=>a.date===date&&(a.personId?a.personId===person.id:a.person===person.name));
  const weekNames=week=>Object.values(week||{}).flatMap(a=>Array.isArray(a)?a.filter(Boolean):[]);
  function uniquePeople(people){
    const counts=new Map();for(const p of people||[]){const n=nameOf(p);counts.set(n,(counts.get(n)||0)+1);}
    return (people||[]).filter(p=>p.active&&nameOf(p)&&counts.get(nameOf(p))===1);
  }
  function manualError(state,date,rid,slot,name){
    if(!name)return '';
    const role=state.roles.find(r=>r.id===rid&&r.active);
    const people=(state.people||[]).filter(p=>nameOf(p)===name);
    if(!role||people.length!==1||!eligible(people[0],role))return '此同工未啟用或未設定該崗位資格。';
    if(isAbsent(state,date,people[0]))return '此同工當日已登記請假。';
    for(const [r,arr] of Object.entries(state.weeks[date]||{})){
      if(!Array.isArray(arr))continue;
      if(arr.some((v,i)=>v===name&&!(r===rid&&i===slot)))return '此同工當日已安排其他崗位。';
    }
    return '';
  }
  // Unit-capacity min-cost maximum flow. Every augmenting path increases fill count;
  // reverse edges permit reconsidering earlier flexible assignments.
  function minCostMatching(slots,people,allow,cost){
    const n=slots.length,m=people.length,source=0,sink=n+m+1,graph=Array.from({length:sink+1},()=>[]);
    function edge(from,to,cap,c){
      const a={to,rev:graph[to].length,cap,c},b={to:from,rev:graph[from].length,cap:0,c:-c};
      graph[from].push(a);graph[to].push(b);return a;
    }
    const links=[];
    for(let i=0;i<n;i++){edge(source,i+1,1,0);links[i]=[];
      for(let j=0;j<m;j++)if(allow(slots[i],people[j]))links[i].push([j,edge(i+1,n+j+1,1,cost(slots[i],people[j],i,j))]);
    }
    for(let j=0;j<m;j++)edge(n+j+1,sink,1,0);
    for(;;){
      const dist=Array(graph.length).fill(Infinity),prev=Array(graph.length),inQ=Array(graph.length).fill(false),q=[source];dist[source]=0;inQ[source]=true;
      for(let k=0;k<q.length;k++){
        const u=q[k];inQ[u]=false;
        for(let i=0;i<graph[u].length;i++){const e=graph[u][i],v=e.to;
          if(e.cap&&dist[v]>dist[u]+e.c){dist[v]=dist[u]+e.c;prev[v]=[u,i];if(!inQ[v]){q.push(v);inQ[v]=true;}}
        }
      }
      if(!Number.isFinite(dist[sink]))break;
      for(let v=sink;v!==source;){const [u,i]=prev[v],e=graph[u][i];e.cap--;graph[v][e.rev].cap++;v=u;}
    }
    return links.map(a=>{const used=a.find(([,e])=>e.cap===0);return used?people[used[0]]:null;});
  }
  function buildSchedule(state,dateList,{replace=false,onlySlots=null}={}){
    const selected=[...new Set(dateList)].filter(validDate).sort(),weeks=structuredClone(state.weeks||{});
    const roles=(state.roles||[]).filter(r=>r.active),people=uniquePeople(state.people);
    const scope=new Set(selected),roleCount=new Map(),total=new Map(),historyRole=new Map(),historyTotal=new Map();
    const add=(map,k)=>map.set(k,(map.get(k)||0)+1);
    function tally(week,rmap,tmap){for(const [rid,arr] of Object.entries(week||{}))if(Array.isArray(arr))for(const n of arr.filter(Boolean)){add(rmap,rid+'|'+n);add(tmap,n);}}
    const first=selected[0];
    for(const [date,week] of Object.entries(weeks))if(validDate(date)&&date<first&&!scope.has(date))tally(week,historyRole,historyTotal);
    let added=0;
    for(const date of selected){
      const week=weeks[date]??(weeks[date]={});
      if(replace)for(const r of roles)week[r.id]=[];
      const used=new Set(weekNames(week)),available=people.filter(p=>!used.has(p.name)&&!isAbsent(state,date,p));
      const priorKey=new Date(Date.parse(date)-7*86400000).toISOString().slice(0,10),prior=weeks[priorKey]||{};
      const priorNames=new Set(weekNames(prior));
      const slots=[];
      for(const r of roles){
        const arr=Array.isArray(week[r.id])?week[r.id]:[];
        for(let i=0;i<count(r);i++)if(!arr[i]&&(!onlySlots||onlySlots.some(s=>s.date===date&&s.role===r.id&&s.slot===i)))slots.push({role:r,slot:i});
      }
      // Include already-filled assignments from the selected week in load scoring.
      tally(week,roleCount,total);
      const matches=minCostMatching(slots,available,(s,p)=>eligible(p,s.role),(s,p,i,j)=>{
        const rkey=s.role.id+'|'+p.name;
        return (prior[s.role.id]||[]).includes(p.name)*12000+priorNames.has(p.name)*6000+
          s.slot*500+(roleCount.get(rkey)||0)*250+(total.get(p.name)||0)*180+
          Math.min(100,historyRole.get(rkey)||0)*4+Math.min(100,historyTotal.get(p.name)||0)*2+
          ((j+selected.indexOf(date)*3+i)%Math.max(1,available.length));
      });
      slots.forEach((s,i)=>{
        const p=matches[i];if(!p)return;
        const arr=Array.isArray(week[s.role.id])?week[s.role.id]:[];
        while(arr.length<=s.slot)arr.push('');
        arr[s.slot]=p.name;week[s.role.id]=arr;
        add(roleCount,s.role.id+'|'+p.name);add(total,p.name);added++;
      });
    }
    return {weeks,added,...diagnose({...state,weeks},selected)};
  }
  function diagnose(state,dates){
    let required=0,filled=0,missing=0;const issues=[];
    for(const date of dates){
      const week=state.weeks[date]||{};
      for(const r of state.roles.filter(x=>x.active)){
        const arr=Array.isArray(week[r.id])?week[r.id]:[];
        for(let i=0;i<count(r);i++){
          required++;
          if(!arr[i]){missing++;continue;}
          filled++;
          const reason=manualError(state,date,r.id,i,arr[i]);
          if(reason)issues.push({date,role:r.name,slot:i+1,name:arr[i],reason});
        }
        if(arr.slice(count(r)).some(Boolean))issues.push({date,role:r.name,reason:'既有安排超過目前設定人數，請確認後調整。'});
      }
    }
    return {required,filled,missing,issues};
  }
  function planSongs(plan,dates,{replace=false}={}){
    const weeks=structuredClone(plan.weeks||{}),songs=plan.songs||[],counts=new Map();let added=0,missing=0;
    for(const date of dates){
      const w=weeks[date]??(weeks[date]={});
      if(replace)for(const slot of ['fast','taiwanese','slow1','slow2'])w[slot]='';
      const used=new Set([w.fast,w.taiwanese,w.slow1,w.slow2].filter(Boolean));
      const usedTitles=new Set(songs.filter(s=>used.has(s.id)).map(s=>String(s.title).trim().toLowerCase()));
      for(const id of used)counts.set(id,(counts.get(id)||0)+1);
      for(const [slot,type] of [['fast','fast'],['taiwanese','taiwanese'],['slow1','slow'],['slow2','slow']]){
        if(w[slot])continue;
        const list=songs.filter(s=>s.type===type&&!used.has(s.id)&&!usedTitles.has(String(s.title).trim().toLowerCase()))
          .sort((a,b)=>(counts.get(a.id)||0)-(counts.get(b.id)||0)||String(a.id).localeCompare(String(b.id)));
        if(!list.length){missing++;continue;}
        const s=list[0];w[slot]=s.id;used.add(s.id);usedTitles.add(String(s.title).trim().toLowerCase());counts.set(s.id,(counts.get(s.id)||0)+1);added++;
      }
    }
    return {weeks,added,missing};
  }
  function songError(plan,date,slot,id){
    if(!id)return '';
    const song=plan.songs.find(s=>s.id===id);
    const type=slot==='fast'?'fast':slot==='taiwanese'?'taiwanese':'slow';
    if(!song||song.type!==type)return '歌曲類型不符。';
    const title=String(song.title).trim().toLowerCase();
    const other=Object.entries(plan.weeks[date]||{}).filter(([k])=>k!==slot).map(([,v])=>plan.songs.find(s=>s.id===v));
    if(other.some(s=>s&&(s.id===id||String(s.title).trim().toLowerCase()===title)))return '同一場敬拜不可重複安排同一首歌。';
    return '';
  }
  return {validDate,dates,dateKey,count,eligible,isAbsent,uniquePeople,manualError,minCostMatching,buildSchedule,diagnose,planSongs,songError};
});
