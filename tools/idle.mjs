const ROOM="I"+Math.random().toString(36).slice(2,6).toUpperCase();
let snaps=0, t0=Date.now(), id=0;
const ws=new WebSocket(`ws://127.0.0.1:8787/ws?room=${ROOM}&stage=1&pid=idle1&name=Idle&cls=rogue`);
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.t==='s'){snaps++;} if(m.t==='w') id=m.id;};
// стоим 16 c, затем шаг вправо — цикл должен проснуться
setTimeout(()=>{console.log('snapshots while idle 16s:',snaps); snaps=0; ws.send('m2'); setTimeout(()=>{ws.send('m0'); setTimeout(()=>{console.log('snapshots after 1s walk:',snaps);
  // опоздавший на этап 1 другой комнаты-пустышки: проверка автоответа ping
  const t=performance.now(); ws.send('ping'); ws.addEventListener('message',e=>{ if(e.data==='pong'){console.log('pong ms',(performance.now()-t).toFixed(1)); ws.close(); process.exit(0);} });
},600)},1000)},16000);
