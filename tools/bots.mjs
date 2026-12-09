// Тест: npx wrangler dev, затем node tools/bots.mjs [flow|boss:N|shop]
// flow  — пролог → развилка → бой (два бота проходят комнаты по протоколу клиента)
// boss:N — сразу бой с боссом N (0 голем, 1 грифон, 2 королева) в тестовом режиме (герои усилены)
const HOST = process.env.HOST || "ws://127.0.0.1:8787";
const MODE = process.argv[2] || "flow";
const ROOM = "T" + Math.random().toString(36).slice(2, 6).toUpperCase();
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + "s", ...a);
const nodeQ = MODE.startsWith("boss:") ? `&node=boss:${MODE.split(":")[1]}&stage=50` : "";

function bot(name, cls, hp = {}) {
  const b = { name, cls, stage: nodeQ ? 50 : 1, pid: name + ROOM, id: 0, snaps: 0, sent: 0, last: null, mask: -1, node: null, ph: 0, stages: [], msgs: {}, charging: false, inv: null };
  const open = () => {
    const ws = new WebSocket(`${HOST}/ws?room=${ROOM}&stage=${b.stage}&pid=${b.pid}&name=${name}&cls=${cls}${nodeQ}`);
    b.ws = ws;
    ws.onmessage = (ev) => {
      if (ev.data === "pong") return;
      const m = JSON.parse(ev.data);
      b.msgs[m.t] = (b.msgs[m.t] || 0) + 1;
      if (m.t === "w") { b.id = m.id; b.node = m.node; b.run = m.run; b.W = m.W; b.shop = m.shop; b.stages.push(m.stage); log(name, "welcome n=" + m.stage, m.node.type, "b" + m.node.b, "i" + m.node.i, m.node.sc, "W=" + m.W); }
      if (m.t === "s") { b.snaps++; b.last = m.d; b.zones = Math.max(b.zones || 0, m.d[5].length); }
      if (m.t === "go") { log(name, "GO ->", m.st); b.stage = m.st; b.last = null; b.mask = -1; ws.close(); setTimeout(open, 50); }
      if (m.t === "wipe") log(name, "WIPE");
      if (m.t === "boss") log(name, "boss msg", JSON.stringify(m));
      if (m.t === "inv") b.inv = m;
      if (m.t === "toast") log(name, "toast", m.s);
      if (m.t === "shop") b.shop = m.s;
      if (m.t === "wave") log(name, "wave 2");
    };
  };
  open();
  const send = (s) => { if (b.ws.readyState === 1) { b.ws.send(s); b.sent++; } };
  b.send = send;
  b.timer = setInterval(() => {
    if (!b.last || !b.node) return;
    const [ps, es, , , clr] = b.last;
    const me = ps.find((p) => p[0] === b.id);
    if (!me) return;
    let mask = 0;
    const foes = es.filter((e) => e[6] !== 10 && e[1] !== 9);
    const t = b.node.type;
    if (t === "fork") { const dx = 1350 - me[1]; if (Math.abs(dx) > 25) mask = dx > 0 ? 2 : 1; }
    else if (clr || !foes.length) mask = 2;
    else {
      const tg = foes.sort((a, c) => Math.abs(a[2] - me[1]) - Math.abs(c[2] - me[1]))[0];
      b.ph = Math.max(b.ph, tg[9] || 0);
      const dx = tg[2] - me[1], dy = tg[3] - me[2];
      if (Math.abs(dy) > 10) mask |= dy > 0 ? 8 : 4;
      if (Math.abs(dx) > 50) mask |= dx > 0 ? 2 : 1; else if ((dx > 0) !== (me[4] > 0)) mask |= dx > 0 ? 2 : 1;
      if (Math.abs(dx) < 90 + (tg[1] >= 20 ? 70 : 0) && Math.abs(dy) < 30) {
        if (Math.random() < 0.15) { send("c1"); setTimeout(() => send("c0"), 400); } else { send("c1"); send("c0"); }
        if (Math.random() < 0.1) send("as");
      }
      if (me[8] >= 100) send("au");
      if (Math.random() < 0.05) send("aj");
    }
    if (mask !== b.mask) { send("m" + mask); b.mask = mask; }
  }, 120);
  return b;
}
const bots = [bot("Alfa", "warrior"), bot("Beta", "mage")];
const finish = (ok, why) => {
  for (const b of bots) { clearInterval(b.timer); b.ws.close(); }
  const secs = (Date.now() - t0) / 1000;
  for (const b of bots) log(`${b.name}: stages ${b.stages.join(",")} | snaps ${b.snaps} (${(b.snaps / secs).toFixed(1)}/s) | out ${(b.sent / secs).toFixed(1)}/s | maxphase ${b.ph} | zones ${b.zones || 0}`);
  log(ok ? "PASS" : "FAIL", why || "");
  process.exit(ok ? 0 : 1);
};
setInterval(() => {
  if (MODE === "flow") {
    if (bots.every((b) => b.stages.includes(3))) finish(true, "reached first fight (prologue → fork → fight)");
  } else {
    const b = bots[0];
    const boss = b.last && b.last[1].find((e) => e[1] >= 20 && !e[12]);
    if (boss && boss[6] === 10) finish(true, "boss defeated, max phase seen " + b.ph);
  }
}, 500);
setTimeout(() => finish(MODE.startsWith("boss") && bots[0].ph >= 2, "timeout"), +(process.env.TMO || 100000));
