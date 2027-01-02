const Cust=(()=>{
const plain=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim(),digits=s=>String(s||'').replace(/\D/g,'');
const samePhone=(a,b)=>{a=digits(a);b=digits(b);return a.length>5&&b.length>5&&(a==b||a.length>8&&b.length>8&&a.slice(-9)==b.slice(-9))};
const WHY={phone:'Same phone number',email:'Same email',name:'Same name'};
const same=(L,b)=>L.map(c=>({c,why:samePhone(c.phone,b.phone)?'phone':plain(b.email)&&plain(c.email)==plain(b.email)?'email':plain(b.name)&&plain(c.name)==plain(b.name)?'name':''})).filter(x=>x.why).sort((a,b)=>Object.keys(WHY).indexOf(a.why)-Object.keys(WHY).indexOf(b.why));
const find=(L,text)=>{const w=plain(text).split(' ').filter(Boolean);return w.length?L.filter(c=>{const t=plain([c.name,c.phone,digits(c.phone),c.email,c.address].join(' '));return w.every(x=>t.includes(x))}).sort((a,b)=>plain(b.name).startsWith(plain(text))-plain(a.name).startsWith(plain(text))||String(a.name).localeCompare(String(b.name))):[]};
const more=c=>[c.phone,c.email,String(c.address||'').split('\n')[0]].filter(Boolean).join(', ');
let n=0;
function form({people,chosen=null,all=false,label='Customer',useText='Use this customer',onpick}){
 const f={},id='cf'+ ++n,node=el('div',{className:'rb-form all'}),drop=el('div',{className:'cf-list',id,hidden:true}),warn=el('div',{className:'cf-same all',hidden:true}),other=el('input',{type:'checkbox'});let rows=[],at=-1,key='';
 warn.setAttribute('role','status');drop.setAttribute('role','listbox');drop.setAttribute('aria-label','Customers that match');
 const body=()=>Object.fromEntries(Object.keys(f).map(k=>[k,f[k].value.trim()]));
 const pick=c=>{shut();if(onpick)return onpick(c);chosen=c;draw();node.querySelector('button')?.focus()};
 const shut=()=>{drop.hidden=true;rows=[];at=-1;f.name?.setAttribute('aria-expanded','false');f.name?.removeAttribute('aria-activedescendant')};
 const mark=()=>{rows.forEach((r,i)=>{r.classList.toggle('on',i==at);r.setAttribute('aria-selected',String(i==at))});rows[at]?.scrollIntoView({block:'nearest'});at<0?f.name.removeAttribute('aria-activedescendant'):f.name.setAttribute('aria-activedescendant',rows[at].id)};
 const suggest=()=>{const M=find(people,f.name.value).slice(0,8);if(!M.length)return shut();at=-1;rows=M.map((c,i)=>{const r=el('div',{id:id+'-'+i,className:'cf-row',onpointerdown:e=>e.preventDefault(),onclick:()=>pick(c)},own(c.name,{style:'font-weight:600'}),own(more(c),{className:'rb-dim'}));r.setAttribute('role','option');return r});drop.replaceChildren(...rows);drop.hidden=false;f.name.setAttribute('aria-expanded','true');mark()};
 const check=()=>{const H=same(people,body()),k=H.map(x=>x.c.id+x.why).join();if(k!=key){key=k;other.checked=false}warn.hidden=!H.length;if(H.length)warn.replaceChildren(el('b',{textContent:'This customer may already be in your list.'}),...H.slice(0,5).map(({c,why})=>el('div',{className:'cf-hit'},el('span',{},own(c.name,{style:'font-weight:600'}),own(more(c))),el('small',{textContent:WHY[why]}),el('button',{type:'button',className:'btn btn-sm btn-primary',textContent:useText,onclick:()=>pick(c)}))),el('label',{},other,el('span',{textContent:'This is someone else. Add them as a new customer.'})));return H},soon=later(()=>{if(!chosen)check()},350);
 function draw(){
  for(const k in f)delete f[k];key='';
  if(chosen){node.replaceChildren(el('div',{className:'cf-set all'},el('div',{},own(chosen.name,{style:'font-weight:600'}),own(more(chosen),{className:'rb-dim'})),el('button',{type:'button',className:'btn btn-sm btn-outline-secondary',textContent:'Change customer',onclick:()=>{chosen=null;draw();f.name.focus()}})));return}
  const mk=(k,l,cls,big)=>{f[k]=el(big?'textarea':'input',{autocomplete:'off',oninput:()=>{if(k=='name')suggest();soon()}});if(big)f[k].rows=2;return field(l,f[k],cls)};
  const name=mk('name',label);f.name.placeholder='Search, or type a new name';f.name.setAttribute('role','combobox');f.name.setAttribute('aria-autocomplete','list');f.name.setAttribute('aria-controls',id);f.name.setAttribute('aria-expanded','false');
  f.name.onfocus=suggest;f.name.onblur=shut;
  f.name.onkeydown=e=>{if(drop.hidden)return;const m={ArrowDown:1,ArrowUp:-1}[e.key];if(m){e.preventDefault();at=at<0?(m>0?0:rows.length-1):(at+m+rows.length)%rows.length;mark()}else if(e.key=='Enter'){e.preventDefault();rows[at]?rows[at].click():(shut(),f.phone.focus())}else if(e.key=='Escape'){e.preventDefault();e.stopPropagation();shut()}};
  node.replaceChildren(el('div',{className:'cf-name'},name,drop),mk('phone','Phone'),mk('email','Email','all'),...(all?[mk('address','Address','all',1),mk('notes','Private notes about this customer','all',1)]:[]),warn);warn.hidden=true}
 async function save(){
  if(chosen)return chosen;const b=body();soon.now();shut();
  if(!b.name){if(Object.values(b).some(Boolean)){f.name.focus();throw Error('A customer needs a name.')}return null}
  if(check().length&&!other.checked){warn.scrollIntoView({block:'nearest'});throw Error('Choose the customer that is already there, or tick that this is someone else.')}
  const c={...b,id:(await api('customers','POST',b)).value};people.push(c);chosen=c;return c}
 draw();return {node,save,focus:()=>(f.name||node.querySelector('button')).focus()}}
return {form,same,find}})();
