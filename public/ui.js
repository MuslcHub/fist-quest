"use strict";
// Интерфейс поверх канваса: рюкзак/магазин (пергамент как в референсе), карта, диалоги, подсказки.
(() => {
  const $ = (s) => document.querySelector(s);
  const U = (G.ui = { bag: [], eq: [null, null], gold: 0, pots: 0, shop: [], tab: "bag", sel: null, node: { type: "fight" }, run: { done: [0, 0, 0], loop: 0 }, npcs: [], done: new Set(), cur: null });
  const send = (m) => G.send && G.send(m);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

  // ---------- Рюкзак и магазин ----------
  U.updateInv = (m) => { U.bag = m.bag; U.eq = m.eq; U.gold = m.gold; U.pots = m.pots; if (U.sel && U.sel.src === "bag" && !U.bag[U.sel.i]) U.sel = null; if (!$("#panel").classList.contains("hidden")) render(); };
  U.setShop = (rows) => { U.shop = rows; if (!$("#panel").classList.contains("hidden")) render(); };
  U.openPanel = (tab) => { U.tab = tab === "shop" && U.node.type === "shop" ? "shop" : "bag"; U.sel = null; $("#panel").classList.remove("hidden"); render(); };
  U.closePanel = () => $("#panel").classList.add("hidden");
  U.togglePanel = (tab) => ($("#panel").classList.contains("hidden") ? U.openPanel(tab) : U.closePanel());

  const slot = (it, src, i, extra) => {
    const sel = U.sel && U.sel.src === src && U.sel.i === i ? " sel" : "";
    if (!it) return `<div class="slot empty"></div>`;
    return `<button class="slot r${it[2]}${sel}" data-src="${src}" data-i="${i}">${G.itemIcon(it)}${extra || ""}</button>`;
  };
  function shopItem(r) { // [k, t, r, price, left]
    if (r[0] === "p") return { name: "Зелье лечения", icon: "🧪", stat: "+45 HP тебе или союзнику (кинь, нажав на его карточку)", price: r[3], rar: 0 };
    if (r[0] === "h") return { name: "Костёр отряда", icon: "🔥", stat: "Лечит всех живых союзников на 50% HP", price: r[3], rar: 1 };
    const it = [r[0], r[1], r[2]];
    return { name: G.itemName(it), icon: G.itemIcon(it), stat: G.itemStat(it), price: r[3], rar: r[2], it };
  }
  function render() {
    const inShop = U.node.type === "shop", S = G.S, me = S.srv;
    const w = U.eq[0], s = U.eq[1];
    const cls = G.CLS[S.cls] || G.CLS.warrior;
    const atk = w ? Math.round(G.W[G.WLIST[w[1]]].l * G.RAR_MUL[w[2]] * G.CLS_ATK[S.cls]) : 0;
    const left = `
      <div class="hero"><div class="avatar" style="background:${cls.body}">${cls.icon}</div><div><b>${esc(S.name)}</b><br><small>${cls.name} · Ур. ${Math.max(1, Math.floor((S.stageN || 1) / 2))}</small></div></div>
      <div class="stats"><span>⚔️ ${atk}</span><span>🛡️ ${s ? Math.round(G.SHIELD_DEF[s[2]] * 100) : 0}%</span><span>❤️ ${me ? me[7] : "?"}</span><span>🧪 ${U.pots}</span></div>
      <div class="eqrow">${w ? `<button class="slot big r${w[2]}" title="Оружие">${G.itemIcon(w)}</button>` : `<div class="slot big empty"></div>`}${s ? `<button class="slot big r${s[2]}" title="Щит">${G.itemIcon(s)}</button>` : `<div class="slot big empty">🛡️</div>`}</div>
      <div class="eqnames">${w ? esc(G.itemName(w)) : ""}${s ? "<br>" + esc(G.itemName(s)) : "<br><i>без щита</i>"}</div>
      <div class="gold"><span class="coin">💀</span> ${U.gold}</div>`;
    let grid = "";
    if (U.tab === "shop") {
      for (let i = 0; i < 6; i++) { const r = U.shop[i]; if (!r) { grid += `<div class="slot empty"></div>`; continue; } const si = shopItem(r); grid += `<button class="slot r${si.rar}${U.sel && U.sel.src === "shop" && U.sel.i === i ? " sel" : ""}${r[4] <= 0 ? " sold" : ""}" data-src="shop" data-i="${i}">${si.icon}<em>${r[4] > 0 ? si.price + "💰" : "—"}</em></button>`; }
    } else for (let i = 0; i < 12; i++) grid += slot(U.bag[i], "bag", i);
    let detail = `<div class="dmuted">Выбери предмет</div>`;
    if (U.sel) {
      if (U.sel.src === "bag" && U.bag[U.sel.i]) {
        const it = U.bag[U.sel.i], cur = it[0] === "w" ? w : s;
        detail = `<div class="dname" style="color:${G.RAR_COL[it[2]]}">${G.itemIcon(it)} ${esc(G.itemName(it))}</div><div>${esc(G.itemStat(it))}</div><small>${it[0] === "w" ? esc(G.WDESC[G.WLIST[it[1]]]) : "Щит держит удары спереди лучше."}</small>${cur ? `<small class="cmp">Сейчас: ${esc(G.itemStat(cur))}</small>` : ""}
          <div class="dbtns"><button class="pbtn go" data-act="equip">Надеть</button>${inShop ? `<button class="pbtn" data-act="sell">Продать за ${Math.floor(G.itemPrice(it) / 2)}💰</button>` : ""}</div>`;
      } else if (U.sel.src === "shop" && U.shop[U.sel.i]) {
        const r = U.shop[U.sel.i], si = shopItem(r);
        detail = `<div class="dname" style="color:${G.RAR_COL[si.rar]}">${si.icon} ${esc(si.name)}</div><div>${esc(si.stat)}</div>${si.it ? `<small>${esc(G.WDESC[G.WLIST[si.it[1]]] || "")}</small>` : ""}
          <div class="dbtns"><button class="pbtn go" data-act="buy" ${r[4] <= 0 || U.gold < si.price ? "disabled" : ""}>${r[4] <= 0 ? "Распродано" : "Купить за " + si.price + "💰"}</button></div>`;
      }
    }
    $("#panel").innerHTML = `<div class="book"><div class="pleft">${left}</div><div class="pright">
      <div class="tabs"><button class="tab ${U.tab === "bag" ? "on" : ""}" data-tab="bag">🎒 Рюкзак ${U.bag.length}/12</button>${inShop ? `<button class="tab ${U.tab === "shop" ? "on" : ""}" data-tab="shop">🛒 Магазин</button>` : ""}</div>
      <div class="grid">${grid}</div><div class="detail">${detail}</div></div><button id="pok" class="okbtn">OK</button></div>`;
  }
  $("#panel").addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.id === "pok") return U.closePanel();
    if (t.dataset.tab) { U.tab = t.dataset.tab; U.sel = null; return render(); }
    if (t.dataset.src) { U.sel = { src: t.dataset.src, i: +t.dataset.i }; return render(); }
    if (t.dataset.act === "equip") { send("i" + U.sel.i); U.sel = null; }
    if (t.dataset.act === "sell") { send("x" + U.sel.i); U.sel = null; }
    if (t.dataset.act === "buy") send("b" + U.sel.i);
  });

  // ---------- Карта мира ----------
  const ROUTE = ["⚔️", "💬", "⚔️", "🛒", "⚔️", "🔥", "💀"];
  U.showMap = () => {
    const { node, run } = U, rows = ["🏰 Древний город", "⛰️ Высокая гора", "🌿 Болото"];
    let h = `<div class="book map"><div class="mtitle">Карта Эльдории · круг ${run.loop + 1}</div><div class="mrows">`;
    for (let b = 0; b < 3; b++) {
      h += `<div class="mrow ${run.done[b] ? "cleared" : ""}"><div class="mname">${rows[b]}${run.done[b] ? " ✔" : ""}</div><div class="mpath">`;
      for (let i = 0; i < 7; i++) {
        const here = node.b === b && node.i === i + 1 && node.type !== "fork" && node.sc !== "prologue" && node.sc !== "finale";
        const past = run.done[b] || (node.b === b && node.i > i + 1 && node.type !== "fork");
        h += `<span class="mnode ${here ? "here" : ""} ${past ? "past" : ""}">${ROUTE[i]}</span>${i < 6 ? '<i class="mline"></i>' : ""}`;
      }
      h += `</div></div>`;
    }
    const at = node.type === "fork" ? "У Алтаря Сердца" : node.sc === "prologue" ? "У ворот Эльдории" : node.sc === "finale" ? "У Алтаря: Сердце собрано!" : `${G.BIOMES[node.b]}: ${["", "бой", "история", "бой", "магазин", "бой", "привал", "босс"][node.i]}`;
    h += `</div><div class="mlegend">⚔️ бой · 💬 история · 🛒 магазин · 🔥 привал · 💀 босс · Ты здесь: <b>${esc(at)}</b></div><button class="okbtn" id="mok">OK</button></div>`;
    $("#mappanel").innerHTML = h; $("#mappanel").classList.remove("hidden");
  };
  U.closeMap = () => $("#mappanel").classList.add("hidden");
  U.toggleMap = () => ($("#mappanel").classList.contains("hidden") ? U.showMap() : U.closeMap());
  $("#mappanel").addEventListener("click", (e) => { if (e.target.closest("#mok") || e.target.id === "mappanel") U.closeMap(); });

  // ---------- Диалоги ----------
  U.setScene = (node, run) => {
    U.node = node; U.run = run; U.done = new Set(); U.cur = null; U.npcs = G.sceneNPCs(node, run);
    U.closePanel(); U.closeMap(); $("#dlg").classList.add("hidden");
    $("#btn-shop").classList.toggle("hidden", node.type !== "shop");
    if (node.type === "fork" || node.sc === "prologue") setTimeout(() => node.sc === "prologue" ? 0 : U.showMap(), 600);
  };
  const showLine = () => {
    const c = U.cur, n = c.n;
    $("#dlg").classList.remove("hidden");
    $("#dlg").innerHTML = `<div class="dface">${n.icon}</div><div class="dbody"><b>${esc(n.who)}</b><p>${esc(n.lines[c.i])}</p><small>${c.i + 1}/${n.lines.length} · нажми, чтобы дальше ▸</small></div>`;
    c.t = performance.now();
  };
  const next = () => {
    const c = U.cur; if (!c) return;
    c.i++;
    if (c.i >= c.n.lines.length) { U.done.add(c.n.id); c.n.done = true; U.cur = null; $("#dlg").classList.add("hidden"); if (c.n.shop) U.openPanel("shop"); return; }
    showLine();
  };
  U.advance = () => next();
  $("#dlg").addEventListener("pointerdown", (e) => { e.preventDefault(); next(); });
  U.tickDlg = (x, now) => {
    if (U.cur) {
      if (Math.abs(x - U.cur.n.x) > 260) { U.cur = null; $("#dlg").classList.add("hidden"); }
      else if (now - U.cur.t > 4200) next();
      return;
    }
    for (const n of U.npcs) if (!U.done.has(n.id) && Math.abs(x - n.x) < 120) { U.cur = { n, i: 0, t: now }; showLine(); return; }
  };

  // ---------- Мелочи ----------
  let toastT = 0;
  U.toast = (s) => { const t = $("#toast"); t.textContent = s; t.classList.remove("hidden"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add("hidden"), 2200); };
  U.setPause = (names, portrait) => {
    $("#rotate").classList.toggle("hidden", !portrait);
    const box = $("#pausebox");
    const others = names;
    box.classList.toggle("hidden", portrait || !others.length);
    if (others.length) box.innerHTML = `⏸ <b>Пауза.</b> ${esc(others.join(", "))} — вертикальный экран. Игра продолжится, когда повернёт горизонтально или выйдет.`;
  };
})();
