"use strict";
// Отрисовка: фон с параллаксом, герои, враги, боссы, снаряды, зоны. Контур как в мультяшных играх.
(() => {
  const { VW, VH, FLOOR_Y, ST, AT, CLS, EN_KIND } = G;
  const S = (G.S = G.S || {});
  let ctx = null;
  G.initArt = (c) => { ctx = c; };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const srand = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  let OL = 0; // толщина контура (0 — без контура)
  const INK = "#1b1226";
  const edge = () => { if (OL) { ctx.lineWidth = OL; ctx.strokeStyle = INK; ctx.lineJoin = "round"; ctx.stroke(); } };
  function rr(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); ctx.fill(); edge(); }
  function circle(x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); edge(); }
  function ell(x, y, rx, ry, rot) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2); ctx.fill(); edge(); }
  function tri(x1, y1, x2, y2, x3, y3) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.closePath(); ctx.fill(); edge(); }
  function poly(pts) { ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); ctx.fill(); edge(); }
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


  // ===================== Декор по типу комнаты =====================
  function drawRoomDeco(now, node, run) {
    const t = now / 1000, cx = (x) => x - S.cam;
    OL = 3;
    if (node.type === "camp") { // костёр
      const x = cx(500), y = FLOOR_Y + 70;
      ctx.fillStyle = "#6b4423"; rr(x - 34, y - 6, 68, 12, 5); rr(x - 28, y - 14, 56, 11, 5);
      for (let i = 0; i < 4; i++) {
        const h = 40 + Math.sin(t * 9 + i * 2) * 10 - Math.abs(i - 1.5) * 8;
        ctx.fillStyle = i % 2 ? "#ff9f1c" : "#ff5a1f"; tri(x - 22 + i * 14, y - 12, x - 14 + i * 14, y - 12 - h, x - 6 + i * 14, y - 12);
      }
      ctx.fillStyle = "#ffe08a"; OL = 0; tri(x - 8, y - 12, x, y - 40 - Math.sin(t * 11) * 6, x + 8, y - 12);
      ctx.fillStyle = "rgba(255,170,60,.12)"; ell(x, y - 20, 150, 60); OL = 3;
      // палатка
      ctx.fillStyle = "#c9503c"; tri(cx(940), FLOOR_Y + 60, cx(1010), FLOOR_Y - 40, cx(1080), FLOOR_Y + 60);
      ctx.fillStyle = "#3a1d1a"; tri(cx(995), FLOOR_Y + 60, cx(1010), FLOOR_Y + 5, cx(1025), FLOOR_Y + 60);
    } else if (node.type === "shop") { // прилавок Мими
      const x = cx(G.SHOP_X + 140), y = FLOOR_Y + 40;
      ctx.fillStyle = "#7a4a22"; rr(x - 120, y - 10, 240, 50, 6);
      ctx.fillStyle = "#a9703a"; rr(x - 110, y - 20, 220, 14, 5);
      for (let i = 0; i < 8; i++) { ctx.fillStyle = i % 2 ? "#fff" : "#d9433d"; tri(x - 120 + i * 30, y - 110, x - 90 + i * 30, y - 110, x - 105 + i * 30, y - 76); rr(x - 120 + i * 30, y - 126, 30, 18, 3); }
      ctx.fillStyle = "#5b3a1c"; rr(x - 118, y - 108, 8, 100, 2); rr(x + 110, y - 108, 8, 100, 2);
      ctx.font = "26px sans-serif"; ctx.textAlign = "center"; ctx.fillText("⚔️ 🛡️ 🧪 🏹", x, y - 30);
    } else if (node.type === "fork") { // алтарь Сердца и три двери
      const ax = cx(300), ay = FLOOR_Y + 55, done = run.done;
      ctx.fillStyle = "#8f8aa3"; rr(ax - 70, ay - 14, 140, 40, 6); rr(ax - 50, ay - 40, 100, 30, 6);
      const glow = 0.4 + done.filter(Boolean).length * 0.2;
      ctx.fillStyle = `rgba(120,220,255,${glow * (0.7 + Math.sin(t * 3) * 0.2)})`; poly([ax, ay - 120, ax + 28, ay - 78, ax + 16, ay - 44, ax - 16, ay - 44, ax - 28, ay - 78]);
      ctx.strokeStyle = INK; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ax - 6, ay - 118); ctx.lineTo(ax + 6, ay - 82); ctx.lineTo(ax - 4, ay - 60); ctx.stroke();
      for (let i = 0; i < 3; i++) { ctx.fillStyle = done[i] ? ["#ffb13a", "#7fd3ff", "#7bd96a"][i] : "#444"; circle(ax - 40 + i * 40, ay - 26, 8); }
      const icons = ["🏰", "⛰️", "🌿"], names = G.BIOMES;
      for (let b = 0; b < 3; b++) {
        const x = cx(G.DOOR_X[b]), y = FLOOR_Y + 70, open = !done[b];
        ctx.fillStyle = open ? "#5b3a1c" : "#3a3a3a"; rr(x - 62, y - 150, 124, 150, 40);
        ctx.fillStyle = open ? `rgba(255,220,120,${0.55 + Math.sin(t * 3 + b) * 0.15})` : "#222"; rr(x - 48, y - 136, 96, 136, 34);
        ctx.fillStyle = "#fff"; ctx.font = "34px sans-serif"; ctx.textAlign = "center"; ctx.fillText(open ? icons[b] : "✔️", x, y - 84);
        OL = 0; ctx.font = "bold 13px sans-serif"; ctx.fillStyle = open ? "#fff" : "#999"; ctx.fillText(names[b], x, y - 160); OL = 3;
      }
    }
    OL = 0;
  }

  function drawProps(props, now) { // скалы-укрытия на арене грифона
    OL = 3.5;
    for (const [type, x, y] of props || []) {
      if (type !== "rock") continue;
      const sx = x - S.cam, sy = FLOOR_Y + y;
      ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(sx, sy, 56, 12, 0, 0, 7); ctx.fill();
      ctx.fillStyle = "#8a93a6"; poly([sx - 52, sy, sx - 44, sy - 52, sx - 14, sy - 84, sx + 24, sy - 72, sx + 52, sy - 30, sx + 56, sy]);
      ctx.fillStyle = "#a9b2c4"; poly([sx - 44, sy - 52, sx - 14, sy - 84, sx + 4, sy - 60, sx - 20, sy - 36]);
    }
    OL = 0;
  }

  function drawNpc(n, now, near) {
    const sx = n.x - S.cam;
    if (sx < -80 || sx > VW + 80) return;
    drawFighter({ x: n.x, y: n.y, z: 0, f: -1, st: ST.idle, age: 0, body: n.color, dark: "#2a1f4a", kind: n.kind || "villager", size: 1, npc: true, id: n.id });
    ctx.textAlign = "center"; ctx.font = "bold 13px sans-serif"; ctx.lineWidth = 3; ctx.strokeStyle = "#000a";
    const ty = FLOOR_Y + n.y - 92; ctx.strokeText(n.who, sx, ty); ctx.fillStyle = "#ffe9a8"; ctx.fillText(n.who, sx, ty);
    if (!n.done) { ctx.font = "22px sans-serif"; ctx.fillText("💬", sx + 26, ty - 8 + Math.sin(now / 250) * 3); }
  }

  // ===================== Герои и враги =====================
  const stAge = new Map();
  function age(id, st, now) {
    let r = stAge.get(id);
    if (!r || r.st !== st) { r = { st, t: now }; stAge.set(id, r); }
    return now - r.t;
  }
  G.stAge = age;

  function drawPlayer(p, now, isMe, info, local) {
    const C = CLS[info.cls] || CLS.warrior;
    const wt = G.WLIST[(p[13] / 4) | 0], wr = p[13] & 3, sh = p[14];
    let st = p[5], a = null;
    if (isMe && local) {
      if (local.anim && now < local.anim.until) { st = local.anim.st; a = now - local.anim.start; }
      else if ([ST.light, ST.heavy, ST.ult, ST.slide].includes(st)) st = local.mask ? ST.walk : ST.idle;
      else if (st === ST.idle && local.mask) st = ST.walk;
    }
    if (a === null) a = age(p[0], st, now);
    const o = { x: p[1], y: p[2], z: p[3], f: p[4], st, age: a, body: C.body, dark: C.dark, kind: info.cls, w: wt, wr, sh, chg: isMe && local && local.charge >= 0 ? local.charge : p[15], id: p[0] };
    const sx = o.x - S.cam;
    if (isMe) { ctx.strokeStyle = "#ffe066"; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(sx, FLOOR_Y + o.y, 28, 9, 0, 0, Math.PI * 2); ctx.stroke(); }
    if (o.st === ST.slide) { for (let i = 1; i < 4; i++) { ctx.globalAlpha = 0.25 / i; drawFighter({ ...o, x: o.x - o.f * i * 18 }); } ctx.globalAlpha = 1; }
    drawFighter(o);
    const sy = FLOOR_Y + o.y - o.z;
    ctx.textAlign = "center"; ctx.font = "bold 13px sans-serif"; ctx.lineWidth = 3; ctx.strokeStyle = "#0009";
    if (p[5] === ST.down) {
      const left = p[12], fr = left / 15;
      ctx.fillStyle = "#0008"; circle(sx, sy - 70, 20);
      ctx.strokeStyle = "#ff4d4d"; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(sx, sy - 70, 18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * fr); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.font = "bold 14px sans-serif"; ctx.fillText(left, sx, sy - 65);
      ctx.fillStyle = "#ff8080"; ctx.font = "bold 12px sans-serif"; ctx.fillText(isMe ? "ждём помощи…" : "ПОДНИМИ!", sx, sy - 96);
    } else {
      const label = (isMe ? "▼ " : "") + info.name;
      ctx.strokeText(label, sx, sy - 84); ctx.fillStyle = isMe ? "#ffe066" : "#fff"; ctx.fillText(label, sx, sy - 84);
    }
  }

  function drawEnemy(e, now) {
    const [id, t, x, y, z, f, st, hp, mhp, , , , fk] = e;
    if (t >= 20) return drawBoss(e, now);
    const kind = EN_KIND[t];
    if (kind === "crate") return drawCrate(e, now);
    const a = age(id, st, now), size = t === 1 ? 1.35 : t === 8 ? 0.9 : t === 2 ? 0.95 : 1;
    drawFighter({ x, y, z, f, st, age: a, body: EN_COL[t], dark: "#3a2a2a", kind, size, enemy: true, id });
    const sx = x - S.cam, sy = FLOOR_Y + y - z;
    if (st === ST.windup && kind !== "bomber") { ctx.fillStyle = "#ff3b3b"; ctx.font = "bold 26px sans-serif"; ctx.textAlign = "center"; ctx.fillText("!", sx, sy - 84 * size - Math.abs(Math.sin(now / 80)) * 6); }
    if (hp < mhp && st !== ST.dead) {
      ctx.fillStyle = "#0008"; ctx.fillRect(sx - 22, sy - 80 * size, 44, 6);
      ctx.fillStyle = "#ff5a4a"; ctx.fillRect(sx - 21, sy - 79 * size, 42 * hp / mhp, 4);
    }
  }
  const EN_COL = ["#a8673f", "#7b4fa0", "#3f8a9c", "#33405f", "#7f8c99", "#c9503c", "#4f8a4a", "#8a4fa0", "#8c8c92", "#a9703a"];

  function drawCrate(e, now) {
    const [id, , x, y, , , st, hp, mhp] = e, sx = x - S.cam, sy = FLOOR_Y + y;
    if (sx < -60 || sx > VW + 60) return;
    const shake = st === ST.hurt ? Math.sin(now / 20) * 2 : 0;
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(sx, sy, 24, 7, 0, 0, 7); ctx.fill();
    OL = 3; ctx.save(); ctx.translate(sx + shake, sy);
    ctx.fillStyle = "#b8803f"; rr(-22, -42, 44, 42, 4);
    ctx.fillStyle = "#8a5a2a"; rr(-22, -42, 44, 8, 3); rr(-22, -8, 44, 8, 3); ctx.beginPath(); ctx.moveTo(-20, -34); ctx.lineTo(20, -8); ctx.moveTo(20, -34); ctx.lineTo(-20, -8); ctx.lineWidth = 4; ctx.strokeStyle = "#8a5a2a"; ctx.stroke();
    ctx.restore(); OL = 0;
  }

  // Универсальный боец: герой, обычный враг или NPC. Начало координат — ступни.
  function drawFighter(o) {
    const sx = o.x - S.cam, sy = FLOOR_Y + o.y;
    if (sx < -120 || sx > VW + 120) return;
    const s = o.size || 1, sh = 1 - Math.min(o.z, 200) / 300;
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(sx, sy, 24 * s * sh, 7 * s * sh, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save();
    ctx.translate(sx, sy - o.z);
    const dead = o.st === ST.dead, down = o.st === ST.down;
    if (dead) ctx.globalAlpha = clamp(1 - (o.age - 600) / 600, 0, 1);
    if (down || dead) { ctx.translate(0, -8 * s); ctx.rotate(-o.f * Math.PI / 2 * 0.92); }
    if (o.st === ST.slide) { ctx.translate(0, -2); ctx.scale(o.f * s, s * 0.62); ctx.rotate(0.5); }
    else ctx.scale(o.f * s, s);
    if (o.st === ST.hurt) ctx.rotate(-0.25);
    if (o.st === ST.dash) ctx.rotate(0.35);
    if (o.st === ST.pulled) ctx.scale(1.25, 0.85);
    OL = 2.4 / s;
    const flash = o.st === ST.hurt && Math.floor(o.age / 60) % 2 === 0;
    const walk = o.st === ST.walk ? Math.sin(o.x * 0.1) : o.st === ST.dash || o.st === ST.slide ? 0.9 : 0;
    const now = performance.now();
    const crouch = (o.st === ST.windup && (o.kind === "dasher" || o.kind === "bomber")) ? 6 : 0;
    const bob = o.st === ST.idle || o.npc ? Math.sin(now / 250 + o.x + (o.id || 0)) * 1.5 : o.st === ST.walk ? Math.abs(walk) * -2 : 0;
    const big = o.kind === "brute", ky = o.kind;
    // зарядка удара: аура
    if (o.chg > 0) {
      ctx.save(); OL = 0; ctx.globalAlpha = 0.25 + o.chg * 0.1; ctx.fillStyle = o.chg >= 5 ? "#ffe066" : "#fff";
      circle(0, -40, 26 + o.chg * 4 + Math.sin(now / 60) * 2); ctx.restore(); OL = 2.4 / s;
    }
    ctx.fillStyle = o.dark; rr(-11 + walk * 5, -18, 9, 18, 3); rr(2 - walk * 5, -18, 9, 18, 3);
    ctx.fillStyle = flash ? "#fff" : o.kind === "bomber" && o.st === ST.windup && Math.floor(now / 90) % 2 ? "#fff" : o.body;
    const bw = big ? 38 : ky === "bomber" ? 34 : 30;
    rr(-bw / 2, -48 + bob + crouch, bw, 32 - crouch, 10);
    ctx.fillStyle = o.dark; ctx.fillRect(-bw / 2, -24 + bob, bw, 4);
    if (ky === "healer") { ctx.fillStyle = "#e03b3b"; ctx.fillRect(-3, -42 + bob, 6, 16); ctx.fillRect(-8, -37 + bob, 16, 6); }
    const hy = -59 + bob + crouch;
    ctx.fillStyle = flash ? "#fff" : o.enemy || o.npc ? "#d9b48a" : "#ffd7b0"; circle(0, hy, 13);
    const closed = down || dead;
    if (!closed) { ctx.fillStyle = "#fff"; circle(5, hy - 1, 4); }
    ctx.fillStyle = "#1a1a1a"; if (closed) ctx.fillRect(2, hy - 1, 7, 2); else { OL = 0; circle(6.5, hy - 1, 2); OL = 2.4 / s; }
    if (o.enemy) { ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(1, hy - 7); ctx.lineTo(9, hy - 4); ctx.stroke(); }
    accessory(o, hy, now);
    arm(o, bob, now);
    OL = 0; ctx.restore();
  }

  function accessory(o, hy, now) {
    switch (o.kind) {
      case "warrior": ctx.fillStyle = "#b7c0cc"; ctx.beginPath(); ctx.arc(0, hy - 2, 14, Math.PI, 0); ctx.fill(); edge(); ctx.fillStyle = "#e0533d"; rr(-3, hy - 22, 6, 9, 3); break;
      case "mage": ctx.fillStyle = "#3a2f8f"; tri(-15, hy - 6, 4, hy - 40, 15, hy - 6); ctx.fillStyle = "#ffe066"; circle(1, hy - 20, 3); break;
      case "bru": ctx.fillStyle = "#6a4fb5"; tri(-16, hy - 6, 4, hy - 44, 16, hy - 6); ctx.fillStyle = "#fff"; rr(-8, hy + 2, 18, 16, 8); break;
      case "rogue": ctx.fillStyle = "#14402b"; ctx.beginPath(); ctx.arc(0, hy, 15, Math.PI * 0.9, Math.PI * 2.1); ctx.fill(); edge(); ctx.fillStyle = "#1b1b1b"; ctx.fillRect(-2, hy - 4, 14, 5); break;
      case "healer": ctx.fillStyle = "#fff"; ctx.fillRect(-13, hy - 11, 26, 6); ctx.fillStyle = "#e03b3b"; ctx.fillRect(-2, hy - 11, 4, 6); break;
      case "villager": ctx.fillStyle = "#6b4423"; ctx.beginPath(); ctx.arc(0, hy - 3, 14, Math.PI * 1.05, Math.PI * 1.95); ctx.fill(); edge(); break;
      case "grunt": ctx.fillStyle = "#c0392b"; ctx.fillRect(-13, hy - 10, 26, 6); tri(-13, hy - 10, -22, hy - 14, -20, hy - 2); break;
      case "brute": ctx.fillStyle = "#f4ead0"; tri(-10, hy - 10, -16, hy - 26, -4, hy - 12); tri(6, hy - 12, 14, hy - 27, 12, hy - 8); break;
      case "thrower": ctx.fillStyle = "#2d5f6e"; ctx.beginPath(); ctx.arc(0, hy - 3, 13, Math.PI, 0); ctx.fill(); edge(); break;
      case "dasher": ctx.fillStyle = "#14182b"; ctx.fillRect(-13, hy - 4, 26, 9); ctx.fillStyle = "#e0333d"; ctx.fillRect(-13, hy - 12, 26, 5); tri(-13, hy - 12, -28, hy - 8 + Math.sin(now / 100) * 3, -13, hy - 6); break;
      case "shielder": ctx.fillStyle = "#9aa4b0"; ctx.beginPath(); ctx.arc(0, hy - 2, 14, Math.PI, 0); ctx.fill(); edge(); ctx.fillRect(-2, hy - 14, 4, 12); break;
      case "bomber": ctx.fillStyle = "#222"; circle(0, hy - 14, 5); ctx.strokeStyle = "#8a6a2a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, hy - 18); ctx.lineTo(4, hy - 26); ctx.stroke(); ctx.fillStyle = Math.floor(now / 80) % 2 ? "#ffd65a" : "#ff5a1f"; circle(4, hy - 27, 3.5); break;
      case "archer": ctx.fillStyle = "#2f6b3a"; ctx.beginPath(); ctx.arc(0, hy - 2, 14, Math.PI, 0); ctx.fill(); edge(); tri(-14, hy - 2, -24, hy + 8, -10, hy + 6); break;
      case "shaman": ctx.fillStyle = "#e8e0c8"; circle(0, hy - 1, 9); ctx.fillStyle = "#c0392b"; tri(-8, hy - 8, -12, hy - 28, -2, hy - 10); ctx.fillStyle = "#2f8f5a"; tri(2, hy - 10, 8, hy - 30, 10, hy - 8); break;
      case "servant": ctx.fillStyle = "#6f7480"; tri(-12, hy - 6, -6, hy - 18, 0, hy - 8); tri(0, hy - 8, 7, hy - 20, 12, hy - 6); break;
    }
    if (o.sh && !o.enemy) { // щит на левой руке
      ctx.save(); ctx.translate(-4, -36); ctx.fillStyle = ["#a9703a", "#a7b1bd", "#ffb13a", "#7fe0ff"][o.sh - 1]; ell(0, 0, 11, 15);
      ctx.fillStyle = "#fff6"; ell(-3, -4, 3, 6); ctx.restore();
    }
  }

  function weapon(o, ph) {
    const w = o.w, rc = o.wr || 0, glow = [null, "#4aa3ff", "#b46cff", "#ffb13a"][rc];
    if (glow) { ctx.save(); ctx.shadowColor = glow; ctx.shadowBlur = 10; }
    switch (w) {
      case "sword": ctx.fillStyle = ["#dfe6ef", "#cfe6ff", "#e6d2ff", "#fff0c0"][rc]; rr(20, -3, 34, 6, 2); ctx.fillStyle = "#8a6a2a"; rr(18, -8, 4, 16, 1); break;
      case "dagger": ctx.fillStyle = ["#e8eef5", "#cfe6ff", "#e6d2ff", "#fff0c0"][rc]; tri(22, -3, 42, 0, 22, 3); ctx.fillStyle = "#8a6a2a"; rr(18, -5, 4, 10, 1); break;
      case "mace": ctx.fillStyle = "#7a4a22"; rr(20, -2, 24, 4, 1); ctx.fillStyle = ["#c9ced6", "#7fb5ff", "#c99aff", "#ffcf6a"][rc]; circle(46, 0, 8); break;
      case "staff": ctx.fillStyle = "#7a4a22"; rr(18, -2, 36, 4, 1); ctx.fillStyle = ["#8fd3ff", "#6fb0ff", "#c27bff", "#ffd45a"][rc]; circle(56, 0, 7 + (o.chg || 0)); break;
      case "bow": ctx.strokeStyle = ["#8a5a2a", "#4aa3ff", "#b46cff", "#ffb13a"][rc]; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(30, 0, 22, -1.2, 1.2); ctx.stroke(); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5; ctx.beginPath(); const bx = 30 + Math.cos(1.2) * 22, by = Math.sin(1.2) * 22; ctx.moveTo(bx, -by); ctx.lineTo(ph > 0.4 && ph < 1 ? 20 : bx, 0); ctx.lineTo(bx, by); ctx.stroke(); break;
    }
    if (glow) ctx.restore();
  }

  function arm(o, bob, now) {
    const st = o.st, lock = { 3: 260, 4: 500, 8: 600, 13: 500 }[st] || 400, ph = clamp(o.age / lock, 0, 1);
    let ang = 0.5 + Math.sin(now / 300 + o.x) * 0.05;
    if (st === ST.walk) ang = 0.3 + Math.sin(o.x * 0.1) * 0.5;
    if (st === ST.light) ang = -1.3 + ph * 2.2;
    if (st === ST.heavy) ang = ph < 0.4 ? -1.2 - ph * 2.5 : -2.2 + (ph - 0.4) / 0.6 * 3.2;
    if (st === ST.ult) ang = ph * Math.PI * 4;
    if (st === ST.windup) ang = -2.3 + Math.sin(now / 40) * 0.08;
    if (st === ST.rec) ang = 0.9;
    if (st === ST.dash) ang = 1.2;
    if (st === ST.hurt || st === ST.pulled) ang = -2.6;
    if (st === ST.down || st === ST.dead) ang = 1.4;
    if (o.chg > 0 && st !== ST.heavy) ang = -2.0 - o.chg * 0.06; // замах при зарядке
    if (!o.w && (o.kind === "bow")) ang = 0;
    ctx.save(); ctx.translate(4, -40 + bob); ctx.rotate(ang);
    ctx.fillStyle = o.dark; rr(0, -4, 18, 8, 4);
    ctx.fillStyle = o.enemy || o.npc ? "#d9b48a" : "#ffd7b0"; circle(19, 0, 5);
    if (o.w) weapon(o, ph);
    else switch (o.kind) {
      case "grunt": ctx.fillStyle = "#6b4423"; rr(20, -4, 26, 8, 4); break;
      case "brute": ctx.fillStyle = "#d9b48a"; circle(24, 0, 10); break;
      case "thrower": if (st === ST.windup) { ctx.fillStyle = "#7d6e5e"; circle(24, 0, 8); } break;
      case "dasher": ctx.fillStyle = "#cfd6df"; tri(22, -3, 44, 0, 22, 3); break;
      case "shielder": ctx.fillStyle = "#8a93a3"; circle(26, 0, 17); ctx.fillStyle = "#c0c8d2"; circle(26, 0, 7); break;
      case "archer": ctx.strokeStyle = "#6b4423"; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(26, 0, 18, -1.2, 1.2); ctx.stroke(); break;
      case "shaman": ctx.fillStyle = "#7a4a22"; rr(20, -2, 34, 4, 1); ctx.fillStyle = st === ST.windup ? "#9dff9d" : "#2f8f5a"; circle(56, 0, 7 + (st === ST.windup ? 3 : 0)); break;
      case "servant": ctx.fillStyle = "#8c8c92"; circle(24, 0, 9); break;
      case "bru": ctx.fillStyle = "#7a4a22"; rr(18, -2, 36, 4, 1); ctx.fillStyle = "#8fd3ff"; circle(56, 0, 6); break;
    }
    ctx.restore();
    if ((st === ST.light || st === ST.heavy) && ph > 0.15 && ph < 0.75 && o.w !== "bow" && o.w !== "staff") {
      ctx.strokeStyle = `rgba(255,255,255,${0.8 - ph})`; ctx.lineWidth = st === ST.heavy ? 7 : 4; ctx.beginPath(); ctx.arc(8, -40 + bob, st === ST.heavy ? 54 : 44, -1.2, 0.9); ctx.stroke();
    }
    if (st === ST.ult) { ctx.strokeStyle = `rgba(255,224,102,${1 - ph})`; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(0, -35, 30 + ph * 60, 0, Math.PI * 2); ctx.stroke(); }
  }

  // ===================== Боссы =====================
  function drawBoss(e, now) {
    const [id, t, x, y, z, f, st, hp, mhp, ph, at, ap, fk, intro] = e;
    const sx = x - S.cam, sy = FLOOR_Y + y;
    if (sx < -260 || sx > VW + 260) return;
    const dead = st === ST.dead, a = age(id, st, now), p = ap / 100;
    const o = { t, f, ph, at, p, now, dead, a, fk, id, st, z };
    ctx.save();
    if (!fk) { ctx.fillStyle = "rgba(0,0,0,.3)"; const sh = 1 - Math.min(z, 200) / 320; ctx.beginPath(); ctx.ellipse(sx, sy, 80 * sh, 16 * sh, 0, 0, 7); ctx.fill(); }
    ctx.translate(sx, sy - z);
    if (fk) ctx.globalAlpha = 0.8 + Math.sin(now / 70) * 0.12;
    if (dead) { ctx.globalAlpha = clamp(1 - (a - 1500) / 1200, 0, 1); ctx.translate((Math.random() - 0.5) * 6, 0); }
    if (intro) ctx.translate(0, Math.sin(now / 40) * 1.5);
    OL = 3;
    if (t === 20) golem(o); else if (t === 21) griffin(o); else leech(o);
    OL = 0; ctx.restore();
    const hurtFlash = false; void hurtFlash;
  }

  function golem(o) {
    const { f, ph, at, p, now, dead } = o, s = 2.7;
    ctx.scale(f * s, s);
    OL = 3 / s * 1.0;
    const rage = ph === 3, walk = o.st === ST.walk ? Math.sin(now / 160) : 0;
    const stone = rage ? "#a7676a" : "#8f94a3", dark = rage ? "#6b3a3d" : "#6b7080", glow = rage ? "#ff3b3b" : ph === 2 ? "#ffb13a" : "#7fe0ff";
    if (rage) ctx.translate(Math.sin(now / 30) * 0.6, 0);
    let squash = 0;
    if (at === AT.slam) squash = p > 0.95 ? 5 : 0;
    ctx.translate(0, squash);
    ctx.fillStyle = dark; rr(-22 + walk * 6, -26, 18, 26, 4); rr(4 - walk * 6, -26, 18, 26, 4);
    ctx.fillStyle = stone; rr(-30, -64, 60, 44, 8);
    ctx.fillStyle = dark; rr(-30, -30, 60, 8, 3); ctx.fillStyle = "#6b4423"; rr(-30, -26, 60, 7, 2);
    for (const [bx, by, bw, bh] of [[-26, -60, 22, 14], [2, -58, 24, 18], [-24, -44, 20, 12], [4, -38, 22, 10]]) { ctx.fillStyle = "#a3a8b8"; rr(bx, by, bw, bh, 3); }
    if (ph >= 2) { ctx.strokeStyle = glow; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-10, -62); ctx.lineTo(-4, -50); ctx.lineTo(-12, -40); ctx.moveTo(12, -60); ctx.lineTo(6, -48); ctx.stroke(); }
    ctx.fillStyle = stone; rr(-15, -86, 30, 24, 6);
    ctx.fillStyle = "#ffd23a"; ctx.beginPath(); ctx.arc(0, -84, 17, Math.PI, 0); ctx.fill(); edge(); rr(-20, -86, 40, 6, 3); // каска строителя
    ctx.fillStyle = glow; OL = 0; rr(2, -78, 8, 5, 2); rr(-9, -78, 6, 5, 2); OL = 3 / s;
    // руки
    const armPose = (front) => {
      let ang = 0.5 + Math.sin(now / 400) * 0.06 + (front ? 0 : 0.2);
      let ext = 0;
      if (front) {
        if (at === AT.slam) ang = p < 0.8 ? -2.6 * (p / 0.8) - 0.2 : -2.8 + (p - 0.8) / 0.2 * 4.4;
        else if (at === AT.rock) { ang = -2.4; ext = 1; }
        else if (at === AT.summon) ang = -2.5 + Math.sin(now / 60) * 0.1;
        else if (at === AT.roar) ang = -1.6;
      } else if (at === AT.summon || at === AT.roar) ang = -2.2;
      ctx.save(); ctx.translate(front ? 26 : -26, -58); ctx.rotate(ang);
      ctx.fillStyle = dark; rr(-7, -2, 38, 16, 7);
      ctx.fillStyle = stone; circle(36, 7, 15);
      if (ext) { ctx.fillStyle = "#7d7a72"; circle(40, -10, 14); ctx.fillStyle = "#a09c92"; circle(36, -14, 5); }
      ctx.restore();
    };
    armPose(false); armPose(true);
    if (at === AT.summon) { ctx.strokeStyle = glow; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, 0, 40 + p * 40, 8, 0, 0, 7); ctx.stroke(); }
    if (rage && !dead) { OL = 0; ctx.fillStyle = "rgba(255,70,50,.18)"; circle(0, -44, 62 + Math.sin(now / 80) * 4); }
  }

  function griffin(o) {
    const { f, ph, at, p, now, dead } = o, s = 2.5;
    ctx.scale(f * s, s); OL = 3 / s;
    const air = o.z > 20, flap = air ? Math.sin(now / 90) : at === AT.tired ? -0.2 : Math.sin(now / 300) * 0.15;
    const ground = ph === 3, fur = "#d9a35a", furD = "#a86f2e", feather = "#cfd8e8", wing = ground ? "#7a5a8a" : "#6f86b0";
    let bodyAng = 0;
    if (at === AT.dive && p > 0.7) bodyAng = 0.6; else if (at === AT.stomp) bodyAng = -0.5 * Math.sin(p * Math.PI);
    ctx.rotate(bodyAng);
    // хвост
    ctx.fillStyle = furD; ctx.beginPath(); ctx.moveTo(-28, -32); ctx.quadraticCurveTo(-52, -40 + Math.sin(now / 200) * 4, -50, -12); ctx.lineTo(-44, -18); ctx.quadraticCurveTo(-42, -32, -26, -26); ctx.fill(); edge();
    circle(-50, -12, 6);
    // задние лапы и передние
    ctx.fillStyle = furD; rr(-24, -22, 12, 22, 4); rr(2, -22, 12, 22, 4);
    // крыло (дальнее)
    const wa = -0.9 + flap * 0.9 + (at === AT.dive ? 1.2 : 0);
    ctx.save(); ctx.translate(-4, -48); ctx.rotate(wa - 0.2); ctx.fillStyle = "#566a92"; poly([0, 0, -40, -50, -10, -66, 24, -44, 30, 0]); ctx.restore();
    // торс
    ctx.fillStyle = fur; ell(-4, -38, 34, 20);
    ctx.fillStyle = furD; ell(-4, -28, 28, 8);
    // грудь, голова орла
    ctx.fillStyle = feather; circle(26, -52, 16);
    ctx.fillStyle = fur; rr(16, -48, 18, 22, 6);
    ctx.fillStyle = "#fff"; circle(26, -58, 13);
    ctx.fillStyle = "#ffcf3a"; poly([34, -60, 54, -54, 34, -48]);
    ctx.fillStyle = "#fff"; OL = 0; circle(28, -62, 4); ctx.fillStyle = ground || ph === 2 ? "#ff3b3b" : "#222"; circle(29, -62, 2); OL = 3 / s;
    if (at === AT.claw) { const k = Math.sin(p * Math.PI); ctx.save(); ctx.translate(22, -26); ctx.rotate(-1 + k * 1.8); ctx.fillStyle = furD; rr(0, -4, 34, 9, 4); ctx.fillStyle = "#fff"; tri(34, -5, 44, 0, 34, 5); ctx.restore(); }
    else { ctx.fillStyle = furD; rr(14, -24, 12, 24, 4); }
    // крыло (ближнее)
    ctx.save(); ctx.translate(-2, -52); ctx.rotate(wa); ctx.fillStyle = wing; poly([0, 0, -46, -58, -14, -80, 30, -58, 38, 0]);
    ctx.fillStyle = "#fff4"; OL = 0; poly([0, -4, -30, -48, -10, -64, 18, -46]); OL = 3 / s; ctx.restore();
    if (ph >= 2 && !dead) { // электричество
      OL = 0; ctx.strokeStyle = `rgba(255,236,90,${0.5 + Math.sin(now / 40) * 0.4})`; ctx.lineWidth = 2;
      for (let i = 0; i < 3; i++) { const a = now / 200 + i * 2.1; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 30, -40 + Math.sin(a) * 22); ctx.lineTo(Math.cos(a + 0.4) * 52, -40 + Math.sin(a + 0.4) * 36 + 6); ctx.lineTo(Math.cos(a + 0.8) * 40, -40 + Math.sin(a + 0.8) * 30); ctx.stroke(); }
    }
    if (at === AT.tired) { OL = 0; ctx.fillStyle = "#fff"; ctx.font = "bold 14px sans-serif"; ctx.fillText("💤", 20, -86); }
  }

  function leech(o) {
    const { f, ph, at, p, now, dead, fk } = o, s = 2.4;
    ctx.scale(f * s, s); OL = 3 / s;
    const poison = ph === 3, body = poison ? "#4f7a3a" : "#5a3f7a", belly = poison ? "#9ac96a" : "#a98ad0";
    const sway = Math.sin(now / 300) * 4;
    let lunge = 0, mouth = 0.4, up = 0;
    if (at === AT.tongue) { mouth = 1; lunge = -p * 6; up = 4; } else if (at === AT.tongueOut) { mouth = 1; lunge = 8; }
    else if (at === AT.chomp) { lunge = p > 0.7 ? 12 : -4; mouth = p > 0.7 ? 0.1 : 1; }
    else if (at === AT.spit) { mouth = 0.8; up = -3; } else if (at === AT.split) ctx.globalAlpha *= 0.6 + Math.abs(Math.sin(now / 50)) * 0.4;
    // хвост-тело сегментами
    for (let i = 7; i >= 0; i--) {
      const bx = -i * 15 - 6, by = -14 - Math.sin(i * 0.9 + now / 400) * 3, r = 15 - i * 1.1;
      ctx.fillStyle = i % 2 ? body : "#6a4f8a"; circle(bx, by, r);
    }
    ctx.fillStyle = body; ell(0, -34 + sway * 0.2 - up, 24, 32, 0.15);
    ctx.fillStyle = belly; ell(8, -30, 13, 24, 0.15);
    for (let i = 0; i < 4; i++) { ctx.strokeStyle = "#0004"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(8, -50 + i * 10, 12, -1, 1); ctx.stroke(); }
    // голова с круглой пастью
    const hx = 18 + lunge, hy = -58 - up + sway * 0.2;
    ctx.fillStyle = body; circle(hx, hy, 22);
    ctx.fillStyle = "#2a0f2e"; ell(hx + 8, hy + 3, 10, 6 + mouth * 9);
    ctx.fillStyle = "#fff"; for (let i = 0; i < 6; i++) { const a = -1.2 + i * 0.5; tri(hx + 8 + Math.cos(a) * 9, hy + 3 + Math.sin(a) * (6 + mouth * 9), hx + 8 + Math.cos(a) * 4, hy + 3 + Math.sin(a) * (3 + mouth * 4), hx + 8 + Math.cos(a + 0.2) * 9, hy + 3 + Math.sin(a + 0.2) * (6 + mouth * 9)); }
    if (at === AT.tongue || at === AT.tongueOut) { // язык
      const len = at === AT.tongueOut ? 580 / s : (p * 0.6) * 60;
      ctx.strokeStyle = "#e0507a"; ctx.lineWidth = 8; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(hx + 12, hy + 4); ctx.lineTo(hx + 12 + len, hy + 4 + Math.sin(now / 40) * (at === AT.tongueOut ? 0 : 2)); ctx.stroke();
      ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke(); ctx.lineCap = "butt"; ctx.fillStyle = "#ff7a9a"; circle(hx + 12 + len, hy + 4, 6);
    }
    if (at === AT.spit) { ctx.fillStyle = "#9eff5a"; circle(hx + 22 + p * 10, hy - 6, 5 + p * 5); }
    ctx.fillStyle = "#fff"; OL = 0; circle(hx - 2, hy - 12, 6); circle(hx + 10, hy - 14, 5); ctx.fillStyle = poison ? "#ff3b3b" : "#222"; circle(hx, hy - 12, 3); circle(hx + 11, hy - 14, 2.5); OL = 3 / s;
    // корона
    ctx.fillStyle = "#ffd23a"; poly([hx - 14, hy - 18, hx - 12, hy - 36, hx - 6, hy - 26, hx, hy - 40, hx + 6, hy - 26, hx + 12, hy - 36, hx + 14, hy - 18]);
    ctx.fillStyle = "#e0333d"; circle(hx, hy - 24, 3);
    if (poison && !fk && !dead) { OL = 0; ctx.fillStyle = "rgba(150,255,90,.18)"; circle(0, -40, 60 + Math.sin(now / 100) * 3); }
  }

  // ===================== Снаряды, лут, зоны, эффекты =====================
  function drawBolt(b, now) {
    const [, kind, x, y, z, dir] = b, sx = x - S.cam, sy = FLOOR_Y + y - z;
    ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.beginPath(); ctx.ellipse(sx, FLOOR_Y + y, 10, 3, 0, 0, Math.PI * 2); ctx.fill();
    if (kind === 8) { // ударная волна по земле — перепрыгни
      const g = ctx.createLinearGradient(sx - 20 * dir, 0, sx + 20 * dir, 0); g.addColorStop(0, "rgba(255,220,120,0)"); g.addColorStop(1, "rgba(255,200,80,.85)");
      ctx.fillStyle = g; ctx.fillRect(Math.min(sx, sx - 60 * dir), FLOOR_Y - 6, 60, 150); ctx.fillStyle = "#fff8"; ctx.fillRect(sx - 3, FLOOR_Y - 6, 6, 150); return;
    }
    OL = 2;
    if (kind === 2 || kind === 6) { const r = kind === 6 ? 24 : 8; ctx.save(); ctx.translate(sx, sy); ctx.rotate(now / 120); ctx.fillStyle = "#7d6e5e"; circle(0, 0, r); ctx.fillStyle = "#9c8c7a"; OL = 0; circle(-r * 0.3, -r * 0.3, r * 0.35); ctx.restore(); OL = 0; return; }
    if (kind === 3 || kind === 4 || kind === 5) {
      const L = kind === 4 ? 46 : 30; ctx.save(); ctx.translate(sx, sy); ctx.scale(dir, 1);
      ctx.strokeStyle = kind === 5 ? "#6b4423" : "#8a5a2a"; ctx.lineWidth = kind === 4 ? 4 : 3; ctx.beginPath(); ctx.moveTo(-L, 0); ctx.lineTo(0, 0); ctx.stroke();
      ctx.fillStyle = kind === 4 ? "#fff" : "#cfd6df"; OL = 0; tri(0, -5, 12, 0, 0, 5);
      ctx.fillStyle = kind === 5 ? "#c0392b" : "#fff"; tri(-L, -4, -L - 8, 0, -L, 4);
      if (kind === 4) { ctx.globalAlpha = 0.35; ctx.fillStyle = "#ffe066"; ell(-L / 2, 0, L, 8); }
      ctx.restore(); OL = 0; return;
    }
    const r = kind === 1 ? 13 : 7, col = kind === 1 ? "#c27bff" : "#8fd3ff";
    OL = 0; ctx.globalAlpha = 0.35; ctx.fillStyle = col; circle(sx, sy, r * 1.9 + Math.sin(now / 50) * 2); ctx.globalAlpha = 1; ctx.fillStyle = col; circle(sx, sy, r); ctx.fillStyle = "#fff"; circle(sx, sy, r * 0.45);
  }

  function drawLoot(it, now) {
    const [id, k, x, y, z, sub] = it, sx = x - S.cam;
    if (sx < -40 || sx > VW + 40) return;
    const bob = z === 0 ? Math.sin(now / 200 + id) * 2 : 0, sy = FLOOR_Y + y - z - 8 + bob;
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(sx, FLOOR_Y + y, 8, 3, 0, 0, Math.PI * 2); ctx.fill();
    if (k === 0) { ctx.fillStyle = "#b8860b"; circle(sx, sy, 8); ctx.fillStyle = "#ffd65a"; circle(sx, sy, 6); ctx.fillStyle = "#fff8"; circle(sx - 2, sy - 2, 2); }
    else if (k === 1) { ctx.fillStyle = "#cfe8ff"; rr(sx - 3, sy - 16, 6, 6, 2); ctx.fillStyle = "#e0333d"; circle(sx, sy - 3, 8); ctx.fillStyle = "#fff9"; circle(sx - 3, sy - 6, 2); }
    else {
      const r = k === 2 ? sub & 3 : sub, icon = k === 2 ? G.WICON[G.WLIST[sub >> 2]] : "🛡️";
      ctx.save(); ctx.globalAlpha = 0.5 + Math.sin(now / 160) * 0.2; ctx.fillStyle = G.RAR_COL[r]; ctx.beginPath(); ctx.arc(sx, sy - 6, 20, 0, 7); ctx.fill(); ctx.restore();
      ctx.fillStyle = G.RAR_COL[r]; OL = 2; circle(sx, sy - 6, 13); OL = 0; ctx.font = "16px sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.fillText(icon, sx, sy);
    }
  }

  function drawZones(zn, now) {
    for (const [type, x, y, a, b, fr] of zn) {
      const sx = x - S.cam, sy = FLOOR_Y + y;
      if (type === 1) {
        ctx.fillStyle = `rgba(255,60,40,${0.1 + fr * 0.22})`; ctx.strokeStyle = `rgba(255,70,50,${0.6 + fr * 0.4})`; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(sx, sy, a, a * 0.42, 0, 0, 7); ctx.fill(); ctx.stroke();
        ctx.fillStyle = `rgba(255,90,60,${0.25 + fr * 0.3})`; ctx.beginPath(); ctx.ellipse(sx, sy, a * fr, a * 0.42 * fr, 0, 0, 7); ctx.fill();
      } else if (type === 2) {
        const x0 = Math.min(sx, sx + a), w = Math.abs(a);
        ctx.fillStyle = `rgba(255,60,40,${0.1 + fr * 0.25})`; ctx.fillRect(x0, sy - b, w, b * 2);
        ctx.strokeStyle = "rgba(255,70,50,.9)"; ctx.lineWidth = 2; ctx.strokeRect(x0, sy - b, w, b * 2);
        ctx.fillStyle = `rgba(255,90,60,${0.2 + fr * 0.3})`; ctx.fillRect(a >= 0 ? sx : sx + a * fr, sy - b, w * fr, b * 2);
      } else if (type === 3) {
        ctx.fillStyle = `rgba(120,255,140,${0.16 + Math.sin(now / 200) * 0.05})`; ctx.strokeStyle = "rgba(150,255,170,.9)"; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(sx, sy, a, a * 0.6, 0, 0, 7); ctx.fill(); ctx.stroke();
      } else if (type === 5) {
        ctx.setLineDash([8, 8]); ctx.strokeStyle = `rgba(150,255,170,${0.3 + fr * 0.6})`; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(sx, sy, a, a * 0.6, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }

  function bgOverlay(now, ex) { // молнии-гроза и яд
    if (ex[1] > 0) { ctx.fillStyle = `rgba(20,20,60,${0.15 + ex[1] / 100 * 0.35})`; ctx.fillRect(0, 0, VW, VH); }
    if (ex[0]) {
      ctx.fillStyle = `rgba(110,200,60,${0.1 + Math.sin(now / 400) * 0.03})`; ctx.fillRect(0, FLOOR_Y - 26, VW, VH);
      for (let i = 0; i < 8; i++) { const bx = (i * 131 + now / 12) % VW, by = FLOOR_Y + ((i * 53 + now / 20) % 150); ctx.fillStyle = "rgba(190,255,120,.45)"; ctx.beginPath(); ctx.arc(bx, by, 3 + (i % 3), 0, 7); ctx.fill(); }
    }
  }

  G.art = { drawBackground, drawForeground, drawExit, drawRoomDeco, drawProps, drawNpc, drawPlayer, drawEnemy, drawBolt, drawLoot, drawZones, bgOverlay, circle, rr, ell, setOL: (v) => { OL = v; } };
})();
