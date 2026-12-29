const tpl=(c,x={})=>({card:c.bg,dark:c.box,line:c.line,accent:c.accent||'#f2a93b',ok:c.ok||'#3fbf7f',head:c.head,ink:c.ink||c.head,boxtext:c.boxtext||'#ffffff',boxlabel:c.label||'#b4c2d8',pilltext:c.pill||'#10151f',barcol:c.bg,bardark:c.box,barink:c.head,barboxtext:c.boxtext||'#ffffff',barpilltext:c.pill||'#10151f',brbcol:c.brb||c.box,brbtext:c.brbtext||'#ffffff',brbsub:c.accent||'#f2a93b',cardpat:'none',...x});
const pat=(k,col,size=100,line=3,al=100,also='bar brb')=>Object.fromEntries(['card',...also.split(' ').filter(Boolean)].flatMap(p=>[[p+'pat',k],[p+'patcol',col],[p+'patsize',size],[p+'patline',line],[p+'patalpha',al]]));
const grad=(a,b,ang=135)=>({cardfill:'gradient',card:a,card2:b,cardang:ang,barcolfill:'gradient',barcol:a,barcol2:b,barcolang:90,brbcolfill:'gradient',brbcol:a,brbcol2:b,brbcolang:ang});
const face=(h,b=h,s='standard')=>({fonthead:h,fontbody:b,fontbar:h,fontbrb:h,stylehead:s,stylebar:s,stylebrb:s});
const TEMPLATES={
 'Workshop':{
  Slate:{},
  Navy:tpl({bg:'#eceff3',box:'#0f2a4d',line:'#aeb9c9',head:'#0f2a4d',accent:'#e8b04a'},{cardpat:'circuit'}),
  Forest:tpl({bg:'#eceff3',box:'#14382b',line:'#a9bdb0',head:'#14382b',accent:'#e9b949'},{cardpat:'circuit'}),
  Crimson:tpl({bg:'#f3eef0',box:'#4a1220',line:'#cdb4bb',head:'#4a1220',accent:'#f0a35e'},{cardpat:'circuit'}),
  'Green board':tpl({bg:'#0f5132',box:'#07301d',line:'#d6a93a',head:'#f7e7b4',ink:'#f3f8f2',label:'#c9b26a',accent:'#f2c14e',ok:'#8ee07a'},{...pat('board','#2f8a5b',120,4,42),alpha:92,baralpha:92}),
  'Black board':tpl({bg:'#15171c',box:'#08090b',line:'#c79a3b',head:'#f0d48a',ink:'#ece8dd',label:'#b69a5a',accent:'#e6b450',ok:'#7ddc8f'},{...pat('board','#4a3f22',120,4,60),alpha:94,baralpha:94}),
  Blueprint:tpl({bg:'#12427a',box:'#0a2a52',line:'#7fb0e6',head:'#ffffff',ink:'#e6f0fb',label:'#9cc3ec',accent:'#ffd166',ok:'#7ee2a8'},{...pat('graph','#5f97d6',100,2.5,55),alpha:94,baralpha:94}),
  Hazard:tpl({bg:'#f5c518',box:'#16181c',line:'#5c4a05',head:'#16181c',label:'#f5c518',accent:'#ff8a1f',ok:'#48d17a'},{...pat('hazard','#e0ac00',90,3,70),alpha:95,baralpha:95,edge:22,radius:40,barradius:40})},
 'Clean':{
  'Plain white':tpl({bg:'#ffffff',box:'#111827',line:'#d1d5db',head:'#111827'},{alpha:96,baralpha:96,edge:0,shadow:30}),
  'Plain dark':tpl({bg:'#1b1f27',box:'#0b0d12',line:'#3b4252',head:'#f3f4f6',ink:'#e5e7eb',accent:'#38bdf8'},{alpha:95,baralpha:95,edge:0,shadow:35}),
  Glass:tpl({bg:'#ffffff',box:'#0f172a',line:'#64748b',head:'#0f172a',accent:'#fbbf24'},{alpha:38,baralpha:38,boxalpha:72,barboxalpha:80,edge:3,edgecol:'#ffffff',radius:140,barradius:140}),
  Paper:tpl({bg:'#f6efe0',box:'#4b3a2a',line:'#c9b58f',head:'#4b3a2a',ink:'#3a2d20',label:'#d9c7a5',accent:'#d98e32',ok:'#7fae5a'},{...pat('dots','#ddcda8',90,2.5,100,''),...face('Georgia','Georgia','bold'),alpha:97,baralpha:97,edge:6}),
  Graph:tpl({bg:'#f8fafc',box:'#1e3a5f',line:'#9fb6d3',head:'#1e3a5f',accent:'#ef6f4d',pill:'#ffffff'},{...pat('graph','#bfd3ea',100,2,90),alpha:96,baralpha:96,edge:6}),
  'High contrast':tpl({bg:'#000000',box:'#1c1c1c',line:'#ffffff',head:'#ffffff',label:'#ffffff',accent:'#ffd400',ok:'#5dff8f',brb:'#000000'},{alpha:100,baralpha:100,edge:10,edgecol:'#ffffff'})},
 'Colour':{
  Sunset:tpl({box:'#3b1235',line:'#ffd3a8',head:'#ffffff',ink:'#fff4ec',label:'#f3b9c9',accent:'#ffd166',ok:'#8df0b4'},{...grad('#f9734a','#b0307c'),...pat('triangles','#ffffff',130,2,16),brbsub:'#fff4ec',alpha:94,baralpha:94,edge:0,shadow:25}),
  Ocean:tpl({box:'#07364a',line:'#bfeaf5',head:'#ffffff',ink:'#eafaff',label:'#8fd3e8',accent:'#ffd166',ok:'#86f0b8'},{...grad('#0e7490','#1e3a8a'),...pat('waves','#ffffff',140,3,20),alpha:94,baralpha:94,edge:0,shadow:25}),
  Honeycomb:tpl({bg:'#ffb703',box:'#3d2606',line:'#8a5a00',head:'#3d2606',label:'#ffd977',accent:'#ff7b2e',ok:'#5ad17d'},{...pat('hex','#e09a00',110,5,90),alpha:95,baralpha:95}),
  Violet:tpl({box:'#24104f',line:'#d9c8ff',head:'#ffffff',ink:'#f4efff',label:'#c4b0f5',accent:'#ffc857',ok:'#83f0c0'},{...grad('#6d28d9','#312e81'),...pat('chevron','#ffffff',120,3,14),alpha:94,baralpha:94,edge:0,shadow:25}),
  Rose:tpl({bg:'#fdf2f5',box:'#7a2748',line:'#ecc3d1',head:'#7a2748',ink:'#4a1b2e',label:'#f2c6d5',accent:'#f29bb5',ok:'#7cc79a'},{...pat('plus','#f0c5d3',90,4,90),alpha:96,baralpha:96,edge:8,radius:160,barradius:160}),
  Copper:tpl({box:'#2a1710',line:'#f0c3a0',head:'#fff3ea',ink:'#fff3ea',label:'#dba98a',accent:'#ffcf6b',ok:'#93e3a3'},{...grad('#a4532b','#5b2412',115),...pat('diagonal','#ffffff',80,2,14),alpha:95,baralpha:95,edge:8,edgecol:'#e0a07a'}),
  Ice:tpl({box:'#123a56',line:'#9cc9e0',head:'#123a56',label:'#a9d4ea',accent:'#ff9f5a',ok:'#4fc79a'},{...grad('#f4fbff','#bfe3f5'),...pat('topo','#8fc4de',120,2.5,60),brbcolfill:'colour',brbcol:'#123a56',brbpat:'none',alpha:95,baralpha:95,edge:6})},
 'Gaming':{
  Night:tpl({bg:'#1b1f27',box:'#0b0d12',line:'#3b4252',head:'#f3f4f6',ink:'#e5e7eb',accent:'#38bdf8'},{cardpat:'circuit'}),
  'Neon blue':tpl({bg:'#070b1a',box:'#142358',line:'#22d3ee',head:'#e0fbff',ink:'#d5f3fa',label:'#67e8f9',accent:'#22d3ee',ok:'#4ade80'},{...pat('grid','#22d3ee',100,2,22),alpha:92,baralpha:92,edge:6,edgecol:'#22d3ee',shadow:70,shadowcol:'#22d3ee'}),
  'Neon pink':tpl({bg:'#160716',box:'#3d1240',line:'#f472b6',head:'#ffe4f3',ink:'#fbdcef',label:'#f9a8d4',accent:'#f472b6',ok:'#a3e635'},{...pat('hex','#f472b6',120,2,20),alpha:92,baralpha:92,edge:6,edgecol:'#f472b6',shadow:70,shadowcol:'#ec4899'}),
  Terminal:tpl({bg:'#04120a',box:'#02190d',line:'#1f8f4a',head:'#5cff9a',ink:'#b6ffd0',boxtext:'#5cff9a',label:'#2fae62',accent:'#ffe45c',ok:'#5cff9a',brbtext:'#5cff9a'},{...pat('scan','#1f8f4a',100,3,30),...face('Consolas','Consolas','bold'),alpha:94,baralpha:94,edge:5,edgecol:'#1f8f4a',radius:20,barradius:20}),
  Carbon:tpl({bg:'#23262c',box:'#0e1013',line:'#565d68',head:'#f1f3f5',ink:'#e3e6ea',label:'#aab1bb',accent:'#ff5a3c',ok:'#5fd48a',pill:'#ffffff'},{...pat('carbon','#31363e',110,3,100),alpha:97,baralpha:97,edge:8,edgecol:'#ff5a3c'}),
  Arcade:tpl({box:'#160b38',line:'#ffd84d',head:'#ffffff',ink:'#f3ecff',label:'#8be9fd',accent:'#ffd84d',ok:'#50fa7b'},{...grad('#3b1a8f','#0b1e5b',160),...pat('bricks','#ffffff',90,3,13),alpha:95,baralpha:95,edge:12,edgecol:'#ff4fa3',radius:15,barradius:15})}};
for(const g of Object.values(TEMPLATES))for(const n in g)g[n]=upgradeLook(g[n],true);
const STAY=['logotext','logotextpos','logotextbox','pos','size','ox','oy','bar','barpos','barsize','bary','bug','logopos','logosize','logoalpha','logox','logoy','brbsize','trans','speed','hide','headsize','bodysize'];
const LAYOUTS={
 'Ticket on the left':{look:{pos:'bottom-left',size:100,barpos:'bottom',logopos:'top-right'}},
 'Ticket on the right':{look:{pos:'bottom-right',size:100,barpos:'bottom',logopos:'top-left'},live:'top-right'},
 'Small in the corner':{look:{pos:'bottom-left',size:62,barpos:'bottom',logopos:'top-right'}},
 'Bar along the top':{look:{pos:'top-left',size:90,barpos:'top',logopos:'bottom-right'},live:'bottom-left'},
 'Big and centred':{look:{pos:'centre',size:125,barpos:'bottom',logopos:'top-right'}},
 'Chat on the right':{look:{pos:'bottom-left',size:100,barpos:'bottom',logopos:'top-right'},items:{chat:[[1400,210,460,700],[40,150,640,380]]}},
 'Chat on the left':{look:{pos:'bottom-right',size:100,barpos:'bottom',logopos:'top-right'},items:{chat:[[60,40,460,870],[40,150,640,380]]},place:{live:[540,740,470]}},
 'Full stream':{look:{pos:'bottom-left',size:100,barpos:'bottom',logopos:'top-right'},items:{chat:[[1400,210,460,700],[40,150,500,400]],counter:[[760,40,400,110],[560,335,480,95]],goal:[[760,170,600,120],[560,440,480,110]],alerts:[[760,310,620,150],[140,620,800,150]]}}};
