// Боссы: Голем-Строитель, Грифон-Громовик, Королева Пиявок. Методы подмешиваются в Room.
import { BOSS, ENEMY, FX, DEPTH, rollItem } from "./data.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const sgn = (v) => (v < 0 ? -1 : 1);
// Эллипс на земле (глубина арены всего 140, поэтому по y он сплюснут)
const ell = (p, cx, cy, r) => { const dx = (p.x - cx) / r, dy = (p.y - cy) / (r * 0.42); return dx * dx + dy * dy < 1; };
const isl = (p, i) => { const dx = (p.x - i.x) / i.r, dy = (p.y - i.y) / (i.r * 0.6); return dx * dx + dy * dy < 1; };

export const bosses = {
  mkBoss(w, kind) {
    const T = BOSS[kind];
    return {
      id: w.nextId++, k: kind, boss: true, x: w.W - (kind === "leech" ? 190 : 260), y: 70, z: 0, vx: 0, vz: 0, f: -1,
      hp: T.hp, mhp: T.hp, st: "idle", stT: 0, ph: 1, atk: null, cd: 2, intro: 3.2, invT: 0, stun: 0, aggro: true,
      hits: [], tgt: null, think: 0, sumCd: 4, fly: 0, rest: 0, alt: 0, splitT: 7, mergeT: 0, split: false, show: 0,
    };
  },
  nearest(e, list) {
    let t = null, bd = 1e9;
    for (const p of list) { const d = Math.abs(p.x - e.x) + Math.abs(p.y - e.y) * 2; if (d < bd) { bd = d; t = p; } }
    return t;
  },

  updBoss(e, dt) {
    const w = this.w;
    if (e.st === "dead") { e.stT -= dt; if (e.z > 0) e.z = Math.max(0, e.z - 300 * dt); return e.stT > 0; }
    const al = this.alive;
    if (!al.length) return true;
    if (e.clone) return this.leechclone(e, dt, al);
    if (e.intro > 0) {
      e.intro -= dt;
      if (e.intro <= 0) { // HP зависит от числа игроков в момент начала боя
        const fr = e.hp / e.mhp, k = 0.65 + 0.35 * Math.max(1, this.onlineCount());
        e.mhp = Math.round(e.mhp * k * w.bsc); e.hp = Math.round(e.mhp * fr);
        this.broadcast(JSON.stringify({ t: "boss", k: e.k, go: 1 }));
      }
      return true;
    }
    e.invT = Math.max(0, e.invT - dt);
    if (e.show > 0) e.show -= dt;
    const th = BOSS[e.k].th, fr = e.hp / e.mhp, ph = fr <= th[1] ? 3 : fr <= th[0] ? 2 : 1;
    if (ph > e.ph) this.phaseUp(e, ph);
    if (e.stun > 0) { e.stun -= dt; return true; }
    return this[e.k](e, dt, al);
  },

  phaseUp(e, ph) {
    const w = this.w;
    e.ph = ph; e.atk = null; e.st = "idle"; e.stun = 1.3; e.invT = 1.3; e.cd = 1.2;
    this.fx(FX.slam, e.x, e.y, 0, 0);
    this.broadcast(JSON.stringify({ t: "boss", k: e.k, ph }));
    if (e.k === "golem" && ph === 2) e.sumCd = 0;
    if (e.k === "griffin") { if (ph === 2) { e.fly = 14; e.alt = 0; } e.rest = 0; }
    if (e.k === "leech") {
      if (ph === 2) e.splitT = 1.5;
      if (ph === 3) { this.mergeClones(); e.split = false; w.pz = { isl: this.pickIslands(), next: null, rt: 9, tk: 0.5 }; }
    }
  },

  startAtk(e, name, d, data) { e.atk = { n: name, t: 0, d, ...data }; e.st = "windup"; },
  recov(e) { return e.ph === 3 ? 0.35 : e.ph === 2 ? 1.5 : 2.0; },

  runAtk(e, dt) {
    const a = e.atk;
    a.t += dt;
    this.atkTick(e, a);
    if (a.t >= a.d) {
      this.atkDone(e, a);
      if (e.atk === a) e.atk = null;
      if (e.st === "windup") e.st = "idle";
      e.cd = a.cd !== undefined ? a.cd : this.recov(e);
    }
    return true;
  },

  hitZone(cx, cy, r, dmg, kb) {
    for (const p of this.alive) if (p.z < 35 && ell(p, cx, cy, r)) this.hurtPlayer(p, dmg, sgn(p.x - cx) * kb);
  },

  // ---------- покадровая логика атак (наведение, подъём) ----------
  atkTick(e, a) {
    if (a.n === "dive") {
      const f = a.t / a.d;
      if (f < 0.45) { const t = this.nearest(e, this.alive); if (t) { a.tx = t.x; a.ty = t.y; } e.z = 190 * (f / 0.45); }
      else if (f < 0.7) e.z = 190;
      else {
        if (a.sx === undefined) { a.sx = e.x; a.sy = e.y; }
        const k = (f - 0.7) / 0.3;
        e.z = 190 * (1 - k); e.x = a.sx + (a.tx - a.sx) * k; e.y = a.sy + (a.ty - a.sy) * k;
      }
    } else if (a.n === "tongue" && a.t < a.d * 0.6) {
      const t = this.nearest(e, this.alive);
      if (t) { a.ty = t.y; a.f = t.x >= e.x ? 1 : -1; e.f = a.f; }
    }
  },

  // ---------- результат атак ----------
  atkDone(e, a) {
    const w = this.w, al = this.alive;
    switch (a.n) {
      case "slam": this.hitZone(a.cx, a.cy, 125, 28, 420); this.fx(FX.slam, a.cx, a.cy, 0, 0); break;
      case "rock": {
        const t = this.nearest(e, al); if (!t) break;
        const n = e.ph === 3 ? 2 : 1, time = Math.max(0.3, Math.abs(t.x - e.x) / 320);
        for (let i = 0; i < n; i++) {
          w.bolts.push({ id: w.nextId++, kind: 6, x: e.x + e.f * 70, y: e.y, z: 120, vx: e.f * 320, vy: clamp((t.y - e.y) / time + (i ? 70 : 0), -150, 150), dmg: 20, life: 3, own: "e", hit: [] });
        }
        break;
      }
      case "summon": {
        const alive = w.enemies.filter((o) => o.k === "servant" && o.st !== "dead").length;
        for (let i = 0; i < 2 && alive + i < 4; i++) {
          const s = this.mkEnemy("servant", clamp(e.x + (i ? 140 : -140), 40, w.W - 40), rnd(20, DEPTH - 20), true);
          w.enemies.push(s); this.fx(FX.pop, s.x, s.y, 40, 0);
        }
        break;
      }
      case "dive":
        e.z = 0; e.x = clamp(a.tx, 80, w.W - 80); e.y = a.ty;
        this.hitZone(e.x, e.y, 75, 26, 360); this.fx(FX.slam, e.x, e.y, 0, 0);
        e.stun = 0.6; // после пикирования грифон уязвим
        break;
      case "claw":
        for (const p of al) {
          const dx = (p.x - e.x) * a.f;
          if (dx > -30 && dx < 140 + 30 && Math.abs(p.y - e.y) < 45 && p.z < 60) this.hurtPlayer(p, 20, a.f * 300);
        }
        this.fx(FX.whoosh, e.x + a.f * 80, e.y, 60, 0);
        break;
      case "storm": {
        for (const p of al) {
          if (this.covered(p)) continue;
          this.hurtPlayer(p, 30, 0, { raw: true }); this.fx(FX.zap, p.x, p.y, 0, 0);
        }
        break;
      }
      case "bolts":
        for (const q of a.pts) {
          this.fx(FX.zap, q.x, q.y, 0, 0);
          for (const p of al) if (p.z < 40 && ell(p, q.x, q.y, 55)) this.hurtPlayer(p, 22, sgn(p.x - q.x) * 250);
        }
        break;
      case "stomp":
        for (const d of [-1, 1]) w.bolts.push({ id: w.nextId++, kind: 8, x: e.x + d * 40, y: e.y, z: 5, vx: d * 330, vy: 0, dmg: 24, life: 3.6, own: "e", hit: [] });
        this.fx(FX.slam, e.x, e.y, 0, 0);
        break;
      case "tongue": {
        const f = a.f || e.f; let best = null, bd = 1e9;
        for (const p of al) {
          const dx = (p.x - e.x) * f;
          if (dx > 0 && dx < 580 && Math.abs(p.y - a.ty) < 26 && p.z < 40 && dx < bd) { best = p; bd = dx; }
        }
        e.show = 0.3; e.f = f;
        if (best) { this.hurtPlayer(best, e.clone ? 6 : 12, 0); best.vx = 0; best.pull = { bid: e.id, t: 0 }; }
        break;
      }
      case "chomp": this.hitZone(a.tx, a.ty, 70, 22, 200); this.fx(FX.slam, a.tx, a.ty, 0, 0); break;
      case "spit": this.hitZone(a.tx, a.ty, 80, 20, 220); this.fx(FX.boom, a.tx, a.ty, 10, 0); break;
      case "split": this.doSplit(e); break;
    }
  },

  covered(p) { return (this.w.props || []).some((r) => r[0] === "rock" && Math.abs(p.x - r[1]) < 70 && Math.abs(p.y - r[2]) < 48); },

  // ====================== ГОЛЕМ-СТРОИТЕЛЬ ======================
  golem(e, dt, al) {
    const T = BOSS.golem, rage = e.ph === 3;
    if (e.atk) return this.runAtk(e, dt);
    const t = this.nearest(e, al);
    e.f = t.x >= e.x ? 1 : -1;
    e.cd -= dt; e.sumCd -= dt;
    const adx = Math.abs(t.x - e.x), ady = t.y - e.y, sp = T.spd * (rage ? 1.7 : 1);
    let mv = false;
    if (adx > 140) { e.x += e.f * sp * dt; mv = true; }
    if (Math.abs(ady) > 20) { e.y += Math.sign(ady) * sp * 0.7 * dt; mv = true; }
    e.x = clamp(e.x, 90, this.w.W - 90); e.y = clamp(e.y, 10, DEPTH - 10);
    e.st = mv ? "walk" : "idle";
    if (e.cd > 0) return true;
    const servants = this.w.enemies.filter((o) => o.k === "servant" && o.st !== "dead").length;
    if (e.ph >= 2 && e.sumCd <= 0 && servants < 3) { this.startAtk(e, "summon", 1.3); e.sumCd = 11; return true; }
    if (adx < 230 && Math.abs(ady) < 60) this.startAtk(e, "slam", rage ? 0.55 : 1.0, { cx: e.x + e.f * 120, cy: e.y });
    else this.startAtk(e, "rock", rage ? 0.5 : 0.85);
    return true;
  },

  // ====================== ГРИФОН-ГРОМОВИК ======================
  griffin(e, dt, al) {
    const w = this.w, T = BOSS.griffin;
    if (e.ph === 2) return this.griffinSky(e, dt, al);
    if (e.z > 0 && !e.atk) e.z = Math.max(0, e.z - 500 * dt);
    if (e.atk) return this.runAtk(e, dt);
    const rage = e.ph === 3, t = this.nearest(e, al);
    e.f = t.x >= e.x ? 1 : -1;
    e.cd -= dt;
    const adx = Math.abs(t.x - e.x), ady = t.y - e.y, sp = T.spd * (rage ? 1.5 : 1);
    let mv = false;
    if (adx > 110) { e.x += e.f * sp * dt; mv = true; }
    if (Math.abs(ady) > 20) { e.y += Math.sign(ady) * sp * 0.7 * dt; mv = true; }
    e.x = clamp(e.x, 90, w.W - 90); e.y = clamp(e.y, 10, DEPTH - 10);
    e.st = mv ? "walk" : "idle";
    if (e.cd > 0) return true;
    if (adx < 150 && Math.abs(ady) < 40 && Math.random() < 0.7) this.startAtk(e, "claw", rage ? 0.35 : 0.5, { f: e.f });
    else if (rage && Math.random() < 0.55) this.startAtk(e, "stomp", 0.9);
    else this.startAtk(e, "dive", rage ? 0.95 : 1.3, { tx: t.x, ty: t.y });
    return true;
  },

  griffinSky(e, dt, al) {
    const w = this.w;
    if (e.rest > 0) { // устал и сел — можно бить в ближнем бою
      e.rest -= dt; e.z = Math.max(0, e.z - 320 * dt); e.st = "rec";
      if (e.rest <= 0) { e.fly = 14; e.cd = 1; }
      return true;
    }
    e.z += (210 - e.z) * Math.min(1, dt * 3);
    const t = this.nearest(e, al);
    e.f = t.x >= e.x ? 1 : -1;
    if (!e.atk) {
      e.x += (w.W / 2 + Math.sin(w.t * 0.5) * w.W * 0.3 - e.x) * Math.min(1, dt * 1.5);
      e.y += (60 - e.y) * Math.min(1, dt * 2);
      e.st = "walk";
    }
    e.fly -= dt;
    if (!e.atk && e.fly <= 0) { e.rest = 5; return true; }
    if (e.atk) return this.runAtk(e, dt);
    e.cd -= dt;
    if (e.cd > 0) return true;
    e.alt ^= 1;
    if (e.alt) this.startAtk(e, "storm", 1.6, { cd: 1.4 });
    else {
      const n = Math.min(5, 2 + al.length), pts = [];
      for (let i = 0; i < n; i++) {
        const p = al[i % al.length];
        pts.push({ x: clamp(p.x + rnd(-60, 60), 30, w.W - 30), y: clamp(p.y + rnd(-30, 30), 5, DEPTH - 5) });
      }
      this.startAtk(e, "bolts", 1.1, { pts, cd: 1.4 });
    }
    return true;
  },

  // ====================== КОРОЛЕВА ПИЯВОК ======================
  leech(e, dt, al) {
    const w = this.w;
    e.y = 70 + Math.sin(w.t * 0.6) * 40;
    const t = this.nearest(e, al);
    if (!e.atk) e.f = t.x >= e.x ? 1 : -1;
    if (e.atk) return this.runAtk(e, dt);
    e.st = "idle";
    if (e.ph === 2) {
      if (!e.split) { e.splitT -= dt; if (e.splitT <= 0) { this.startAtk(e, "split", 1.0, { cd: 0.8 }); return true; } }
      else {
        e.mergeT -= dt;
        if (e.mergeT <= 0 || !w.enemies.some((o) => o.clone && o.st !== "dead")) { this.mergeClones(); e.split = false; e.splitT = 12; }
      }
    }
    e.cd -= dt;
    if (e.cd > 0) return true;
    const spitChance = e.ph === 3 ? 0.35 : 0.4;
    if (Math.random() < spitChance) {
      const p = al[Math.floor(Math.random() * al.length)];
      this.startAtk(e, "spit", 1.0, { tx: p.x, ty: p.y });
    } else this.startAtk(e, "tongue", 0.9, { f: e.f, ty: t.y });
    return true;
  },

  leechclone(e, dt, al) {
    const t = this.nearest(e, al);
    if (!e.atk) e.f = t.x >= e.x ? 1 : -1;
    if (e.atk) return this.runAtk(e, dt);
    e.cd -= dt;
    if (e.cd <= 0) { this.startAtk(e, "tongue", 1.1, { f: e.f, ty: t.y, cd: rnd(3.5, 5.5) }); }
    return true;
  },

  doSplit(e) {
    const w = this.w;
    for (let i = 0; i < 3; i++) {
      const T = BOSS.leechclone, hp = Math.round(T.hp * w.sc);
      w.enemies.push({ id: w.nextId++, k: "leechclone", clone: true, x: rnd(200, w.W - 150), y: rnd(25, 115), z: 0, vx: 0, vz: 0, f: -1, hp, mhp: hp, st: "idle", stT: 0, cd: rnd(1.5, 3.5), atk: null, aggro: true, hits: [], invT: 0 });
    }
    e.split = true; e.mergeT = 16;
    e.x = rnd(220, w.W - 170);
    this.fx(FX.pop, e.x, e.y, 60, 0);
  },
  mergeClones() {
    for (const o of this.w.enemies) if (o.clone && o.st !== "dead") { o.hp = 0; o.st = "dead"; o.stT = 0.3; o.atk = null; this.fx(FX.pop, o.x, o.y, 60, 0); }
  },

  // яд (фаза 3 Королевы): безопасные кочки перемещаются
  pickIslands() {
    const w = this.w, n = this.alive && this.alive.length >= 3 ? 3 : 2, out = [];
    for (let tries = 0; out.length < n && tries < 40; tries++) {
      const c = { x: rnd(150, w.W - 150), y: rnd(35, 105), r: 95 };
      if (out.every((o) => Math.abs(o.x - c.x) > 260)) out.push(c);
    }
    return out;
  },
  hazards(dt) {
    const pz = this.w.pz;
    if (!pz) return;
    pz.rt -= dt;
    if (!pz.next && pz.rt <= 2) pz.next = this.pickIslands();
    if (pz.next && pz.rt <= 0) { pz.isl = pz.next; pz.next = null; pz.rt = 9; }
    pz.tk -= dt;
    if (pz.tk <= 0) {
      pz.tk = 0.5;
      for (const p of this.alive) if (!pz.isl.some((i) => isl(p, i))) this.hurtPlayer(p, 4, 0, { raw: true });
    }
  },

  // ---------- смерть босса ----------
  bossDie(e) {
    const w = this.w;
    e.hp = 0; e.st = "dead"; e.stT = 2.8; e.atk = null; e.z = Math.max(0, e.z);
    w.pz = null;
    for (const o of w.enemies) if (o !== e && !ENEMY[o.k]?.prop && o.st !== "dead") { o.hp = 0; o.st = "dead"; o.stT = 0.5; o.atk = null; }
    w.bolts = [];
    for (let i = 0; i < 12; i++) w.loot.push({ id: w.nextId++, k: 0, x: e.x + rnd(-120, 120), y: rnd(10, DEPTH - 10), z: 30, vx: rnd(-60, 60), vy: rnd(-30, 30), vz: rnd(250, 380), v: Math.round(10 * (1 + 0.1 * w.n)), np: null, nT: 0 });
    for (let i = 0; i < 2; i++) { const it = rollItem(w.n); if (it.r < 1) it.r = 1; this.dropItem(e.x + rnd(-80, 80), rnd(20, DEPTH - 20), it); }
    for (let i = 0; i < 2; i++) w.loot.push({ id: w.nextId++, k: 1, x: e.x + rnd(-80, 80), y: rnd(20, DEPTH - 20), z: 30, vx: rnd(-50, 50), vy: 0, vz: 300, v: 0, np: null, nT: 0 });
    this.fx(FX.slam, e.x, e.y, 0, 0);
    this.broadcast(JSON.stringify({ t: "boss", k: e.k, dead: 1 }));
  },
  // ---------- зоны опасности для клиента: [тип,x,y,a,b,доля] ----------
  bossZones(e, out) {
    const a = e.atk, fr = Math.min(1, a.t / a.d);
    switch (a.n) {
      case "slam": out.push([1, a.cx, a.cy, 125, 0, fr]); break;
      case "dive": out.push([1, a.tx, a.ty, 75, 0, fr]); break;
      case "claw": out.push([2, e.x, e.y, a.f * 140, 45, fr]); break;
      case "bolts": for (const q of a.pts) out.push([1, q.x, q.y, 55, 0, fr]); break;
      case "storm":
        this.w.storm = Math.round(fr * 100);
        for (const r of this.w.props || []) if (r[0] === "rock") out.push([3, r[1], r[2], 70, 0, 1]);
        break;
      case "stomp": out.push([2, e.x, e.y, this.w.W, 70, fr], [2, e.x, e.y, -this.w.W, 70, fr]); break;
      case "tongue": out.push([2, e.x, a.ty, (a.f || e.f) * 580, 26, fr]); break;
      case "chomp": out.push([1, a.tx, a.ty, 70, 0, fr]); break;
      case "spit": out.push([1, a.tx, a.ty, 80, 0, fr]); break;
    }
  },
  pzZones(out) {
    const pz = this.w.pz;
    if (!pz) return;
    for (const i of pz.isl) out.push([3, i.x, i.y, i.r, 0, 1]);
    if (pz.next) for (const i of pz.next) out.push([5, i.x, i.y, i.r, 0, clamp(1 - pz.rt / 2, 0, 1)]);
  },
};
