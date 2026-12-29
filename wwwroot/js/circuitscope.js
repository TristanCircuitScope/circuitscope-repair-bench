(()=>{
const SITE='https://circuitscope.co.uk',q=$('#csQ');let win=null;
function show(url){if(!url.startsWith(SITE+'/'))return;const w=Math.min(1500,Math.round(screen.availWidth*.85)),h=Math.round(screen.availHeight*.88);
 if(win&&!win.closed){try{win.location.href=url;win.focus();return}catch{}}
 win=window.open('about:blank','circuitscope',`popup,width=${w},height=${h},left=${Math.round((screen.availWidth-w)/2)},top=40`);if(!win)return toast('The window was blocked. Allow pop-ups for this app, then try again.',true);
 win.location.href=url;win.focus()}
document.querySelectorAll('[data-cs]').forEach(a=>a.onclick=e=>{e.preventDefault();show(a.href)});
$('#csFind').onsubmit=e=>{e.preventDefault();const t=q.value.trim(),all=e.submitter?.value=='all';if(!t)return show(SITE+(all?'/search':'/boards'));show(SITE+(all?'/search?q=':'/boards?search=')+encodeURIComponent(t))};
$('#csDock').onclick=run(async()=>{await navigator.clipboard.writeText(SITE+'/boards');toast('Copied. In OBS: Docks > Custom Browser Docks')});
const linked=async()=>{const b=$('#linkBox');let m;try{m=await api('site')}catch(e){m={on:false,problem:e.message}}
 b.replaceChildren(el('h2',{textContent:m.on?'Linked to CircuitScope':'Share with CircuitScope'}),el('p',{className:'rb-dim',style:'margin:0 0 .6rem',textContent:m.on?'Share a finished repair from its Results tab. Choose the board on a repair to see what each point should read.':'Link your free account to share repairs and readings, and to see what a board should read beside your meter.'}),m.problem?el('p',{className:'rb-warn',textContent:m.problem}):null||'',m.on&&!m.canShare?el('p',{className:'rb-warn',textContent:'Confirm your email address on CircuitScope before you can share.'}):'',
  el('div',{className:'rb-acts'},m.on?el('span',{},el('span',{textContent:'Signed in as'}),' ',own(m.name,{style:'font-weight:600'})):null,m.on?sure('Unlink',async()=>{await api('site','DELETE');linked()}):el('button',{type:'button',className:'btn btn-primary',textContent:'Link my account',onclick:run(()=>linkSite(linked))})))};linked();
api('state').then(s=>{if(!q.value&&s.active?.device)q.value=s.active.device}).catch(()=>{});
})();
