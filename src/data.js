// Общие данные и таблицы баланса (сервер).
export const DEPTH = 140, GRAV = 1400, DOWN_TIME = 15, EXIT_ZONE = 110, MAX_PLAYERS = 4;
// Плавающий тик (экономия лимитов Cloudflare)
export const TICK_FAST = 15, TICK_CALM = 4, CALM_AFTER_MS = 700, SLEEP_AFTER_MS = 12000;
export const CLEANUP_AFTER_MS = 30 * 60 * 1000, MAX_STEP = 0.07;
export const SHOP_X = 650, DOOR_X = [1350, 1580, 1810], DOOR_HW = 85;
export const MAX_BAG = 12, MAX_POTS = 5;

// ---------- Классы: статы и стартовое снаряжение. Оружие НЕ привязано к классу ----------
export const CLASSES = {
  warrior: { hp: 170, spd: 150, armor: 0.8, atk: 1.05, weapon: "sword", shield: 0 },
  mage:    { hp: 95,  spd: 155, armor: 1,   atk: 1.1,  weapon: "staff", shield: -1 },
  rogue:   { hp: 110, spd: 215, armor: 1,   atk: 1,    weapon: "dagger", shield: -1 },
  healer:  { hp: 120, spd: 160, armor: 0.9, atk: 0.95, weapon: "mace", shield: -1 },
};
export const WLIST = ["sword", "dagger", "mace", "staff", "bow"];
// l/h — урон лёгкого/полностью заряженного (база) удара, lock — длительность взмаха, mv — скорость ходьбы во время удара
export const WEAPONS = {
  sword:  { l: 12, h: 26, rng: 68, lock: 0.28, hitAt: 0.09, mv: 0.7,  kb: 100, hkb: 340, lunge: 150, hlunge: 240, hlock: 0.5 },
  dagger: { l: 8,  h: 17, rng: 54, lock: 0.18, hitAt: 0.05, mv: 0.85, kb: 70,  hkb: 230, lunge: 170, hlunge: 340, hlock: 0.4 },
  mace:   { l: 11, h: 30, rng: 62, lock: 0.34, hitAt: 0.12, mv: 0.6,  kb: 130, hkb: 400, lunge: 110, hlunge: 170, hlock: 0.6 },
  staff:  { ranged: 1, l: 10, h: 24, lock: 0.3,  hitAt: 0.1,  mv: 0.75, hlock: 0.5,  kind: 0, hkind: 1, spd: 560, hspd: 380, lunge: -50, hlunge: -80 },
  bow:    { ranged: 1, l: 9,  h: 26, lock: 0.26, hitAt: 0.08, mv: 0.8,  hlock: 0.45, kind: 3, hkind: 4, spd: 760, hspd: 900, lunge: -40, hlunge: -90 },
};
export const RAR = [1, 1.25, 1.55, 1.9];            // множитель урона по редкости
export const SHIELD_DEF = [0.12, 0.2, 0.28, 0.36];  // снижение урона щитом
export const TAP_MAX = 0.26, CHARGE_FULL = 1.0;     // тап < 0.26 с — обычный удар, дальше — заряженный

export const ST = { idle: 0, walk: 1, light: 3, heavy: 4, hurt: 6, down: 7, ult: 8, windup: 9, dead: 10, rec: 12, slide: 13, dash: 14, pulled: 15 };
export const FX = { dmg: 1, crit: 2, heal: 3, revive: 4, coin: 5, down: 6, ult: 7, pot: 8, whoosh: 9, item: 10, block: 11, boom: 12, zap: 13, slam: 14, pop: 15 };
export const ATK = { slam: 1, rock: 2, summon: 3, dive: 4, claw: 5, storm: 6, bolts: 7, stomp: 8, tongue: 9, chomp: 10, spit: 11, split: 12, tired: 13, roar: 14, tongueOut: 15 };

// ---------- Враги ----------
export const ENEMY = {
  grunt:    { t: 0, hp: 55,  spd: 95,  dmg: 8,  rng: 52,  wind: 0.45, cd: 1.3, kb: 170, gold: 6,  ai: "melee" },
  brute:    { t: 1, hp: 150, spd: 60,  dmg: 17, rng: 66,  wind: 0.8,  cd: 2.1, kb: 340, gold: 16, ai: "melee", armor: 1, size: 1.35, elite: 1 },
  thrower:  { t: 2, hp: 45,  spd: 85,  dmg: 10, rng: 300, wind: 0.6,  cd: 2.4, kb: 130, gold: 9,  ai: "range", proj: 2, ps: 380 },
  dasher:   { t: 3, hp: 50,  spd: 125, dmg: 13, rng: 300, wind: 0.55, cd: 2.6, kb: 240, gold: 10, ai: "dash" },
  shielder: { t: 4, hp: 110, spd: 70,  dmg: 12, rng: 58,  wind: 0.6,  cd: 1.8, kb: 220, gold: 12, ai: "melee", shield: 1, elite: 1 },
  bomber:   { t: 5, hp: 30,  spd: 150, dmg: 26, rng: 50,  wind: 0.9,  cd: 9,   kb: 380, gold: 8,  ai: "bomb" },
  archer:   { t: 6, hp: 40,  spd: 80,  dmg: 11, rng: 540, wind: 0.7,  cd: 2.2, kb: 100, gold: 10, ai: "range", proj: 5, ps: 560 },
  shaman:   { t: 7, hp: 60,  spd: 75,  dmg: 0,  rng: 0,   wind: 0.7,  cd: 4,   kb: 0,   gold: 14, ai: "shaman", elite: 1 },
  servant:  { t: 8, hp: 45,  spd: 105, dmg: 9,  rng: 50,  wind: 0.45, cd: 1.3, kb: 160, gold: 3,  ai: "melee", size: 0.9 },
  crate:    { t: 9, hp: 14,  spd: 0,   dmg: 0,  rng: 0,   wind: 0,    cd: 0,   kb: 0,   gold: 6,  ai: "prop", prop: 1 },
};
// Состав комнат по биому: [тип, вес]
export const POOL = [
  [["grunt", 30], ["thrower", 14], ["dasher", 14], ["shielder", 14], ["brute", 10], ["archer", 6], ["bomber", 6], ["shaman", 6]],
  [["archer", 20], ["dasher", 18], ["shielder", 14], ["grunt", 18], ["brute", 10], ["bomber", 10], ["shaman", 10]],
  [["grunt", 22], ["thrower", 14], ["bomber", 20], ["shaman", 14], ["brute", 10], ["dasher", 12], ["archer", 8]],
];

// ---------- Боссы (th — пороги фаз по доле HP) ----------
export const BOSS = {
  golem:      { t: 20, hp: 1500, size: 2.7, hw: 75, hd: 30, spd: 48, th: [0.5, 0.2] },
  griffin:    { t: 21, hp: 1300, size: 2.6, hw: 80, hd: 32, spd: 65, th: [0.6, 0.3] },
  leech:      { t: 22, hp: 1400, size: 2.6, hw: 70, hd: 30, spd: 0,  th: [0.6, 0.25] },
  leechclone: { t: 22, hp: 30,   size: 2.6, hw: 60, hd: 26, spd: 0,  th: [0, 0] },
};

// ---------- Маршрут: сюжет и локации ----------
export const ROOM_W = { fight: 2000, boss: 1000, story: 1800, camp: 1500, shop: 1500, fork: 2100 };
// 7 локаций на каждую ветку: бой, история, бой, магазин, бой, привал, босс
export const ROUTE = ["fight", "story", "fight", "shop", "fight", "camp", "boss"];
export const BOSS_OF = ["golem", "griffin", "leech"];
const mk = (b, i) => {
  const type = ROUTE[i - 1];
  return { type, b, i, sc: type === "story" ? "story" + b : type === "camp" ? "camp" + b : "" };
};
export const NODE_PROLOGUE = { type: "story", b: 0, i: 0, sc: "prologue" };
export const NODE_FORK = { type: "fork", b: 0, i: 0, sc: "fork" };
export const NODE_FINALE = { type: "story", b: 0, i: 0, sc: "finale" };
export const newRun = () => ({ done: [0, 0, 0], loop: 0 });

// Следующая локация. door — выбранная дверь на развилке (0..2)
export function nextNode(node, run, door) {
  run = { done: run.done.slice(), loop: run.loop };
  let nn;
  if (node.sc === "prologue") nn = NODE_FORK;
  else if (node.sc === "finale") { run.done = [0, 0, 0]; run.loop++; nn = NODE_FORK; }
  else if (node.type === "fork") nn = mk(door, 1);
  else if (node.type === "boss") {
    run.done[node.b] = 1;
    nn = run.done.every(Boolean) ? NODE_FINALE : NODE_FORK;
  } else nn = mk(node.b, node.i + 1);
  return { node: nn, run };
}
// Тестовый вход: ?node=boss:1 или fight:2:3 (тип:биом:номер)
export function parseNode(s) {
  const [type, b, i] = String(s || "").split(":");
  if (!ROOM_W[type]) return null;
  const bb = Math.min(2, Math.max(0, parseInt(b, 10) || 0)), ii = Math.min(7, Math.max(1, parseInt(i, 10) || 1));
  if (type === "fork") return NODE_FORK;
  if (type === "boss") return { type, b: bb, i: 7, sc: "" };
  return { type, b: bb, i: ii, sc: type === "story" ? "story" + bb : type === "camp" ? "camp" + bb : "" };
}

// ---------- Предметы: оружие {k:"w", t:индекс WLIST, r:редкость 0..3}, щит {k:"s", t:0, r} ----------
export function rollRarity(depth) {
  const x = Math.random() + Math.min(0.3, depth * 0.012);
  return x > 1.15 ? 3 : x > 0.9 ? 2 : x > 0.6 ? 1 : 0;
}
export function rollItem(depth, kind) {
  const r = rollRarity(depth);
  const shield = kind ? kind === "s" : Math.random() < 0.3;
  return shield ? { k: "s", t: 0, r } : { k: "w", t: Math.floor(Math.random() * WLIST.length), r };
}
export const price = (it) => (it.k === "w" ? 30 + it.r * 45 : 24 + it.r * 38);
