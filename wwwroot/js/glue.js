(()=>{
 const id=x=>document.getElementById(x),num=(v,u)=>window.CsBench?CsBench.fmt(v,u):v+' '+u,key=location.pathname,shell=(()=>{try{return parent!==window&&parent.RB}catch{return null}})();
 let wants=new Set(),last={},hold={},info='',on=false;
 const post=(kind,o)=>fetch('/api/live',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,...o})}).catch(()=>{});
 const send=(kind,o,gap=250)=>{hold[kind]=o;const at=last[kind]||0,due=gap-(Date.now()-at);if(due>0){if(!hold['t'+kind])hold['t'+kind]=setTimeout(()=>{hold['t'+kind]=0;last[kind]=Date.now();post(kind,hold[kind])},due);return}last[kind]=Date.now();post(kind,o)};
 const tell=()=>shell?.status?.(key,{on,text:info}),say=t=>{if(t!=info){info=t;tell()}};
 Hub.on('state',s=>{wants=new Set((s.overlay?.widgets||[]).filter(w=>w.on).map(w=>w.type));window.csLiveGap=wants.has('scope')?120:500});
 const seen=x=>x&&!x.hidden,plugged=()=>seen(id('mtDisc'))||seen(id('pwDisc'))||seen(id('scDisc'))||seen(id('flDisc'))||seen(id('msBar'))||!!id('uaConnect')?.querySelector('.fa-plug-circle-xmark');
 function folded(){const b=['mtDisc','pwDisc','scDisc','flDisc'].map(id).find(Boolean);if(!b)return()=>{};const card=b.closest('.tq-card'),h=card.querySelector('h2'),row=b.parentNode;card.classList.add('rb-conn');row.classList.add('rb-connrow');
  const more=document.createElement('button');more.type='button';more.className='btn btn-sm btn-link rb-connmore';const draw=()=>more.textContent=card.classList.contains('open')?'Close settings':'Settings';more.onclick=()=>{card.classList.toggle('open');draw()};draw();row.append(more);
  return ()=>{card.classList.toggle('on',on);if(!on){card.classList.remove('open');draw()}}}
 addEventListener('load',()=>{
  if(document.body.dataset.tool){const fold=folded(),check=()=>{const p=plugged();if(p!=on){on=p;if(!on)info='';fold();tell();dispatchEvent(new Event('resize'))}};new MutationObserver(check).observe(document.querySelector('.page-container')||document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden']});check();tell()}
  if(typeof CsMeter!='undefined'&&id('mtVal'))CsMeter.onReading(r=>{const text=r.ol?'OL':num(r.value,r.unit||''),t=q=>{const v=id(q)?.textContent||'';return /\d/.test(v)?v:''};say(text);if(shell)shell.meterMode=r.mode||'';send('meter',{label:id('mtLabel')?.value||'',text,min:t('mtMin'),max:t('mtMax')})});
  if(typeof CsPsu!='undefined'&&id('pwI'))CsPsu.onReading(r=>{const a=num(r.i,'A'),v=isFinite(r.v)?num(r.v,'V'):'';say(v?a+', '+v:a);send('power',{a,v,w:v?num(r.v*r.i,'W'):''})});
  if(window.csScopeTool&&window.CsBench?.onLive)CsBench.onLive((k,d)=>{if(k!='scope')return;const one=d.ch.find(c=>c.m);if(one)say(num(one.m.pp,'V')+' pk-pk'+(one.m.freq?', '+num(one.m.freq,'Hz'):''));if(wants.has('scope')||id('scCv')?.dataset.live)send('scope',{ch:d.ch.map(c=>({color:c.color,lo:c.sc.centre-4*c.sc.vdiv,hi:c.sc.centre+4*c.sc.vdiv,v:c.v})),info:[...d.ch.map(c=>c.m?c.name+' '+num(c.m.pp,'V')+' pk-pk'+(c.m.freq?'  '+num(c.m.freq,'Hz'):''):c.name),num(d.tdiv,'s')+'/div']},100)});
  if(id('uaConnect')){const L=[];addEventListener('uart-line',e=>{L.push(String(e.detail).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,'').slice(0,400));if(L.length>60)L.shift();say(L.at(-1).slice(0,60));if(wants.has('uart'))send('uart',{lines:L},200)})}
  if(window.csMicro){let busy=false;setInterval(()=>{if(!wants.has('micro')||busy||!csMicro.on())return;busy=true;csMicro.jpeg(960).then(b=>b&&fetch('/api/live/picture',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:b})).catch(()=>{}).finally(()=>busy=false)},80)}
  if(window.csThermal){let busy=false;setInterval(()=>{if(csThermal.on())say(csThermal.text()||'On');if(!wants.has('thermal')||busy||!csThermal.on())return;busy=true;csThermal.jpeg().then(b=>b&&fetch('/api/live/picture?k=thermal',{method:'POST',headers:{'Content-Type':'image/jpeg'},body:b})).catch(()=>{}).finally(()=>busy=false)},160)}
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
