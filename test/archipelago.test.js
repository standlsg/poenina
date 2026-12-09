/* Tests du niveau 0 : l'archipel (grande carte), sa passe, ses îles. */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { load } = require("./helpers/sandbox");

const G = load(["core.js", "world.js", "level.js", "fauna.js", "terrain.js", "mapui.js"]);
const { L, World, CFG } = G;

test("niveau 0 : archipel généré, îles nommées, Raiatea en premier", () => {
  G.buildLevel(0, 0);
  assert.strictEqual(L.mode, "arch");
  assert.ok(World.ARCH.length >= 6, "au moins 6 îles/atolls");
  assert.strictEqual(World.ARCH[0].name, "Raiatea");
  assert.ok(World.islands.some(i => i.name === "Raiatea"));
  assert.ok(World.islands.every(i => i.name && i.r > 0));
});

test("départ dans le lagon de Raiatea (eau peu profonde, pas océan)", () => {
  G.buildLevel(0, 0);
  const p = G.probe(L.start.x, L.start.y);
  assert.ok(p.d > 1.5 && p.d < 6, "départ dans le lagon, d=" + p.d.toFixed(2));
  assert.notStrictEqual(p.k, 6, "pas en plein océan");
});

test("la passe de Raiatea est navigable, la barrière bloque ailleurs", () => {
  G.buildLevel(0, 0);
  const isl = World.ARCH[0];
  const ringAt = (a) => isl.reefR * (1 + 0.06 * Math.sin(2 * a + isl.ph)) - 2;  // milieu de l'anneau
  const depthAt = (a) => G.probe(isl.x + Math.cos(a) * ringAt(a), isl.y + Math.sin(a) * ringAt(a)).d;
  // la passe = secteur le PLUS PROFOND de l'anneau : chenal navigable
  let maxPass = -1;
  for (let da = -isl.passW; da <= isl.passW; da += 0.02) maxPass = Math.max(maxPass, depthAt(isl.passAng + da));
  assert.ok(maxPass > CFG.DRAFT + 1, "passe profonde, max=" + maxPass.toFixed(2));
  // hors passe : l'anneau bloque (trop peu d'eau)
  for (const da of [isl.passW * 3, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    assert.ok(depthAt(isl.passAng + da) < CFG.DRAFT + 0.4,
      `barrière à ${da.toFixed(2)} : d=${depthAt(isl.passAng + da).toFixed(2)}`);
  }
});

test("le large est océan profond ; il existe un atoll fermé", () => {
  G.buildLevel(0, 0);
  const p = G.probe(1250, -1250);
  assert.strictEqual(p.k, 6, "océan au coin du monde");
  assert.ok(p.d > 30);
  assert.ok(World.ARCH.some(i => i.kind === "atoll" && i.passW === 0), "au moins un atoll fermé");
  assert.ok(World.ARCH.some(i => i.kind === "atoll" && i.passW > 0), "au moins un atoll ouvert");
});

test("épaves et baleines présentes, carte papier cuisson OK", () => {
  G.buildLevel(0, 0);
  assert.ok(L.wrecks.length >= 5, "épaves en mer");
  assert.ok(L.fauna.some(f => f.kind === "baleine"), "baleines");
  G.MapUI.reset();
  G.MapUI.bake();
  assert.ok(G.MapUI.img && G.MapUI.mw > 100 && G.MapUI.mh > 100, "image de la grande carte cuite");
});

test("cache de tuiles : aucune tuile visible n'est jamais évincée (anti-quadrillage noir)", () => {
  G.buildLevel(0, 0);
  G.CFG.K = 1.2;                       // zoom arrière max du niveau 0
  const W = 872, H = 365;              // plein écran typique
  const cam = { x: L.start.x, y: L.start.y };
  const savedMax = World.MAX_TILES;
  World.MAX_TILES = 10;                // volontairement trop petit
  World.reset();
  World.ensure(cam.x, cam.y, W, H);
  const TS = World.TILE_TEX, T = G.CFG.TPM;
  const x0 = cam.x - W / G.CFG.K / 2 - 12, x1 = cam.x + W / G.CFG.K / 2 + 12;
  const y0 = cam.y - H / G.CFG.K / 2 - 12, y1 = cam.y + H / G.CFG.K / 2 + 12;
  const tx0 = Math.floor((x0 - L.bx0) * T / TS), tx1 = Math.floor((x1 - L.bx0) * T / TS);
  const ty0 = Math.floor((L.by1 - y1) * T / TS), ty1 = Math.floor((L.by1 - y0) * T / TS);
  let visible = 0, missing = 0;
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
    visible++;
    if (!World.tiles.has(tx + "," + ty)) missing++;
  }
  World.MAX_TILES = savedMax;
  assert.ok(visible > 10, "le test doit couvrir plus que MAX_TILES (visible=" + visible + ")");
  assert.strictEqual(missing, 0, "tuiles visibles manquantes = rectangles noirs");
});

test("retour aux niveaux couloir : mode corridor, zoom restauré", () => {
  G.buildLevel(0, 0);
  G.buildLevel(3, 0);
  assert.strictEqual(L.mode, "corridor");
  assert.strictEqual(CFG.K, 4.2);
  assert.ok(G.pathExists());
});
