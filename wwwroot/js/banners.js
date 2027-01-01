const WORDS={"w_title":"REPAIR TICKET","w_device":"DEVICE INFORMATION","w_issue":"Customer issue:","w_diag":"INITIAL DIAGNOSIS","w_update":"BENCH UPDATE","w_done":"WORK CARRIED OUT","w_status":"REPAIR STATUS","w_prog":"IN PROGRESS","w_comp":"COMPLETED","w_await":"AWAITING DIAGNOSIS","w_bench":"ON THE BENCH","w_complete":"REPAIR COMPLETE","w_brb":"BE RIGHT BACK","w_brbsub":"{number} is still on the bench","w_brbdone":"Back in a moment"};
const DEF={pos:"bottom-left",size:100,alpha:60,boxalpha:100,ox:0,oy:0,radius:100,traces:true,edge:14,edgecol:"",shadow:0,shadowcol:"#000000",card:"#eceff3",dark:"#1f2937",line:"#aeb9c9",accent:"#f2a93b",ok:"#3fbf7f",fonthead:"Repair Bench",stylehead:"standard",headsize:100,fontbody:"Repair Bench",stylebody:"standard",bodysize:100,head:"#1f2937",ink:"#10151f",boxtext:"#ffffff",boxlabel:"#b4c2d8",pilltext:"#10151f",bar:true,barpos:"bottom",barsize:100,bary:0,bug:true,logopos:"top-right",logosize:100,logoalpha:100,logox:0,logoy:0,logotext:"",logotextpos:"below",logotextbox:true,brbsize:100,brbalpha:100,fontbrb:"Repair Bench",stylebrb:"standard",brbcol:"#1f2937",brbtext:"#ffffff",brbsub:"#f2a93b",trans:"slide-left",speed:500,barText:'',logo:'',statusText:'',finished:false,layer:''};
const BARKEYS={barcol:'card',bardark:'dark',barink:'head',barboxtext:'boxtext',barpilltext:'pilltext',baralpha:'alpha',barboxalpha:'boxalpha',barradius:'radius',fontbar:'fonthead',stylebar:'stylehead',...Object.fromEntries(['fill','2','ang','img','fit'].map(x=>['barcol'+x,'card'+x])),...Object.fromEntries(['pat','patsize','patline','patalpha','patcol','patimg'].map(x=>['bar'+x,'card'+x]))};
const OLDBAR={barcol:'#eceff3',bardark:'#1f2937',barink:'#10151f',barboxtext:'#ffffff',barpilltext:'#10151f',baralpha:60,barboxalpha:100,barradius:100,fontbar:'Repair Bench',stylebar:'standard',barpat:'none'};
function upgradeLook(l,template){if(!l||!('wgpat' in l)&&!('bartextsize' in l)&&!Object.keys(BARKEYS).some(k=>k in l))return l||{};
 const n={...l},own={};for(const [b,k] of Object.entries(BARKEYS)){const v=l[b]??OLDBAR[b];delete n[b];if(v===undefined||k=='cardang')continue;const at=k=='cardpat'?(l.cardpat??(l.traces===false?'none':'circuit')):l[k]??DEF[k];if(v===at||k=='cardpat'&&v=='none'&&at=='circuit'||b=='barink'&&(v===(l.ink??DEF.ink)||v=='#10151f')||at===undefined&&!(b in l))continue;own[k]=v}
 const z=+l.bartextsize||100;delete n.bartextsize;delete n.wgpat;if(template)return n;if(z!=100)for(const q of ['number','text','badge'])n['tx_bar_'+q+'_s']=z;if(!l.barOwn&&Object.keys(own).length)n.barOwn={on:true,...own};return n}
function upgradeItem(w){const o=w.own;if(!o||o.v==2)return w;const n={on:!!o.on,v:2};if(!o.on)return {...w,own:n};const put=(k,v)=>{if(v!==undefined&&v!=='')n[k]=v};
 for(const x of ['','fill','2','ang','img','fit'])put('card'+x,o['bg'+x]);for(const x of ['pat','patsize','patline','patalpha','patcol','patimg'])put('card'+x,o['bg'+x]);if(!n.cardpat)n.cardpat='none';for(const k of ['head','ink','boxtext'])put(k,o.text);put('boxlabel',o.label);put('accent',o.accent);put('dark',o.dark);if(o.dark)n.darkfill='colour';put('edgecol',o.edge);put('alpha',o.alpha??100);put('radius',o.radius);if(o.line!==undefined)n.edge=Math.round(o.line/.43);return {...w,own:n}}
function worn(S,o){if(!o?.on)return S;const n={...S};for(const k in o)if(k!='on'&&k!='v'&&o[k]!==undefined&&o[k]!=='')n[k]=o[k];return n}
function strip(S,o){const n={...worn(S,o)},k=n.cardpat??(n.traces===false?'none':'circuit');n.cardpat=k=='circuit'&&!(o?.on&&o.cardpat)?'none':k;n.cardpatsize=(n.cardpatsize??100)*.57;n.cardpatline=(n.cardpatline??4)*.6;return n}
function tx(c,S,k,col,draw){const g=q=>S['tx_'+k+'_'+q],was=[HF,HS,HZ,BF,BS,BZ],z=(g('s')??100)/100;HF=g('f')||HF;BF=g('f')||BF;HS=g('w')||HS;BS=g('w')||BS;HZ*=z;BZ*=z;c.fillStyle=g('c')||col;const r=draw();[HF,HS,HZ,BF,BS,BZ]=was;return r}
let HF='Repair Bench',HS='standard',BF='Repair Bench',BS='standard',HZ=1,BZ=1;
function F(c,s,w){const body=w==400,f=body?BF:HF,st=body?BS:HS,own=!f||f=='Repair Bench';let wt=body?400:w==600?600:700;
 if(st=='regular'||st=='italic')wt=own&&!body?600:400;if(st=='bold'||st=='bold-italic')wt=700;
 c.font=`${/italic/.test(st)?'italic ':''}${wt} ${s*(body?BZ:HZ)}px ${own?'':'"'+f.replace(/["\\]/g,'')+'",'}${body?'GF':'GFH,GF'}`;c.letterSpacing=body||!own?'0px':s*HZ*.01+'px'}
let R=1;
function rr(c,x,y,w,h,r,f){c.beginPath();c.roundRect(x,y,w,h,r*R);c.fillStyle=f;c.fill()}
const Pics={m:new Map(),v:0,on:null,get(u){if(!u)return null;if(!this.m.has(u)){this.m.set(u,null);const i=new Image();i.onload=()=>{this.m.set(u,i);this.v++;this.on?.()};i.src=u}return this.m.get(u)}};
function shade(c,S,b,x,y,w,h){if(S[b+'fill']!='gradient')return S[b];const a=(+(S[b+'ang']??90)-90)*Math.PI/180,l=(Math.abs(w*Math.cos(a))+Math.abs(h*Math.sin(a)))/2,X=x+w/2,Y=y+h/2,g=c.createLinearGradient(X-Math.cos(a)*l,Y-Math.sin(a)*l,X+Math.cos(a)*l,Y+Math.sin(a)*l);g.addColorStop(0,S[b]);g.addColorStop(1,S[b+'2']||'#2563eb');return g}
function fitPic(c,i,x,y,w,h,fit){if(fit=='stretch')return c.drawImage(i,x,y,w,h);const k=(fit=='contain'?Math.min:Math.max)(w/i.width,h/i.height),a=i.width*k,b=i.height*k;c.drawImage(i,x+(w-a)/2,y+(h-b)/2,a,b)}
function rrf(c,x,y,w,h,r,S,b){const i=S[b+'fill']=='image'?Pics.get(S[b+'img']):null;if(!i)return rr(c,x,y,w,h,r,shade(c,S,b,x,y,w,h));c.save();c.beginPath();c.roundRect(x,y,w,h,r*R);c.clip();fitPic(c,i,x,y,w,h,S[b+'fit']);c.restore()}
function frame(c,w,h,r,t,r2,S,out,inn){const oc=S.edgecol||S[out];if(t<=0)return rrf(c,0,0,w,h,r,S,inn);if(!S[inn+'fill']||S[inn+'fill']=='colour')rr(c,0,0,w,h,r,oc);else{c.beginPath();c.roundRect(0,0,w,h,r*R);c.roundRect(t,t,w-2*t,h-2*t,r2*R);c.fillStyle=oc;c.fill('evenodd')}c.shadowColor='transparent';rrf(c,t,t,w-2*t,h-2*t,r2,S,inn)}
let RECTS={};
const SECTIONS=['device','diagnosis','update','work','status'];
const ticketOrder=o=>{const l=(o||[]).filter(x=>SECTIONS.includes(x.k));for(const k of SECTIONS)if(!l.some(x=>x.k==k))l.push({k,on:k!='update'&&k!='work'});return l};
function wrap(c,t,max){const out=[];let l='';for(const word of String(t||'').split(/\s+/)){const n=l?l+' '+word:word;if(l&&c.measureText(n).width>max){out.push(l);l=word}else l=n}out.push(l);return out}
function one(c,t,x,y,max,s,w){F(c,s,w);while(s>18&&c.measureText(t).width>max)F(c,--s,w);c.fillText(t,x,y)}
const TOP=[[[16,92],[68,44],[624,44]],[[16,118],[80,66],[664,66],[680,50],[796,50],[832,18]],[[710,90],[800,90],[868,18]],[[758,132],[784,132],[850,66],[872,66],[894,42],[1184,42]]],
 TOPN=[[636,44,10],[698,90,10],[746,132,8]],
 BOT=[[[16,62],[384,62],[392,70]],[[16,46],[424,46],[450,72],[818,72]],[[428,16],[474,50],[862,50],[898,92],[1146,92],[1184,128]],[[874,16],[928,62],[1134,62],[1184,108]],[[1010,34],[1138,34],[1184,78]]],
 BOTN=[[401,74,8],[830,72,10],[998,34,10]];
function traces(c,H,col,lw=4){c.strokeStyle=col;c.fillStyle=col;c.lineWidth=lw;c.lineJoin='round';
 for(const [L,N,f] of [[TOP,TOPN,y=>y],[BOT,BOTN,y=>H-y]]){for(const l of L){c.beginPath();l.forEach(([x,y],i)=>c[i?'lineTo':'moveTo'](x,f(y)));c.stroke()}
  for(const [x,y,q] of N){c.beginPath();c.arc(x,f(y),q,0,7);c.fill();c.stroke()}}}
const PATTERNS={none:'None',circuit:'Circuit edges',board:'Circuit board',dots:'Dots',grid:'Grid',graph:'Graph paper',diagonal:'Diagonal stripes',hazard:'Wide stripes',cross:'Crosshatch',hex:'Hexagons',chevron:'Chevrons',plus:'Plus signs',waves:'Waves',bricks:'Bricks',carbon:'Carbon',scan:'Scan lines',triangles:'Triangles',topo:'Contours',image:'My picture'};
const patOf=(S,p)=>S[p+'pat']??(p=='card'?S.traces===false?'none':'circuit':'none');
function drawPat(c,S,p,x,y,w,h,r,art){
 const kind=patOf(S,p);if(kind=='none')return;const z=Math.max(.1,(+S[p+'patsize']||100)/100),al=(S[p+'patalpha']??100)/100,col=S[p+'patcol']||S.line,g0=c.globalAlpha;
 c.save();c.beginPath();c.roundRect(x,y,w,h,r);c.clip();c.globalAlpha=g0*al;c.strokeStyle=c.fillStyle=col;c.lineWidth=S[p+'patline']??4;c.lineJoin=c.lineCap='round';
 const X=x+w,Y=y+h,line=(...q)=>{c.beginPath();q.forEach(([a,b],i)=>c[i?'lineTo':'moveTo'](a,b));c.stroke()},cells=(sx,sy,f)=>{for(let j=0,b=y;b<Y+sy;b+=sy,j++)for(let i=0,a=x;a<X+sx;a+=sx,i++)f(a,b,i,j)};
 if(kind=='circuit'&&art){traces(c,h+2*y,col,c.lineWidth)}
 else if(kind=='circuit'||kind=='board'){let n=7;const rnd=()=>(n=(n*16807)%2147483647)/2147483647,s=46*z;for(let b=y+s/2;b<Y+s;b+=s){let a=x-s*rnd()*3;while(a<X){const L=s*(2+Math.floor(rnd()*4)),d=(rnd()<.5?-1:1)*(rnd()<.6?s/2:0),q=[a,b],e=[a+L+s,b+d];line(q,[a+L*.6,b],[a+L*.6+Math.abs(d),b+d],e);for(const [u,v] of [q,e]){c.beginPath();c.arc(u,v,c.lineWidth*1.7,0,7);c.fill()}a+=L+s*(1.6+rnd()*1.4)}}}
 else if(kind=='dots'){const s=40*z;cells(s,s,(a,b,i,j)=>{c.beginPath();c.arc(a+(j%2?s/2:0),b,c.lineWidth*1.1,0,7);c.fill()})}
 else if(kind=='grid'){const s=60*z;for(let a=x+s/2;a<X;a+=s)line([a,y],[a,Y]);for(let b=y+s/2;b<Y;b+=s)line([x,b],[X,b])}
 else if(kind=='graph'){const s=24*z,L=c.lineWidth;for(let i=0,a=x;a<X;a+=s,i++){c.lineWidth=i%5?L*.35:L;line([a,y],[a,Y])}for(let i=0,b=y;b<Y;b+=s,i++){c.lineWidth=i%5?L*.35:L;line([x,b],[X,b])}}
 else if(kind=='diagonal'||kind=='cross'){const s=44*z;for(let a=x-h;a<X;a+=s)line([a,Y],[a+h,y]);if(kind=='cross')for(let a=x;a<X+h;a+=s)line([a,Y],[a-h,y])}
 else if(kind=='hazard'){const s=90*z;for(let a=x-h-s;a<X+s;a+=s*2){c.beginPath();c.moveTo(a,Y);c.lineTo(a+s,Y);c.lineTo(a+s+h,y);c.lineTo(a+h,y);c.fill()}}
 else if(kind=='hex'){const q=36*z,sx=q*Math.sqrt(3),sy=q*1.5;cells(sx,sy,(a,b,i,j)=>{const u=a+(j%2?sx/2:0);line(...[-90,-30,30,90].map(t=>[u+q*Math.cos(t*Math.PI/180),b+q*Math.sin(t*Math.PI/180)]))})}
 else if(kind=='chevron'){const s=56*z;for(let b=y-s;b<Y+s;b+=s*.75){const q=[];for(let a=x-s,i=0;a<X+s;a+=s/2,i++)q.push([a,b+(i%2?s/2:0)]);line(...q)}}
 else if(kind=='plus'){const s=64*z,t=s*.16;cells(s,s,(a,b,i,j)=>{const u=a+(j%2?s/2:0);line([u-t,b],[u+t,b]);line([u,b-t],[u,b+t])})}
 else if(kind=='waves'){const s=52*z;for(let b=y;b<Y+s;b+=s*.62){c.beginPath();for(let a=x-4;a<=X+8;a+=8){const v=b+Math.sin((a-x)/(s*.55))*s*.17;a==x-4?c.moveTo(a,v):c.lineTo(a,v)}c.stroke()}}
 else if(kind=='bricks'){const s=78*z,q=s/2;for(let b=y,j=0;b<Y+q;b+=q,j++){line([x,b],[X,b]);for(let a=x+(j%2?s/2:0);a<X;a+=s)line([a,b],[a,b+q])}}
 else if(kind=='carbon'){const s=20*z;cells(s,s,(a,b,i,j)=>{if((i+j)%2)return;c.globalAlpha=g0*al;c.fillRect(a,b,s,s*.45);c.globalAlpha=g0*al*.45;c.fillRect(a,b+s*.45,s,s*.55)})}
 else if(kind=='scan'){const s=14*z;for(let b=y;b<Y;b+=s)c.fillRect(x,b,w,Math.min(s*.7,c.lineWidth))}
 else if(kind=='triangles'){const s=80*z,q=s*.866;cells(s,q,(a,b,i,j)=>{const u=a-(j%2?s/2:0);line([u,b+q],[u+s/2,b],[u+s,b+q],[u,b+q]);if((i*7+j*3)%4==0){c.globalAlpha=g0*al*.4;c.fill();c.globalAlpha=g0*al}})}
 else if(kind=='topo'){const s=30*z;for(const [fx,fy,k] of [[.18,.2,1],[.85,.75,1.6]])for(let q=s;q<Math.max(w,h)*.75;q+=s){c.beginPath();for(let t=0;t<=64;t++){const a=t/64*Math.PI*2,d=q*(1+.16*Math.sin(3*a+k)+.09*Math.sin(5*a+q/90));c[t?'lineTo':'moveTo'](x+w*fx+d*1.35*Math.cos(a),y+h*fy+d*.8*Math.sin(a))}c.stroke()}}
 else if(kind=='image'){const i=Pics.get(S[p+'patimg']);if(i){const a=220*z,b=a*i.height/i.width;cells(a,b,(u,v)=>c.drawImage(i,u,v,a,b))}}
 c.restore()}
const PatUrl={m:new Map(),get(S,p,w,h){const kind=patOf(S,p);if(kind=='none')return '';const key=[p,w,h,Pics.v,...['pat','patsize','patalpha','patcol','patline','patimg'].map(k=>S[p+k]),S.line].join('|');if(!this.m.has(key)){if(this.m.size>60)this.m.clear();const c=document.createElement('canvas');c.width=Math.max(2,w);c.height=Math.max(2,h);drawPat(c.getContext('2d'),S,p,0,0,w,h,0);this.m.set(key,c.toDataURL())}return this.m.get(key)}};
function card(S0,id){
 const S=worn(S0,S0.cardOwn);
 HF=S.fonthead;HS=S.stylehead;BF=S.fontbody;BS=S.stylebody;HZ=S.headsize/100;BZ=S.bodysize/100;R=S.radius/100;
 const LH=66*BZ*(S.tx_card_body_s??100)/100,box=(x,y,w,h,r,f)=>{c.globalAlpha=S.boxalpha/100;f===S.dark?rrf(c,x,y,w,h,r,S,'dark'):rr(c,x,y,w,h,r,f);c.globalAlpha=1};
 const m=document.createElement('canvas').getContext('2d');tx(m,S,'card_body','#000',()=>F(m,48,400));
 const all=id=='ticket',blocks=[];
 const list=()=>['list',S.w_done,String(S.done||'').split('\n').filter(x=>x.trim()).flatMap(s=>wrap(m,s,1030).map((l,i)=>[l,!i]))];
 if(all)for(const s of ticketOrder(S.order)){if(!s.on)continue;if(s.k=='device'||s.k=='status')blocks.push([s.k]);else if(s.k=='diagnosis')blocks.push(['text',S.w_diag,wrap(m,S.diagnosis,1092)]);else if(s.k=='update'&&String(S.update||'').trim())blocks.push(['text',S.w_update,wrap(m,S.update,1092)]);else if(s.k=='work'&&String(S.done||'').trim())blocks.push(list())}
 if(id=='headline')blocks.push(['device']);
 if(id=='diagnosis')blocks.push(['text',S.w_diag,wrap(m,S.diagnosis,1092)]);
 if(id=='update')blocks.push(['text',S.w_update,wrap(m,S.update,1092)]);
 if(id=='complete')blocks.push(list());
 if(!all)blocks.push(['status']);
 const H=220+blocks.reduce((a,b)=>a+(b[0]=='device'?425:b[0]=='status'?310:110+b[2].length*LH),0)+65;
 const cv=document.createElement('canvas');cv.width=1200;cv.height=H;const c=cv.getContext('2d');
 c.globalAlpha=S.alpha/100;frame(c,1200,H,46,+S.edge,Math.max(4,46-S.edge*.7),S,'dark','card');c.globalAlpha=1;drawPat(c,S,'card',+S.edge,+S.edge,1200-2*S.edge,H-2*S.edge,Math.max(4,46-S.edge*.7)*R,true);
 c.textAlign='left';tx(c,S,'card_title',S.head,()=>one(c,S.w_title,62,160,630,78,800));
 c.textAlign='right';tx(c,S,'card_number',S.head,()=>one(c,S.number,1150,160,440,96,800));c.textAlign='left';c.fillStyle=S.tx_card_rule_c||S.head;c.fillRect(62,184,1088,5);
 let y=220;
 const head=(t,y,end)=>{const w=tx(c,S,'card_head',S.head,()=>{one(c,t,60,y,end-140,56,800);return c.measureText(t).width});c.fillStyle=S.line;c.fillRect(90+w,y-16,end-90-w,3)};
 const done=id=='complete'||all&&!!S.finished,col=done?S.ok:S.accent;
 const badge=()=>{
 head(S.w_status,y+55,770);box(800,y,345,80,40,col);c.textAlign='center';tx(c,S,'card_badge',S.pilltext,()=>one(c,S.badge&&done==!!S.badgeDone?S.badge:done?S.w_comp:S.w_prog,972,y+57,310,46,800));c.textAlign='left';
 y+=115;box(55,y,1090,150,28,S.tx_card_statusbox_c||S.dark);c.strokeStyle=col;c.lineWidth=8;c.lineCap='round';c.beginPath();c.arc(140,y+75,42,0,7);c.stroke();c.beginPath();
 if(done){c.moveTo(120,y+76);c.lineTo(136,y+92);c.lineTo(164,y+60)}else{c.moveTo(140,y+52);c.lineTo(140,y+77);c.lineTo(158,y+88)}c.stroke();
 c.fillStyle=S.boxlabel;c.fillRect(222,y+35,3,80);
 tx(c,S,'card_status',S.boxtext,()=>one(c,done?S.doneText||S.w_complete:S.statusText||(id=='update'?S.w_bench:S.w_await),265,y+101,850,76,800));
 };
 for(const [type,title,lines] of blocks){
  if(type=='status'){badge();y+=195;continue}
  if(type=='device'){box(55,y,1090,385,28,S.tx_card_devbox_c||S.dark);tx(c,S,'card_devlabel',S.boxlabel,()=>one(c,S.w_device,95,y+78,1010,52,600));c.fillStyle=S.boxlabel;c.fillRect(95,y+102,1010,2);
   tx(c,S,'card_device',S.boxtext,()=>one(c,S.device,95,y+206,1010,98,800));c.fillStyle=S.boxlabel;c.fillRect(95,y+250,1010,2);tx(c,S,'card_issuelabel',S.boxlabel,()=>one(c,S.w_issue,95,y+335,430,54,600));
   c.textAlign='right';tx(c,S,'card_issue',S.boxtext,()=>one(c,S.issue,1105,y+335,560,56,600));c.textAlign='left';y+=425}
  else{head(title,y+40,1145);let ly=y+49+LH;for(const l of lines){const t=type=='list'?l[0]:l;if(type=='list'&&l[1]){c.fillStyle=S.ok;c.beginPath();c.arc(78,ly-15*BZ,10,0,7);c.fill()}tx(c,S,'card_body',S.ink,()=>{F(c,48,400);c.fillText(t,type=='list'?110:60,ly)});ly+=LH}y+=110+lines.length*LH}
 }
 return cv;
}
let cKey='',cCard=null;
function cached(S,id){const key=id+'|'+Pics.v+'|'+JSON.stringify({...S,place:0});if(key!=cKey){cKey=key;cCard=card(S,id)}return cCard}
function logoAt(c,x,y,s){const i=c.logo;if(!i)return;const k=s/Math.max(i.width,i.height);c.drawImage(i,x+(s-i.width*k)/2,y+(s-i.height*k)/2,i.width*k,i.height*k)}
function logoPlan(c,S,s,words){const L={ix:0,iy:0,w:c.logo?s:0,h:c.logo?s:0};if(!words.length)return L;const px=s*.24;L.font=f=>{HF=S.fonthead;HS=S.stylehead;HZ=1;return tx(c,S,'logo_text',S.logotextbox===false?'#ffffff':S.boxtext,()=>{F(c,px,700);return f()})};
 const z=(S.tx_logo_text_s??100)/100*px,at=S.logotextpos||'below',gap=c.logo?s*.07:0,tw=L.font(()=>Math.max(...words.map(t=>c.measureText(t).width)));L.lh=z*1.18;L.pad=S.logotextbox===false?0:z*.5;L.bw=tw+L.pad*2;L.bh=L.lh*words.length+L.pad*1.2;const W=L.w,H=L.h;
 if(at=='left'||at=='right'){L.w=W+gap+L.bw;L.h=Math.max(H,L.bh);L.iy=(L.h-H)/2;L.ty=(L.h-L.bh)/2;L.ix=at=='left'?L.bw+gap:0;L.tx=at=='left'?0:W+gap}
 else{L.w=Math.max(W,L.bw);L.h=H+gap+L.bh;L.ix=(L.w-W)/2;L.tx=(L.w-L.bw)/2;L.iy=at=='above'?L.bh+gap:0;L.ty=at=='above'?0:H+gap}return L}
function drawFrame(c,W,H,S0,id,p){
 const S=Object.assign({},DEF,S0);for(const k in WORDS)if(!S[k])S[k]=WORDS[k];
 const tall=H>W,P=S.place?.[tall?'tall':'wide']||{};RECTS={};c.clearRect(0,0,W,H);
 const bk=S.barsize/100,barH=100*bk,m=tall?40:60,base=S.barpos=='top'?(tall?150:30):H-(tall?440:130)+100-barH,barY=base+(+S.bary);
 if(id=='brb'){c.save();const q=Math.min(1,p),s=(tall?560:420)*S.brbsize/100,z=S.brbsize/100;HF=S.fontbrb;HS=S.stylebrb;HZ=z;
  c.globalAlpha=q*S.brbalpha/100;R=0;rrf(c,0,0,W,H,0,S,'brbcol');drawPat(c,S,'brb',0,0,W,H,0);c.globalAlpha=q;logoAt(c,(W-s)/2,H/2-s*.75,s);c.textAlign='center';tx(c,S,'brb_main',S.brbtext,()=>one(c,S.w_brb,W/2,H/2+s*.55,W-100,100,800));tx(c,S,'brb_sub',S.brbsub,()=>one(c,S.finished?S.w_brbdone:S.w_brbsub.split('{number}').join(S.number),W/2,H/2+s*.55+80*z,W-100,46,600));c.restore();return}
 const back=S.layer!='card';
 const words=String(S.logotext||'').split('\n').map(x=>x.trim()).filter(Boolean).slice(0,3);
 if(back&&S.bug&&(c.logo||words.length)){const s=P.logo?.w||(tall?170:140)*S.logosize/100,L=logoPlan(c,S,s,words),[v,h]=S.logopos.split('-'),x=P.logo?.x??(h=='left'?40:W-L.w-40)+(+S.logox),y=P.logo?.y??(v=='top'?(S.bar&&S.barpos=='top'?base+barH+20:tall?150:40):H-L.h-(tall?460:150))+(+S.logoy);RECTS.logo=[x,y,L.w,L.h];RECTS.logok=L.w/s;c.globalAlpha=S.logoalpha/100;if(c.logo)logoAt(c,x+L.ix,y+L.iy,s);
  if(words.length){if(S.logotextbox!==false){c.globalAlpha*=S.boxalpha/100;R=S.radius/100;rr(c,x+L.tx,y+L.ty,L.bw,L.bh,Math.min(16,L.bh/3),S.tx_logo_box_c||S.dark);c.globalAlpha=S.logoalpha/100}c.textAlign='center';L.font(()=>words.forEach((t,i)=>c.fillText(t,x+L.tx+L.bw/2,y+L.ty+L.pad*.6+L.lh*(i+.79))));c.textAlign='left'}c.globalAlpha=1}
 if(back&&S.bar){const B=strip(S,S.barOwn);HF=B.fonthead;HS=B.stylehead;HZ=B.headsize/100;R=B.radius/100;const bx=P.bar?.x??m,by=P.bar?.y??barY,bW=P.bar?.w||W-m*2;RECTS.bar=[bx,by,bW,barH];c.save();c.translate(bx,by);c.scale(bk,bk);
  const bw=bW/bk,done=id=='complete'||S.finished,put=(k,col,t,x,max,s)=>tx(c,B,'bar_'+k,col,()=>one(c,t,x,50+s*HZ*.345,max,s,800));
  c.globalAlpha=B.alpha/100;if(+B.shadow){c.shadowColor=B.shadowcol;c.shadowBlur=B.shadow*.6}const be=B.edge*.43;frame(c,bw,100,26,be,Math.max(3,26-be*.8),B,'dark','card');c.shadowColor='transparent';drawPat(c,B,'card',be,be,bw-2*be,100-2*be,Math.max(3,26-be*.8)*R);c.globalAlpha=B.boxalpha/100;
  const nw=tall?170:210,pw=tall?200:270;B.tx_bar_box_c?rr(c,16,16,nw,68,16,B.tx_bar_box_c):rrf(c,16,16,nw,68,16,B,'dark');rr(c,bw-pw-16,20,pw,60,30,done?B.ok:B.accent);c.globalAlpha=1;
  c.textAlign='center';put('number',B.boxtext,S.number,16+nw/2,nw-20,44);put('badge',B.pilltext,S.badge&&!!done==!!S.badgeDone?S.badge:done?S.w_comp:S.w_prog,bw-16-pw/2,pw-30,36);
  c.textAlign='left';put('text',B.head,S.barText||[S.device,S.issue].filter(x=>x&&x.trim()).join('  |  '),nw+(tall?32:40),Math.max(60,bw-pw-nw-(tall?64:80)),42);c.restore()}
 if(!id||p<=0||S.layer=='bar')return;
 const k=cached(S,id),[v,h]=S.pos=='centre'?['centre','centre']:S.pos.split('-');
 const top=S.bar&&S.barpos=='top'?base+barH+20:(tall?150:40),bot=S.bar&&S.barpos=='bottom'?base-20:H-(tall?330:40);
 let sc=(tall?900:680)/1200*S.size/100;sc=P.card?Math.min(P.card.w/1200,(H-20)/k.height):Math.min(sc,(W-m*2)/k.width,(bot-top)/k.height);
 const w=k.width*sc,hh=k.height*sc;
 let x=(h=='left'?m:h=='right'?W-m-w:(W-w)/2)+(+S.ox),y=(v=='top'?top:v=='bottom'?bot-hh:top+(bot-top-hh)/2)+(+S.oy);if(P.card){x=P.card.x;y=Math.max(10,Math.min(P.card.y,H-hh-10))}RECTS.card=[x,y,w,hh];
 const e=1-Math.pow(1-p,3);c.save();
 const t=S.trans;if(+S.shadow){c.shadowColor=S.shadowcol;c.shadowBlur=S.shadow*.8;c.shadowOffsetY=0}
 if(t=='slide-left')x-=(1-e)*(x+w+20);else if(t=='slide-right')x+=(1-e)*(W-x+20);else if(t=='slide-up')y+=(1-e)*(H-y+20);else if(t=='slide-down')y-=(1-e)*(y+hh+20);
 else if(t=='fade')c.globalAlpha=e;else if(t=='zoom'){c.globalAlpha=e;const z=.6+.4*e;x+=w*(1-z)/2;y+=hh*(1-z)/2;c.drawImage(k,x,y,w*z,hh*z);c.restore();return}
 else if(t=='wipe'){c.beginPath();c.rect(x,y,w*e,hh);c.clip()}
 c.drawImage(k,x,y,w,hh);c.restore();
}
function loadImg(src){return new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.onerror=()=>r(null);i.src=src})}
function loadAll(){return Promise.all([FF.load(),FH600.load(),FH700.load()])}
