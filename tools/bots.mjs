// Нагрузочный/функциональный тест: npx wrangler dev, затем node tools/bots.mjs
// Два бота: проходят этап 1, ждут перехода на этап 2. Считают трафик.
const HOST = process.env.HOST || "ws://127.0.0.1:8787";
const ROOM = "T" + Math.random().toString(36).slice(2, 6).toUpperCase();
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + "s", ...a);

function bot(name, cls) {
  const b = { name, cls, stage: 1, pid: name + "pid", id: 0, snaps: 0, sent: 0, last: null, mask: -1, done: false, stages: [] };
  const open = () => {
    const ws = new WebSocket(`${HOST}/ws?room=${ROOM}&stage=${b.stage}&pid=${b.pid}&name=${name}&cls=${cls}`);
    b.ws = ws;
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.t === "w") { b.id = m.id; b.stages.push(m.stage); log(name, "welcome stage", m.stage, "biome", m.biome); }
      if (m.t === "s") { b.snaps++; b.last = m.d; }
      if (m.t === "go") { log(name, "GO ->", m.st); b.stage = m.st; ws.close(); setTimeout(open, 50); }
      if (m.t === "wipe") log(name, "WIPE");
    };
    ws.onclose = (e) => { if (e.code !== 1000 && e.code !== 1005) log(name, "closed", e.code); };
  };
  open();
  const send = (s) => { if (b.ws.readyState === 1) { b.ws.send(s); b.sent++; } };
  b.timer = setInterval(() => {
    if (!b.last) return;
    const [ps, es, , , clr] = b.last;
    const me = ps.find((p) => p[0] === b.id);
    if (!me) return;
    let mask = 0;
    const alive = es.filter((e) => e[6] !== 10);
    if (clr || !alive.length) {
      mask = 2;
    } else {
      const t = alive.sort((a, c) => Math.abs(a[2] - me[1]) - Math.abs(c[2] - me[1]))[0];
      const dx = t[2] - me[1], dy = t[3] - me[2];
      if (Math.abs(dy) > 10) mask |= dy > 0 ? 8 : 4;
      if (Math.abs(dx) > 45) mask |= dx > 0 ? 2 : 1;
      else if ((dx > 0) !== (me[4] > 0)) mask |= dx > 0 ? 2 : 1;
      if (Math.abs(dx) < 70 && Math.abs(dy) < 20) send(Math.random() < 0.3 ? "ah" : "al");
      if (me[8] >= 100) send("au");
    }
    if (mask !== b.mask) { send("m" + mask); b.mask = mask; }
  }, 120);
  return b;
}

const A = bot("Alfa", "warrior"), B = bot("Beta", "mage");
const finish = (ok) => {
  for (const b of [A, B]) { clearInterval(b.timer); b.ws.close(); }
  const secs = (Date.now() - t0) / 1000;
  for (const b of [A, B]) log(`${b.name}: stages ${b.stages.join(",")} | snapshots in ${b.snaps} (${(b.snaps / secs).toFixed(1)}/s) | msgs out ${b.sent} (${(b.sent / secs).toFixed(1)}/s)`);
  log(ok ? "PASS" : "FAIL");
  process.exit(ok ? 0 : 1);
};
setInterval(() => {
  if (A.stages.includes(2) && B.stages.includes(2)) {
    const me = A.last && A.last[0].find((p) => p[0] === A.id);
    log("both on stage 2; Alfa hp/gold:", me && me[6], me && me[9]);
    const late = new WebSocket(`${HOST}/ws?room=${ROOM}&stage=1&pid=late&name=Late&cls=healer`);
    late.onmessage = (e) => { const m = JSON.parse(e.data); log("late joiner got", m.t, m.st || ""); finish(m.t === "go" && m.st === 2); };
    A.stages.push(-1); B.stages.length = 0;
  }
}, 500);
setTimeout(() => finish(false), 90000);
