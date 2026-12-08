/* Régression : la tuile cuite doit coller au sondage (couleurs K_* -> C_*).
   Bug attrappé à la main : le fond de lagon (K_SAND) était peint couleur
   sable (C_DRY) à cause d'une collision de numérotation.                    */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { load } = require("./helpers/sandbox");

const G = load(["core.js", "world.js", "level.js", "fauna.js", "terrain.js"]);
const { L, World } = G;

function tilePixelAt(wx, wy) {
  const TS = World.TILE_TEX, TPM = 2.1;
  const gx = Math.floor(((wx - L.bx0) * TPM) / TS), gy = Math.floor(((L.by1 - wy) * TPM) / TS);
  const t = World.tiles.get(gx + "," + gy) || G.bakeTile(gx, gy);
  const img = t.water._img;
  const lx = Math.floor((wx - L.bx0) * TPM) - gx * TS;
  const ly = Math.floor((L.by1 - wy) * TPM) - gy * TS;
  const o = (ly * img.width + lx) * 4;
  return [img.data[o], img.data[o + 1], img.data[o + 2]];
}

test("au-dessus du bateau : l'eau est bleue, pas sable", () => {
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    const s = L.start;
    const pr = G.probe(s.x, s.y);
    assert.ok(pr.d > 2 && pr.k === 3, "niveau " + n + " : départ sur fond de lagon (K_SAND)");
    const [r, g, b] = tilePixelAt(s.x, s.y);
    assert.ok(b > r + 20, `niveau ${n} : pixel au départ = (${r},${g},${b}), attendu bleu dominant`);
  }
});

test("sur la plage : le pixel est bien sable (pas bleu)", () => {
  G.buildLevel(1, 0);
  // un point à terre mais sur le sable sec (pas dans la végétation, à >16 m)
  const s = 60;
  const p = L.toWorld(L.shore(s) - 8, s);
  const pr = G.probe(p.x, p.y);
  assert.ok(pr.d < 0, "point choisi bien à terre");
  const [r, g, b] = tilePixelAt(p.x, p.y);
  assert.ok(r > b + 20, `pixel plage = (${r},${g},${b}), attendu sable dominant`);
});

test("au-delà du récif : océan bleu foncé", () => {
  G.buildLevel(1, 0);
  const s = 60;
  const p = L.toWorld(L.reef(s) + 30, s);
  assert.strictEqual(G.probe(p.x, p.y).k, 6);
  const [r, g, b] = tilePixelAt(p.x, p.y);
  assert.ok(b > r + 20 && b > 60, `pixel océan = (${r},${g},${b}), attendu bleu`);
});
