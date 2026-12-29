(()=>{
const lab=$('#mtLabel'),box=$('#mtKnown'),list=el('datalist',{id:'spots'});if(!lab||!box)return;lab.setAttribute('list','spots');document.body.append(list);let R=null,cur=null,seen='';
const draw=()=>{const w=lab.value.trim(),rows=w?knownRows(w,cur?.text,cur?.kind):[],k=w+'|'+(cur?.key||'')+'|'+Known.points.length+'|'+Known.past.length;if(k==seen)return;seen=k;
 box.replaceChildren(...(rows.length?rows:[el('p',{className:'rb-dim',style:'margin:0',textContent:!R?'Open a repair to compare readings with past repairs and with CircuitScope.':!w?'Type or choose what you are measuring to see what it should read.':'Nothing is known about this point yet. Log it, and your next repair can compare with it.'})]),
  R&&!R.board?el('button',{type:'button',className:'btn btn-sm btn-outline-secondary',style:'margin-top:.4rem',textContent:'Choose the board on CircuitScope',onclick:run(()=>chooseBoard([R.model,R.device],async b=>{await api('repairs/'+R.id,'PUT',{board:b});R.board=b;await load()}))}):R?.board?el('p',{className:'rb-dim',style:'margin:.4rem 0 0'},own(R.board.name)):'')};
const load=async()=>{await Known.load(R);list.replaceChildren(...Known.names().slice(0,3000).map(n=>new Option('',n)));seen='';draw()};
let id=0;Hub.on('state',run(async s=>{const n=s.active?.id||0,b=s.active?.board?.id||0;if(n+'-'+b===id)return;id=n+'-'+b;R=s.active;await load()}));Hub.on('entries',later(run(async()=>{if(R)await load()}),800));
lab.addEventListener('input',draw);setInterval(()=>{if(lab.value!=draw.l){draw.l=lab.value;draw()}},700);
addEventListener('load',()=>{if(typeof CsMeter!='undefined')CsMeter.onReading(r=>{const text=r.ol?'OL':window.CsBench?CsBench.fmt(r.value,r.unit||''):r.value+' '+r.unit;cur={text,kind:kindOf(r.mode),key:text};draw()})});
})();
