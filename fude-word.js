/* Direct Office Open XML document generation (ZIP stored entries, no dependencies). */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.FudeWord=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const MIME='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
 const enc=new TextEncoder();
 const xml=s=>String(s??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g,'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
 const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let k=0;k<8;k++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);return n>>>0;});
 function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
 function zip(entries){
  const blocks=[],central=[];let offset=0,centralSize=0;
  const make=n=>new Uint8Array(n),view=b=>new DataView(b.buffer);
  for(const [path,text] of Object.entries(entries)){
   const name=enc.encode(path),data=enc.encode(text),crc=crc32(data);
   const local=make(30),lv=view(local);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x800,true);lv.setUint16(12,33,true);lv.setUint32(14,crc,true);lv.setUint32(18,data.length,true);lv.setUint32(22,data.length,true);lv.setUint16(26,name.length,true);
   blocks.push(local,name,data);
   const dir=make(46),dv=view(dir);dv.setUint32(0,0x02014b50,true);dv.setUint16(4,20,true);dv.setUint16(6,20,true);dv.setUint16(8,0x800,true);dv.setUint16(14,33,true);dv.setUint32(16,crc,true);dv.setUint32(20,data.length,true);dv.setUint32(24,data.length,true);dv.setUint16(28,name.length,true);dv.setUint32(42,offset,true);
   central.push(dir,name);centralSize+=dir.length+name.length;offset+=local.length+name.length+data.length;
  }
  const end=make(22),ev=view(end);ev.setUint32(0,0x06054b50,true);ev.setUint16(8,central.length/2,true);ev.setUint16(10,central.length/2,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
  const out=make(offset+centralSize+end.length);let pos=0;for(const b of [...blocks,...central,end]){out.set(b,pos);pos+=b.length;}return out;
 }
 const decl='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 const font='<w:rFonts w:ascii="Microsoft JhengHei" w:hAnsi="Microsoft JhengHei" w:eastAsia="Microsoft JhengHei"/>';
 function para(text,{bold=false,size=20,color='3C4540',align='left',after=0}={}){
  const lines=String(text??'').split(/\r?\n/);
  return '<w:p><w:pPr><w:spacing w:after="'+after+'" w:line="260" w:lineRule="auto"/><w:jc w:val="'+align+'"/></w:pPr><w:r><w:rPr>'+font+(bold?'<w:b/>':'')+'<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/><w:szCs w:val="'+size+'"/></w:rPr>'+lines.map((v,i)=>(i?'<w:br/>':'')+'<w:t xml:space="preserve">'+xml(v)+'</w:t>').join('')+'</w:r></w:p>';
 }
 function cell(text,width,{fill='',bold=false,span=1,align='center',size=20,color='3C4540'}={}){
  return '<w:tc><w:tcPr><w:tcW w:w="'+width+'" w:type="dxa"/>'+(span>1?'<w:gridSpan w:val="'+span+'"/>':'')+(fill?'<w:shd w:fill="'+fill+'" w:val="clear"/>':'')+'<w:vAlign w:val="center"/></w:tcPr>'+para(text,{bold,size,color,align})+'</w:tc>';
 }
 const row=(cells,header=false)=>'<w:tr><w:trPr><w:cantSplit/>'+(header?'<w:tblHeader/>':'')+'</w:trPr>'+cells.join('')+'</w:tr>';
 function table(widths,rows){
  const borders=['top','left','bottom','right','insideH','insideV'].map(x=>'<w:'+x+' w:val="single" w:sz="4" w:color="D9DED7"/>').join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="'+widths.reduce((a,b)=>a+b,0)+'" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>'+borders+'</w:tblBorders><w:tblCellMar><w:top w:w="70" w:type="dxa"/><w:left w:w="75" w:type="dxa"/><w:bottom w:w="70" w:type="dxa"/><w:right w:w="75" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>'+widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+rows.join('')+'</w:tbl>';
 }
 function documentXML({title,dates,roles,weeks,themes,people=[]}){
  if(!Array.isArray(dates)||!dates.length||!Array.isArray(roles))throw new Error('請先選擇季度月份。');
  const width=15100,parts=[];
  const chunks=roles.length?Array.from({length:Math.ceil(roles.length/7)},(_,i)=>roles.slice(i*7,i*7+7)):[[]];
  parts.push(para(title,{bold:true,size:34,color:'536F61',align:'center',after:160}));
  parts.push(para('季度輪值表｜每月主題及特別聚會日期｜可直接編輯',{size:22,color:'536F61',align:'center',after:160}));
  chunks.forEach((group,i)=>{
   if(i)parts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'+para(title,{bold:true,size:28,color:'536F61',after:120}));
   if(chunks.length>1)parts.push(para('崗位分組 '+(i+1)+' / '+chunks.length,{bold:true,size:22,color:'536F61',after:80}));
   const widths=group.length?[1500,...group.map(()=>Math.floor((width-1500)/group.length))]:[width];
   const rows=[row(['日期',...group.map(r=>r.name)].map((n,j)=>cell(n,widths[j],{fill:'718B78',bold:true,color:'FFFFFF'})),true)];
   let month='';
   for(const day of dates){
    const mk=day.slice(0,7);
    if(month!==mk){month=mk;rows.push(row([cell(mk.slice(0,4)+'年'+Number(mk.slice(5))+'月主題：'+(themes[mk]||'（尚未設定）'),widths.reduce((a,b)=>a+b,0),{span:widths.length,fill:'E8EFE6',bold:true,align:'left'})]));}
    const w=weeks[day]||{},date=Number(day.slice(5,7))+'/'+Number(day.slice(8));
    rows.push(row([cell(date,widths[0],{fill:'F5F2EA',bold:true}),...group.map((r,j)=>cell((w[r.id]||[]).filter(Boolean).join('、')||'—',widths[j+1]))]));
   }
   parts.push(table(widths,rows));
  });
  const counts=new Map(people.filter(Boolean).map(n=>[n,new Map()]));
  for(const day of dates)for(const r of roles)for(const n of (weeks[day]?.[r.id]||[]).filter(Boolean)){if(!counts.has(n))counts.set(n,new Map());const m=counts.get(n);m.set(r.id,(m.get(r.id)||0)+1);}
  const widths=[2400,1600,11100];
  const rows=[row(['同工','合計','各崗位次數'].map((v,i)=>cell(v,widths[i],{fill:'718B78',bold:true,color:'FFFFFF'})),true)];
  for(const [n,m] of counts){const total=[...m.values()].reduce((a,b)=>a+b,0);const detail=roles.filter(r=>m.has(r.id)).map(r=>r.name+' '+m.get(r.id)).join('、')||'—';rows.push(row([cell(n,widths[0]),cell(total,widths[1],{bold:true}),cell(detail,widths[2],{align:'left'})]));}
  parts.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'+para('季度服事次數統計',{bold:true,size:28,color:'536F61',after:160})+table(widths,rows));
  return decl+'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+parts.join('')+'<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="350" w:footer="350" w:gutter="0"/></w:sectPr></w:body></w:document>';
 }
 function build(model){
  return zip({
   '[Content_Types].xml':decl+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
   '_rels/.rels':decl+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
   'word/document.xml':documentXML(model)
  });
 }
 return {MIME,build,documentXML,crc32};
});
