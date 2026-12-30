const http=require('http'),fs=require('fs');
const {Server}=require('socket.io');
const srv=http.createServer((q,r)=>{r.setHeader('content-type','text/html; charset=utf-8');fs.createReadStream(__dirname+'/index.html').pipe(r)});
const io=new Server(srv,{maxHttpBufferSize:3e6});
const rooms=new Map(),COL=['red','gold','green','blue'];
const newDeck=n=>{const d=[];for(let k=0;k<(n>8?2:1);k++){for(const c of COL)for(const v of ['0',...'123456789','123456789'.split(''),'skip','rev','+2','skip','rev','+2'].flat())d.push({c,v});for(let i=0;i<4;i++)d.push({c:'wild',v:'wild'},{c:'wild',v:'+4'})}return d.sort(()=>Math.random()-.5)};
const vid=r=>({...r.video,t:r.video.t+(r.video.playing?(Date.now()-r.video.at)/1000:0)});
function draw(g,id,n){while(n--){if(!g.deck.length){g.deck=g.pile.splice(0,g.pile.length-1).sort(()=>Math.random()-.5)}if(g.deck.length)g.hands[id].push(g.deck.pop())}}
const step=(g,n=1)=>{const l=g.order.length;g.turn=((g.turn+g.dir*n)%l+l)%l};
function sendUno(r){const g=r.uno;for(const [id] of r.users){io.to(id).emit('uno',g&&{hand:g.hands[id]||[],top:g.pile.at(-1),color:g.color,turn:g.order[g.turn],drew:g.drew,winner:g.winner,players:g.order.map(p=>({id:p,name:r.users.get(p),n:g.hands[p].length}))})}}
io.on('connection',s=>{
 let code,r;
 const on=(e,f)=>s.on(e,(a,cb)=>{try{f(a,typeof cb=='function'?cb:()=>{})}catch(err){console.error(err)}});
 const all=(e,d)=>io.to(code).emit(e,d);
 on('join',({name,room,size},cb)=>{
  if(r)return;
  name=String(name||'').trim().slice(0,20)||'Guest';
  let c=String(room||'').trim().toUpperCase();
  if(!c){c=Math.random().toString(36).slice(2,8).toUpperCase();rooms.set(c,{size:[2,4,20].includes(+size)?+size:4,users:new Map(),msgs:[],video:{src:'',playing:false,t:0,at:Date.now()},pin:null,id:0})}
  const x=rooms.get(c);
  if(!x)return cb({err:'No session with that code. It may have ended.'});
  if(x.users.size>=x.size)return cb({err:'That session is full.'});
  clearTimeout(x.end);code=c;r=x;const peers=[...r.users.keys()];
  r.users.set(s.id,name);s.join(code);
  cb({code,size:r.size,id:s.id,msgs:r.msgs,video:vid(r),pin:r.pin,peers});
  all('users',[...r.users]);sendUno(r);
 });
 on('video',v=>{if(!r)return;r.video={src:String(v.src).slice(0,6000),playing:!!v.playing,t:+v.t||0,at:Date.now()};all('video',vid(r))});
 on('sync',(_,cb)=>r&&cb(vid(r)));
 on('msg',({text,reply})=>{if(!r)return;text=String(text||'').slice(0,2900000);if(!text)return;
  const m={id:++r.id,by:s.id,name:r.users.get(s.id),text,reply:+reply||null,at:Date.now(),re:{}};r.msgs.push(m);if(r.msgs.length>150)r.msgs.shift();all('msg',m)});
 on('act',({id,type,val})=>{if(!r)return;const m=r.msgs.find(x=>x.id===id);if(!m)return;
  if(type=='pin'){r.pin=r.pin===id?null:id;return all('pin',r.pin)}
  if(type=='react'&&['❤️','👍','😂','😮','😢','🔥'].includes(val)){const a=new Set(m.re[val]);a.delete(s.id)||a.add(s.id);m.re[val]=[...a]}
  else if(m.by!==s.id)return;
  else if(type=='edit'){m.text=String(val).slice(0,12000);m.edited=true}
  else if(type=='del'){m.deleted=true;m.text=''}
  all('change',m)});
 on('typing',()=>r&&s.to(code).emit('typing',r.users.get(s.id)));
 on('rtc',({to,data})=>r&&r.users.has(to)&&io.to(to).emit('rtc',{from:s.id,data}));
 on('unoStart',()=>{if(!r||r.users.size<2)return;const order=[...r.users.keys()],deck=newDeck(order.length),g=r.uno={order,deck,pile:[],hands:{},turn:0,dir:1,said:{}};
  order.forEach(p=>{g.hands[p]=[];draw(g,p,7)});const i=deck.findIndex(c=>c.c!='wild');g.pile=deck.splice(i,1);g.color=g.pile[0].c;sendUno(r)});
 on('unoSay',()=>{if(r?.uno){r.uno.said[s.id]=true;all('toast',r.users.get(s.id)+' called UNO!')}});
 on('unoDraw',()=>{const g=r?.uno;if(!g||g.winner||g.order[g.turn]!==s.id)return;if(g.drew){g.drew=false;step(g)}else{draw(g,s.id,1);g.drew=true}sendUno(r)});
 on('unoPlay',({i,color})=>{const g=r?.uno;if(!g||g.winner||g.order[g.turn]!==s.id)return;const h=g.hands[s.id],c=h[i],top=g.pile.at(-1);
  if(!c||!(c.c=='wild'||c.c==g.color||c.v==top.v))return;if(c.c=='wild'&&!COL.includes(color))return;
  h.splice(i,1);g.pile.push(c);g.color=c.c=='wild'?color:c.c;g.drew=false;
  if(!h.length)g.winner=r.users.get(s.id);
  else if(h.length==1&&!g.said[s.id])draw(g,s.id,2);
  g.said[s.id]=false;
  if(c.v=='rev')g.dir*=-1;
  let n=1;
  if(c.v=='skip'||(c.v=='rev'&&g.order.length==2))n=2;
  if(c.v=='+2'||c.v=='+4'){step(g);draw(g,g.order[g.turn],+c.v[1]);n=1}
  step(g,n);sendUno(r)});
 s.on('disconnect',()=>{if(!r)return;r.users.delete(s.id);
  const g=r.uno;if(g){const i=g.order.indexOf(s.id);if(i>=0){const cur=g.order[g.turn];if(cur===s.id){step(g);g.drew=false}const next=g.order[g.turn];g.order.splice(i,1);delete g.hands[s.id];g.turn=Math.max(0,g.order.indexOf(next));if(g.order.length<2)r.uno=null}}
  all('users',[...r.users]);all('left',s.id);sendUno(r);
  if(!r.users.size){const c=code;r.end=setTimeout(()=>rooms.delete(c),20000)}});
});
srv.listen(process.env.PORT||3000);
