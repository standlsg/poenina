/* Tests unitaires de la génération et du sondage (niveaux 1..7). */
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { load, ROOT } = require("./helpers/sandbox");

const G = load(["core.js", "world.js", "level.js", "fauna.js"]);
const { L } = G;

test("les 7 niveaux ont un chenal praticable", () => {
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    assert.ok(G.pathExists(), "niveau " + n + " sans chemin praticable");
  }
});

test("probe : jamais de NaN, natures valides, océan au-delà du récif", () => {
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    for (let i = 0; i < 300; i++) {
      const w = -40 + Math.random() * (L.width + 90);
      const s = -30 + Math.random() * (L.len + 60);
      const p = L.toWorld(w, s);
      const r = G.probe(p.x, p.y);
      assert.ok(Number.isFinite(r.d), "profondeur NaN niveau " + n);
      assert.ok(Number.isInteger(r.k) && r.k >= 0 && r.k <= 6, "nature invalide");
      if (L.reef(s) - w <= -8) assert.strictEqual(r.k, 6, "au-delà du récif = océan");
      if (w < L.shore(s) - 16) assert.strictEqual(r.k, 5, "terre = végétation");
    }
  }
});

test("génération déterministe par seed ; autre seed = autre layout mais praticable", () => {
  G.buildLevel(4, 0);
  const a = G.L.pat.length + "," + G.L.start.x.toFixed(6) + "," + G.L.start.y.toFixed(6);
  G.buildLevel(4, 0);
  const b = G.L.pat.length + "," + G.L.start.x.toFixed(6) + "," + G.L.start.y.toFixed(6);
  assert.strictEqual(a, b, "même seed = même niveau");
  G.buildLevel(4, 1);
  assert.ok(G.pathExists(), "seed bump : chemin toujours praticable");
});

test("courants : finis, bornés, et amortis au ras de la plage", () => {
  let seed = 1234567;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;   // déterministe
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    for (let i = 0; i < 200; i++) {
      const w = 5 + rnd() * L.width, s = rnd() * L.len, t = rnd() * 100;
      const p = L.toWorld(w, s);
      const c = G.currentAt(p.x, p.y, t);
      assert.ok(Number.isFinite(c[0]) && Number.isFinite(c[1]));
      // borne large : maxCur + marge venturi/tourbillon
      assert.ok(Math.hypot(c[0], c[1]) <= L.maxCur * 1.6 + 0.3, "courant trop fort");
      // composante locale du courant (rotation inverse)
      const cw = c[0] * L.ca + c[1] * L.sa;
      const dS = w - L.shore(s);
      // si le courant pousse vers la plage, il est amorti d'au moins dS/24
      if (cw < 0) assert.ok(-cw <= L.maxCur * Math.min(1, Math.max(0, dS / 24)) * 1.05 + 1e-9,
        "composante vers la plage non amortie");
    }
  }
});

test("vent : direction monde valide, anémomètre crédible", () => {
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    assert.ok(L.windFrom >= 0 && L.windFrom < Math.PI * 2);
    assert.ok(L.windKn > 0 && L.windKn < 40, "anémomètre crédible en lagon");
  }
});

test("soleil en balancier : 0 -> 1 -> 0 -> 1, niveau nocturne toujours sombre", () => {
  const sc = G.sunCycle, dl = 300;
  assert.ok(Math.abs(sc(0, dl, false) - 0) < 1e-9, "jour à t=0");
  assert.ok(Math.abs(sc(dl / 2, dl, false) - 0.5) < 1e-9, "mi-montée");
  assert.ok(Math.abs(sc(dl, dl, false) - 1) < 1e-9, "nuit noire à t=dayLength");
  assert.ok(Math.abs(sc(dl * 1.5, dl, false) - 0.5) < 1e-9, "descente douce");
  assert.ok(Math.abs(sc(dl * 2, dl, false) - 0) < 1e-9, "retour au jour après un cycle");
  assert.ok(sc(0, dl, true) >= 0.96 - 1e-9, "niveau nocturne démarre sombre");
  assert.ok(sc(dl * 10, dl, true) >= 0.96 - 1e-9, "niveau nocturne jamais clair");
});

test("golden : le sondage des 7 niveaux n'a pas changé (régression)", () => {
  const fixture = path.join(ROOT, "test", "golden.json");
  const expected = fs.existsSync(fixture) ? JSON.parse(fs.readFileSync(fixture, "utf8")) : {};
  for (let n = 1; n <= 7; n++) {
    G.buildLevel(n, 0);
    const h = crypto.createHash("sha256");
    for (let s = -20; s <= L.len + 20; s += 5)
      for (let w = -30; w <= L.width + 40; w += 5) {
        const p = L.toWorld(w, s);
        const r = G.probe(p.x, p.y);
        h.update(r.d.toFixed(4) + ":" + r.k + ";");
      }
    const got = h.digest("hex").slice(0, 16);
    if (process.env.UPDATE_GOLDEN === "1") { expected[n] = got; continue; }
    assert.strictEqual(got, expected[n], "niveau " + n + " : le sondage a changé (changement volontaire ? relancer avec UPDATE_GOLDEN=1)");
  }
  if (process.env.UPDATE_GOLDEN === "1") {
    fs.writeFileSync(fixture, JSON.stringify(expected, null, 2) + "\n");
    console.log("golden.json régénéré");
  }
});
