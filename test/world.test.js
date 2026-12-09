/* Tests unitaires du monde : repère local/monde, îles, tuiles (métadonnées). */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { load } = require("./helpers/sandbox");

const G = load(["core.js", "world.js", "level.js", "fauna.js"]);
const { L, World } = G;

test("toLocal(toWorld(w,s)) = identité, pour tous les niveaux", () => {
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    for (let i = 0; i < 200; i++) {
      const w = -60 + Math.random() * 300, s = -30 + Math.random() * 750;
      const p = L.toWorld(w, s);
      const l = L.toLocal(p.x, p.y);
      assert.ok(Math.abs(l.w - w) < 1e-9 && Math.abs(l.s - s) < 1e-9,
        "round-trip cassé niveau " + n);
    }
  }
});

test("chaque niveau est un segment de la même île, d'orientation propre", () => {
  const angles = [];
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    // l'île principale est fixe : centre (0,0), rayon ISLAND_R
    const isl = World.islands[0];
    assert.strictEqual(isl.name, "Raiatea");
    assert.strictEqual(isl.x, 0); assert.strictEqual(isl.y, 0);
    assert.strictEqual(isl.r, World.ISLAND_R);
    // l'origine du chenal est à distance ISLAND_R du centre de l'île
    assert.ok(Math.abs(Math.hypot(L.org.x, L.org.y) - World.ISLAND_R) < 1e-9);
    angles.push(L.ang);
  }
  assert.ok(new Set(angles.map(a => a.toFixed(3))).size >= 5, "orientations variées");
});

test("les formes ont des coordonnées monde cohérentes avec le local", () => {
  G.buildLevel(2, 0);
  for (const p of L.pat) {
    const w = L.toWorld(p.lx, p.ly);
    assert.ok(Math.abs(p.x - w.x) < 1e-9 && Math.abs(p.y - w.y) < 1e-9);
  }
});

test("tirant d'eau d'un catamaran de lagon = 0.8 m", () => {
  assert.strictEqual(G.CFG.DRAFT, 0.8);
});

test("tuiles : taille entière en texels (alignement pixel), bornes monde valides", () => {
  assert.ok(Number.isInteger(World.TILE_TEX), "TILE_TEX entier pour un rendu net");
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    assert.ok(World.texW() > 0 && World.texH() > 0);
    assert.ok(L.bx1 > L.bx0 && L.by1 > L.by0, "bornes monde");
    assert.ok(L.start.x >= L.bx0 && L.start.x <= L.bx1 && L.start.y >= L.by0 && L.start.y <= L.by1,
      "départ dans les bornes");
  }
});

test("reefGap cohérent avec probe : au-delà du récif, c'est l'océan", () => {
  G.buildLevel(3, 0);
  for (let i = 0; i < 100; i++) {
    const s = Math.random() * L.len;
    const p = L.toWorld(L.reef(s) - 20, s);
    assert.ok(G.reefGap(p.x, p.y) > 0, "dans le lagon : récif devant");
    const q = L.toWorld(L.reef(s) + 20, s);
    assert.ok(G.reefGap(q.x, q.y) < 0, "au large : récif derrière");
    assert.strictEqual(G.probe(q.x, q.y).k, 6, "océan au-delà");
  }
});
