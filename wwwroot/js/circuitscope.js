(()=>{
const SITE='https://circuitscope.co.uk',q=$('#csQ');let win=null;
function show(url){if(!url.startsWith(SITE+'/'))return;const w=Math.min(1500,Math.round(screen.availWidth*.85)),h=Math.round(screen.availHeight*.88);
 if(win&&!win.closed){try{win.location.href=url;win.focus();return}catch{}}
 win=window.open('about:blank','circuitscope',`popup,width=${w},height=${h},left=${Math.round((screen.availWidth-w)/2)},top=40`);if(!win)return toast('The window was blocked. Allow pop-ups for this app, then try again.',true);
 win.location.href=url;win.focus()}
document.querySelectorAll('[data-cs]').forEach(a=>a.onclick=e=>{e.preventDefault();show(a.href)});
$('#csFind').onsubmit=e=>{e.preventDefault();const t=q.value.trim(),all=e.submitter?.value=='all';if(!t)return show(SITE+(all?'/search':'/boards'));show(SITE+(all?'/search?q=':'/boards?search=')+encodeURIComponent(t))};
$('#csDock').onclick=run(async()=>{await navigator.clipboard.writeText(SITE+'/boards');toast('Copied. In OBS: Docks > Custom Browser Docks')});
api('state').then(s=>{if(!q.value&&s.active?.device)q.value=s.active.device}).catch(()=>{});
})();
