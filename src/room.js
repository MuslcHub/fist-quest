// Durable Object одной локации: авторитетная симуляция + WebSocket Hibernation API.
//
// Экономия лимитов Cloudflare:
//  * плавающий тик: 15 Гц в бою → 4 Гц в затишье → полная остановка цикла (DO засыпает);
//  * снапшот не шлётся, если ничего не изменилось;
//  * клиент шлёт только изменения ввода; ping отвечается без пробуждения объекта;
//  * пауза (кто-то повернул телефон вертикально) полностью останавливает цикл.
import { DurableObject } from "cloudflare:workers";
import {
  CLASSES, WLIST, ST, ATK, ENEMY, BOSS, DEPTH, EXIT_ZONE, MAX_PLAYERS, TICK_FAST, TICK_CALM, CALM_AFTER_MS,
  SLEEP_AFTER_MS, CLEANUP_AFTER_MS, MAX_STEP, DOOR_X, DOOR_HW, ROOM_W, POOL, BOSS_OF, SHOP_X,
  NODE_PROLOGUE, nextNode, parseNode, newRun,
} from "./data.js";
import { combat } from "./combat.js";
import { bosses } from "./bosses.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const r1 = Math.round;
const clean = (s, n) => String(s || "").replace(/[<>&"'\\]/g, "").trim().slice(0, n);

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.w = null;       // мир (в памяти, при засыпании пишется в storage)
    this.meta = null;    // { code, n, node, run, dbg }
    this.carry = {};     // прогресс игроков из предыдущей локации
    this.ptr = 0;        // только у DO №1: номер текущей локации отряда
    this.timer = null; this.fast = false; this.lastTick = 0; this.calmSince = 0;
    this.lastBody = ""; this.rosterKey = ""; this.pauseKey = ""; this.scored = false;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      const m = await ctx.storage.get(["w", "meta", "carry", "ptr"]);
      this.w = m.get("w") ?? null; this.meta = m.get("meta") ?? null;
      this.carry = m.get("carry") ?? {}; this.ptr = m.get("ptr") ?? 0;
    });
  }

  // ===================== RPC между локациями =====================
  async init({ code, n, node, run, carry }) {
    this.meta = { code, n, node, run };
    this.carry = carry || {};
    this.w = this.makeWorld();
    this.lastBody = "";
    await this.ctx.storage.put({ meta: this.meta, carry: this.carry, w: this.w });
    await this.ctx.storage.setAlarm(Date.now() + CLEANUP_AFTER_MS);
    return true;
  }
  async setPointer(n) { this.ptr = n; await this.ctx.storage.put("ptr", n); return true; }

  // ===================== WebSocket =====================
  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const url = new URL(req.url), q = url.searchParams;
    const code = (q.get("room") || "").toUpperCase();
    const n = Math.max(1, parseInt(q.get("stage"), 10) || 1);
    const pid = clean(q.get("pid"), 24) || crypto.randomUUID().slice(0, 12);
    const name = clean(q.get("name"), 12) || "Герой";
    const cls = CLASSES[q.get("cls")] ? q.get("cls") : "warrior";

    if (!this.meta) {
      const dn = parseNode(q.get("node"));
      this.meta = { code, n, node: dn || (n === 1 ? NODE_PROLOGUE : { type: "fight", b: 0, i: 1, sc: "" }), run: newRun(), dbg: !!dn };
      await this.ctx.storage.put("meta", this.meta);
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid });

    // Отряд ушёл дальше — опоздавшего отправляем на текущую локацию
    if (this.meta.n === 1 && this.ptr > 1) {
      server.send(JSON.stringify({ t: "go", st: this.ptr }));
      server.close(4000, "moved");
      return new Response(null, { status: 101, webSocket: client });
    }
    if (!this.w) this.w = this.makeWorld();

    for (const s of this.ctx.getWebSockets()) { // тот же игрок переподключился
      if (s !== server && s.deserializeAttachment()?.pid === pid) { try { s.close(4001, "replaced"); } catch {} }
    }
    const online = Object.values(this.w.players).filter((p) => !p.off && p.pid !== pid).length;
    if (online >= MAX_PLAYERS) { server.send('{"t":"full"}'); server.close(4002, "full"); return new Response(null, { status: 101, webSocket: client }); }

    let p = this.w.players[pid];
    if (!p) { p = this.newPlayer(pid, name, cls); this.w.players[pid] = p; }
    else { p.off = false; p.name = name; p.pz = false; }

    const w = this.w;
    server.send(JSON.stringify({
      t: "w", id: p.id, stage: this.meta.n, node: w.node, run: this.meta.run, W: w.W, D: DEPTH, hz: TICK_FAST,
      props: w.props, shop: this.shopRows(), dbg: !!this.meta.dbg,
    }));
    this.sendInv(p);
    this.rosterKey = ""; this.lastBody = "";
    this.sendRoster();
    if (this.pauseKey) server.send(JSON.stringify({ t: "pz", n: this.pauseKey.split(",").filter(Boolean) }));
    this.scored = false;
    await this.ctx.storage.deleteAlarm();
    this.kick();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, msg) {
    if (typeof msg !== "string" || !this.w) return;
    const a = ws.deserializeAttachment();
    const p = a && this.w.players[a.pid];
    if (!p || p.off) return;
    const arg = parseInt(msg.slice(1), 10);
    switch (msg[0]) {
      case "m": p.m = (arg || 0) & 15; break;                       // маска движения
      case "c": this.onCharge(p, msg[1] === "1"); break;            // кнопка удара: нажата/отпущена
      case "a": this.onAct(p, msg[1]); break;                       // j прыжок, s подкат, u ульта, e зелье
      case "q": this.tossPotion(p, arg || 0); break;                // кинуть зелье союзнику (id) или ближайшему
      case "i": this.equip(p, arg); break;                          // надеть предмет из рюкзака
      case "b": this.buy(p, arg); break;                            // купить
      case "x": this.sell(p, arg); break;                           // продать
      case "p": p.pz = msg[1] === "1"; this.pauseSync(); break;     // игрок в вертикальном режиме
      default: return;
    }
    this.kick();
  }

  async webSocketClose(ws) { this.onLeave(ws); try { ws.close(1000, "bye"); } catch {} }
  async webSocketError(ws) { this.onLeave(ws); }

  onLeave(ws) {
    const a = ws.deserializeAttachment();
    if (!a || !this.w) return;
    const still = this.ctx.getWebSockets().some((s) => s !== ws && s.readyState === 1 && s.deserializeAttachment()?.pid === a.pid);
    if (!still) {
      const p = this.w.players[a.pid];
      if (p) { p.off = true; p.m = 0; p.q = []; p.ch = null; p.pz = false; }
    }
    this.sendRoster(); this.pauseSync();
    if (!this.anyOnline()) {
      if (!this.scored) { this.scored = true; this.saveScore(); }
      this.sleep();
      this.ctx.storage.setAlarm(Date.now() + CLEANUP_AFTER_MS);
    } else this.kick();
  }

  async alarm() {
    if (this.ctx.getWebSockets().some((s) => s.readyState === 1)) return;
    this.stopLoop(); this.w = null;
    await this.ctx.storage.delete(["w", "carry"]); // meta и ptr остаются — прогресс отряда
  }

  // ===================== Пауза (вертикальный экран у кого-то из игроков) =====================
  paused() { return !!this.w && Object.values(this.w.players).some((p) => !p.off && p.pz); }
  pauseSync() {
    if (!this.w) return;
    const names = Object.values(this.w.players).filter((p) => !p.off && p.pz).map((p) => p.name);
    const key = names.join(",");
    if (key !== this.pauseKey) { this.pauseKey = key; this.broadcast(JSON.stringify({ t: "pz", n: names })); }
  }

  // ===================== Плавающий цикл =====================
  kick() {
    const now = Date.now();
    this.calmSince = now;
    if (!this.w || this.paused()) return;
    if (this.timer) {
      if (this.fast) return;
      clearTimeout(this.timer); this.timer = null;
    } else this.lastTick = now; // цикл спал — не копим огромный dt
    this.fast = true;
    this.timer = setTimeout(() => this.tick(), 0);
  }

  tick() {
    this.timer = null;
    if (!this.w) return;
    if (this.paused()) { this.fast = false; return; } // мир заморожен, цикл не крутим вообще
    const now = Date.now();
    let dt = (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (dt > 0.5) dt = 0.5;
    try {
      const n = Math.max(1, Math.ceil(dt / MAX_STEP));
      for (let i = 0; i < n && this.w; i++) this.step(dt / n);
      if (!this.w) return;
      if (this.isActive()) this.calmSince = now;
      this.snapshot(now);
    } catch (err) { console.error("tick error", err?.stack || err); }
    if (!this.w) return;
    if (!this.anyOnline()) return this.sleep();
    const calm = now - this.calmSince;
    if (calm > SLEEP_AFTER_MS) return this.sleep();
    this.fast = calm < CALM_AFTER_MS;
    this.timer = setTimeout(() => this.tick(), 1000 / (this.fast ? TICK_FAST : TICK_CALM));
  }
  stopLoop() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } this.fast = false; }
  sleep() { this.stopLoop(); if (this.w) { this.w.fx = []; this.ctx.storage.put("w", this.w); } }
  anyOnline() { return !!this.w && Object.values(this.w.players).some((p) => !p.off); }

  isActive() {
    const w = this.w;
    for (const p of Object.values(w.players)) {
      if (p.off) continue;
      if ((p.m & 15) || p.act || p.z > 0 || p.q.length || p.ch || p.pull || p.st === "hurt" || p.st === "down") return true;
      if (w.node.type === "camp" && p.hp < p.mhp) return true;
    }
    for (const e of w.enemies) { if (ENEMY[e.k]?.prop) continue; if (e.aggro || e.st !== "idle") return true; }
    return !!(w.bolts.length || w.fx.length || w.pz || w.loot.some((l) => l.z > 0 || l.vz > 0));
  }

  // ===================== Мир =====================
  makeWorld() {
    const { node, n } = this.meta;
    const w = {
      n, node, W: ROOM_W[node.type], sc: 1 + 0.05 * Math.max(0, n - 2), bsc: 1 + 0.03 * Math.max(0, n - 2),
      nextId: 100, pidSeq: 1, players: {}, enemies: [], bolts: [], loot: [], clr: false, trans: false, fx: [],
      props: [], shop: null, wave: 0, waves: 1, pz: null, t: 0, storm: 0,
    };
    this.w = w;
    this.populate(w);
    return w;
  }

  populate(w) {
    const { node } = w;
    Object.assign(w, { enemies: [], bolts: [], loot: [], clr: false, pz: null, wave: 0, waves: 1, props: [], storm: 0 });
    if (node.type === "fight") { w.waves = 2; this.spawnWave(w, 0); this.crates(w, 2 + (Math.random() < 0.5 ? 1 : 0)); }
    else if (node.type === "boss") {
      const kind = BOSS_OF[node.b];
      w.enemies.push(this.mkBoss(w, kind));
      if (kind === "griffin") w.props = [["rock", 260, 40], ["rock", 520, 100], ["rock", 780, 55]];
    } else {
      w.clr = true;
      if (node.type === "story") this.crates(w, 2);
      if (node.type === "shop") this.makeShop(w);
    }
  }

  crates(w, n) {
    for (let i = 0; i < n; i++) w.enemies.push(this.mkEnemy("crate", rnd(500, w.W - 300), rnd(15, DEPTH - 15), false));
  }

  pickEnemies(w, wave) {
    const { node, n } = w, pool = POOL[node.b];
    let cnt = Math.min(3 + Math.floor(Math.max(0, n - 3) / 2.5), 9);
    if (node.i === 1) cnt = Math.min(cnt, 4);
    if (wave === 1) cnt = Math.max(2, Math.ceil(cnt * 0.6));
    const allowed = pool.filter(([k]) => !(node.i === 1 && ["brute", "bomber", "shaman"].includes(k)));
    const total = allowed.reduce((s, [, wt]) => s + wt, 0), out = [];
    for (let i = 0; i < cnt; i++) {
      let r = Math.random() * total;
      for (const [k, wt] of allowed) { r -= wt; if (r <= 0) { out.push(k); break; } }
    }
    if (!out.some((k) => k !== "shaman")) out[0] = "grunt";
    return out;
  }

  spawnWave(w, idx) {
    const list = this.pickEnemies(w, idx);
    list.forEach((k, i) => {
      const x = idx === 0 ? 760 + (i + 0.5) * (Math.max(300, w.W - 1010) / list.length) + rnd(-40, 40) : w.W - 180 - i * 55;
      w.enemies.push(this.mkEnemy(k, clamp(x, 100, w.W - 60), rnd(15, DEPTH - 15), idx > 0));
    });
  }

  newPlayer(pid, name, cls) {
    const w = this.w, C = CLASSES[cls], n = Object.keys(w.players).length;
    const p = {
      id: w.pidSeq++, pid, name, cls, x: 70 + n * 30, y: 30 + n * 25, z: 0, vx: 0, vz: 0, lx: 0, f: 1,
      hp: C.hp, mhp: C.hp, st: "idle", stT: 0, act: null, cd: 0, slCd: 0, ult: 0, gold: 0, pots: 1,
      combo: 0, comboT: 0, downT: 0, inv: 0, m: 0, q: [], ch: null, off: false, pz: false, pull: null,
      bag: [], eq: { w: { k: "w", t: WLIST.indexOf(C.weapon), r: 0 }, s: C.shield >= 0 ? { k: "s", t: 0, r: C.shield } : null },
    };
    const c = this.carry[pid];
    if (c) {
      p.hp = clamp(c.hp, 1, p.mhp); p.gold = c.gold | 0; p.pots = c.pots | 0; p.ult = c.ult | 0;
      if (c.eq && c.eq.w) { p.eq = c.eq; p.bag = c.bag || []; }
      delete this.carry[pid];
      this.ctx.storage.put("carry", this.carry);
    }
    if (this.meta.dbg) { p.mhp *= 3; p.hp = p.mhp; p.god = 3; } // тестовый вход ?node=… — усиленные герои
    return p;
  }

  step(dt) {
    const w = this.w;
    w.t += dt; w.storm = 0;
    const on = Object.values(w.players).filter((p) => !p.off);
    this.alive = on.filter((p) => p.st !== "down");
    for (const p of on) this.updPlayer(p, dt);
    this.alive = on.filter((p) => p.st !== "down");
    w.enemies = w.enemies.filter((e) => this.updEnemy(e, dt));
    this.separate(dt);
    w.bolts = w.bolts.filter((b) => this.updBolt(b, dt));
    this.updLoot(dt);
    this.hazards(dt);

    for (const d of on) { // спасение: союзник коснулся упавшего
      if (d.st !== "down") continue;
      for (const a of on) if (a.st !== "down" && Math.abs(a.x - d.x) < 42 && Math.abs(a.y - d.y) < 30) { this.revive(d, 0.35); break; }
    }
    if (on.length && on.every((p) => p.st === "down")) return this.wipe();

    if (!w.clr) {
      const foes = w.enemies.filter((e) => !ENEMY[e.k]?.prop && e.st !== "dead");
      if (!foes.length) {
        if (w.node.type === "fight" && w.wave < w.waves - 1) { w.wave++; this.spawnWave(w, w.wave); this.broadcast('{"t":"wave"}'); }
        else w.clr = true;
      }
    }
    if (w.clr && !w.trans) {
      const alive = this.alive;
      if (!alive.length) return;
      if (w.node.type === "fork") {
        const doors = alive.map((p) => DOOR_X.findIndex((x, b) => Math.abs(p.x - x) < DOOR_HW && !this.meta.run.done[b]));
        if (doors[0] >= 0 && doors.every((d) => d === doors[0])) this.transition(doors[0]);
      } else if (alive.every((p) => p.x > w.W - EXIT_ZONE)) this.transition(0);
    }
  }

  wipe() {
    this.saveScore();
    const w = this.w;
    let i = 0;
    for (const p of Object.values(w.players)) {
      Object.assign(p, { hp: p.mhp, st: "idle", downT: 0, act: null, q: [], pull: null, ch: null, gold: Math.floor(p.gold * 0.75), x: 70 + i * 30, y: 30 + i * 25, z: 0, vz: 0, inv: 2, combo: 0 });
      i++;
    }
    this.populate(w);
    if (w.node.type === "shop") this.makeShop(w);
    this.broadcast('{"t":"wipe"}');
  }

  async transition(door) {
    const w = this.w;
    w.trans = true;
    const { code, n, node, run } = this.meta;
    const nx = nextNode(node, run, door), next = n + 1;
    const carry = {};
    for (const p of Object.values(w.players)) {
      carry[p.pid] = { hp: p.st === "down" ? Math.ceil(p.mhp * 0.3) : Math.ceil(p.hp), gold: p.gold, pots: p.pots, ult: Math.floor(p.ult), eq: p.eq, bag: p.bag };
    }
    try {
      await this.env.ROOM.get(this.env.ROOM.idFromName(`${code}:${next}`)).init({ code, n: next, node: nx.node, run: nx.run, carry });
      if (n === 1) await this.setPointer(next);
      else await this.env.ROOM.get(this.env.ROOM.idFromName(`${code}:1`)).setPointer(next);
    } catch (err) { console.error("transition failed", err); if (this.w) this.w.trans = false; return; }
    this.broadcast(JSON.stringify({ t: "go", st: next }));
    this.stopLoop(); this.w = null; this.lastBody = "";
    await this.ctx.storage.delete(["w", "carry"]);
  }

  saveScore() {
    const kv = this.env.LEADERBOARD;
    if (!kv || !this.w) return;
    const ps = Object.values(this.w.players);
    if (!ps.length || this.meta.dbg) return;
    const entry = { team: ps.map((p) => p.name).join(", ").slice(0, 60), stage: this.w.n, gold: ps.reduce((s, p) => s + p.gold, 0), ts: Date.now() };
    (async () => {
      try {
        const top = (await kv.get("top", "json")) || [];
        top.push(entry); top.sort((a, b) => b.stage - a.stage || b.gold - a.gold);
        await kv.put("top", JSON.stringify(top.slice(0, 20)));
      } catch (err) { console.error("score", err); }
    })();
  }

  // ===================== Рассылка =====================
  erow(o) {
    const T = ENEMY[o.k] || BOSS[o.k];
    let at = 0, ap = 0;
    if (o.boss || o.clone) {
      if (o.stun > 0 && o.ph > 1 && !o.atk) { at = ATK.roar; ap = 50; }
      else if (o.atk) { at = ATK[o.atk.n]; ap = r1((100 * o.atk.t) / o.atk.d); }
      else if (o.show > 0) at = ATK.tongueOut;
      else if (o.rest > 0) at = ATK.tired;
    }
    return [o.id, T.t, r1(o.x), r1(o.y), r1(o.z), o.f, ST[o.st], Math.max(0, Math.ceil(o.hp)), o.mhp, o.ph || 0, at, ap, o.clone ? 1 : 0, o.intro > 0 ? 1 : 0];
  }

  snapshot(now) {
    const w = this.w, p = [], e = [], b = [], l = [], zn = [];
    for (const q of Object.values(w.players)) {
      if (q.off) continue;
      const cd = q.ch ? (now - q.ch) / 1000 : 0;
      p.push([q.id, r1(q.x), r1(q.y), r1(q.z), q.f, ST[q.st], Math.ceil(q.hp), q.mhp, Math.floor(q.ult), q.gold, q.pots, q.combo, Math.ceil(q.downT),
        q.eq.w.t * 4 + q.eq.w.r, q.eq.s ? q.eq.s.r + 1 : 0, q.ch ? (cd < 0.26 ? 0 : Math.min(5, 1 + Math.floor((cd - 0.26) / 0.2))) : 0]);
    }
    for (const o of w.enemies) { e.push(this.erow(o)); if (o.atk) this.bossZones(o, zn); }
    this.pzZones(zn);
    for (const o of w.bolts) b.push([o.id, o.kind, r1(o.x), r1(o.y), r1(o.z), o.vx < 0 ? -1 : 1]);
    for (const o of w.loot) l.push([o.id, o.k, r1(o.x), r1(o.y), r1(o.z), o.item ? (o.item.k === "w" ? o.item.t * 4 + o.item.r : o.item.r) : 0]);
    const body = JSON.stringify([p, e, b, l, w.clr ? 1 : 0, zn.map((z) => z.map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v))), [w.pz ? 1 : 0, w.storm]]);
    const fx = w.fx; w.fx = [];
    if (body === this.lastBody && !fx.length) return; // ничего не изменилось — не шлём
    this.lastBody = body;
    this.broadcast('{"t":"s","ts":' + now + ',"fx":' + JSON.stringify(fx) + ',"d":' + body + "}");
  }

  sendRoster() {
    if (!this.w) return;
    const pl = Object.values(this.w.players).filter((p) => !p.off).map((p) => [p.id, p.name, p.cls]);
    const key = JSON.stringify(pl);
    if (key === this.rosterKey) return;
    this.rosterKey = key;
    this.broadcast(JSON.stringify({ t: "r", pl }));
  }

  broadcast(msg) { for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch {} } }
  sendTo(pid, msg) {
    for (const ws of this.ctx.getWebSockets()) { try { if (ws.deserializeAttachment()?.pid === pid) ws.send(msg); } catch {} }
  }
}

Object.assign(Room.prototype, combat, bosses);
