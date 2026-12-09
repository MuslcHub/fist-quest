// Бой: игроки, оружие, подкат, заряженный удар, враги, снаряды, лут, инвентарь, магазин.
// Методы подмешиваются в класс Room (this = Room).
import {
  CLASSES, WEAPONS, WLIST, RAR, SHIELD_DEF, ST, FX, ENEMY, BOSS, DEPTH, GRAV, DOWN_TIME,
  MAX_BAG, MAX_POTS, SHOP_X, price, rollItem,
} from "./data.js";

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const sgn = (v) => (v < 0 ? -1 : 1);
const ACTS = {
  u: { lock: 0.6, hitAt: 0.15, mv: 0.2, cd: 1.0, sn: "ult" },
  s: { lock: 0.5, hitAt: 0, mv: 0, sn: "slide" },
};
const tab = (e) => ENEMY[e.k] || BOSS[e.k];

export const combat = {
  wd(p) { return WEAPONS[WLIST[p.eq.w.t]]; },
  onlineCount() { return Object.values(this.w.players).filter((p) => !p.off).length; },
  bound(o) { o.x = clamp(o.x, 15, this.w.W - 15); o.y = clamp(o.y, 0, DEPTH); },
  fx(k, x, y, z, v) { if (this.w.fx.length < 40) this.w.fx.push([k, Math.round(x), Math.round(y), Math.round(z), Math.round(v)]); },

  // ===================== ввод игрока =====================
  onCharge(p, down) {
    if (p.st === "down" || p.pull) return;
    if (down) { p.ch = Date.now(); return; }
    if (!p.ch) return;
    const dur = (Date.now() - p.ch) / 1000;
    p.ch = null;
    if (p.q.length < 3) p.q.push(dur < 0.26 ? { k: "l" } : { k: "h", pw: clamp((dur - 0.26) / 1.0, 0, 1) });
  },

  onAct(p, k) {
    if (p.st === "down" || p.pull) return;
    if (k === "j") { if (p.z === 0 && p.st !== "hurt") p.vz = 430; }
    else if (k === "s") this.startSlide(p);
    else if (k === "u") { if (p.q.length < 3) p.q.push({ k: "u" }); }
    else if (k === "e") { if (p.pots > 0 && p.hp < p.mhp) { p.pots--; this.heal(p, 45, FX.pot); } }
  },

  startSlide(p) {
    if (p.slCd > 0 || p.st === "hurt") return;
    const dx = (p.m & 2 ? 1 : 0) - (p.m & 1 ? 1 : 0);
    if (dx) p.f = dx;
    p.act = { k: "s", t: 0, hit: true, A: ACTS.s, hits: [] };
    p.slCd = 0.9; p.inv = Math.max(p.inv, 0.35); p.ch = null; p.q = []; p.lx = 0; p.st = "slide";
    this.fx(FX.whoosh, p.x, p.y, 20, 0);
  },

  start(p, q) {
    const W = this.wd(p);
    if (q.k === "u") {
      if (p.ult < 100) return false;
      if (p.cd > 0) return "wait";
      p.ult = 0; this.fx(FX.ult, p.x, p.y, 60, ["warrior", "mage", "rogue", "healer"].indexOf(p.cls));
      p.act = { k: "u", t: 0, hit: false, A: ACTS.u }; p.cd = ACTS.u.cd; p.st = "ult";
      return true;
    }
    if (p.cd > 0) return "wait";
    if (q.k === "l") {
      p.act = { k: "l", t: 0, hit: false, A: { lock: W.lock, hitAt: W.hitAt, mv: W.mv, sn: "light" } };
      p.cd = W.lock * 0.95; p.lx = p.f * W.lunge; p.st = "light";
    } else {
      const pw = q.pw || 0;
      p.act = { k: "h", pw, t: 0, hit: false, A: { lock: W.hlock, hitAt: W.hlock * 0.4, mv: 0.4, sn: "heavy" } };
      p.cd = W.hlock + 0.08; p.lx = p.f * W.hlunge * (0.6 + 0.6 * pw); p.st = "heavy";
    }
    return true;
  },

  // ===================== игроки =====================
  updPlayer(p, dt) {
    const w = this.w, C = CLASSES[p.cls];
    if (p.st === "down") { p.downT -= dt; if (p.downT <= 0) this.respawn(p); return; }
    p.cd = Math.max(0, p.cd - dt); p.inv = Math.max(0, p.inv - dt); p.slCd = Math.max(0, p.slCd - dt);
    if (p.comboT > 0) { p.comboT -= dt; if (p.comboT <= 0) p.combo = 0; }
    if (p.ch && Date.now() - p.ch > 4000) p.ch = null;
    if (w.node.type === "camp") p.hp = Math.min(p.mhp, p.hp + 8 * dt);
    if (p.z > 0 || p.vz > 0) { p.vz -= GRAV * dt; p.z += p.vz * dt; if (p.z <= 0) { p.z = 0; p.vz = 0; } }
    if (p.pull) return this.updPull(p, dt);

    if (p.st === "hurt") {
      p.x += p.vx * dt; p.vx *= Math.pow(0.03, dt); p.stT -= dt;
      if (p.stT <= 0) p.st = "idle";
      return this.bound(p);
    }
    // рывок вперёд при ударе: персонаж не «стопорится», а идёт в атаку
    if (p.lx) { p.x += p.lx * dt; p.lx *= Math.pow(0.002, dt); if (Math.abs(p.lx) < 8) p.lx = 0; }

    let mvf = 1;
    if (p.act) {
      const a = p.act, A = a.A;
      a.t += dt;
      if (!a.hit && a.t >= A.hitAt) { a.hit = true; this.resolve(p, a); }
      if (a.k === "s") this.slideStep(p, a, dt, C);
      if (a.t >= A.lock) { p.act = null; p.st = "idle"; }
      else { mvf = A.mv; p.st = A.sn; }
    }
    if (!p.act) {
      while (p.q.length) {
        const r = this.start(p, p.q[0]);
        if (r === "wait") { if (p.cd > 0.3) p.q.shift(); break; }
        p.q.shift();
        if (r) break;
      }
      if (p.act) mvf = p.act.A.mv;
    }
    if (p.act && p.act.k === "s") return this.bound(p);
    if (p.ch) mvf *= 0.5; // зарядка замедляет, но не останавливает

    const dx = (p.m & 2 ? 1 : 0) - (p.m & 1 ? 1 : 0);
    const dy = (p.m & 8 ? 1 : 0) - (p.m & 4 ? 1 : 0);
    p.x += dx * C.spd * mvf * dt;
    p.y += dy * C.spd * 0.65 * mvf * dt;
    if (dx && (!p.act || p.act.hit)) p.f = dx;
    if (!p.act) p.st = dx || dy ? "walk" : "idle";
    this.bound(p);
  },

  slideStep(p, a, dt, C) {
    const sp = 400 * Math.max(0, 1 - a.t / 0.5);
    p.x += p.f * sp * dt;
    const dy = (p.m & 8 ? 1 : 0) - (p.m & 4 ? 1 : 0);
    p.y += dy * C.spd * 0.4 * dt;
    this.bound(p);
    const mul = RAR[p.eq.w.r] * C.atk * (p.god || 1);
    for (const e of this.w.enemies) {
      if (e.st === "dead" || a.hits.includes(e.id)) continue;
      const T = tab(e);
      if (Math.abs(e.x - p.x) < 36 + (T.hw || 0) && Math.abs(e.y - p.y) < 24 + (T.hd || 0) && e.z < 60) {
        a.hits.push(e.id);
        this.hitEnemy(e, 8 * mul, p, p.f * 200, 150, true, { slide: true }); // подсечка: сбивает с ног
      }
    }
  },

  updPull(p, dt) {
    const b = this.w.enemies.find((e) => e.id === p.pull.bid);
    if (!b || b.st === "dead") { p.pull = null; p.st = "idle"; return; }
    p.pull.t += dt; p.act = null; p.q = []; p.ch = null; p.st = "pulled";
    const tx = b.x + b.f * 95, ty = b.y, dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy), step = 470 * dt;
    if (d <= step + 20 || p.pull.t > 1.3) {
      p.pull = null; p.st = "idle";
      if (!b.clone && !b.atk) this.startAtk(b, "chomp", 0.7, { tx: p.x, ty: p.y });
    } else { p.x += (dx / d) * step; p.y += (dy / d) * step; }
    this.bound(p);
  },

  resolve(p, a) {
    const C = CLASSES[p.cls], W = this.wd(p), mul = RAR[p.eq.w.r] * C.atk * (p.god || 1);
    if (a.k === "u") return this.ult(p);
    if (a.k === "l") {
      if (W.ranged) this.shoot(p, W.kind, W.l * mul, W.spd, 0.9, 0);
      else this.melee(p, W.rng, W.l * mul, W.kb, 0, {});
    } else if (a.k === "h") {
      const pw = a.pw, d = W.h * mul * (0.8 + 1.4 * pw);
      if (W.ranged) this.shoot(p, W.hkind, d, W.hspd, 1.3, pw);
      else {
        const t = WLIST[p.eq.w.t];
        this.melee(p, W.rng + 10 + pw * 14, d, W.hkb * (0.7 + 0.6 * pw), (t === "sword" ? 120 + pw * 200 : 100 + pw * 100), { pw });
        if (t === "mace") this.healArea(p, 140, Math.round(6 + 10 * pw)); // булава лечит союзников
      }
    }
  },

  melee(p, rng, dmg, kb, launch, opt) {
    let n = 0;
    for (const e of this.w.enemies) {
      if (e.st === "dead") continue;
      const T = tab(e), hw = T.hw || 0, hd = T.hd || 0;
      const dx = (e.x - p.x) * p.f;
      const okz = e.boss || e.clone ? e.z < 100 : Math.abs(e.z - p.z) < 60;
      if (dx > -12 - hw && dx < rng + hw && Math.abs(e.y - p.y) < 24 + hd && okz) { this.hitEnemy(e, dmg, p, p.f * kb, launch, false, opt); n++; }
    }
    if (!n) this.fx(FX.whoosh, p.x + p.f * 40, p.y, p.z + 40, 0);
    return n;
  },

  shoot(p, kind, dmg, spd, life, pw) {
    this.w.bolts.push({ id: this.w.nextId++, kind, x: p.x + p.f * 24, y: p.y, z: p.z + 40, vx: p.f * spd, vy: 0, dmg, life, own: "p", by: p.pid, hit: [], pw });
  },

  ult(p) {
    const es = this.w.enemies.filter((e) => e.st !== "dead" && !tab(e).prop);
    const o = { ult: true }, mul = (p.god || 1);
    if (p.cls === "warrior") {
      for (const e of es) if (Math.abs(e.x - p.x) < 180 + (tab(e).hw || 0) && Math.abs(e.y - p.y) < 60) this.hitEnemy(e, 40 * mul, p, sgn(e.x - p.x || p.f) * 320, 360, true, o);
    } else if (p.cls === "mage") {
      for (const e of es) { const dx = (e.x - p.x) * p.f; if (dx > -60 && dx < 560) this.hitEnemy(e, 34 * mul, p, p.f * 200, 250, true, o); }
    } else if (p.cls === "rogue") {
      const x1 = clamp(p.x + p.f * 300, 15, this.w.W - 15), lo = Math.min(p.x, x1) - 20, hi = Math.max(p.x, x1) + 20;
      for (const e of es) if (e.x > lo - (tab(e).hw || 0) && e.x < hi + (tab(e).hw || 0) && Math.abs(e.y - p.y) < 34) this.hitEnemy(e, 46 * mul, p, p.f * 150, 200, true, o);
      p.x = x1; p.inv = 0.6;
    } else if (p.cls === "healer") {
      for (const q of Object.values(this.w.players)) {
        if (q.off) continue;
        if (q.st === "down") this.revive(q, 0.5); else this.heal(q, 60, FX.heal);
      }
      for (const e of es) if (Math.abs(e.x - p.x) < 150 && Math.abs(e.y - p.y) < 50) this.hitEnemy(e, 20 * mul, p, sgn(e.x - p.x || 1) * 200, 0, true, o);
    }
  },

  // ===================== урон =====================
  hitEnemy(e, dmg, p, kbx, launch, noBonus, opt) {
    opt = opt || {};
    if (e.st === "dead") return;
    const T = tab(e), size = T.size || 1;
    if (e.invT > 0) return this.fx(FX.block, e.x, e.y, 60 * size, 0);
    let d = dmg, crit = false, blocked = false;
    if (p) {
      if (!noBonus && !e.boss && !e.clone && !T.prop && e.f === p.f) {
        const m = p.cls === "rogue" ? 2 : WLIST[p.eq.w.t] === "dagger" ? 1.5 : 1;
        if (m > 1) { d *= m; crit = true; }
      }
      d *= 1 + Math.min(p.combo, 10) * 0.05;
      p.combo++; p.comboT = 1.5;
      if (!noBonus) p.ult = Math.min(100, p.ult + 4 + (opt.pw ? opt.pw * 3 : 0));
    }
    // щитовик держит удар спереди; пробить: подкат, ульта, сильный заряженный удар или зайти со спины
    if (T.shield && p && !opt.slide && !opt.ult && !(opt.pw > 0.6) && (p.x - e.x) * e.f > 0) { d *= 0.2; blocked = true; }
    d = Math.max(1, Math.round(d));
    e.hp -= d; e.aggro = true;
    this.fx(blocked ? FX.block : crit ? FX.crit : FX.dmg, e.x, e.y, e.z + 50 * size, d);
    if (e.hp <= 0) {
      e.hp = 0;
      if (e.boss) return this.bossDie(e);
      if (e.clone) { e.st = "dead"; e.stT = 0.35; this.fx(FX.pop, e.x, e.y, 60, 0); return; }
      e.st = "dead"; e.stT = 1.2; e.vx = kbx * 1.2; e.vz = Math.max(e.vz, 220);
      return this.dropLoot(e);
    }
    if (blocked || e.boss || e.clone) return;
    if (T.prop) { e.st = "hurt"; e.stT = 0.15; return; }
    const heavy = Math.abs(kbx) > 200 || launch > 0;
    if (T.armor && !heavy) { e.vx += kbx * 0.15; return; }
    e.st = "hurt"; e.stT = heavy ? 0.5 : 0.28; e.vx = kbx; e.atk = null;
    if (launch) e.vz = launch;
  },

  hurtPlayer(p, dmg, kbx, opt) {
    opt = opt || {};
    if (p.off || p.st === "down") return;
    if (!opt.raw && p.inv > 0) return;
    let d = dmg * CLASSES[p.cls].armor * (1 + 0.04 * Math.max(0, this.w.n - 1));
    if (!opt.raw && p.eq.s) {
      const def = SHIELD_DEF[p.eq.s.r], front = kbx && p.f === -sgn(kbx);
      d *= 1 - Math.min(0.75, def * (front ? 1.5 : 1));
      if (front) this.fx(FX.block, p.x, p.y, 55, 0);
    }
    d = Math.max(1, Math.round(d));
    p.hp -= d; p.combo = 0; p.ult = Math.min(100, p.ult + 3);
    this.fx(FX.dmg, p.x, p.y, p.z + 55, d);
    if (p.hp <= 0) {
      Object.assign(p, { hp: 0, st: "down", downT: DOWN_TIME, act: null, q: [], vx: 0, lx: 0, z: 0, vz: 0, ch: null, pull: null });
      return this.fx(FX.down, p.x, p.y, 40, 0);
    }
    if (opt.raw) return;
    p.act = null; p.st = "hurt"; p.stT = 0.3; p.vx = kbx; p.inv = 0.45; p.lx = 0; p.ch = null;
    if (Math.abs(kbx) > 250) p.vz = 200;
  },

  heal(q, amt, kind) {
    if (q.st === "down") return;
    const h = Math.min(amt, q.mhp - q.hp);
    if (h > 0.5) { q.hp += h; this.fx(kind, q.x, q.y, 60, h); }
  },
  healArea(p, r, amt) {
    const k = p.cls === "healer" ? 1.5 : 1;
    for (const q of this.alive) if (Math.abs(q.x - p.x) < r && Math.abs(q.y - p.y) < 50) this.heal(q, Math.round((q === p ? amt / 2 : amt) * k), FX.heal);
  },
  revive(d, frac) {
    Object.assign(d, { st: "idle", hp: Math.ceil(d.mhp * frac), inv: 1.5, downT: 0 });
    this.fx(FX.revive, d.x, d.y, 50, 0);
  },
  respawn(p) {
    const lost = Math.floor(p.gold * 0.3);
    Object.assign(p, { st: "idle", hp: Math.ceil(p.mhp * 0.6), gold: p.gold - lost, x: 60, y: DEPTH / 2, z: 0, vz: 0, inv: 2, downT: 0 });
    this.fx(FX.coin, p.x, p.y, 60, -lost);
  },

  tossPotion(p, targetId) {
    if (p.pots <= 0 || p.st === "down") return;
    let t = null, bd = 1e9;
    for (const q of Object.values(this.w.players)) {
      if (q === p || q.off || q.st === "down") continue;
      if (targetId && q.id !== targetId) continue;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (d < bd) { bd = d; t = q; }
    }
    if (targetId && !t) return;
    p.pots--;
    const T = 0.55, z0 = 40, W = this.w.W;
    const tx = t ? t.x : clamp(p.x + p.f * 120, 15, W - 15), ty = t ? t.y : p.y;
    this.w.loot.push({ id: this.w.nextId++, k: 1, x: p.x, y: p.y, z: z0, vx: (tx - p.x) / T, vy: (ty - p.y) / T, vz: (GRAV * T * T / 2 - z0) / T, v: 0, np: p.pid, nT: 0.5 });
  },

  // ===================== враги =====================
  mkEnemy(k, x, y, aggro) {
    const T = ENEMY[k], hp = Math.round(T.hp * this.w.sc);
    return { id: this.w.nextId++, k, x, y, z: 0, vx: 0, vz: 0, f: -1, hp, mhp: hp, st: "idle", stT: 0, cd: rnd(0.5, 1.5), tgt: null, think: 0, aggro: !!aggro, by: null, hits: [], atk: null };
  },

  updEnemy(e, dt) {
    if (e.boss || e.clone) return this.updBoss(e, dt);
    const w = this.w, T = ENEMY[e.k];
    if (e.z > 0 || e.vz > 0) { e.vz -= GRAV * dt; e.z += e.vz * dt; if (e.z <= 0) { e.z = 0; e.vz = 0; } }
    if (e.st === "dead") { e.x += e.vx * dt; e.vx *= Math.pow(0.05, dt); e.stT -= dt; this.bound(e); return e.stT > 0; }
    if (T.prop) { if (e.st === "hurt") { e.stT -= dt; if (e.stT <= 0) e.st = "idle"; } return true; }
    if (e.st === "hurt") {
      e.x += e.vx * dt; e.vx *= Math.pow(0.02, dt); e.stT -= dt;
      if (e.stT <= 0 && e.z === 0) e.st = "idle";
      this.bound(e); return true;
    }
    e.cd -= dt;
    const alive = this.alive;
    if (!e.aggro) {
      if (alive.some((p) => Math.abs(p.x - e.x) < 520)) e.aggro = true; else return true;
    }
    // состояния действий
    if (e.st === "dash") {
      e.x += e.vx * dt; e.stT -= dt; this.bound(e);
      for (const p of alive) {
        if (!e.hits.includes(p.pid) && Math.abs(p.x - e.x) < 34 && Math.abs(p.y - e.y) < 24 && p.z < 50) { e.hits.push(p.pid); this.hurtPlayer(p, T.dmg, sgn(e.vx) * T.kb); }
      }
      if (e.stT <= 0) { e.st = "rec"; e.stT = 0.6; e.vx = 0; e.cd = T.cd; }
      return true;
    }
    if (e.st === "rec") { e.stT -= dt; if (e.stT <= 0) e.st = "idle"; return true; }

    e.think -= dt;
    let t = e.tgt ? w.players[e.tgt] : null;
    if (!t || t.off || t.st === "down" || e.think <= 0) {
      t = null; let bd = 1e9;
      for (const p of alive) { const d = Math.abs(p.x - e.x) + Math.abs(p.y - e.y) * 2; if (d < bd) { bd = d; t = p; } }
      e.tgt = t ? t.pid : null; e.think = rnd(0.8, 1.4);
    }
    if (T.ai === "shaman") return this.aiShaman(e, T, dt, t);
    if (!t) { e.st = "idle"; return true; }
    if (e.st === "windup") {
      e.stT -= dt;
      if (e.stT <= 0) {
        if (T.ai === "bomb") { this.explode(e, T); return true; }
        if (T.ai === "dash") { e.st = "dash"; e.stT = 0.4; e.vx = e.f * 400; e.hits = []; return true; }
        this.enemyAttack(e, T, t);
      }
      return true;
    }

    e.f = t.x >= e.x ? 1 : -1;
    const adx = Math.abs(t.x - e.x), ady = t.y - e.y;
    let mx = 0, my = 0;
    if (T.ai === "range") {
      if (e.cd <= 0 && adx < T.rng + 40 && adx > 80) { e.st = "windup"; e.stT = T.wind; return true; }
      const keep = T.proj === 5 ? 330 : 160;
      if (adx < keep) mx = -e.f; else if (adx > keep + 150) mx = e.f;
      if (Math.abs(ady) > 12) my = Math.sign(ady);
    } else if (T.ai === "dash") {
      if (e.cd <= 0 && adx < T.rng && adx > 110 && Math.abs(ady) < 14) { e.st = "windup"; e.stT = T.wind; return true; }
      const dx = t.x - e.f * 160 - e.x;
      if (Math.abs(dx) > 20) mx = Math.sign(dx);
      if (Math.abs(ady) > 8) my = Math.sign(ady);
    } else if (T.ai === "bomb") {
      if (adx < 46 && Math.abs(ady) < 20) { e.st = "windup"; e.stT = T.wind; return true; }
      const len = Math.hypot(t.x - e.x, ady) || 1; mx = (t.x - e.x) / len; my = ady / len;
    } else {
      const dx = t.x - e.f * T.rng * 0.7 - e.x;
      if (Math.abs(dx) < 12 && Math.abs(ady) < 10) {
        if (e.cd <= 0) { e.st = "windup"; e.stT = T.wind; } else e.st = "idle";
        return true;
      }
      const len = Math.hypot(dx, ady) || 1; mx = dx / len; my = ady / len;
    }
    e.x += mx * T.spd * dt; e.y += my * T.spd * 0.7 * dt;
    e.st = mx || my ? "walk" : "idle";
    this.bound(e);
    return true;
  },

  aiShaman(e, T, dt, t) {
    if (e.st === "windup") {
      e.stT -= dt;
      if (e.stT <= 0) {
        const ally = this.w.enemies.find((o) => o.id === e.healId && o.st !== "dead");
        if (ally) { ally.hp = Math.min(ally.mhp, ally.hp + Math.round(ally.mhp * 0.4)); this.fx(FX.heal, ally.x, ally.y, 60, 0); }
        e.st = "rec"; e.stT = 0.4; e.cd = T.cd;
      }
      return true;
    }
    if (!t) { e.st = "idle"; return true; }
    e.f = t.x >= e.x ? 1 : -1;
    const adx = Math.abs(t.x - e.x);
    if (e.cd <= 0) {
      let best = null, bd = 1e9;
      for (const o of this.w.enemies) {
        if (o === e || o.st === "dead" || tab(o).prop || o.hp > o.mhp * 0.75) continue;
        const d = Math.abs(o.x - e.x); if (d < bd) { bd = d; best = o; }
      }
      if (best && bd < 420) { e.healId = best.id; e.st = "windup"; e.stT = T.wind; return true; }
    }
    let mx = 0;
    if (adx < 240) mx = -e.f; else if (adx > 420) mx = e.f;
    e.x += mx * T.spd * dt; e.st = mx ? "walk" : "idle"; this.bound(e);
    return true;
  },

  explode(e, T) {
    const w = this.w;
    this.fx(FX.boom, e.x, e.y, 30, 0);
    for (const p of this.alive) {
      if (Math.abs(p.x - e.x) < 100 && Math.abs(p.y - e.y) < 60 && p.z < 45) this.hurtPlayer(p, T.dmg, sgn(p.x - e.x) * T.kb);
    }
    for (const o of w.enemies) {
      if (o === e || o.st === "dead" || o.boss || o.clone || tab(o).prop) continue;
      if (Math.abs(o.x - e.x) < 100 && Math.abs(o.y - e.y) < 60) this.hitEnemy(o, 35, null, sgn(o.x - e.x) * 300, 200, true, {});
    }
    e.hp = 0; e.st = "dead"; e.stT = 0.25;
    w.loot.push({ id: w.nextId++, k: 0, x: e.x, y: e.y, z: 20, vx: rnd(-60, 60), vy: 0, vz: 220, v: 4, np: null, nT: 0 });
  },

  enemyAttack(e, T, t) {
    e.st = "rec"; e.stT = 0.35; e.cd = T.cd * rnd(0.8, 1.25);
    if (T.ai === "range") {
      const spd = T.ps, time = Math.max(0.2, Math.abs(t.x - e.x) / spd);
      this.w.bolts.push({ id: this.w.nextId++, kind: T.proj, x: e.x + e.f * 20, y: e.y, z: 45, vx: e.f * spd, vy: clamp((t.y - e.y) / time, -120, 120), dmg: T.dmg, life: 1.6, own: "e", hit: [] });
      return;
    }
    for (const p of this.alive) {
      const dx = (p.x - e.x) * e.f;
      if (dx > -8 && dx < T.rng + 10 && Math.abs(p.y - e.y) < 24 && p.z < 50) this.hurtPlayer(p, T.dmg, e.f * T.kb);
    }
  },

  separate(dt) {
    const es = this.w.enemies, k = 70 * dt;
    for (let i = 0; i < es.length; i++) {
      const a = es[i]; if (a.st === "dead" || a.boss || a.clone || tab(a).prop) continue;
      for (let j = i + 1; j < es.length; j++) {
        const b = es[j]; if (b.st === "dead" || b.boss || b.clone || tab(b).prop) continue;
        if (Math.abs(b.x - a.x) < 34 && Math.abs(b.y - a.y) < 16) {
          const s = b.y >= a.y ? 1 : -1;
          a.y -= s * k; b.y += s * k; this.bound(a); this.bound(b);
        }
      }
    }
  },

  // ===================== снаряды, лут =====================
  updBolt(b, dt) {
    b.life -= dt; b.x += b.vx * dt; b.y = clamp(b.y + (b.vy || 0) * dt, 0, DEPTH);
    if (b.life <= 0 || b.x < 0 || b.x > this.w.W) return false;
    if (b.own === "p") {
      const p = this.w.players[b.by];
      const big = b.kind === 1 || b.kind === 4;
      for (const e of this.w.enemies) {
        if (e.st === "dead" || b.hit.includes(e.id)) continue;
        const T = tab(e), hw = T.hw || 0, hd = T.hd || 0, boss = e.boss || e.clone;
        const okz = boss ? true : Math.abs(e.z + 40 - b.z) < 50;
        if (Math.abs(e.x - b.x) < 24 + hw && Math.abs(e.y - b.y) < 22 + hd && okz) {
          const pw = b.pw || 0;
          this.hitEnemy(e, b.dmg, p, sgn(b.vx) * (big ? 200 + pw * 150 : 110), big ? 140 : 0, false, { pw });
          if (!big) return false;
          b.hit.push(e.id);
        }
      }
      return true;
    }
    for (const p of this.alive) {
      if (b.kind === 8) { // ударная волна по земле: перепрыгни
        if (Math.abs(p.x - b.x) < 26 && p.z < 32 && !b.hit.includes(p.pid)) { b.hit.push(p.pid); this.hurtPlayer(p, b.dmg, sgn(b.vx) * 300); }
        continue;
      }
      const rx = b.kind === 6 ? 36 : 22, rz = b.kind === 6 ? 70 : 45;
      if (Math.abs(p.x - b.x) < rx && Math.abs(p.y - b.y) < (b.kind === 6 ? 28 : 22) && Math.abs(p.z + 40 - b.z) < rz) {
        this.hurtPlayer(p, b.dmg, sgn(b.vx) * (b.kind === 6 ? 300 : 140)); return false;
      }
    }
    return true;
  },

  dropLoot(e) {
    const w = this.w, T = ENEMY[e.k], extra = Math.max(0, w.n - 3);
    const total = Math.round(T.gold * (1 + 0.12 * extra) * rnd(0.8, 1.2));
    const n = total > 10 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      w.loot.push({ id: w.nextId++, k: 0, x: e.x, y: e.y, z: 20, vx: rnd(-90, 90), vy: rnd(-40, 40), vz: rnd(200, 300), v: Math.max(1, Math.round(total / n)), np: null, nT: 0 });
    }
    if (Math.random() < (T.prop ? 0.3 : 0.2)) w.loot.push({ id: w.nextId++, k: 1, x: e.x, y: e.y, z: 20, vx: rnd(-60, 60), vy: 0, vz: 260, v: 0, np: null, nT: 0 });
    if (Math.random() < (T.prop ? 0.3 : T.elite ? 0.2 : 0.07)) this.dropItem(e.x, e.y, rollItem(w.n));
  },
  dropItem(x, y, item) {
    const w = this.w;
    w.loot.push({ id: w.nextId++, k: item.k === "w" ? 2 : 3, x, y, z: 20, vx: rnd(-70, 70), vy: rnd(-30, 30), vz: rnd(240, 300), v: 0, np: null, nT: 0, item });
  },

  updLoot(dt) {
    const alive = this.alive, W = this.w.W;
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
          if (it.k === 1) { if (p.pots < MAX_POTS) { p.pots++; this.fx(FX.pot, it.x, it.y, 30, 0); return false; } continue; }
          if (p.bag.length >= MAX_BAG) continue;
          p.bag.push(it.item);
          if (it.item.k === "s" && !p.eq.s) this.equip(p, p.bag.length - 1, true);
          this.fx(FX.item, it.x, it.y, 40, it.item.k === "w" ? it.item.t * 4 + it.item.r : 100 + it.item.r);
          this.sendInv(p);
          return false;
        }
      }
      return true;
    });
  },

  // ===================== инвентарь и магазин =====================
  sendInv(p) {
    const row = (i) => (i ? [i.k, i.t, i.r] : null);
    this.sendTo(p.pid, JSON.stringify({ t: "inv", bag: p.bag.map(row), eq: [row(p.eq.w), row(p.eq.s)], gold: p.gold, pots: p.pots }));
  },
  toast(p, s) { this.sendTo(p.pid, JSON.stringify({ t: "toast", s })); },

  equip(p, n, silent) {
    if (!Number.isInteger(n)) return;
    const it = p.bag[n];
    if (!it) return;
    const slot = it.k === "w" ? "w" : "s", old = p.eq[slot];
    p.eq[slot] = it; p.bag.splice(n, 1);
    if (old) p.bag.push(old);
    if (!silent) this.sendInv(p);
  },
  sell(p, n) {
    const w = this.w;
    if (!Number.isInteger(n) || w.node.type !== "shop" || !p.bag[n]) return;
    p.gold += Math.floor(price(p.bag[n]) / 2); p.bag.splice(n, 1);
    this.sendInv(p);
  },
  buy(p, n) {
    const w = this.w, s = w.shop && w.shop[n];
    if (!Number.isInteger(n) || w.node.type !== "shop" || !s) return;
    if (s.left <= 0) return this.toast(p, "Распродано");
    if (Math.abs(p.x - SHOP_X) > 280) return this.toast(p, "Подойди ближе к прилавку");
    if (p.gold < s.price) return this.toast(p, "Не хватает золота");
    if ((s.k === "w" || s.k === "s") && p.bag.length >= MAX_BAG) return this.toast(p, "Рюкзак полон");
    if (s.k === "p" && p.pots >= MAX_POTS) return this.toast(p, "У тебя максимум зелий");
    p.gold -= s.price; s.left--;
    if (s.k === "w" || s.k === "s") { p.bag.push({ ...s.it }); if (s.k === "s" && !p.eq.s) this.equip(p, p.bag.length - 1, true); }
    else if (s.k === "p") p.pots++;
    else if (s.k === "h") for (const q of Object.values(w.players)) if (!q.off && q.st !== "down") this.heal(q, Math.round(q.mhp * 0.5), FX.heal);
    this.fx(FX.coin, p.x, p.y, 50, -s.price);
    this.sendInv(p);
    this.broadcast(JSON.stringify({ t: "shop", s: this.shopRows() }));
  },
  shopRows() { return (this.w.shop || []).map((s) => [s.k, s.it ? s.it.t : 0, s.it ? s.it.r : 0, s.price, s.left]); },
  makeShop(w) {
    const mkw = () => { const it = rollItem(w.n, "w"); return { k: "w", it, price: price(it), left: 1 }; };
    const mks = () => { const it = rollItem(w.n, "s"); return { k: "s", it, price: price(it), left: 1 }; };
    w.shop = [mkw(), mkw(), mks(), { k: "p", price: 18, left: 4 }, { k: "h", price: 45, left: 2 }];
  },
};
