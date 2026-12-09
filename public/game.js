"use strict";
// Клиент: ввод → сервер, предсказание своего героя, интерполяция остальных, HUD, PWA, горизонтальный режим.
(() => {
  const { VW, VH, FLOOR_Y, GRAV, ST, FX, AT, CLS } = G;
  const S = (G.S = G.S || {});
  const U = G.ui, A = G.art;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const $ = (s) => document.querySelector(s);
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  const cv = $("#game"), ctx = cv.getContext("2d");
  G.initArt(ctx);
  function resize() { const dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = VW * dpr; cv.height = VH * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
  resize(); addEventListener("resize", resize);

  Object.assign(S, {
    ws: null, playing: false, connected: false, retry: 0, code: "", name: "", cls: "warrior", stage: 1, node: { type: "story", b: 0, i: 0, sc: "prologue" }, run: { done: [0, 0, 0], loop: 0 },
    biome: 0, W: 1800, D: 140, hz: 15, pid: store.get("pid") || Math.random().toString(36).slice(2, 12), myId: 0, roster: [], snaps: [], offset: null, rtt: 120, pingT: 0,
    srv: null, srvAt: 0, local: null, anim: null, cdUntil: 0, slUntil: 0, chStart: 0, cam: 0, shake: 0, fxq: [], parts: [], banner: null, help: 0, props: [], pausedBy: [], portrait: false,
    boss: null, bossIntro: 0,
  });
  store.set("pid", S.pid);
  const INTERP = () => clamp(1000 / S.hz * 1.6, 90, 200);
  const send = (m) => { if (S.ws && S.ws.readyState === 1) S.ws.send(m); };
  G.send = send;

  // ===================== Лобби =====================
  let selCls = CLS[store.get("cls")] ? store.get("cls") : "warrior";
  $("#name").value = store.get("name") || "";
  const markCls = () => document.querySelectorAll(".cls").forEach((b) => b.classList.toggle("sel", b.dataset.c === selCls));
  document.querySelectorAll(".cls").forEach((b) => (b.onclick = () => { selCls = b.dataset.c; markCls(); }));
  markCls();
  const qs = new URLSearchParams(location.search);
  if (qs.get("room")) $("#code").value = qs.get("room").toUpperCase();
  const genCode = () => Array.from({ length: 5 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[Math.floor(Math.random() * 32)]).join("");
  $("#create").onclick = () => start(genCode());
  $("#join").onclick = () => { const c = $("#code").value.trim().toUpperCase(); if (!/^[A-Z0-9]{4,8}$/.test(c)) return ($("#msg").textContent = "Код комнаты: 4–8 латинских букв или цифр"); start(c); };
  $("#invite").onclick = async () => {
    const link = `${location.origin}/?room=${S.code}`;
    try { if (navigator.share) await navigator.share({ title: "Кулачный Поход", url: link }); else { await navigator.clipboard.writeText(link); U.toast("Ссылка скопирована"); } } catch {}
  };
  $("#btn-inv").onclick = () => U.togglePanel("bag");
  $("#btn-map").onclick = () => U.toggleMap();
  $("#btn-shop").onclick = () => U.togglePanel("shop");

  function start(code) {
    S.code = code; S.cls = selCls; S.stage = Math.max(1, parseInt(qs.get("stage"), 10) || 1);
    S.name = $("#name").value.trim().slice(0, 12) || "Герой";
    store.set("name", S.name); store.set("cls", S.cls);
    history.replaceState(null, "", "?room=" + code + (S.stage > 1 ? "&stage=" + S.stage : "") + (qs.get("node") ? "&node=" + qs.get("node") : ""));
    $("#lobby").classList.add("hidden"); $("#hudbtns").classList.remove("hidden");
    if (matchMedia("(pointer: coarse)").matches) $("#touch").classList.remove("hidden");
    S.playing = true; S.help = performance.now();
    try { const r = document.documentElement.requestFullscreen; if (r && matchMedia("(pointer: coarse)").matches) r.call(document.documentElement).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock("landscape").catch(() => {})).catch(() => {}); } catch {}
    connect();
    checkOrient();
  }
  function showLobby(msg) {
    S.playing = false;
    if (S.ws) { const w = S.ws; S.ws = null; try { w.close(); } catch {} }
    $("#lobby").classList.remove("hidden"); $("#touch").classList.add("hidden"); $("#hudbtns").classList.add("hidden");
    U.closePanel(); U.closeMap(); $("#rotate").classList.add("hidden"); $("#pausebox").classList.add("hidden");
    $("#msg").textContent = msg || ""; loadTop();
  }
  async function loadTop() {
    try {
      const top = await (await fetch("/api/top")).json();
      $("#top").innerHTML = top.length ? top.slice(0, 10).map((t) => `<li><b>Локация ${t.stage}</b> — ${esc(t.team)} <span class="muted">💰${t.gold}</span></li>`).join("") : '<li class="muted">пока пусто — будьте первыми</li>';
    } catch { $("#top").innerHTML = '<li class="muted">недоступно</li>'; }
  }
  loadTop();

  // ===================== PWA =====================
  if ("serviceWorker" in navigator) addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  let installEv = null;
  addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEv = e; $("#install").classList.remove("hidden"); });
  $("#install").onclick = async () => { if (!installEv) return; installEv.prompt(); try { await installEv.userChoice; } catch {} installEv = null; $("#install").classList.add("hidden"); };
  const standalone = matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: fullscreen)").matches || navigator.standalone;
  if (!/iPad|iPhone|iPod/.test(navigator.userAgent) || standalone) $("#iosnote").classList.add("hidden");

  // ===================== Только горизонталь =====================
  function checkOrient() {
    const p = innerHeight > innerWidth;
    if (p !== S.portrait || !S.orientSent) { S.portrait = p; S.orientSent = true; send(p ? "p1" : "p0"); }
    U.setPause(S.pausedBy, S.portrait && S.playing);
  }
  addEventListener("resize", checkOrient); addEventListener("orientationchange", () => setTimeout(checkOrient, 200));
  setInterval(checkOrient, 700);
  const frozen = () => S.portrait || S.pausedBy.length > 0;

  // ===================== Сеть =====================
  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const q = new URLSearchParams({ room: S.code, stage: S.stage, pid: S.pid, name: S.name, cls: S.cls });
    if (qs.get("node")) q.set("node", qs.get("node"));
    const ws = new WebSocket(`${proto}://${location.host}/ws?${q}`);
    S.ws = ws; S.snaps = []; S.offset = null; S.srv = null; S.local = null; S.anim = null; S.chStart = 0; sentMask = -1; S.orientSent = false; S.pausedBy = [];
    ws.onopen = () => { S.connected = true; S.retry = 0; checkOrient(); };
    ws.onmessage = (ev) => onMsg(ev.data);
    ws.onclose = (ev) => {
      if (S.ws !== ws) return;
      S.connected = false;
      if (ev.code === 4002) return showLobby("Комната заполнена (максимум 4 игрока)");
      if (ev.code === 4000 || ev.code === 4001 || !S.playing) return;
      setTimeout(() => { if (S.ws === ws && S.playing) connect(); }, Math.min(5000, 400 * ++S.retry));
    };
  }
  setInterval(() => { if (S.ws && S.ws.readyState === 1) { S.pingT = performance.now(); S.ws.send("ping"); } }, 4000);

  const NODE_TITLE = (n) => n.sc === "prologue" ? "Ворота Эльдории" : n.type === "fork" ? "Алтарь Сердца" : n.sc === "finale" ? "Сердце собрано" : `${G.BIOMES[n.b]} · ${{ fight: "бой", story: "история", camp: "привал", shop: "магазин у Мими", boss: "логово босса" }[n.type]}`;
  function banner(text, ms) { S.banner = { text, t: performance.now(), ms: ms || 2600 }; }

  function onMsg(data) {
    if (data === "pong") { S.rtt = S.rtt * 0.7 + (performance.now() - S.pingT) * 0.3; return; }
    const m = JSON.parse(data);
    switch (m.t) {
      case "w":
        Object.assign(S, { myId: m.id, stage: m.stage, node: m.node, run: m.run, biome: m.node.b, W: m.W, D: m.D, hz: m.hz, props: m.props || [], boss: null });
        S.stageN = m.stage;
        U.setScene(m.node, m.run); U.setShop(m.shop || []);
        banner(NODE_TITLE(m.node)); S.cam = 0;
        break;
      case "r": S.roster = m.pl.map((a) => ({ id: a[0], name: a[1], cls: a[2] })); break;
      case "s": onSnap(m); break;
      case "inv": U.updateInv(m); break;
      case "shop": U.setShop(m.s); break;
      case "toast": U.toast(m.s); break;
      case "pz": S.pausedBy = m.n; U.setPause(S.pausedBy, S.portrait && S.playing); break;
      case "wave": banner("Подкрепление!", 1800); S.shake = 6; break;
      case "boss":
        if (m.go) { S.bossIntro = 0; banner(G.BOSS_NAME[{ golem: 20, griffin: 21, leech: 22 }[m.k]] + "!", 2400); S.shake = 12; }
        else if (m.ph) { banner(m.ph === 3 ? "ЯРОСТЬ! Фаза 3" : "Фаза " + m.ph, 2200); S.shake = 14; }
        else if (m.dead) { banner("ПОБЕДА! Осколок Сердца ваш", 4000); S.shake = 16; }
        break;
      case "go": { S.stage = m.st; const old = S.ws; connect(); try { old.close(1000, "next"); } catch {} break; }
      case "wipe": banner("Отряд пал… Пробуем снова!"); S.snaps = []; S.local = null; break;
      case "full": showLobby("Комната заполнена (максимум 4 игрока)"); break;
    }
  }

  const toMap = (arr) => new Map(arr.map((a) => [a[0], a]));
  function onSnap(m) {
    const now = performance.now(), sample = now - m.ts;
    if (S.offset === null || sample < S.offset) S.offset = sample; else S.offset += (sample - S.offset) * 0.01;
    const [p, e, b, l, clr, zn, ex] = m.d;
    const snap = { ts: m.ts, p: toMap(p), e: toMap(e), b: toMap(b), l: toMap(l), clr, zn, ex };
    const last = S.snaps[S.snaps.length - 1], step = 1000 / S.hz;
    if (last && m.ts - last.ts > step * 2.5) S.snaps.push({ ...last, ts: m.ts - step });
    S.snaps.push(snap);
    while (S.snaps.length > 30) S.snaps.shift();
    for (const f of m.fx) S.fxq.push({ f, at: now + INTERP() });
    const me = snap.p.get(S.myId);
    if (me) { S.srv = me; S.srvAt = now; if (!S.local) S.local = { x: me[1], y: me[2], z: me[3], vz: 0, f: me[4], lx: 0 }; }
  }

  // ===================== Ввод =====================
  const keys = { mask: 0, touch: 0 };
  let sentMask = -1, lastMaskSend = 0;
  const KEYMAP = { KeyA: 1, ArrowLeft: 1, KeyD: 2, ArrowRight: 2, KeyW: 4, ArrowUp: 4, KeyS: 8, ArrowDown: 8 };
  const curMask = () => keys.mask | keys.touch;
  const myWeapon = () => { const w = U.eq[0]; return G.W[w ? G.WLIST[w[1]] : { warrior: "sword", mage: "staff", rogue: "dagger", healer: "mace" }[S.cls]]; };
  const mySt = () => (S.srv ? S.srv[5] : 0);
  const canAct = () => S.playing && S.srv && !frozen() && ![ST.down, ST.pulled].includes(mySt());

  addEventListener("keydown", (e) => {
    if (!S.playing) return;
    if (KEYMAP[e.code]) { keys.mask |= KEYMAP[e.code]; e.preventDefault(); return; }
    if (e.repeat) return;
    switch (e.code) {
      case "KeyJ": e.preventDefault(); atkDown(); break;
      case "Space": e.preventDefault(); doJump(); break;
      case "KeyK": case "ShiftLeft": e.preventDefault(); doSlide(); break;
      case "KeyL": case "KeyU": e.preventDefault(); doUlt(); break;
      case "KeyE": send("ae"); break;
      case "KeyQ": send("q0"); break;
      case "KeyI": U.togglePanel("bag"); break;
      case "KeyM": U.toggleMap(); break;
      case "KeyF": if (S.node.type === "shop") U.togglePanel("shop"); break;
      case "Enter": U.advance(); break;
      case "Escape": U.closePanel(); U.closeMap(); break;
    }
  });
  addEventListener("keyup", (e) => { if (KEYMAP[e.code]) keys.mask &= ~KEYMAP[e.code]; if (e.code === "KeyJ") atkUp(); });
  addEventListener("blur", () => { keys.mask = 0; keys.touch = 0; atkUp(); });

  function atkDown() { if (!canAct() || S.chStart) return; S.chStart = performance.now(); send("c1"); }
  function atkUp() {
    if (!S.chStart) return;
    const dur = (performance.now() - S.chStart) / 1000; S.chStart = 0; send("c0");
    if (!canAct()) return;
    const now = performance.now(), L = S.local, W = myWeapon();
    if (!L || (S.anim && now < S.anim.until) || now < S.cdUntil) return;
    if (dur < 0.26) { S.anim = { st: ST.light, start: now, until: now + W.lock * 1000, mv: W.mv }; S.cdUntil = now + W.lock * 950; L.lx = L.f * W.lunge; }
    else { const pw = clamp((dur - 0.26) / 1, 0, 1); S.anim = { st: ST.heavy, start: now, until: now + W.hlock * 1000, mv: 0.4 }; S.cdUntil = now + (W.hlock + 0.08) * 1000; L.lx = L.f * W.hlunge * (0.6 + 0.6 * pw); }
  }
  function doJump() { if (!canAct()) return; send("aj"); const L = S.local; if (L && L.z <= 0 && mySt() !== ST.hurt) L.vz = 430; }
  function doSlide() {
    if (!canAct() || mySt() === ST.hurt) return;
    const now = performance.now(); if (now < S.slUntil) return;
    send("as"); S.slUntil = now + 900; S.chStart = 0;
    const m = curMask(), dx = (m & 2 ? 1 : 0) - (m & 1 ? 1 : 0); if (dx && S.local) S.local.f = dx;
    S.anim = { st: ST.slide, start: now, until: now + 500, mv: 0, slide: true };
  }
  function doUlt() {
    if (!canAct()) return; send("au");
    const now = performance.now();
    if (S.srv[8] >= 100 && !(S.anim && now < S.anim.until)) S.anim = { st: ST.ult, start: now, until: now + 600, mv: 0.2 };
  }

  // Тач: стик + кнопки (pointer events — работают одновременно для разных пальцев)
  const pad = $("#pad"), knob = $("#knob");
  let padId = null, padC = null;
  function padMove(t) {
    let dx = t.clientX - padC.x, dy = t.clientY - padC.y; const d = Math.hypot(dx, dy), max = padC.r * 0.6;
    if (d > max) { dx *= max / d; dy *= max / d; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    const dz = padC.r * 0.2; keys.touch = (dx < -dz ? 1 : 0) | (dx > dz ? 2 : 0) | (dy < -dz ? 4 : 0) | (dy > dz ? 8 : 0);
  }
  pad.addEventListener("touchstart", (e) => { const t = e.changedTouches[0]; padId = t.identifier; const r = pad.getBoundingClientRect(); padC = { x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 }; padMove(t); e.preventDefault(); }, { passive: false });
  pad.addEventListener("touchmove", (e) => { for (const t of e.changedTouches) if (t.identifier === padId) padMove(t); e.preventDefault(); }, { passive: false });
  const padEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === padId) { padId = null; keys.touch = 0; knob.style.transform = ""; } };
  pad.addEventListener("touchend", padEnd); pad.addEventListener("touchcancel", padEnd);
  document.querySelectorAll("#btns [data-k]").forEach((b) => {
    const k = b.dataset.k;
    b.addEventListener("pointerdown", (e) => { e.preventDefault(); b.setPointerCapture && b.setPointerCapture(e.pointerId); b.classList.add("on"); if (k === "atk") atkDown(); else if (k === "j") doJump(); else if (k === "s") doSlide(); else if (k === "u") doUlt(); });
    const up = () => { b.classList.remove("on"); if (k === "atk") atkUp(); };
    b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
    b.addEventListener("contextmenu", (e) => e.preventDefault());
  });
  // Карточки героев: на свою — выпить зелье, на союзника — кинуть ему
  const CARD = { w: 180, h: 56, gap: 6 };
  cv.addEventListener("pointerdown", (e) => {
    if (!S.playing) return;
    const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) * VW / r.width, y = (e.clientY - r.top) * VH / r.height;
    if (y > 8 + CARD.h) return;
    const i = Math.floor((x - 8) / (CARD.w + CARD.gap)); if (i < 0 || i >= S.roster.length) return;
    const who = S.roster[i]; if (who.id === S.myId) send("ae"); else send("q" + who.id);
  });

  function pumpInput(now) {
    const m = frozen() ? 0 : curMask();
    if (m !== sentMask && now - lastMaskSend >= 40 && S.ws && S.ws.readyState === 1) { S.ws.send("m" + m); sentMask = m; lastMaskSend = now; }
  }

  // ===================== Предсказание своего героя =====================
  function updateLocal(dt, now) {
    const me = S.srv, L = S.local;
    if (!me || !L) return;
    const st = me[5], spd = CLS[S.cls].spd;
    const serverLocked = st === ST.down || st === ST.hurt || st === ST.pulled;
    const busy = S.anim && now < S.anim.until;
    let mvf = busy ? S.anim.mv : 1; if (S.chStart) mvf *= 0.5;
    const m = curMask();
    let dx = 0, dy = 0;
    if (!serverLocked) { dx = (m & 2 ? 1 : 0) - (m & 1 ? 1 : 0); dy = (m & 8 ? 1 : 0) - (m & 4 ? 1 : 0); }
    if (busy && S.anim.slide) { L.x = clamp(L.x + L.f * 400 * Math.max(0, 1 - (now - S.anim.start) / 500) * dt, 15, S.W - 15); L.y = clamp(L.y + dy * spd * 0.4 * dt, 0, S.D); dx = 0; dy = 0; mvf = 0; }
    L.x = clamp(L.x + dx * spd * mvf * dt, 15, S.W - 15);
    L.y = clamp(L.y + dy * spd * 0.65 * mvf * dt, 0, S.D);
    if (L.lx) { L.x = clamp(L.x + L.lx * dt, 15, S.W - 15); L.lx *= Math.pow(0.002, dt); if (Math.abs(L.lx) < 8) L.lx = 0; }
    if (dx && !(busy && now - S.anim.start < 140)) L.f = dx;
    if (L.z > 0 || L.vz > 0) { L.vz -= GRAV * dt; L.z += L.vz * dt; if (L.z <= 0) { L.z = 0; L.vz = 0; } }
    // коррекция к серверу с поправкой на задержку
    const lag = Math.min(0.3, S.rtt / 2000 + Math.min((now - S.srvAt) / 1000, 1.5 / S.hz));
    let tx = me[1] + dx * spd * mvf * lag, ty = me[2] + dy * spd * 0.65 * mvf * lag;
    if (serverLocked) { tx = me[1]; ty = me[2]; }
    const ex = tx - L.x, ey = ty - L.y;
    if (Math.hypot(ex, ey) > 140) { L.x = tx; L.y = ty; }
    else { const k = Math.min(1, dt * (serverLocked ? 14 : dx || dy || L.lx ? 4 : 8)); L.x += ex * k; L.y += ey * k; }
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
      for (const arr of mapB.values()) { const pa = mapA.get(arr[0]), o = arr.slice(); if (pa) for (const i of idx) o[i] = pa[i] + (arr[i] - pa[i]) * al; out.push(o); }
      return out;
    };
    return { p: lerp(b.p, a.p, [1, 2, 3]), e: lerp(b.e, a.e, [2, 3, 4]), b: lerp(b.b, a.b, [2, 3, 4]), l: lerp(b.l, a.l, [2, 3, 4]), clr: b.clr, zn: b.zn, ex: b.ex };
  }

  // ===================== Цикл =====================
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (S.playing) {
      pumpInput(now);
      if (!frozen()) updateLocal(dt, now);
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
    if (L && !frozen() && S.node.type !== "fight" && S.node.type !== "boss") U.tickDlg(L.x, now);

    ctx.save();
    if (S.shake > 0) { ctx.translate((Math.random() - 0.5) * S.shake, (Math.random() - 0.5) * S.shake); S.shake = Math.max(0, S.shake - dt * 40); }
    A.drawBackground(now);
    A.drawRoomDeco(now, S.node, S.run);
    if (v) A.drawZones(v.zn, now);
    if (v && v.clr && S.node.type !== "fork" && S.node.type !== "boss" || (v && v.clr && S.node.type === "boss")) A.drawExit(now);
    const list = [];
    A.drawProps(S.props, now);
    for (const n of U.npcs) list.push([n.y, () => A.drawNpc(n, now)]);
    let boss = null;
    if (v) {
      for (const it of v.l) list.push([it[3] - 1, () => A.drawLoot(it, now)]);
      for (const e of v.e) { list.push([e[3], () => A.drawEnemy(e, now)]); if (e[1] >= 20 && !e[12]) boss = e; }
      const info = (id) => S.roster.find((r) => r.id === id) || { name: "?", cls: "warrior" };
      for (const p of v.p) if (p[0] !== S.myId) list.push([p[2], () => A.drawPlayer(p, now, false, info(p[0]), null)]);
      if (me && L) {
        const mine = me.slice(); const sst = me[5];
        mine[1] = L.x; mine[2] = L.y; mine[3] = sst === ST.hurt ? me[3] : L.z; mine[4] = L.f;
        const charge = S.chStart ? (() => { const d = (now - S.chStart) / 1000; return d < 0.26 ? 0 : Math.min(5, 1 + Math.floor((d - 0.26) / 0.2)); })() : -1;
        list.push([L.y, () => A.drawPlayer(mine, now, true, info(S.myId), { anim: S.anim, mask: curMask(), charge })]);
      }
      for (const bo of v.b) list.push([bo[3] + 1, () => A.drawBolt(bo, now)]);
    }
    list.sort((a, b) => a[0] - b[0]);
    for (const it of list) it[1]();
    A.drawForeground(now);
    if (v) A.bgOverlay(now, v.ex);
    drawParticles(now, dt);
    ctx.restore();
    drawHUD(now, v, boss);
  }

  // ===================== Эффекты =====================
  function spawnFx([k, x, y, z, v]) {
    const sy = FLOOR_Y + y - z;
    const txt = (s, col, size) => S.parts.push({ t: "txt", x, y: sy, s, col, size, life: 0.9, max: 0.9 });
    const sparks = (n, col, sp0) => { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, sp = (sp0 || 120) + Math.random() * 160; S.parts.push({ t: "sp", x, y: sy + 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, col, life: 0.3, max: 0.3 }); } };
    const ring = (col, r, life) => S.parts.push({ t: "ring", x, y: sy, col, r, life: life || 0.5, max: life || 0.5 });
    const near = S.local && Math.abs(S.local.x - x) < 500;
    switch (k) {
      case FX.dmg: txt(String(v), "#fff", 22); sparks(6, "#ffe066"); break;
      case FX.crit: txt("КРИТ " + v, "#ff8a00", 28); sparks(12, "#ff8a00"); if (near) S.shake = Math.max(S.shake, 6); break;
      case FX.heal: txt("+" + v, "#5dff8a", 22); ring("#5dff8a", 40); break;
      case FX.revive: txt("ПОДНЯТ!", "#5dff8a", 26); ring("#5dff8a", 70); break;
      case FX.coin: txt((v >= 0 ? "+" : "") + v + " 💰", v >= 0 ? "#ffd65a" : "#ff6b6b", 17); break;
      case FX.down: txt("ПАЛ!", "#ff5050", 28); break;
      case FX.ult: txt("УЛЬТА!", CLS[G.CLS_LIST[v]]?.body || "#fff", 30); ring(CLS[G.CLS_LIST[v]]?.body || "#fff", 200); if (near) S.shake = 10; break;
      case FX.pot: txt(v > 0 ? "+" + v + " ❤" : "+🧪", "#ff7b8a", 20); break;
      case FX.whoosh: ring("rgba(255,255,255,.6)", 25); break;
      case FX.item: txt(v >= 100 ? "🛡️ щит!" : G.WICON[G.WLIST[v >> 2]] + " " + G.RAR_NAME[v & 3], G.RAR_COL[v >= 100 ? v - 100 : v & 3], 18); break;
      case FX.block: txt("БЛОК", "#bcd3ff", 18); sparks(5, "#bcd3ff"); break;
      case FX.boom: ring("#ff9f1c", 110, 0.4); sparks(18, "#ff9f1c", 200); if (near) S.shake = 9; break;
      case FX.zap: S.parts.push({ t: "zap", x, y: sy, life: 0.35, max: 0.35 }); sparks(8, "#ffe84a"); if (near) S.shake = 8; break;
      case FX.slam: ring("#ffd9a0", 160, 0.55); sparks(14, "#ddd", 150); if (near) S.shake = Math.max(S.shake, 12); break;
      case FX.pop: ring("#fff", 40, 0.35); sparks(8, "#cfc", 100); break;
    }
  }
  function drawParticles(now, dt) {
    while (S.fxq.length && S.fxq[0].at <= now) spawnFx(S.fxq.shift().f);
    if (S.fxq.length > 100) S.fxq.splice(0, S.fxq.length - 100);
    S.parts = S.parts.filter((p) => (p.life -= dt) > 0);
    for (const p of S.parts) {
      const a = p.life / p.max, sx = p.x - S.cam;
      ctx.globalAlpha = a;
      if (p.t === "txt") { const yy = p.y - 30 - (1 - a) * 40; ctx.font = `900 ${p.size}px sans-serif`; ctx.textAlign = "center"; ctx.lineWidth = 4; ctx.strokeStyle = "#000a"; ctx.strokeText(p.s, sx, yy); ctx.fillStyle = p.col; ctx.fillText(p.s, sx, yy); }
      else if (p.t === "sp") { p.x += p.vx * dt; p.y += p.vy * dt; ctx.fillStyle = p.col; ctx.fillRect(sx - 2, p.y - 2, 4, 4); }
      else if (p.t === "zap") { ctx.strokeStyle = "#fff6a0"; ctx.lineWidth = 5; ctx.beginPath(); let yy = 0, xx = sx + (Math.random() - 0.5) * 10; ctx.moveTo(xx, yy); while (yy < p.y) { yy += 30; xx = sx + (Math.random() - 0.5) * 40; ctx.lineTo(xx, Math.min(yy, p.y)); } ctx.stroke(); ctx.fillStyle = "rgba(255,255,200,.5)"; ctx.beginPath(); ctx.ellipse(sx, p.y, 50 * a, 20 * a, 0, 0, 7); ctx.fill(); }
      else { ctx.strokeStyle = p.col; ctx.lineWidth = 4; const r = p.r * (1 - a) + 10; ctx.beginPath(); ctx.ellipse(sx, p.y + 20, r, r * 0.35, 0, 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }

  // ===================== HUD =====================
  const rrect = (x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };
  function drawHUD(now, v, boss) {
    S.roster.forEach((info, i) => { const p = info.id === S.myId ? S.srv : v && v.p.find((x) => x[0] === info.id); card(i, info, p, info.id === S.myId, now); });
    ctx.textAlign = "right"; ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#fffc";
    ctx.fillText(`Комната ${S.code} · ${Math.round(S.rtt)} мс`, VW - 10, VH - 8);

    const me = S.srv;
    if (me && me[11] >= 2) {
      const pop = 1 + Math.max(0, 0.3 - (now - (S.comboT || 0)) / 600);
      if (me[11] !== S.lastCombo) { S.lastCombo = me[11]; S.comboT = now; }
      ctx.save(); ctx.translate(VW - 90, 150); ctx.scale(pop, pop); ctx.textAlign = "center";
      ctx.font = "900 44px sans-serif"; ctx.lineWidth = 6; ctx.strokeStyle = "#2a1f4a"; ctx.strokeText("×" + me[11], 0, 0); ctx.fillStyle = "#ffb13a"; ctx.fillText("×" + me[11], 0, 0);
      ctx.font = "900 16px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText("КОМБО", 0, 22); ctx.restore();
    }
    if (S.chStart) { // шкала заряда удара
      const d = clamp(((now - S.chStart) / 1000 - 0.26) / 1, 0, 1), L = S.local;
      if (L) { const x = L.x - S.cam, y = FLOOR_Y + L.y - L.z + 14; ctx.fillStyle = "#000a"; rrect(x - 26, y, 52, 8, 4); ctx.fill(); ctx.fillStyle = d >= 1 ? "#ffe066" : d > 0 ? "#ff9f1c" : "#fff"; rrect(x - 25, y + 1, 50 * (d > 0 ? d : 0.08), 6, 3); ctx.fill(); }
    }
    if (v && v.clr && S.node.type !== "fork" && Math.floor(now / 400) % 2 === 0) {
      ctx.textAlign = "right"; ctx.font = "900 30px sans-serif"; ctx.lineWidth = 6; ctx.strokeStyle = "#2a1f4a"; ctx.strokeText("ВПЕРЁД ➜", VW - 20, VH / 2); ctx.fillStyle = "#ffe066"; ctx.fillText("ВПЕРЁД ➜", VW - 20, VH / 2);
    }
    if (S.node.type === "fork") { ctx.textAlign = "center"; ctx.font = "900 20px sans-serif"; ctx.lineWidth = 5; ctx.strokeStyle = "#2a1f4a"; const t = "Встаньте всем отрядом у одной двери →"; ctx.strokeText(t, VW / 2, VH - 40); ctx.fillStyle = "#fff"; ctx.fillText(t, VW / 2, VH - 40); }
    if (boss) drawBossBar(boss, now);
    if (S.banner) {
      const a = 1 - (now - S.banner.t) / S.banner.ms;
      if (a <= 0) S.banner = null;
      else { ctx.globalAlpha = Math.min(1, a * 2); ctx.textAlign = "center"; ctx.font = "900 36px sans-serif"; ctx.lineWidth = 7; ctx.strokeStyle = "#2a1f4a"; ctx.strokeText(S.banner.text, VW / 2, 150); ctx.fillStyle = "#fff"; ctx.fillText(S.banner.text, VW / 2, 150); ctx.globalAlpha = 1; }
    }
    const ex = v && v.ex;
    if (ex && ex[1] > 0) { ctx.textAlign = "center"; ctx.font = "900 26px sans-serif"; ctx.fillStyle = "#ffe84a"; ctx.lineWidth = 5; ctx.strokeStyle = "#2a1f4a"; ctx.strokeText("⚡ ПРЯЧЬСЯ ЗА СКАЛАМИ!", VW / 2, 200); ctx.fillText("⚡ ПРЯЧЬСЯ ЗА СКАЛАМИ!", VW / 2, 200); }
    if (ex && ex[0]) { ctx.textAlign = "center"; ctx.font = "900 20px sans-serif"; ctx.fillStyle = "#b6ff7a"; ctx.lineWidth = 5; ctx.strokeStyle = "#2a1f4a"; ctx.strokeText("☠ ЯД! Держитесь зелёных кочек вместе", VW / 2, 200); ctx.fillText("☠ ЯД! Держитесь зелёных кочек вместе", VW / 2, 200); }
    if (!S.connected) { ctx.textAlign = "center"; ctx.font = "bold 22px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText("Подключение…", VW / 2, VH / 2); }
    if (now - S.help < 14000 && !matchMedia("(pointer: coarse)").matches) {
      ctx.textAlign = "left"; ctx.font = "13px sans-serif"; ctx.fillStyle = "#fffd";
      ctx.fillText("WASD ходьба · J удар (держи — сильный) · Пробел прыжок · K подкат · L ульта · E зелье · I рюкзак", 10, VH - 26);
    }
  }
  function drawBossBar(b, now) {
    const [, t, , , , , st, hp, mhp, ph, , , , intro] = b, name = G.BOSS_NAME[t], th = G.BOSS_TH[t];
    const w = 560, x = VW / 2 - w / 2, y = VH - 54;
    ctx.textAlign = "center"; ctx.font = "900 20px sans-serif"; ctx.lineWidth = 5; ctx.strokeStyle = "#1b1226"; ctx.strokeText(name + (ph > 1 ? ` · фаза ${ph}` : ""), VW / 2, y - 6); ctx.fillStyle = "#ffe9a8"; ctx.fillText(name + (ph > 1 ? ` · фаза ${ph}` : ""), VW / 2, y - 6);
    ctx.fillStyle = "#1b1226"; rrect(x - 4, y - 2, w + 8, 26, 10); ctx.fill();
    const fr = mhp ? hp / mhp : 0; ctx.fillStyle = ph === 3 ? "#ff3b3b" : ph === 2 ? "#ff9f1c" : "#e0533d"; rrect(x, y + 2, w * fr, 18, 7); ctx.fill();
    ctx.fillStyle = "#fff4"; rrect(x, y + 2, w * fr, 6, 3); ctx.fill();
    ctx.strokeStyle = "#1b1226"; ctx.lineWidth = 3; for (const k of th) { ctx.beginPath(); ctx.moveTo(x + w * k, y + 2); ctx.lineTo(x + w * k, y + 20); ctx.stroke(); }
    ctx.font = "bold 12px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(intro ? "Приготовьтесь!" : `${hp} / ${mhp}`, VW / 2, y + 16);
    if (st === ST.dead) return;
  }
  function card(i, info, p, isMe, now) {
    const C = CLS[info.cls] || CLS.warrior, x = 8 + i * (CARD.w + CARD.gap), y = 8, w = CARD.w, h = CARD.h;
    ctx.fillStyle = isMe ? "rgba(42,31,74,.88)" : "rgba(0,0,0,.55)"; rrect(x, y, w, h, 12); ctx.fill();
    ctx.strokeStyle = C.body; ctx.lineWidth = 3; rrect(x, y, w, h, 12); ctx.stroke();
    ctx.textAlign = "left"; ctx.font = "20px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(C.icon, x + 7, y + 28);
    ctx.font = "bold 13px sans-serif"; ctx.fillStyle = isMe ? "#ffe066" : "#fff"; ctx.fillText(info.name, x + 36, y + 17);
    if (!p) return;
    const [, , , , , st, hp, mhp, ult, gold, pots] = p;
    ctx.fillStyle = "#0008"; ctx.fillRect(x + 36, y + 22, 100, 10);
    const fr = hp / mhp; ctx.fillStyle = fr > 0.5 ? "#5dd36a" : fr > 0.25 ? "#ffb13a" : "#ff4d4d"; ctx.fillRect(x + 37, y + 23, 98 * fr, 8);
    ctx.fillStyle = "#0008"; ctx.fillRect(x + 36, y + 35, 100, 6);
    ctx.fillStyle = ult >= 100 ? (Math.floor(now / 150) % 2 ? "#fff" : "#ffd65a") : "#ffd65a"; ctx.fillRect(x + 37, y + 36, 98 * ult / 100, 4);
    ctx.font = "bold 10px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(`${hp}/${mhp}`, x + 40, y + 31);
    if (ult >= 100) ctx.fillText("УЛЬТА [L]", x + 40, y + 51);
    ctx.textAlign = "right"; ctx.font = "bold 12px sans-serif"; ctx.fillText(`💰${gold}`, x + w - 6, y + 20); ctx.fillText(`🧪${pots}`, x + w - 6, y + 38);
    if (st === ST.down) { ctx.fillStyle = "rgba(160,20,20,.75)"; rrect(x, y, w, h, 12); ctx.fill(); ctx.textAlign = "center"; ctx.font = "900 16px sans-serif"; ctx.fillStyle = "#fff"; ctx.fillText(`ПАЛ · ${p[12]} с`, x + w / 2, y + 34); }
  }
})();
