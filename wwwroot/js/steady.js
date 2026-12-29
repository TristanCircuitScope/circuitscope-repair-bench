(()=>{
 if(!window.Worker)return;let w;try{const u=URL.createObjectURL(new Blob(["const t=new Map();onmessage=e=>{const [k,id,ms]=e.data;if(k=='t')t.set(id,setTimeout(()=>{t.delete(id);postMessage(id)},ms));else if(k=='i')t.set(id,setInterval(()=>postMessage(id),ms));else{clearTimeout(t.get(id));clearInterval(t.get(id));t.delete(id)}}"],{type:'text/javascript'}));w=new Worker(u);w.onerror=()=>{}}catch{return}
 const jobs=new Map(),own={st:setTimeout.bind(window),ct:clearTimeout.bind(window),ci:clearInterval.bind(window)};let n=1e9;
 w.onmessage=e=>{const j=jobs.get(e.data);if(!j)return;if(!j.every)jobs.delete(e.data);else if(j.busy)return;j.f(...j.a)};
 const add=(k,f,ms,a)=>{if(typeof f!='function')return own.st(f,ms);const id=++n;jobs.set(id,{f,a,every:k=='i'});w.postMessage([k,id,Math.max(k=='i'?4:0,+ms||0)]);return id},stop=(id,old)=>{if(id>1e9){if(jobs.delete(id))w.postMessage(['x',id])}else old(id)};
 window.setTimeout=(f,ms,...a)=>add('t',f,ms,a);window.setInterval=(f,ms,...a)=>add('i',f,ms,a);window.clearTimeout=id=>stop(id,own.ct);window.clearInterval=id=>stop(id,own.ci);
})();
