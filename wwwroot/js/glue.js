(()=>{
 let last=0,wait=0,next=null;
 const send=o=>{next=o;const go=()=>{last=Date.now();wait=0;fetch('/api/live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(next)}).catch(()=>{})};if(wait)return;const d=Math.max(0,250-(Date.now()-last));wait=setTimeout(go,d)};
 const num=(v,u)=>window.CsBench?CsBench.fmt(v,u):v+' '+u;
 addEventListener('load',()=>{
  if(typeof CsMeter!='undefined')CsMeter.onReading(r=>send({kind:'meter',label:document.getElementById('mtLabel')?.value||'',text:r.ol?'OL':num(r.value,r.unit||'')}));
  if(typeof CsPsu!='undefined')CsPsu.onReading(r=>send({kind:'power',label:'Current draw',text:num(r.i,'A'),extra:isFinite(r.v)?num(r.v,'V'):''}));
  let seen=null;if(window.csScopeTool)setInterval(()=>{const m=(csScopeTool.meas()||[]).find(Boolean),w=csScopeTool.shown();if(m&&w&&w!==seen&&(seen=w))send({kind:'scope',label:'Oscilloscope',text:num(m.pp,'V')+' pk-pk',extra:m.freq?num(m.freq,'Hz'):''})},500);
  const box=document.getElementById('flBufs');
  if(box&&window.csFlashTool){
   const saved=new Map();
   const paint=()=>box.querySelectorAll('.fl-buf').forEach(row=>{if(row.querySelector('.rb-save'))return;const id=+row.dataset.id,b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-primary rb-save';b.textContent=saved.has(id)?'Saved':'Save to repair';b.disabled=saved.get(id)===csFlashTool.bufs().find(x=>x.id===id)?.crc;row.querySelector('.fl-row').prepend(b);
    b.onclick=async e=>{e.stopPropagation();const d=csFlashTool.bufs().find(x=>x.id===id),s=await api('state');if(!s.active)return toast('Open a repair first, so the dump has somewhere to go.',true);
     b.disabled=true;b.textContent='Saving...';const f=new FormData();f.append('file',new Blob([d.bytes]),/\.\w{2,4}$/.test(d.name)?d.name:d.name+'.bin');f.append('kind','dump');const bad=d.check?.checks.filter(c=>c.level!='ok'&&c.level!='info').map(c=>c.title)||[];f.append('note',bad.length?'Checker: '+bad.join('; '):'Checker found no problems');
     try{await api('repairs/'+s.active.id+'/files','POST',f);saved.set(id,d.crc);b.textContent='Saved';toast('Saved to '+s.active.number)}catch(x){b.disabled=false;b.textContent='Save to repair';toast(x.message,true)}}});
   new MutationObserver(paint).observe(box,{childList:true});paint();
  }
 });
})();
