// Durable Object одной локации: авторитетная симуляция боя + WebSocket Hibernation API.
//
// Экономия ресурсов Cloudflare:
//  * Плавающий тик: 15 Гц в бою → 4 Гц, когда всё стоит → полная остановка цикла,
//    после чего DO может уйти в гибернацию (WebSocket'ы остаются открытыми, duration не тикает).
//  * Снапшот не отправляется, если состояние не изменилось.
//  * Клиент шлёт только изменения ввода (не каждый кадр). Пинги отвечаются через
//    setWebSocketAutoResponse и вообще не будят объект.
import { DurableObject } from "cloudflare:workers";

// ---------- Настройки нагрузки ----------
const TICK_FAST = 15;           // Гц, пока что-то движется
const TICK_CALM = 4;            // Гц, когда спокойно (ждём ввода)
const CALM_AFTER_MS = 700;      // через сколько тишины переходить на TICK_CALM
const SLEEP_AFTER_MS = 12000;   // через сколько тишины остановить цикл совсем
const CLEANUP_AFTER_MS = 30 * 60 * 1000; // удалить состояние брошенной комнаты
const MAX_PLAYERS = 4;

// ---------- Мир ----------
const W = 2000, DEPTH = 140, GRAV = 1400, MAX_STEP = 0.07;
const DOWN_TIME = 15, EXIT_ZONE = 110;

const CLASSES = {
  warrior: { hp: 170, spd: 150, light: 12, heavy: 26, armor: 0.75 },
  mage:    { hp: 95,  spd: 155, light: 10, heavy: 22, armor: 1 },
  rogue:   { hp: 110, spd: 215, light: 9,  heavy: 17, armor: 1 },
  healer:  { hp: 120, spd: 160, light: 8,  heavy: 12, armor: 0.9 },
};
const CLS_IDX = { warrior: 0, mage: 1, rogue: 2, healer: 3 };

const ENEMIES = {
  grunt:   { t: 0, hp: 55,  spd: 95, dmg: 8,  rng: 52,  wind: 0.45, cd: 1.3, kb: 170, ranged: false, armor: false, gold: 6 },
  brute:   { t: 1, hp: 150, spd: 60, dmg: 17, rng: 66,  wind: 0.8,  cd: 2.1, kb: 340, ranged: false, armor: true,  gold: 16 },
  thrower: { t: 2, hp: 45,  spd: 85, dmg: 10, rng: 300, wind: 0.6,  cd: 2.4, kb: 130, ranged: true,  armor: false, gold: 9 },
};

// Тайминги действий (должны совпадать с ACT в public/game.js)
const ACT = {
  l: { st: "light", lock: 0.26, hitAt: 0.08, cd: 0.30 },
  h: { st: "heavy", lock: 0.50, hitAt: 0.20, cd: 0.65 },
  g: { st: "grab",  lock: 0.40, hitAt: 0.10, cd: 0.80 },
  u: { st: "ult",   lock: 0.60, hitAt: 0.15, cd: 1.00 },
};
const ST = { idle: 0, walk: 1, light: 3, heavy: 4, grab: 5, hurt: 6, down: 7, ult: 8, windup: 9, dead: 10, thrown: 11, rec: 12 };
const FX = { dmg: 1, crit: 2, heal: 3, revive: 4, coin: 5, down: 6, ult: 7, pot: 8, whoosh: 9 };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const r1 = Math.round;
const clean = (s, n) => String(s || "").replace(/[<>&"'\\]/g, "").trim().slice(0, n);
const biomeOf = (stage) => Math.floor((stage - 1) / 3) % 3; // 1-3 город, 4-6 гора, 7-9 болото...

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.w = null;        // состояние мира (в памяти; сохраняется в storage при засыпании)
    this.meta = null;     // { code, stage }
    this.carry = {};      // прогресс игроков, пришедший из предыдущей локации
    this.ptr = 0;         // только у DO этапа 1: на каком этапе сейчас отряд
    this.timer = null;
    this.fast = false;
    this.lastTick = 0;
    this.calmSince = 0;
    this.lastBody = "";
    this.rosterKey = "";
    this.scored = false;
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      const m = await ctx.storage.get(["w", "meta", "carry", "ptr"]);
      this.w = m.get("w") ?? null;
      this.meta = m.get("meta") ?? null;
      this.carry = m.get("carry") ?? {};
      this.ptr = m.get("ptr") ?? 0;
    });
  }

  // ===================== RPC между локациями =====================
  async init({ code, stage, carry }) {
    this.meta = { code, stage };
    this.carry = carry || {};
    this.w = this.makeWorld(stage);
    this.lastBody = "";
    await this.ctx.storage.put({ meta: this.meta, carry: this.carry, w: this.w });
    await this.ctx.storage.setAlarm(Date.now() + CLEANUP_AFTER_MS);
    return true;
  }
  async setPointer(stage) {
    this.ptr = stage;
    await this.ctx.storage.put("ptr", stage);
    return true;
  }

  // ===================== WebSocket =====================
  async fetch(req) {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
    const url = new URL(req.url);
    const code = (url.searchParams.get("room") || "").toUpperCase();
    const stage = Math.max(1, parseInt(url.searchParams.get("stage"), 10) || 1);
    const pid = clean(url.searchParams.get("pid"), 24) || crypto.randomUUID().slice(0, 12);
    const name = clean(url.searchParams.get("name"), 12) || "Герой";
    const cls = CLASSES[url.searchParams.get("cls")] ? url.searchParams.get("cls") : "warrior";

    if (!this.meta) {
      this.meta = { code, stage };
      await this.ctx.storage.put("meta", this.meta);
    }
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid });

    // Отряд уже ушёл дальше — отправляем опоздавшего на текущий этап
    if (this.meta.stage === 1 && this.ptr > 1) {
      server.send(JSON.stringify({ t: "go", st: this.ptr }));
      server.close(4000, "moved");
      return new Response(null, { status: 101, webSocket: client });
    }

    if (!this.w) this.w = this.makeWorld(this.meta.stage);

    // Тот же игрок переподключился — старый сокет закрываем
    for (const s of this.ctx.getWebSockets()) {
      if (s !== server && s.deserializeAttachment()?.pid === pid) {
        try { s.close(4001, "replaced"); } catch {}
      }
    }
    const online = Object.values(this.w.players).filter((p) => !p.off && p.pid !== pid).length;
    if (online >= MAX_PLAYERS) {
      server.send('{"t":"full"}');
      server.close(4002, "full");
      return new Response(null, { status: 101, webSocket: client });
    }

    let p = this.w.players[pid];
    if (!p) { p = this.newPlayer(pid, name, cls); this.w.players[pid] = p; }
    else { p.off = false; p.name = name; }

    server.send(JSON.stringify({ t: "w", id: p.id, stage: this.w.stage, biome: this.w.biome, W, D: DEPTH, hz: TICK_FAST }));
    this.rosterKey = "";
    this.lastBody = "";
    this.sendRoster();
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
    if (msg[0] === "m") p.m = (parseInt(msg.slice(1), 10) || 0) & 15;            // маска движения
    else if (msg[0] === "a") { const k = msg[1]; if (k && "jlhgueq".includes(k) && p.q.length < 3) p.q.push(k); }
    else return;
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
      if (p) { p.off = true; p.m = 0; p.q = []; }
    }
    this.sendRoster();
    if (!this.anyOnline()) {
      if (!this.scored) { this.scored = true; this.saveScore(); }
      this.sleep();
      this.ctx.storage.setAlarm(Date.now() + CLEANUP_AFTER_MS);
    }
  }

  async alarm() {
    if (this.ctx.getWebSockets().some((s) => s.readyState === 1)) return;
    this.stopLoop();
    this.w = null;
    await this.ctx.storage.delete(["w", "carry"]); // meta и ptr оставляем — прогресс отряда
  }

  // ===================== Плавающий игровой цикл =====================
  kick() {
    const now = Date.now();
    this.calmSince = now;
    if (!this.w) return;
    if (this.timer) {
      if (this.fast) return;
      clearTimeout(this.timer); // были в спокойном режиме — реагируем сразу
      this.timer = null;
    } else {
      this.lastTick = now;      // цикл спал — не накапливаем огромный dt
    }
    this.fast = true;
    this.timer = setTimeout(() => this.tick(), 0);
  }

  tick() {
    this.timer = null;
    if (!this.w) return;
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
    } catch (err) {
      console.error("tick error", err?.stack || err);
    }
    if (!this.w) return;
    if (!this.anyOnline()) return this.sleep();
    const calm = now - this.calmSince;
    if (calm > SLEEP_AFTER_MS) return this.sleep();
    this.fast = calm < CALM_AFTER_MS;
    this.timer = setTimeout(() => this.tick(), 1000 / (this.fast ? TICK_FAST : TICK_CALM));
  }

  stopLoop() { if (this.timer) { clearTimeout(this.timer); this.timer = null; } this.fast = false; }

  sleep() {
    this.stopLoop();
    if (this.w) { this.w.fx = []; this.ctx.storage.put("w", this.w); } // переживёт гибернацию
  }

  anyOnline() { return !!this.w && Object.values(this.w.players).some((p) => !p.off); }

  isActive() {
    const w = this.w;
    for (const p of Object.values(w.players)) {
      if (p.off) continue;
      if ((p.m & 15) || p.act || p.z > 0 || p.q.length || p.st === "hurt" || p.st === "down") return true;
    }
    for (const e of w.enemies) if (e.aggro || e.st !== "idle") return true;
    if (w.bolts.length || w.fx.length) return true;
    for (const l of w.loot) if (l.z > 0 || l.vz > 0) return true;
    return false;
  }

  // ===================== Мир =====================
  makeWorld(stage) {
    const w = { stage, biome: biomeOf(stage), nextId: 100, pidSeq: 1, players: {}, enemies: [], bolts: [], loot: [], clr: false, trans: false, fx: [] };
    this.spawnEnemies(w);
    return w;
  }

  spawnEnemies(w) {
    w.enemies = []; w.bolts = []; w.loot = []; w.clr = false;
    const s = w.stage;
    let list;
    if (s === 1) list = ["grunt", "thrower", "grunt"]; // прототип: 3 врага
    else {
      list = [];
      const n = Math.min(3 + s, 10);
      for (let i = 0; i < n; i++) {
        const r = Math.random();
        list.push(r < 0.15 + 0.03 * s ? "brute" : r < 0.6 ? "grunt" : "thrower");
      }
    }
    const scale = 1 + 0.12 * (s - 1);
    list.forEach((k, i) => {
      const hp = Math.round(ENEMIES[k].hp * scale);
      w.enemies.push({
        id: w.nextId++, k, x: 760 + i * (1050 / list.length) + rnd(-40, 40), y: rnd(15, DEPTH - 15), z: 0,
        vx: 0, vz: 0, f: -1, hp, mhp: hp, st: "idle", stT: 0, cd: rnd(0.5, 1.5), tgt: null, think: 0, aggro: false, by: null, hits: [],
      });
    });
  }

  newPlayer(pid, name, cls) {
    const w = this.w, C = CLASSES[cls];
    const n = Object.keys(w.players).length;
    const p = {
      id: w.pidSeq++, pid, name, cls, x: 70 + n * 30, y: 30 + n * 25, z: 0, vx: 0, vz: 0, f: 1,
      hp: C.hp, mhp: C.hp, st: "idle", stT: 0, act: null, cd: 0, ult: 0, gold: 0, pots: 1,
      combo: 0, comboT: 0, downT: 0, inv: 0, m: 0, q: [], off: false,
    };
    const c = this.carry[pid];
    if (c) {
      p.hp = clamp(c.hp, 1, p.mhp); p.gold = c.gold | 0; p.pots = c.pots | 0; p.ult = c.ult | 0;
      delete this.carry[pid];
      this.ctx.storage.put("carry", this.carry);
    }
    return p;
  }

  step(dt) {
    const w = this.w;
    const on = Object.values(w.players).filter((p) => !p.off);
    this.alive = on.filter((p) => p.st !== "down");
    for (const p of on) this.updPlayer(p, dt);
    this.alive = on.filter((p) => p.st !== "down");
    w.enemies = w.enemies.filter((e) => this.updEnemy(e, dt));
    this.separate(dt);
    w.bolts = w.bolts.filter((b) => this.updBolt(b, dt));
    this.updLoot(dt);

    // Спасение: союзник коснулся упавшего
    for (const d of on) {
      if (d.st !== "down") continue;
      for (const a of on) {
        if (a.st !== "down" && Math.abs(a.x - d.x) < 42 && Math.abs(a.y - d.y) < 30) { this.revive(d, 0.35); break; }
      }
    }
    if (on.length && on.every((p) => p.st === "down")) return this.wipe();

    if (!w.clr && w.enemies.every((e) => e.st === "dead")) w.clr = true;
    if (w.clr && !w.trans) {
      const alive = on.filter((p) => p.st !== "down");
      if (alive.length && alive.every((p) => p.x > W - EXIT_ZONE)) this.transition();
    }
  }

  // ---------- Игроки ----------
  updPlayer(p, dt) {
    const C = CLASSES[p.cls];
    if (p.st === "down") { p.downT -= dt; if (p.downT <= 0) this.respawn(p); return; }
    p.cd = Math.max(0, p.cd - dt);
    p.inv = Math.max(0, p.inv - dt);
    if (p.comboT > 0) { p.comboT -= dt; if (p.comboT <= 0) p.combo = 0; }
    if (p.z > 0 || p.vz > 0) { p.vz -= GRAV * dt; p.z += p.vz * dt; if (p.z <= 0) { p.z = 0; p.vz = 0; } }

    if (p.st === "hurt") {
      p.x += p.vx * dt; p.vx *= Math.pow(0.03, dt); p.stT -= dt;
      if (p.stT <= 0) p.st = "idle";
      return this.bound(p);
    }
    if (p.act) {
      const a = p.act, A = ACT[a.k];
      a.t += dt;
      if (!a.hit && a.t >= A.hitAt) { a.hit = true; this.resolve(p, a.k); }
      if (a.t < A.lock) { p.st = A.st; return this.bound(p); }
      p.act = null; p.st = "idle";
    }
    while (p.q.length) {
      const r = this.doAction(p, p.q[0]);
      if (r === "wait") { if (p.cd > 0.25) p.q.shift(); break; }
      p.q.shift();
      if (r) break;
    }
    if (p.act) { p.st = ACT[p.act.k].st; return; }

    const dx = (p.m & 2 ? 1 : 0) - (p.m & 1 ? 1 : 0);
    const dy = (p.m & 8 ? 1 : 0) - (p.m & 4 ? 1 : 0);
    p.x += dx * C.spd * dt;
    p.y += dy * C.spd * 0.65 * dt;
    if (dx) p.f = dx;
    p.st = dx || dy ? "walk" : "idle";
    this.bound(p);
  }

  doAction(p, k) {
    if (k === "j") { if (p.z === 0) p.vz = 430; return false; }
    if (k === "e") {
      if (p.pots > 0 && p.hp < p.mhp) { p.pots--; this.heal(p, 45, FX.pot); }
      return false;
    }
    if (k === "q") { this.tossPotion(p); return false; }
    const A = ACT[k];
    if (!A) return false;
    if (k === "u" && p.ult < 100) return false;
    if (p.cd > 0) return "wait";
    if (k === "u") { p.ult = 0; this.fx(FX.ult, p.x, p.y, 60, CLS_IDX[p.cls]); }
    p.act = { k, t: 0, hit: false };
    p.cd = A.cd;
    p.st = A.st;
    return true;
  }

  resolve(p, k) {
    const C = CLASSES[p.cls];
    if (k === "l") {
      if (p.cls === "mage") this.bolt(p, 0, C.light, 560, 0.8);
      else this.melee(p, p.cls === "rogue" ? 56 : 60, C.light, 90, 0);
    } else if (k === "h") {
      if (p.cls === "mage") this.bolt(p, 1, C.heavy, 400, 1.1);
      else {
        this.melee(p, 72, C.heavy, 330, p.cls === "warrior" ? 260 : 120);
        if (p.cls === "healer") this.healArea(p, 130, 16);
      }
    } else if (k === "g") this.grab(p);
    else if (k === "u") this.ult(p);
  }

  melee(p, rng, dmg, kb, launch) {
    let n = 0;
    for (const e of this.w.enemies) {
      if (e.st === "dead" || e.st === "thrown") continue;
      const dx = (e.x - p.x) * p.f;
      if (dx > -12 && dx < rng && Math.abs(e.y - p.y) < 24 && Math.abs(e.z - p.z) < 60) {
        this.hitEnemy(e, dmg, p, p.f * kb, launch); n++;
      }
    }
    if (!n) this.fx(FX.whoosh, p.x + p.f * 40, p.y, p.z + 40, 0);
    return n;
  }

  grab(p) {
    let best = null, bd = 1e9;
    for (const e of this.w.enemies) {
      if (e.st === "dead" || e.st === "thrown" || e.z > 30) continue;
      const dx = (e.x - p.x) * p.f;
      if (dx > -5 && dx < 52 && Math.abs(e.y - p.y) < 22 && dx < bd) { best = e; bd = dx; }
    }
    if (!best) return this.fx(FX.whoosh, p.x + p.f * 30, p.y, 40, 0);
    if (best.k === "brute" && best.hp > best.mhp * 0.5) return this.hitEnemy(best, 10, p, p.f * 60, 0); // слишком тяжёлый
    this.hitEnemy(best, 16, p, 0, 0);
    if (best.st === "dead") return;
    Object.assign(best, { st: "thrown", vx: p.f * 460, vz: 320, f: -p.f, by: p.pid, hits: [] });
  }

  ult(p) {
    const es = this.w.enemies.filter((e) => e.st !== "dead");
    if (p.cls === "warrior") {
      for (const e of es) if (Math.abs(e.x - p.x) < 180 && Math.abs(e.y - p.y) < 60) this.hitEnemy(e, 40, p, Math.sign(e.x - p.x || p.f) * 320, 360, true);
    } else if (p.cls === "mage") {
      for (const e of es) { const dx = (e.x - p.x) * p.f; if (dx > -60 && dx < 560) this.hitEnemy(e, 34, p, p.f * 200, 250, true); }
    } else if (p.cls === "rogue") {
      const x1 = clamp(p.x + p.f * 300, 15, W - 15), lo = Math.min(p.x, x1) - 20, hi = Math.max(p.x, x1) + 20;
      for (const e of es) if (e.x > lo && e.x < hi && Math.abs(e.y - p.y) < 34) this.hitEnemy(e, 46, p, p.f * 150, 200, true);
      p.x = x1; p.inv = 0.6;
    } else if (p.cls === "healer") {
      for (const q of Object.values(this.w.players)) {
        if (q.off) continue;
        if (q.st === "down") this.revive(q, 0.5); else this.heal(q, 60, FX.heal);
      }
      for (const e of es) if (Math.abs(e.x - p.x) < 150 && Math.abs(e.y - p.y) < 50) this.hitEnemy(e, 20, p, Math.sign(e.x - p.x || 1) * 200, 0, true);
    }
  }

  bolt(p, kind, dmg, spd, life) {
    this.w.bolts.push({ id: this.w.nextId++, kind, x: p.x + p.f * 24, y: p.y, z: p.z + 40, vx: p.f * spd, vy: 0, dmg, life, own: "p", by: p.pid, hit: [] });
  }

  hitEnemy(e, dmg, p, kbx, launch, noBonus) {
    const T = ENEMIES[e.k];
    let d = dmg, crit = false;
    if (p) {
      if (!noBonus && p.cls === "rogue" && e.f === p.f) { d *= 2; crit = true; } // бэкстаб: враг смотрит от нас
      d *= 1 + Math.min(p.combo, 10) * 0.05;                                   // бонус комбо до +50%
      p.combo++; p.comboT = 1.5;
      if (!noBonus) p.ult = Math.min(100, p.ult + 5);
    }
    d = Math.round(d);
    e.hp -= d;
    e.aggro = true;
    this.fx(crit ? FX.crit : FX.dmg, e.x, e.y, e.z + 50, d);
    if (e.hp <= 0) {
      e.hp = 0; e.st = "dead"; e.stT = 1.2; e.vx = kbx * 1.2; e.vz = Math.max(e.vz, 220);
      return this.dropLoot(e);
    }
    if (e.st === "thrown") return;
    const heavy = Math.abs(kbx) > 200 || launch > 0;
    if (T.armor && !heavy) { e.vx += kbx * 0.15; return; } // громила не сбивается лёгкими ударами
    e.st = "hurt"; e.stT = heavy ? 0.5 : 0.28; e.vx = kbx;
    if (launch) e.vz = launch;
  }

  hurtPlayer(p, dmg, kbx) {
    if (p.inv > 0 || p.st === "down" || p.off) return;
    const d = Math.round(dmg * CLASSES[p.cls].armor * (1 + 0.1 * (this.w.stage - 1)));
    p.hp -= d;
    p.combo = 0;
    p.ult = Math.min(100, p.ult + 3);
    this.fx(FX.dmg, p.x, p.y, p.z + 55, d);
    if (p.hp <= 0) {
      Object.assign(p, { hp: 0, st: "down", downT: DOWN_TIME, act: null, q: [], vx: 0, z: 0, vz: 0 });
      return this.fx(FX.down, p.x, p.y, 40, 0);
    }
    p.act = null; p.st = "hurt"; p.stT = 0.3; p.vx = kbx; p.inv = 0.45;
    if (Math.abs(kbx) > 250) p.vz = 200;
  }

  heal(q, amt, kind) {
    if (q.st === "down") return;
    const h = Math.min(amt, q.mhp - q.hp);
    if (h > 0) { q.hp += h; this.fx(kind, q.x, q.y, 60, h); }
  }
  healArea(p, r, amt) {
    for (const q of this.alive) if (Math.abs(q.x - p.x) < r && Math.abs(q.y - p.y) < 50) this.heal(q, q === p ? amt >> 1 : amt, FX.heal);
  }
  revive(d, frac) {
    Object.assign(d, { st: "idle", hp: Math.ceil(d.mhp * frac), inv: 1.5, downT: 0 });
    this.fx(FX.revive, d.x, d.y, 50, 0);
  }
  respawn(p) {
    const lost = Math.floor(p.gold * 0.3);
    Object.assign(p, { st: "idle", hp: Math.ceil(p.mhp * 0.6), gold: p.gold - lost, x: 60, y: DEPTH / 2, z: 0, vz: 0, inv: 2, downT: 0 });
    this.fx(FX.coin, p.x, p.y, 60, -lost);
  }

  tossPotion(p) {
    if (p.pots <= 0) return;
    let t = null, bd = 1e9;
    for (const q of Object.values(this.w.players)) {
      if (q === p || q.off || q.st === "down") continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; t = q; }
    }
    p.pots--;
    const T = 0.55, z0 = 40;
    const tx = t ? t.x : clamp(p.x + p.f * 120, 15, W - 15), ty = t ? t.y : p.y;
    this.w.loot.push({ id: this.w.nextId++, k: 1, x: p.x, y: p.y, z: z0, vx: (tx - p.x) / T, vy: (ty - p.y) / T, vz: (GRAV * T * T / 2 - z0) / T, v: 0, np: p.pid, nT: 0.5 });
  }

  // ---------- Враги ----------
  updEnemy(e, dt) {
    const T = ENEMIES[e.k];
    if (e.z > 0 || e.vz > 0) { e.vz -= GRAV * dt; e.z += e.vz * dt; if (e.z <= 0) { e.z = 0; e.vz = 0; } }
    if (e.st === "dead") { e.x += e.vx * dt; e.vx *= Math.pow(0.05, dt); e.stT -= dt; this.bound(e); return e.stT > 0; }
    if (e.st === "thrown") {
      e.x += e.vx * dt; this.bound(e);
      const p = this.w.players[e.by];
      for (const o of this.w.enemies) {
        if (o === e || o.st === "dead" || o.st === "thrown" || e.hits.includes(o.id)) continue;
        if (Math.abs(o.x - e.x) < 40 && Math.abs(o.y - e.y) < 26) { e.hits.push(o.id); this.hitEnemy(o, 14, p, Math.sign(e.vx) * 260, 180); }
      }
      if (e.z <= 0 && e.vz <= 0) { e.st = "hurt"; e.stT = 0.55; e.vx = 0; }
      return true;
    }
    if (e.st === "hurt") {
      e.x += e.vx * dt; e.vx *= Math.pow(0.02, dt); e.stT -= dt;
      if (e.stT <= 0 && e.z === 0) e.st = "idle";
      this.bound(e); return true;
    }
    e.cd -= dt;
    const alive = this.alive;
    if (!e.aggro) {
      if (alive.some((p) => Math.abs(p.x - e.x) < 520)) e.aggro = true;
      else return true; // спящий враг почти ничего не стоит
    }
    e.think -= dt;
    let t = e.tgt ? this.w.players[e.tgt] : null;
    if (!t || t.off || t.st === "down" || e.think <= 0) {
      t = null; let bd = 1e9;
      for (const p of alive) { const d = Math.abs(p.x - e.x) + Math.abs(p.y - e.y) * 2; if (d < bd) { bd = d; t = p; } }
      e.tgt = t ? t.pid : null; e.think = rnd(0.8, 1.4);
    }
    if (!t) { e.st = "idle"; return true; }
    if (e.st === "windup") { e.stT -= dt; if (e.stT <= 0) this.enemyAttack(e, T, t); return true; }
    if (e.st === "rec") { e.stT -= dt; if (e.stT <= 0) e.st = "idle"; return true; }

    e.f = t.x >= e.x ? 1 : -1;
    const adx = Math.abs(t.x - e.x), ady = t.y - e.y;
    let mx = 0, my = 0;
    if (T.ranged) {
      if (e.cd <= 0 && adx < T.rng + 40 && adx > 80) { e.st = "windup"; e.stT = T.wind; return true; }
      if (adx < 160) mx = -e.f; else if (adx > 300) mx = e.f;
      if (Math.abs(ady) > 12) my = Math.sign(ady);
    } else {
      const dx = t.x - e.f * T.rng * 0.7 - e.x;
      if (Math.abs(dx) < 12 && Math.abs(ady) < 10) {
        if (e.cd <= 0) { e.st = "windup"; e.stT = T.wind; } else e.st = "idle";
        return true;
      }
      const len = Math.hypot(dx, ady) || 1;
      mx = dx / len; my = ady / len;
    }
    e.x += mx * T.spd * dt;
    e.y += my * T.spd * 0.7 * dt;
    e.st = mx || my ? "walk" : "idle";
    this.bound(e);
    return true;
  }

  enemyAttack(e, T, t) {
    e.st = "rec"; e.stT = 0.35; e.cd = T.cd * rnd(0.8, 1.25);
    if (T.ranged) {
      const spd = 380, time = Math.max(0.2, Math.abs(t.x - e.x) / spd);
      this.w.bolts.push({ id: this.w.nextId++, kind: 2, x: e.x + e.f * 20, y: e.y, z: 45, vx: e.f * spd, vy: clamp((t.y - e.y) / time, -120, 120), dmg: T.dmg, life: 1.4, own: "e", hit: [] });
      return;
    }
    for (const p of this.alive) {
      const dx = (p.x - e.x) * e.f;
      if (dx > -8 && dx < T.rng + 10 && Math.abs(p.y - e.y) < 24 && p.z < 50) this.hurtPlayer(p, T.dmg, e.f * T.kb);
    }
  }

  separate(dt) {
    const es = this.w.enemies, k = 70 * dt;
    for (let i = 0; i < es.length; i++) {
      const a = es[i]; if (a.st === "dead" || a.st === "thrown") continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j]; if (b.st === "dead" || b.st === "thrown") continue;
        if (Math.abs(b.x - a.x) < 34 && Math.abs(b.y - a.y) < 16) {
          const s = b.y >= a.y ? 1 : -1;
          a.y -= s * k; b.y += s * k; this.bound(a); this.bound(b);
        }
      }
    }
  }

  // ---------- Снаряды и лут ----------
  updBolt(b, dt) {
    b.life -= dt; b.x += b.vx * dt; b.y = clamp(b.y + b.vy * dt, 0, DEPTH);
    if (b.life <= 0 || b.x < 0 || b.x > W) return false;
    if (b.own === "p") {
      const p = this.w.players[b.by];
      for (const e of this.w.enemies) {
        if (e.st === "dead" || b.hit.includes(e.id)) continue;
        if (Math.abs(e.x - b.x) < 24 && Math.abs(e.y - b.y) < 22 && Math.abs(e.z + 40 - b.z) < 50) {
          this.hitEnemy(e, b.dmg, p, Math.sign(b.vx) * (b.kind === 1 ? 280 : 120), b.kind === 1 ? 150 : 0);
          if (b.kind !== 1) return false; // большой шар пробивает насквозь
          b.hit.push(e.id);
        }
      }
    } else {
      for (const p of this.alive) {
        if (Math.abs(p.x - b.x) < 22 && Math.abs(p.y - b.y) < 22 && Math.abs(p.z + 40 - b.z) < 45) {
          this.hurtPlayer(p, b.dmg, Math.sign(b.vx) * 140); return false;
        }
      }
    }
    return true;
  }

  dropLoot(e) {
    const total = Math.round(ENEMIES[e.k].gold * (1 + 0.15 * (this.w.stage - 1)) * rnd(0.8, 1.2));
    const n = total > 10 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      this.w.loot.push({ id: this.w.nextId++, k: 0, x: e.x, y: e.y, z: 20, vx: rnd(-90, 90), vy: rnd(-40, 40), vz: rnd(200, 300), v: Math.max(1, Math.round(total / n)), np: null, nT: 0 });
    }
    if (Math.random() < 0.25) this.w.loot.push({ id: this.w.nextId++, k: 1, x: e.x, y: e.y, z: 20, vx: rnd(-60, 60), vy: 0, vz: 260, v: 0, np: null, nT: 0 });
  }

  updLoot(dt) {
    const alive = this.alive;
    this.w.loot = this.w.loot.filter((it) => {
      if (it.z > 0 || it.vz > 0) {
        it.vz -= GRAV * dt; it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
        if (it.z <= 0) { it.z = 0; it.vz = 0; it.vx = 0; it.vy = 0; }
        it.x = clamp(it.x, 15, W - 15); it.y = clamp(it.y, 0, DEPTH);
      }
      if (it.nT > 0) it.nT -= dt;
      if (it.z > 25) return true;
      for (const p of alive) {
        if (it.nT > 0 && p.pid === it.np) continue;
        if (Math.abs(p.x - it.x) < 30 && Math.abs(p.y - it.y) < 24) {
          if (it.k === 0) { p.gold += it.v; this.fx(FX.coin, it.x, it.y, 30, it.v); return false; }
          if (p.pots < 3) { p.pots++; this.fx(FX.pot, it.x, it.y, 30, 0); return false; }
        }
      }
      return true;
    });
  }

  bound(o) { o.x = clamp(o.x, 15, W - 15); o.y = clamp(o.y, 0, DEPTH); }
  fx(k, x, y, z, v) { if (this.w.fx.length < 40) this.w.fx.push([k, r1(x), r1(y), r1(z), r1(v)]); }

  // ---------- Вайп, переход, рекорды ----------
  wipe() {
    this.saveScore();
    const w = this.w;
    let i = 0;
    for (const p of Object.values(w.players)) {
      Object.assign(p, { hp: p.mhp, st: "idle", downT: 0, act: null, q: [], gold: Math.floor(p.gold * 0.75), x: 70 + i * 30, y: 30 + i * 25, z: 0, vz: 0, inv: 2, combo: 0 });
      i++;
    }
    this.spawnEnemies(w);
    this.broadcast('{"t":"wipe"}');
  }

  async transition() {
    const w = this.w;
    w.trans = true;
    const { code, stage } = this.meta;
    const next = stage + 1;
    const carry = {};
    for (const p of Object.values(w.players)) {
      carry[p.pid] = { hp: p.st === "down" ? Math.ceil(p.mhp * 0.3) : p.hp, gold: p.gold, pots: p.pots, ult: Math.floor(p.ult) };
    }
    try {
      await this.env.ROOM.get(this.env.ROOM.idFromName(`${code}:${next}`)).init({ code, stage: next, carry });
      if (stage === 1) await this.setPointer(next);
      else await this.env.ROOM.get(this.env.ROOM.idFromName(`${code}:1`)).setPointer(next);
    } catch (err) {
      console.error("transition failed", err);
      if (this.w) this.w.trans = false;
      return;
    }
    this.broadcast(JSON.stringify({ t: "go", st: next }));
    this.stopLoop();
    this.w = null;
    this.lastBody = "";
    await this.ctx.storage.delete(["w", "carry"]);
  }

  saveScore() {
    const kv = this.env.LEADERBOARD;
    if (!kv || !this.w) return;
    const ps = Object.values(this.w.players);
    if (!ps.length) return;
    const entry = { team: ps.map((p) => p.name).join(", ").slice(0, 60), stage: this.w.stage, gold: ps.reduce((s, p) => s + p.gold, 0), ts: Date.now() };
    (async () => {
      try {
        const top = (await kv.get("top", "json")) || [];
        top.push(entry);
        top.sort((a, b) => b.stage - a.stage || b.gold - a.gold);
        await kv.put("top", JSON.stringify(top.slice(0, 20)));
      } catch (err) { console.error("score", err); }
    })();
  }

  // ---------- Рассылка ----------
  snapshot(now) {
    const w = this.w, p = [], e = [], b = [], l = [];
    for (const q of Object.values(w.players)) {
      if (q.off) continue;
      p.push([q.id, r1(q.x), r1(q.y), r1(q.z), q.f, ST[q.st], Math.ceil(q.hp), q.mhp, Math.floor(q.ult), q.gold, q.pots, q.combo, Math.ceil(q.downT)]);
    }
    for (const o of w.enemies) e.push([o.id, ENEMIES[o.k].t, r1(o.x), r1(o.y), r1(o.z), o.f, ST[o.st], Math.max(0, Math.ceil(o.hp)), o.mhp]);
    for (const o of w.bolts) b.push([o.id, o.kind, r1(o.x), r1(o.y), r1(o.z)]);
    for (const o of w.loot) l.push([o.id, o.k, r1(o.x), r1(o.y), r1(o.z)]);
    const body = JSON.stringify([p, e, b, l, w.clr ? 1 : 0]);
    const fx = w.fx;
    w.fx = [];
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

  broadcast(msg) {
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch {} }
  }
}
