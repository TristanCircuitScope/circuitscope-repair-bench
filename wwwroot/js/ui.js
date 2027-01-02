(()=>{
const P=window.UIP||{prefs:null,langs:[]},DEFS={theme:'auto',dock:'dark',lang:'auto',size:100,font:'standard',contrast:false,motion:false,spacing:false,big:false,links:false,cvd:false,stay:false,speak:false},UI=window.UI={...DEFS,...P.prefs},root=document.documentElement,dock=/^\/dock/.test(location.pathname),media=q=>matchMedia(q);
const known=['en',...P.langs.map(l=>l.code)];
const choose=v=>{if(known.includes(v))return v;for(const l of navigator.languages||[]){const c=l.toLowerCase();for(const k of [c,c.split('-')[0]])if(known.includes(k))return k}return 'en'};
const lang=choose(UI.lang);window.UILANG=lang;window.UILOCALE=UI.lang=='auto'&&lang=='en'?[]:lang=='en'?'en-GB':lang;
function apply(){
 const dark=media('(prefers-color-scheme: dark)').matches,pick=dock&&UI.dock!='same'?UI.dock:UI.theme,c=root.classList;
 root.dataset.theme=pick=='auto'?(dark?'dark':'light'):pick;root.dataset.bsTheme=root.dataset.theme;root.lang=lang=='en'?'en-GB':lang;root.style.setProperty('--ui-size',UI.size/100);
 c.toggle('ui-contrast',UI.contrast||media('(prefers-contrast: more)').matches);c.toggle('ui-still',UI.motion||media('(prefers-reduced-motion: reduce)').matches);
 for(const k of ['spacing','big','links','cvd'])c.toggle('ui-'+k,!!UI[k]);for(const f of ['hyper','dys'])c.toggle('ui-'+f,UI.font==f)}
apply();for(const q of ['(prefers-color-scheme: dark)','(prefers-contrast: more)','(prefers-reduced-motion: reduce)'])media(q).addEventListener('change',apply);
window.uiApply=p=>{const was=UI.lang;Object.assign(UI,DEFS,p);apply();if(UI.lang!=was)location.reload()};
window.SIMPLE=[['Pages',[['page-customers','Customers'],['page-faults','Fault library'],['page-stream','Stream, and everything for OBS'],['page-report','Report design',1],['page-circuitscope','CircuitScope',1]]],['On a repair',[['repair-checks','Checks',1],['repair-files','Files'],['repair-quote','Quote and approval',1],['repair-pay','Payments'],['repair-timer','Time on the bench'],['repair-label','Print label',1],['repair-share','Share with CircuitScope',1]]],['On the Stream page',[['stream-tools','Tools'],['stream-chat','Chat'],['stream-bot','Commands',1],['stream-keys','Hotkeys',1]]],['In Setup',[['setup-steps','Repair steps',1],['setup-connect','Connections',1]]],['Around the window',[['more-tools','Tools I did not choose',1],['foot-layout','Layout button',1]]]];
window.simpleNow=P.simple||{};const simpleHide=()=>simpleNow.on?simpleNow.hide||SIMPLE.flatMap(g=>g[1]).filter(x=>x[2]).map(x=>x[0]):[];window.simpleHide=simpleHide;window.isHidden=k=>simpleHide().includes(k);
const simpleCss=document.createElement('style');window.uiSimple=s=>{window.simpleNow=s||{};simpleCss.textContent=simpleHide().filter(k=>/^[a-z-]+$/.test(k)).map(k=>`[data-simple="${k}"]`).join(',').replace(/(.+)/,'$1{display:none!important}');root.classList.toggle('ui-simple',!!simpleNow.on);dispatchEvent(new Event('rb-simple'))};document.head.append(simpleCss);uiSimple(simpleNow);
if(lang!='en')document.write('<script src="/ui/lang/'+lang+'.js"><\/script>');

const cache=new Map(),missing=window.UIMISS=new Set(),squash=s=>s.replace(/\s+/g,' ').trim();let pats=null;
const quote=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function find(k){
 const D=window.DICT;if(!D)return null;if(Object.hasOwn(D,k)&&D[k])return D[k];
 pats??=Object.keys(D).filter(x=>/\{\d\}/.test(x)&&D[x]).sort((a,b)=>b.length-a.length).map(x=>{const ids=[],weak=x.replace(/\{\d\}/g,'').replace(/[^\p{L}]/gu,'').length<9;return [new RegExp('^'+x.split(/(\{\d\})/).map(p=>/^\{\d\}$/.test(p)?(ids.push(p),'([\\s\\S]+?)'):quote(p)).join('')+'$'),ids,D[x],weak]});
 const fine=a=>Object.hasOwn(D,a)||a.length<80&&a.split(' ').length<8&&/\d|\.\w{2,4}$/.test(a);
 for(const [r,ids,v,weak] of pats){const m=r.exec(k);if(m&&(!weak||m.slice(1).every(fine)))return ids.reduce((o,id,i)=>o.split(id).join(Object.hasOwn(D,m[i+1])&&D[m[i+1]]||m[i+1]),v)}
 return null}
const T=window.T=s=>{if(s==null||lang=='en'&&!window.UIDEBUG)return s;s=String(s);const k=squash(s);if(!/\p{L}{2}/u.test(k)||k.length>700)return s;let v=cache.get(k);if(v===undefined){v=find(k);if(cache.size>5000)cache.clear();cache.set(k,v);if(!v)missing.add(k)}return v?s.match(/^\s*/)[0]+v+s.match(/\s*$/)[0]:s};
const SKIP='script,style,textarea,code,pre,[translate=no],.wg,[contenteditable=true]',ATTR=['placeholder','title','aria-label','alt'],done=new WeakMap(),doneA=new WeakMap(),PRESS='.rb-tabs button,.rb-pick button:not([data-act]),.rb-tpl,.rb-pats button,.rb-thumbs button,#show button';
function textNode(n){if(done.get(n)===n.data)return;const p=n.parentElement;if(!p||p.closest(SKIP))return;if(p.tagName=='OPTION'&&!p.hasAttribute('value'))p.setAttribute('value',p.text);const v=T(n.data);if(v!==n.data){done.set(n,v);n.data=v}}
function attrs(e){if(e.closest('[translate=no],.wg'))return;for(const a of ATTR){const v=e.getAttribute(a);if(!v)continue;const m=doneA.get(e)||{};if(m[a]===v)continue;const t=T(v);if(t!==v){m[a]=t;doneA.set(e,m);e.setAttribute(a,t)}}}
const press=e=>{if(e.matches(PRESS)){const v=String(e.classList.contains('on'));if(e.getAttribute('aria-pressed')!==v)e.setAttribute('aria-pressed',v)}};
const CONTROL='input:not([type=hidden]):not([type=file]),select,textarea,progress';
function label(e){if(!e.isConnected||!e.matches(CONTROL)||e.hasAttribute('aria-label')||e.hasAttribute('aria-labelledby')||e.labels?.length)return;const r=e.closest('.rb-range')?.querySelector('span'),t=e.title||r?.textContent||e.placeholder;if(!t)return;if(!e.title&&r)doneA.set(e,{...doneA.get(e),'aria-label':t});e.setAttribute('aria-label',t)}
function walk(n){if(n.nodeType==3)return textNode(n);if(n.nodeType!=1)return;const w=document.createTreeWalker(n,5);let x=n;do{x.nodeType==3?textNode(x):(label(x),attrs(x),press(x))}while(x=w.nextNode())}
new MutationObserver(l=>{for(const m of l){if(m.type=='characterData')textNode(m.target);else if(m.type=='attributes')m.attributeName=='class'?press(m.target):attrs(m.target);else for(const n of m.addedNodes)walk(n)}}).observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:[...ATTR,'class']});
for(const k of ['alert','confirm','prompt']){const f=window[k].bind(window);window[k]=(m,...r)=>f(T(m),...r)}
window.speak=t=>{if(!UI.speak||!window.speechSynthesis)return;speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(T(t));u.lang=root.lang;speechSynthesis.speak(u)};

let told=0;const tell=t=>{if(told++>4||!t)return;fetch('/api/page-error',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({page:location.pathname,text:String(t).slice(0,1500)})}).catch(()=>{})};
addEventListener('error',e=>{if(e.message)tell(e.message+' at '+String(e.filename||'').split('/').pop()+':'+e.lineno+':'+e.colno)});addEventListener('unhandledrejection',e=>tell('Promise: '+(e.reason?.stack||e.reason)));
window.uiPanel=()=>{
 const save=async()=>{apply();await api('settings/ui','PUT',Object.fromEntries(Object.keys(DEFS).map(k=>[k,UI[k]])))},set=(k,v)=>run(async()=>{const was=UI[k];UI[k]=v;await save();if(k=='lang'&&was!=v)location.reload()})();
 const list=(k,label,o)=>{const s=el('select',{className:'form-select',onchange:()=>set(k,k=='size'?+s.value:s.value)},...o.map(([v,t,own])=>{const x=new Option(t,v,false,String(v)==String(UI[k]));if(own){x.translate=false;x.lang=v}return x}));return el('label',{className:'ui-row'},el('span',{textContent:label}),s)};
 const tick=(k,label,help)=>el('label',{className:'ui-tick'},el('input',{type:'checkbox',checked:!!UI[k],onchange:e=>{set(k,e.target.checked);if(k=='speak'&&e.target.checked)setTimeout(()=>speak('Messages will be read out loud.'),200)}}),el('span',{},el('b',{textContent:label}),el('small',{textContent:help})));
 const head=t=>el('h3',{textContent:t});
 return el('div',{className:'ui-panel'},
  el('div',{className:'ui-grid'},list('lang','Language',[['auto','Same as this PC'],['en','English',1],...P.langs.map(l=>[l.code,l.name,1])]),list('theme','Light or dark',[['auto','Same as this PC'],['light','Light'],['dark','Dark']]),list('dock','Inside OBS',[['dark','Dark'],['light','Light'],['same','Same as the app']]),
   list('size','Text size',[[90,'90%'],[100,'100%'],[115,'115%'],[130,'130%'],[150,'150%'],[175,'175%'],[200,'200%']]),list('font','Lettering',[['standard','Standard'],['hyper','Easier to tell letters apart'],['dys','Dyslexia friendly']])),
  head('Easier to see'),el('div',{className:'ui-grid'},tick('contrast','High contrast','Stronger colours and borders.'),tick('cvd','Colour-blind friendly','Blue and orange in place of green and red.'),tick('links','Underline links','So links do not rely on colour.'),tick('spacing','More space between lines','Also spreads out letters and words.')),
  head('Easier to use'),el('div',{className:'ui-grid'},tick('big','Bigger buttons','Easier to press, and good for touch screens.'),tick('motion','Less movement','Turns off animation in the app. Your stream overlay is not changed.'),tick('stay','Keep messages on screen','Messages wait until you close them, and Sure? waits longer.'),tick('speak','Read messages out loud','Uses the voices on this PC.')),
  el('p',{className:'ui-note',textContent:'Everything works from the keyboard. Tab moves between items, Enter or Space presses them, and the arrow keys move the chosen overlay item. Your overlay and customer reports keep their own words and colours.'}),
  el('button',{type:'button',className:'btn btn-sm btn-outline-secondary',textContent:'Put these back to normal',onclick:run(async()=>{const was=UI.lang;Object.assign(UI,DEFS);await save();if(was!='auto')return location.reload();document.querySelectorAll('.ui-panel').forEach(p=>p.replaceWith(uiPanel()))})}))};
window.uiOpen=()=>{let d=document.getElementById('uiDlg');if(!d){d=el('dialog',{id:'uiDlg',className:'rb-dlg ui-dlg'});d.setAttribute('aria-labelledby','uiH');document.body.append(d)}d.replaceChildren(el('div',{className:'ui-top'},el('h2',{id:'uiH',textContent:'Display and accessibility'}),el('button',{type:'button',className:'btn btn-sm btn-secondary',textContent:'Close',onclick:()=>d.close()})),uiPanel());d.showModal()};
document.addEventListener('DOMContentLoaded',()=>{document.querySelectorAll('[data-ui]').forEach(b=>b.onclick=uiOpen);document.querySelectorAll('.rb-nav a.on,.rb-docktabs a.on,nav a.on').forEach(a=>a.setAttribute('aria-current','page'));if(typeof Hub!='undefined')Hub.on('ui',uiApply),Hub.on('simple',uiSimple)});
})();
