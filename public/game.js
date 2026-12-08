"use strict";
// Клиент: ввод → сервер, предсказание своего героя, интерполяция остальных, отрисовка Canvas.
(() => {
  // ===================== Константы =====================
  const VW = 960, VH = 540, FLOOR_Y = 372, GRAV = 1400;
  const ST = { idle: 0, walk: 1, light: 3, heavy: 4, grab: 5, hurt: 6, down: 7, ult: 8, windup: 9, dead: 10, thrown: 11, rec: 12 };
  // Совпадает с ACT в src/room.js
  const ACT = { l: { st: 3, lock: 0.26, cd: 0.30 }, h: { st: 4, lock: 0.5, cd: 0.65 }, g: { st: 5, lock: 0.4, cd: 0.8 }, u: { st: 8, lock: 0.6, cd: 1.0 } };
  const LOCK_MS = { 3: 260, 4: 500, 5: 400, 8: 600, 9: 600 };
  const CLS = {
    warrior: { name: "Воин",   spd: 150, body: "#e0533d", dark: "#8f2d20", icon: "🛡️", wpn: "sword" },
    mage:    { name: "Маг",    spd: 155, body: "#5b6cff", dark: "#323fae", icon: "🔮", wpn: "staff" },
    rogue:   { name: "Плут",   spd: 215, body: "#2fb87a", dark: "#1b6d48", icon: "🗡️", wpn: "dagger" },
    healer:  { name: "Лекарь", spd: 160, body: "#f2c14e", dark: "#a8772a", icon: "✚",  wpn: "mace" },
  };
  const CLS_LIST = ["warrior", "mage", "rogue", "healer"];
  const BIOMES = ["Древний город", "Высокая гора", "Болото"];
  const EN_COLORS = [ // [биом][тип врага]: бандит, громила, метатель
    ["#a8673f", "#7b4fa0", "#3f8a9c"],
    ["#8a9bb0", "#5c6f8c", "#c0874f"],
    ["#6f9a3c", "#3f6b4f", "#9a8a3c"],
  ];
  const FX = { dmg: 1, crit: 2, heal: 3, revive: 4, coin: 5, down: 6, ult: 7, pot: 8, whoosh: 9 };
  const KEYMAP = { KeyA: 1, ArrowLeft: 1, KeyD: 2, ArrowRight: 2, KeyW: 4, ArrowUp: 4, KeyS: 8, ArrowDown: 8 };
  const ACTKEYS = { Space: "j", KeyJ: "l", KeyK: "h", KeyL: "g", KeyU: "u", KeyE: "e", KeyQ: "q" };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const srand = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
  };

  // ===================== DOM / Canvas =====================
  const $ = (s) => document.querySelector(s);
  const cv = $("#game"), ctx = cv.getContext("2d");
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = VW * dpr; cv.height = VH * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  addEventListener("resize", resize);

  // ===================== Состояние =====================
  const S = {
    ws: null, playing: false, connected: false, retry: 0,
    code: "", name: "", cls: "warrior", stage: 1, biome: 0, W: 2000, D: 140, hz: 15,
    pid: store.get("pid") || Math.random().toString(36).slice(2, 12),
    myId: 0, roster: new Map(), snaps: [], offset: null, rtt: 120, pingT: 0,
    srv: null, srvAt: 0, local: null, anim: null, cdUntil: 0,
    cam: 0, shake: 0, fxq: [], parts: [], stSeen: new Map(), banner: null, help: 0,
  };
  store.set("pid", S.pid);
  const INTERP = () => clamp(1000 / S.hz * 1.6, 90, 200); // задержка интерполяции, мс

  // ===================== Лобби =====================
  let selCls = CLS[store.get("cls")] ? store.get("cls") : "warrior";
  $("#name").value = store.get("name") || "";
  const markCls = () => document.querySelectorAll(".cls").forEach((b) => b.classList.toggle("sel", b.dataset.c === selCls));
  document.querySelectorAll(".cls").forEach((b) => (b.onclick = () => { selCls = b.dataset.c; markCls(); }));
  markCls();
  const urlRoom = new URLSearchParams(location.search).get("room");
  if (urlRoom) $("#code").value = urlRoom.toUpperCase();
  const genCode = () => Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  $("#create").onclick = () => start(genCode());
  $("#join").onclick = () => {
    const c = $("#code").value.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(c)) return ($("#msg").textContent = "Код комнаты: 4–8 латинских букв или цифр");
    start(c);
  };
  $("#invite").onclick = async () => {
    const link = `${location.origin}/?room=${S.code}`;
    try { if (navigator.share) await navigator.share({ title: "Кулачный Поход", url: link }); else { await navigator.clipboard.writeText(link); flash("Ссылка скопирована"); } }
    catch {}
  };

  function start(code) {
    // ?stage=N — сразу на нужный этап (удобно тестировать биомы и боссов)
    S.code = code; S.cls = selCls; S.stage = Math.max(1, parseInt(new URLSearchParams(location.search).get("stage"), 10) || 1);
    S.name = $("#name").value.trim().slice(0, 12) || "Герой";
    store.set("name", S.name); store.set("cls", S.cls);
    history.replaceState(null, "", "?room=" + code + (S.stage > 1 ? "&stage=" + S.stage : ""));
    $("#lobby").classList.add("hidden");
    $("#invite").classList.remove("hidden");
    if (matchMedia("(pointer: coarse)").matches) $("#touch").classList.remove("hidden");
    S.playing = true; S.help = performance.now();
    connect();
  }
  function showLobby(msg) {
    S.playing = false;
    if (S.ws) { const w = S.ws; S.ws = null; try { w.close(); } catch {} }
    $("#lobby").classList.remove("hidden");
    $("#touch").classList.add("hidden");
    $("#invite").classList.add("hidden");
    $("#msg").textContent = msg || "";
    loadTop();
  }
  async function loadTop() {
    try {
      const top = await (await fetch("/api/top")).json();
      $("#top").innerHTML = top.length
        ? top.slice(0, 10).map((t) => `<li><b>Этап ${t.stage}</b> — ${esc(t.team)} <span class="muted">💰${t.gold}</span></li>`).join("")
        : '<li class="muted">пока пусто — будьте первыми</li>';
    } catch { $("#top").innerHTML = '<li class="muted">недоступно</li>'; }
  }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  loadTop();

  // ===================== Сеть =====================
  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const q = new URLSearchParams({ room: S.code, stage: S.stage, pid: S.pid, name: S.name, cls: S.cls });
    const ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
    S.ws = ws; S.snaps = []; S.offset = null; S.srv = null; S.local = null; S.anim = null; sentMask = -1;
    ws.onopen = () => { S.connected = true; S.retry = 0; };
    ws.onmessage = (ev) => onMsg(ev.data);
    ws.onclose = (ev) => {
      if (S.ws !== ws) return;
      S.connected = false;
      if (ev.code === 4002) return showLobby("Комната заполнена (максимум 4 игрока)");
      if (ev.code === 4000 || ev.code === 4001 || !S.playing) return;
      setTimeout(() => { if (S.ws === ws && S.playing) connect(); }, Math.min(5000, 400 * ++S.retry));
    };
  }
  setInterval(() => { // RTT: DO отвечает на "ping" автоматически, не просыпаясь
    if (S.ws && S.ws.readyState === 1) { S.pingT = performance.now(); S.ws.send("ping"); }
  }, 4000);

  function onMsg(data) {
    if (data === "pong") { const r = performance.now() - S.pingT; S.rtt = S.rtt * 0.7 + r * 0.3; return; }
    const m = JSON.parse(data);
    switch (m.t) {
      case "w":
        Object.assign(S, { myId: m.id, stage: m.stage, biome: m.biome, W: m.W, D: m.D, hz: m.hz });
        S.banner = { text: `Этап ${m.stage} · ${BIOMES[m.biome]}`, t: performance.now() };
        break;
      case "r": S.roster = new Map(m.pl.map((a) => [a[0], { name: a[1], cls: a[2] }])); break;
      case "s": onSnap(m); break;
      case "go": { // переход: переподключаемся к DO следующей локации
        S.stage = m.st;
        const old = S.ws;
        connect();
        try { old.close(1000, "next"); } catch {}
        break;
      }
      case "wipe": S.banner = { text: "Отряд пал… Пробуем снова!", t: performance.now() }; S.snaps = []; S.local = null; break;
      case "full": showLobby("Комната заполнена (максимум 4 игрока)"); break;
    }
  }

  const toMap = (arr) => new Map(arr.map((a) => [a[0], a]));
  function onSnap(m) {
    const now = performance.now();
    const sample = now - m.ts; // разница часов + задержка сети
    if (S.offset === null || sample < S.offset) S.offset = sample; else S.offset += (sample - S.offset) * 0.01;
    const [p, e, b, l, clr] = m.d;
    const snap = { ts: m.ts, p: toMap(p), e: toMap(e), b: toMap(b), l: toMap(l), clr };
    const last = S.snaps[S.snaps.length - 1];
    const step = 1000 / S.hz;
    // Сервер не шлёт неизменившиеся снапшоты — вставляем «вчерашний» кадр, чтобы интерполяция не размазывала паузу
    if (last && m.ts - last.ts > step * 2.5) S.snaps.push({ ...last, ts: m.ts - step });
    S.snaps.push(snap);
    while (S.snaps.length > 30) S.snaps.shift();
    for (const f of m.fx) S.fxq.push({ f, at: now + INTERP() });
    const me = snap.p.get(S.myId);
    if (me) {
      S.srv = me; S.srvAt = now;
      if (!S.local) S.local = { x: me[1], y: me[2], z: me[3], vz: 0, f: me[4] };
    }
  }

  // ===================== Ввод =====================
  const keys = { mask: 0, touch: 0 };
  let sentMask = -1, lastMaskSend = 0;
  addEventListener("keydown", (e) => {
    if (!S.playing) return;
    if (KEYMAP[e.code]) { keys.mask |= KEYMAP[e.code]; e.preventDefault(); }
    const a = ACTKEYS[e.code];
    if (a) { e.preventDefault(); if (!e.repeat) act(a); }
  });
  addEventListener("keyup", (e) => { if (KEYMAP[e.code]) keys.mask &= ~KEYMAP[e.code]; });
  addEventListener("blur", () => { keys.mask = 0; keys.touch = 0; });
  const curMask = () => keys.mask | keys.touch;

  function pumpInput(now) { // шлём маску только при изменении и не чаще 25 раз/с
    const m = curMask();
    if (m !== sentMask && now - lastMaskSend >= 40 && S.ws && S.ws.readyState === 1) {
      S.ws.send("m" + m); sentMask = m; lastMaskSend = now;
    }
  }
  function act(a) {
    if (S.ws && S.ws.readyState === 1) S.ws.send("a" + a);
    predictAction(a);
  }
  function predictAction(a) { // свой герой реагирует мгновенно, не дожидаясь сервера
    const me = S.srv, L = S.local;
    if (!me || !L || me[5] === ST.down || me[5] === ST.hurt) return;
    const now = performance.now();
    const busy = S.anim && now < S.anim.until;
    if (a === "j") { if (L.z <= 0 && !busy) L.vz = 430; return; }
    const A = ACT[a];
    if (!A || busy || now < S.cdUntil) return;
    if (a === "u" && me[8] < 100) return;
    S.anim = { st: A.st, start: now, until: now + A.lock * 1000 };
    S.cdUntil = now + A.cd * 1000;
  }

  // Тач-джойстик и кнопки
  const pad = $("#pad"), knob = $("#knob");
  let padId = null, padC = null;
  function padMove(t) {
    let dx = t.clientX - padC.x, dy = t.clientY - padC.y;
    const d = Math.hypot(dx, dy), max = padC.r * 0.6;
    if (d > max) { dx *= max / d; dy *= max / d; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    const dz = padC.r * 0.2;
    keys.touch = (dx < -dz ? 1 : 0) | (dx > dz ? 2 : 0) | (dy < -dz ? 4 : 0) | (dy > dz ? 8 : 0);
  }
  pad.addEventListener("touchstart", (e) => {
    const t = e.changedTouches[0]; padId = t.identifier;
    const r = pad.getBoundingClientRect(); padC = { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 };
    padMove(t); e.preventDefault();
  }, { passive: false });
  pad.addEventListener("touchmove", (e) => { for (const t of e.changedTouches) if (t.identifier === padId) padMove(t); e.preventDefault(); }, { passive: false });
  const padEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === padId) { padId = null; keys.touch = 0; knob.style.transform = ""; } };
  pad.addEventListener("touchend", padEnd);
  pad.addEventListener("touchcancel", padEnd);
  document.querySelectorAll("[data-a]").forEach((b) => {
    b.addEventListener("touchstart", (e) => { e.preventDefault(); b.classList.add("on"); act(b.dataset.a); }, { passive: false });
    b.addEventListener("touchend", () => b.classList.remove("on"));
    b.addEventListener("mousedown", () => act(b.dataset.a));
  });

  // ===================== Предсказание своего героя =====================
  function updateLocal(dt, now) {
    const me = S.srv, L = S.local;
    if (!me || !L) return;
    const st = me[5];
    const spd = CLS[S.cls].spd;
    const serverLocked = st === ST.down || st === ST.hurt || st === ST.thrown;
    const locked = serverLocked || (S.anim && now < S.anim.until);
    const m = curMask();
    let dx = 0, dy = 0;
    if (!locked) { dx = (m & 2 ? 1 : 0) - (m & 1 ? 1 : 0); dy = (m & 8 ? 1 : 0) - (m & 4 ? 1 : 0); }
    L.x = clamp(L.x + dx * spd * dt, 15, S.W - 15);
    L.y = clamp(L.y + dy * spd * 0.65 * dt, 0, S.D);
    if (dx) L.f = dx;
    if (L.z > 0 || L.vz > 0) { L.vz -= GRAV * dt; L.z += L.vz * dt; if (L.z <= 0) { L.z = 0; L.vz = 0; } }
    // Коррекция к серверу: сервер «в прошлом» на rtt/2 + возраст снапшота — экстраполируем
    const lag = Math.min(0.3, S.rtt / 2000 + Math.min((now - S.srvAt) / 1000, 1.5 / S.hz));
    let tx = me[1] + dx * spd * lag, ty = me[2] + dy * spd * 0.65 * lag;
    if (serverLocked) { tx = me[1]; ty = me[2]; }
    const ex = tx - L.x, ey = ty - L.y;
    if (Math.hypot(ex, ey) > 140) { L.x = tx; L.y = ty; }
    else { const k = Math.min(1, dt * (serverLocked ? 14 : dx || dy ? 4 : 8)); L.x += ex * k; L.y += ey * k; }
    if (serverLocked) L.f = me[4];
  }

  // ===================== Интерполяция =====================
  function interp(now) {
    const sn = S.snaps;
    if (!sn.length || S.offset === null) return null;
    const rt = now - S.offset - INTERP();
    let a = sn[0], b = sn[0];
    if (rt >= sn[sn.length - 1].ts) a = b = sn[sn.length - 1];
    else for (let i = sn.length - 2; i >= 0; i--) if (sn[i].ts <= rt) { a = sn[i]; b = sn[i + 1]; break; }
    const al = a === b ? 1 : clamp((rt - a.ts) / (b.ts - a.ts), 0, 1);
    const lerp = (mapB, mapA, idx) => {
      const out = [];
      for (const arr of mapB.values()) {
        const pa = mapA.get(arr[0]), o = arr.slice();
        if (pa) for (const i of idx) o[i] = pa[i] + (arr[i] - pa[i]) * al;
        out.push(o);
      }
      return out;
    };
    return { p: lerp(b.p, a.p, [1, 2, 3]), e: lerp(b.e, a.e, [2, 3, 4]), b: lerp(b.b, a.b, [2, 3, 4]), l: lerp(b.l, a.l, [2, 3, 4]), clr: b.clr };
  }
  function stAge(id, st, now) {
    let r = S.stSeen.get(id);
    if (!r || r.st !== st) { r = { st, t: now }; S.stSeen.set(id, r); }
    return now - r.t;
  }

  // ===================== Главный цикл =====================
  let lastFrame = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (S.playing) {
      pumpInput(now);
      updateLocal(dt, now);
      render(now, dt);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function render(now, dt) {
    const v = interp(now), me = S.srv, L = S.local;
    const focus = L ? L.x : v && v.p[0] ? v.p[0][1] : 0;
    const target = clamp(focus - VW * 0.42, 0, Math.max(0, S.W - VW));
    S.cam = Math.abs(target - S.cam) > 400 ? target : S.cam + (target - S.cam) * Math.min(1, dt * 8);

    ctx.save();
    if (S.shake > 0) { ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake); S.shake = Math.max(0, S.shake - dt * 40); }
    drawBackground(now);
    if (v && v.clr) drawExit(now);
    if (v) {
      const list = [];
      for (const it of v.l) list.push([it[3] - 1, () => drawLoot(it, now)]);
      for (const e of v.e) list.push([e[3], () => drawEnemy(e, now)]);
      for (const p of v.p) if (p[0] !== S.myId) list.push([p[2], () => drawPlayer(p, now, false)]);
      if (me && L) {
        const mine = me.slice();
        const sst = me[5];
        mine[1] = L.x; mine[2] = L.y;
        mine[3] = sst === ST.hurt || sst === ST.thrown ? me[3] : L.z;
        mine[4] = L.f;
        list.push([L.y, () => drawPlayer(mine, now, true)]);
      }
      for (const bo of v.b) list.push([bo[3] + 1, () => drawBolt(bo, now)]);
      list.sort((a, b) => a[0] - b[0]);
      for (const it of list) it[1]();
    }
    drawForeground(now);
    drawParticles(now, dt);
    ctx.restore();
    drawHUD(now, v);
  }

  // ===================== Фон и параллакс =====================
  function layer(k, tw, fn) { // k — коэффициент параллакса, tw — ширина «плитки»
    const off = S.cam * k, i0 = Math.floor(off / tw) - 1, i1 = Math.ceil((off + VW) / tw) + 1;
    for (let i = i0; i <= i1; i++) fn(i * tw - off, i);
  }
  function sky(c1, c2, c3) {
    const g = ctx.createLinearGradient(0, 0, 0, FLOOR_Y);
    g.addColorStop(0, c1); g.addColorStop(0.6, c2); g.addColorStop(1, c3);
    ctx.fillStyle = g; ctx.fillRect(0, 0, VW, FLOOR_Y);
  }
  function drawBackground(now) {
    const t = now / 1000;
    if (S.biome === 0) { // ----- Древний город
      sky("#5a4fcf", "#ff9f80", "#ffd89a");
      ctx.fillStyle = "#fff3c4"; ctx.globalAlpha = 0.8; circle(720, 130, 56); ctx.globalAlpha = 1;
      layer(0.15, 130, (x, i) => {
        const h = 90 + srand(i) * 140, w = 70 + srand(i + 9) * 50, top = FLOOR_Y - 24 - h;
        ctx.fillStyle = "#7d5aa6";
        ctx.beginPath(); ctx.moveTo(x, FLOOR_Y);
        ctx.lineTo(x, top + 10); ctx.lineTo(x + w * 0.3, top); ctx.lineTo(x + w * 0.45, top + 18 * srand(i + 3)); ctx.lineTo(x + w * 0.7, top + 6); ctx.lineTo(x + w, top + 25);
        ctx.lineTo(x + w, FLOOR_Y); ctx.fill();
      });
      layer(0.45, 230, (x, i) => {
        if (srand(i + 50) < 0.25) return;
        const h = 110 + srand(i + 7) * 80, w = 150, top = FLOOR_Y - 24 - h;
        ctx.fillStyle = "#b8714f"; ctx.fillRect(x, top, w, h);
        ctx.fillStyle = "#6e3b2e";
        ctx.beginPath(); ctx.moveTo(x - 10, top); ctx.lineTo(x + w * 0.45, top - 50); ctx.lineTo(x + w * 0.6, top - 20); ctx.lineTo(x + w * 0.75, top - 34); ctx.lineTo(x + w + 10, top); ctx.fill();
        ctx.fillStyle = "#3a2030";
        for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) if (srand(i * 7 + r * 3 + c) > 0.3) rr(x + 18 + c * 44, top + 20 + r * 45, 22, 28, 4);
        ctx.fillStyle = "#5c8a4a"; ctx.globalAlpha = 0.8; circle(x + w, top + 30, 18 + srand(i) * 10); ctx.globalAlpha = 1;
      });
      floor("#cfa27a", "#b08560", "#8e6a4e");
    } else if (S.biome === 1) { // ----- Высокая гора
      sky("#4aa8f0", "#9fd8ff", "#e6f6ff");
      layer(0.08, 300, (x, i) => {
        const h = 170 + srand(i) * 110, top = FLOOR_Y - 30 - h;
        ctx.fillStyle = "#8aa4c8"; tri(x - 40, FLOOR_Y, x + 150, top, x + 340, FLOOR_Y);
        ctx.fillStyle = "#fff"; tri(x + 150 - 50, top + h * 0.28, x + 150, top, x + 150 + 52, top + h * 0.28);
      });
      layer(0.2, 260, (x, i) => { // облака медленно плывут
        ctx.fillStyle = "rgba(255,255,255,.85)";
        cloud(x + (t * 8) % 260, 60 + srand(i) * 120, 0.8 + srand(i + 4) * 0.6);
      });
      layer(0.5, 210, (x, i) => {
        const h = 60 + srand(i + 2) * 90;
        ctx.fillStyle = "#6d7b8f";
        ctx.beginPath(); ctx.moveTo(x, FLOOR_Y - 20); ctx.lineTo(x + 30, FLOOR_Y - 20 - h); ctx.lineTo(x + 90, FLOOR_Y - 30 - h * 0.8); ctx.lineTo(x + 140, FLOOR_Y - 20 - h * 0.4); ctx.lineTo(x + 200, FLOOR_Y - 20); ctx.fill();
        if (srand(i + 8) > 0.4) pine(x + 160, FLOOR_Y - 20, 0.6, "#2f6b4a");
      });
      floor("#9a8f78", "#857a63", "#6fb35a");
    } else { // ----- Болото
      sky("#1f3a30", "#4f7a5a", "#7fa77a");
      ctx.fillStyle = "rgba(230,255,220,.6)"; circle(200, 90, 34);
      layer(0.12, 160, (x, i) => deadTree(x + 40, FLOOR_Y - 20, 0.8 + srand(i) * 0.5, "#22382c"));
      layer(0.45, 240, (x, i) => {
        if (srand(i + 30) < 0.3) return;
        const s = 1 + srand(i) * 0.4;
        ctx.fillStyle = "#355a40"; rr(x + 60, FLOOR_Y - 20 - 150 * s, 22 * s, 150 * s, 6);
        ctx.fillStyle = "#3e6a48"; circle(x + 70, FLOOR_Y - 20 - 160 * s, 60 * s); circle(x + 30, FLOOR_Y - 20 - 130 * s, 40 * s);
        ctx.strokeStyle = "#6f9a6a"; ctx.lineWidth = 2;
        for (let k = 0; k < 6; k++) { const mx = x + 20 + k * 16; ctx.beginPath(); ctx.moveTo(mx, FLOOR_Y - 120 * s); ctx.lineTo(mx + Math.sin(t + k) * 3, FLOOR_Y - 120 * s + 40 + srand(i + k) * 50); ctx.stroke(); }
      });
      floor("#4e5a32", "#424d2a", "#5f6e3c");
      layer(1, 180, (x, i) => { // лужи на полу
        if (srand(i + 70) < 0.5) return;
        ctx.fillStyle = "rgba(110,150,140,.55)"; ctx.beginPath(); ctx.ellipse(x + 90, FLOOR_Y + 30 + srand(i) * 100, 50, 10, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,.25)"; ctx.beginPath(); ctx.ellipse(x + 80, FLOOR_Y + 28 + srand(i) * 100, 18, 3, 0, 0, Math.PI * 2); ctx.fill();
      });
    }
  }
  function floor(main, line, edge) {
    ctx.fillStyle = main; ctx.fillRect(0, FLOOR_Y - 24, VW, VH - FLOOR_Y + 24);
    ctx.fillStyle = edge; ctx.fillRect(0, FLOOR_Y - 26, VW, 9);
    ctx.strokeStyle = line; ctx.lineWidth = 2;
    for (let r = 0; r < 5; r++) {
      const y = FLOOR_Y - 8 + r * 34;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(VW, y); ctx.stroke();
      layer(1, 64, (x, i) => { const xx = x + (r % 2) * 32; ctx.beginPath(); ctx.moveTo(xx, y); ctx.lineTo(xx - 6, y + 34); ctx.stroke(); void i; });
    }
  }
  function drawForeground(now) { // ближний слой (2.5D) — быстрее игрового
    const t = now / 1000;
    if (S.biome === 0) {
      layer(1.3, 520, (x, i) => {
        if (srand(i + 90) < 0.4) return;
        ctx.fillStyle = "rgba(78,56,44,.92)"; rr(x, VH - 110, 36, 140, 4);
        ctx.fillStyle = "rgba(98,72,56,.95)"; rr(x - 8, VH - 118, 52, 14, 4);
      });
    } else if (S.biome === 1) {
      layer(1.35, 480, (x, i) => { if (srand(i + 91) < 0.45) return; pine(x, VH + 30, 1.6, "rgba(22,58,40,.92)"); });
    } else {
      for (let k = 0; k < 3; k++) { // туман
        const y = FLOOR_Y - 60 + k * 60 + Math.sin(t * 0.5 + k) * 10;
        const g = ctx.createLinearGradient(0, y - 30, 0, y + 30);
        g.addColorStop(0, "rgba(220,240,220,0)"); g.addColorStop(0.5, "rgba(220,240,220,.13)"); g.addColorStop(1, "rgba(220,240,220,0)");
        ctx.fillStyle = g; ctx.fillRect(0, y - 30, VW, 60);
      }
      layer(1.3, 300, (x, i) => {
        if (srand(i + 92) < 0.3) return;
        ctx.strokeStyle = "rgba(40,70,36,.95)"; ctx.lineWidth = 4;
        for (let k = 0; k < 5; k++) {
          const bx = x + k * 9, sway = Math.sin(t * 1.5 + k + i) * 4;
          ctx.beginPath(); ctx.moveTo(bx, VH + 5); ctx.quadraticCurveTo(bx + sway, VH - 50, bx + sway * 2, VH - 90 - k * 6); ctx.stroke();
          ctx.fillStyle = "#6b4a2a"; rr(bx + sway * 2 - 3, VH - 104 - k * 6, 7, 16, 3);
        }
      });
    }
  }
  function drawExit(now) {
    const x = S.W - 60 - S.cam;
    if (x > VW + 60) return;
    const pulse = 0.5 + Math.sin(now / 200) * 0.5;
    ctx.fillStyle = `rgba(255,230,120,${0.12 + pulse * 0.12})`; ctx.fillRect(S.W - 110 - S.cam, FLOOR_Y - 24, 110, VH);
    ctx.fillStyle = "#6e4a2e"; rr(x - 4, FLOOR_Y - 110, 8, 110, 3);
    ctx.fillStyle = "#ffd65a"; ctx.beginPath(); ctx.moveTo(x - 30, FLOOR_Y - 120); ctx.lineTo(x + 20, FLOOR_Y - 120); ctx.lineTo(x + 40, FLOOR_Y - 102); ctx.lineTo(x + 20, FLOOR_Y - 84); ctx.lineTo(x - 30, FLOOR_Y - 84); ctx.fill();
    ctx.fillStyle = "#2a1f4a"; ctx.font = "bold 16px sans-serif"; ctx.textAlign = "center"; ctx.fillText("ВЫХОД", x + 2, FLOOR_Y - 96);
  }

  // ===================== Персонажи =====================
  function drawPlayer(p, now, isMe) {
    const info = S.roster.get(p[0]) || { name: "?", cls: "warrior" };
    const C = CLS[info.cls] || CLS.warrior;
    let st = p[5], age;
    if (isMe) {
      if (S.anim && now < S.anim.until) { st = S.anim.st; age = now - S.anim.start; }
      else if (st === ST.light || st === ST.heavy || st === ST.grab || st === ST.ult) st = curMask() ? ST.walk : ST.idle; // анимация уже проиграна локально
      else if (st === ST.idle && curMask()) st = ST.walk;
    }
    if (age === undefined) age = stAge(p[0], st, now);
    const o = { x: p[1], y: p[2], z: p[3], f: p[4], st, age, body: C.body, dark: C.dark, kind: info.cls, size: 1 };
    if (isMe) { // подсветка своего героя
      ctx.strokeStyle = "#ffe066"; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(o.x - S.cam, FLOOR_Y + o.y, 28, 9, 0, 0, Math.PI * 2); ctx.stroke();
    }
    drawFighter(o);
    const sx = o.x - S.cam, sy = FLOOR_Y + o.y - o.z;
    ctx.textAlign = "center"; ctx.font = "bold 13px sans-serif";
    ctx.lineWidth = 3; ctx.strokeStyle = "#0009";
    const label = (isMe ? "▼ " : "") + info.name;
    if (p[5] === ST.down) {
      const left = p[12], frac = left / 15;
      ctx.fillStyle = "#0008"; circle(sx, sy - 70, 20);
      ctx.strokeStyle = "#ff4d4d"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(sx, sy - 70, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.font = "bold 14px sans-serif"; ctx.fillText(left, sx, sy - 65);
      ctx.fillStyle = "#ff8080"; ctx.font = "bold 12px sans-serif"; ctx.fillText(isMe ? "ждём помощи…" : "ПОДНИМИ!", sx, sy - 96);
    } else {
      ctx.strokeText(label, sx, sy - 82); ctx.fillStyle = isMe ? "#ffe066" : "#fff"; ctx.fillText(label, sx, sy - 82);
    }
  }

  function drawEnemy(e, now) {
    const [id, t, x, y, z, f, st, hp, mhp] = e;
    const age = stAge(id, st, now);
    const size = t === 1 ? 1.35 : t === 2 ? 0.95 : 1;
    drawFighter({ x, y, z, f, st, age, body: EN_COLORS[S.biome][t], dark: "#3a2a2a", kind: ["grunt", "brute", "thrower"][t], size, enemy: true });
    const sx = x - S.cam, sy = FLOOR_Y + y - z;
    if (st === ST.windup) {
      ctx.fillStyle = "#ff3b3b"; ctx.font = "bold 26px sans-serif"; ctx.textAlign = "center";
      ctx.fillText("!", sx, sy - 82 * size - Math.abs(Math.sin(now / 80)) * 6);
    }
    if (hp < mhp && st !== ST.dead) {
      ctx.fillStyle = "#0008"; ctx.fillRect(sx - 22, sy - 78 * size, 44, 6);
      ctx.fillStyle = "#ff5a4a"; ctx.fillRect(sx - 21, sy - 77 * size, 42 * hp / mhp, 4);
    }
  }

  function drawFighter(o) {
    const sx = o.x - S.cam, sy = FLOOR_Y + o.y;
    if (sx < -120 || sx > VW + 120) return;
    const s = o.size || 1;
    const sh = 1 - Math.min(o.z, 200) / 300;
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(sx, sy, 24 * s * sh, 7 * s * sh, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(sx, sy - o.z);
    if (o.st === ST.dead) ctx.globalAlpha = clamp(1 - (o.age - 600) / 600, 0, 1);
    if (o.st === ST.down || o.st === ST.dead) { ctx.translate(0, -8 * s); ctx.rotate(-o.f * Math.PI / 2 * 0.92); }
    ctx.scale(o.f * s, s);
    if (o.st === ST.hurt || o.st === ST.thrown) ctx.rotate(-0.25);
    const flash = o.st === ST.hurt && Math.floor(o.age / 60) % 2 === 0;
    const walk = o.st === ST.walk ? Math.sin(o.x * 0.1) : 0;
    const bob = o.st === ST.idle ? Math.sin(performance.now() / 250 + o.x) * 1.5 : o.st === ST.walk ? Math.abs(walk) * -2 : 0;
    const big = o.kind === "brute";
    // ноги
    ctx.fillStyle = o.dark;
    rr(-11 + walk * 5, -18, 9, 18, 3); rr(2 - walk * 5, -18, 9, 18, 3);
    // тело
    ctx.fillStyle = flash ? "#fff" : o.body;
    rr(big ? -19 : -15, -48 + bob, big ? 38 : 30, 32, 10);
    ctx.fillStyle = o.dark; ctx.fillRect(big ? -19 : -15, -24 + bob, big ? 38 : 30, 4);
    if (o.kind === "healer") { ctx.fillStyle = "#e03b3b"; ctx.fillRect(-3, -42 + bob, 6, 16); ctx.fillRect(-8, -37 + bob, 16, 6); }
    // голова
    const hy = -59 + bob;
    ctx.fillStyle = flash ? "#fff" : o.enemy ? "#d9b48a" : "#ffd7b0";
    circle(0, hy, 13);
    // глаза
    const closed = o.st === ST.down || o.st === ST.dead;
    ctx.fillStyle = "#fff"; if (!closed) { circle(5, hy - 1, 4); }
    ctx.fillStyle = "#1a1a1a";
    if (closed) { ctx.fillRect(2, hy - 1, 7, 2); } else circle(6.5, hy - 1, 2);
    if (o.enemy) { ctx.strokeStyle = "#1a1a1a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(1, hy - 7); ctx.lineTo(9, hy - 4); ctx.stroke(); }
    accessory(o, hy);
    arm(o, bob);
    ctx.restore();
  }

  function accessory(o, hy) {
    switch (o.kind) {
      case "warrior":
        ctx.fillStyle = "#b7c0cc"; ctx.beginPath(); ctx.arc(0, hy - 2, 14, Math.PI, 0); ctx.fill();
        ctx.fillStyle = "#e0533d"; rr(-3, hy - 22, 6, 9, 3); break;
      case "mage":
        ctx.fillStyle = "#3a2f8f"; tri(-15, hy - 6, 4, hy - 40, 15, hy - 6);
        ctx.fillStyle = "#ffe066"; circle(1, hy - 20, 3); break;
      case "rogue":
        ctx.fillStyle = "#14402b"; ctx.beginPath(); ctx.arc(0, hy, 15, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
        ctx.fillStyle = "#1b1b1b"; ctx.fillRect(-2, hy - 4, 14, 5); ctx.fillStyle = "#fff"; circle(6.5, hy - 2, 2); break;
      case "healer":
        ctx.fillStyle = "#fff"; ctx.fillRect(-13, hy - 11, 26, 6); ctx.fillStyle = "#e03b3b"; ctx.fillRect(-2, hy - 11, 4, 6); break;
      case "grunt":
        ctx.fillStyle = "#c0392b"; ctx.fillRect(-13, hy - 10, 26, 6); tri(-13, hy - 10, -22, hy - 14, -20, hy - 2); break;
      case "brute":
        ctx.fillStyle = "#f4ead0"; tri(-10, hy - 10, -16, hy - 26, -4, hy - 12); tri(6, hy - 12, 14, hy - 27, 12, hy - 8); break;
      case "thrower":
        ctx.fillStyle = "#2d5f6e"; ctx.beginPath(); ctx.arc(0, hy - 3, 13, Math.PI, 0); ctx.fill(); ctx.fillRect(0, hy - 5, 18, 4); break;
    }
  }

  function arm(o, bob) {
    const st = o.st, lock = LOCK_MS[st] || 400, ph = clamp(o.age / lock, 0, 1);
    let ang = 0.5 + Math.sin(performance.now() / 300 + o.x) * 0.05;
    if (st === ST.walk) ang = 0.3 + Math.sin(o.x * 0.1) * 0.5;
    if (st === ST.light) ang = -1.3 + ph * 2.2;
    if (st === ST.heavy) ang = ph < 0.4 ? -1.2 - ph * 2.5 : -2.2 + (ph - 0.4) / 0.6 * 3.2;
    if (st === ST.grab) ang = ph < 0.5 ? 0 : -1.5;
    if (st === ST.ult) ang = ph * Math.PI * 4;
    if (st === ST.windup) ang = -2.3 + Math.sin(performance.now() / 40) * 0.08;
    if (st === ST.rec) ang = 0.9;
    if (st === ST.hurt || st === ST.thrown) ang = -2.6;
    if (st === ST.down || st === ST.dead) ang = 1.4;
    ctx.save();
    ctx.translate(4, -40 + bob);
    ctx.rotate(ang);
    ctx.fillStyle = o.dark; rr(0, -4, 18, 8, 4);
    ctx.fillStyle = o.enemy ? "#d9b48a" : "#ffd7b0"; circle(19, 0, 5);
    switch (o.kind) {
      case "warrior": ctx.fillStyle = "#dfe6ef"; ctx.fillRect(20, -3, 34, 6); ctx.fillStyle = "#8a6a2a"; ctx.fillRect(18, -8, 4, 16); break;
      case "mage": ctx.fillStyle = "#7a4a22"; ctx.fillRect(20, -2, 34, 4); ctx.fillStyle = "#8fd3ff"; circle(56, 0, 6); break;
      case "rogue": ctx.fillStyle = "#e8eef5"; tri(22, -3, 40, 0, 22, 3); break;
      case "healer": ctx.fillStyle = "#7a4a22"; ctx.fillRect(20, -2, 24, 4); ctx.fillStyle = "#f2c14e"; circle(46, 0, 7); break;
      case "grunt": ctx.fillStyle = "#6b4423"; rr(20, -4, 26, 8, 4); break;
      case "brute": ctx.fillStyle = "#d9b48a"; circle(24, 0, 10); break;
      case "thrower": if (st === ST.windup) { ctx.fillStyle = "#7d6e5e"; circle(24, 0, 8); } break;
    }
    ctx.restore();
    if ((st === ST.light || st === ST.heavy) && ph > 0.15 && ph < 0.75) { // след удара
      ctx.strokeStyle = `rgba(255,255,255,${0.8 - ph})`; ctx.lineWidth = st === ST.heavy ? 6 : 4;
      ctx.beginPath(); ctx.arc(8, -40 + bob, st === ST.heavy ? 52 : 44, -1.2, 0.9); ctx.stroke();
    }
    if (st === ST.ult) {
      ctx.strokeStyle = `rgba(255,224,102,${1 - ph})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, -35, 30 + ph * 60, 0, Math.PI * 2); ctx.stroke();
    }
  }

  function drawBolt(b, now) {
    const [, kind, x, y, z] = b, sx = x - S.cam, sy = FLOOR_Y + y - z;
    ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.beginPath(); ctx.ellipse(sx, FLOOR_Y + y, 10, 3, 0, 0, Math.PI * 2); ctx.fill();
    if (kind === 2) { ctx.fillStyle = "#7d6e5e"; circle(sx, sy, 8); ctx.fillStyle = "#9c8c7a"; circle(sx - 2, sy - 2, 3); return; }
    const r = kind === 1 ? 13 : 7, col = kind === 1 ? "#c27bff" : "#8fd3ff";
    ctx.globalAlpha = 0.35; ctx.fillStyle = col; circle(sx, sy, r * 1.9 + Math.sin(now / 50) * 2); ctx.globalAlpha = 1;
    ctx.fillStyle = col; circle(sx, sy, r); ctx.fillStyle = "#fff"; circle(sx, sy, r * 0.45);
  }

  function drawLoot(it, now) {
    const [id, k, x, y, z] = it, sx = x - S.cam;
    const bob = z === 0 ? Math.sin(now / 200 + id) * 2 : 0, sy = FLOOR_Y + y - z - 8 + bob;
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(sx, FLOOR_Y + y, 8, 3, 0, 0, Math.PI * 2); ctx.fill();
    if (k === 0) {
      ctx.fillStyle = "#b8860b"; circle(sx, sy, 8); ctx.fillStyle = "#ffd65a"; circle(sx, sy, 6);
      ctx.fillStyle = "#fff8"; circle(sx - 2, sy - 2, 2);
    } else {
      ctx.fillStyle = "#cfe8ff"; rr(sx - 3, sy - 16, 6, 6, 2);
      ctx.fillStyle = "#e0333d"; circle(sx, sy - 3, 8); ctx.fillStyle = "#fff9"; circle(sx - 3, sy - 6, 2);
    }
  }

  // ===================== Эффекты =====================
  function spawnFx([k, x, y, z, v]) {
    const sy = FLOOR_Y + y - z;
    const txt = (s, col, size) => S.parts.push({ t: "txt", x, y: sy, s, col, size, life: 0.9, max: 0.9 });
    const sparks = (n, col) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = 120 + Math.random() * 160; S.parts.push({ t: "sp", x, y: sy + 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col, life: 0.3, max: 0.3 }); } };
    const ring = (col, r) => S.parts.push({ t: "ring", x, y: sy, col, r, life: 0.5, max: 0.5 });
    const near = S.local && Math.abs(S.local.x - x) < 400;
    switch (k) {
      case FX.dmg: txt(String(v), "#fff", 22); sparks(6, "#ffe066"); break;
      case FX.crit: txt("КРИТ " + v, "#ff8a00", 28); sparks(12, "#ff8a00"); if (near) S.shake = Math.max(S.shake, 6); break;
      case FX.heal: txt("+" + v, "#5dff8a", 22); ring("#5dff8a", 40); break;
      case FX.revive: txt("ПОДНЯТ!", "#5dff8a", 26); ring("#5dff8a", 70); break;
      case FX.coin: txt((v >= 0 ? "+" : "") + v + " 💰", v >= 0 ? "#ffd65a" : "#ff6b6b", 17); break;
      case FX.down: txt("ПАЛ!", "#ff5050", 28); break;
      case FX.ult: txt("УЛЬТА!", CLS[CLS_LIST[v]]?.body || "#fff", 30); ring(CLS[CLS_LIST[v]]?.body || "#fff", 200); if (near) S.shake = 10; break;
      case FX.pot: txt(v > 0 ? "+" + v + " ❤" : "+🧪", "#ff7b8a", 20); break;
      case FX.whoosh: ring("rgba(255,255,255,.6)", 25); break;
    }
  }
  function drawParticles(now, dt) {
    while (S.fxq.length && S.fxq[0].at <= now) spawnFx(S.fxq.shift().f);
    if (S.fxq.length > 100) S.fxq.splice(0, S.fxq.length - 100);
    S.parts = S.parts.filter((p) => (p.life -= dt) > 0);
    for (const p of S.parts) {
      const a = p.life / p.max, sx = p.x - S.cam;
      ctx.globalAlpha = a;
      if (p.t === "txt") {
        const yy = p.y - 30 - (1 - a) * 40;
        ctx.font = `900 ${p.size}px sans-serif`; ctx.textAlign = "center";
        ctx.lineWidth = 4; ctx.strokeStyle = "#000a"; ctx.strokeText(p.s, sx, yy); ctx.fillStyle = p.col; ctx.fillText(p.s, sx, yy);
      } else if (p.t === "sp") {
        p.x += p.vx * dt; p.y += p.vy * dt; ctx.fillStyle = p.col; ctx.fillRect(sx - 2, p.y - 2, 4, 4);
      } else {
        ctx.strokeStyle = p.col; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(sx, p.y + 20, p.r * (1 - a) + 10, (p.r * (1 - a) + 10) * 0.35, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ===================== HUD =====================
  function drawHUD(now, v) {
    let i = 0;
    for (const [id, info] of S.roster) {
      const p = id === S.myId ? S.srv : v && v.p.find((x) => x[0] === id);
      card(i++, info, p, id === S.myId, now);
    }
    ctx.textAlign = "right"; ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#fffc";
    ctx.fillText(`Комната ${S.code} · Этап ${S.stage} · ${Math.round(S.rtt)} мс`, VW - 10, VH - 10);

    const me = S.srv;
    if (me && me[11] >= 2) {
      const pop = 1 + Math.max(0, 0.3 - (now - (S.comboT || 0)) / 600);
      if (me[11] !== S.lastCombo) { S.lastCombo = me[11]; S.comboT = now; }
      ctx.save(); ctx.translate(VW - 90, 150); ctx.scale(pop, pop); ctx.textAlign = "center";
      ctx.font = "900 44px sans-serif"; ctx.lineWidth = 6; ctx.strokeStyle = "#2a1f4a"; ctx.strokeText("×" + me[11], 0, 0);
      ctx.fillStyle = "#ffb13a"; ctx.fillText("×" + me[11], 0, 0);
      ctx.font = "900 16px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText("КОМБО", 0, 22); ctx.restore();
    }
    if (v && v.clr && Math.floor(now / 400) % 2 === 0) {
      ctx.textAlign = "right"; ctx.font = "900 30px sans-serif"; ctx.lineWidth = 6; ctx.strokeStyle = "#2a1f4a";
      ctx.strokeText("ВПЕРЁД ➜", VW - 20, VH / 2); ctx.fillStyle = "#ffe066"; ctx.fillText("ВПЕРЁД ➜", VW - 20, VH / 2);
    }
    if (S.banner) {
      const a = 1 - (now - S.banner.t) / 2600;
      if (a <= 0) S.banner = null;
      else {
        ctx.globalAlpha = Math.min(1, a * 2); ctx.textAlign = "center"; ctx.font = "900 34px sans-serif";
        ctx.lineWidth = 7; ctx.strokeStyle = "#2a1f4a"; ctx.strokeText(S.banner.text, VW / 2, 150);
        ctx.fillStyle = "#fff"; ctx.fillText(S.banner.text, VW / 2, 150); ctx.globalAlpha = 1;
      }
    }
    if (S.flash && now < S.flash.until) { ctx.textAlign = "center"; ctx.font = "bold 18px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(S.flash.text, VW / 2, VH - 60); }
    if (!S.connected) { ctx.textAlign = "center"; ctx.font = "bold 22px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText("Подключение…", VW / 2, VH / 2); }
    if (now - S.help < 15000 && !matchMedia("(pointer: coarse)").matches) {
      ctx.textAlign = "left"; ctx.font = "13px sans-serif"; ctx.fillStyle = "#fffd";
      ctx.fillText("WASD — ходить · Пробел — прыжок · J удар · K сильный · L захват · U ульта · E выпить · Q кинуть зелье", 10, VH - 10);
    }
  }
  function card(i, info, p, isMe, now) {
    const C = CLS[info.cls] || CLS.warrior, x = 8 + i * 236, y = 8, w = 228, h = 60;
    ctx.fillStyle = isMe ? "rgba(42,31,74,.85)" : "rgba(0,0,0,.5)"; rr(x, y, w, h, 12);
    ctx.strokeStyle = C.body; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 12) : ctx.rect(x, y, w, h); ctx.stroke();
    ctx.textAlign = "left"; ctx.font = "22px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(C.icon, x + 8, y + 30);
    ctx.font = "bold 14px sans-serif"; ctx.fillStyle = isMe ? "#ffe066" : "#fff"; ctx.fillText(info.name, x + 40, y + 19);
    if (!p) return;
    const [, , , , , st, hp, mhp, ult, gold, pots] = p;
    ctx.fillStyle = "#0008"; ctx.fillRect(x + 40, y + 26, 120, 10);
    const fr = hp / mhp; ctx.fillStyle = fr > 0.5 ? "#5dd36a" : fr > 0.25 ? "#ffb13a" : "#ff4d4d"; ctx.fillRect(x + 41, y + 27, 118 * fr, 8);
    ctx.fillStyle = "#0008"; ctx.fillRect(x + 40, y + 40, 120, 6);
    ctx.fillStyle = ult >= 100 ? (Math.floor(now / 150) % 2 ? "#fff" : "#ffd65a") : "#ffd65a"; ctx.fillRect(x + 41, y + 41, 118 * ult / 100, 4);
    ctx.font = "bold 11px sans-serif"; ctx.fillStyle = "#fff";
    ctx.fillText(`${hp}/${mhp}`, x + 44, y + 35);
    if (ult >= 100) ctx.fillText("УЛЬТА [U]", x + 44, y + 56);
    ctx.textAlign = "right"; ctx.font = "bold 13px sans-serif";
    ctx.fillText(`💰${gold}`, x + w - 8, y + 22); ctx.fillText(`🧪${pots}`, x + w - 8, y + 42);
    if (st === ST.down) {
      ctx.fillStyle = "rgba(160,20,20,.75)"; rr(x, y, w, h, 12);
      ctx.textAlign = "center"; ctx.font = "900 18px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(`ПАЛ · ${p[12]} с`, x + w / 2, y + 37);
    }
  }
  function flash(text) { S.flash = { text, until: performance.now() + 2000 }; }

  // ===================== Примитивы =====================
  function rr(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); ctx.fill(); }
  function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  function tri(x1, y1, x2, y2, x3, y3) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.fill(); }
  function cloud(x, y, s) { circle(x, y, 22 * s); circle(x + 24 * s, y - 10 * s, 26 * s); circle(x + 50 * s, y, 20 * s); }
  function pine(x, base, s, col) {
    ctx.fillStyle = col;
    for (let k = 0; k < 3; k++) tri(x - (40 - k * 9) * s, base - k * 30 * s, x, base - (60 + k * 30) * s, x + (40 - k * 9) * s, base - k * 30 * s);
  }
  function deadTree(x, base, s, col) {
    ctx.strokeStyle = col; ctx.lineCap = "round";
    ctx.lineWidth = 10 * s; ctx.beginPath(); ctx.moveTo(x, base); ctx.lineTo(x + 4 * s, base - 150 * s); ctx.stroke();
    ctx.lineWidth = 5 * s;
    ctx.beginPath(); ctx.moveTo(x + 2 * s, base - 90 * s); ctx.lineTo(x - 30 * s, base - 130 * s); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x + 4 * s, base - 120 * s); ctx.lineTo(x + 34 * s, base - 160 * s); ctx.stroke();
    ctx.lineCap = "butt";
  }
})();
