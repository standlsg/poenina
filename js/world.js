"use strict";
/* ==========================================================================
   POE NINA — le monde : tuiles de décor, îles nommées, limites
   Le décor n'est plus peint en une seule image géante : il est découpé en
   tuiles carrées (World.TILE_M mètres) cuites à la demande et gardées dans
   un cache LRU. La mémoire reste constante, quelle que soit la taille du
   monde : un archipel de 20 km coûtera autant qu'un lagon.
   ========================================================================== */

const World = {
  TILE_M: 120,                 // mètres par tuile (120 * TPM = 252 texels, entier)
  MAX_TILES: 48,               // cache LRU autour de la caméra (zoom arrière = plus de tuiles visibles)
  tiles: new Map(),            // "tx,ty" -> { water, land, shade }
  islands: [],                 // îles nommées (carte papier, missions, lore)
  ISLAND_R: 900,               // rayon de l'île principale (les 7 niveaux y vivent)
  ARCH: null,                  // modèle de l'archipel (niveau 0 / grande carte)

  /* ------------------- l'archipel (niveau 0) ---------------------------
     Un seul grand monde carré (2600 m), centré sur Raiatea : cœur de terre,
     lagon peu profond, barrière de corail percée d'UNE passe, puis le large.
     Autour : atolls ouverts/fermés et îles, épaves, baleines.               */
  buildArchipelago(seed) {
    const rng = mulberry32(seed);
    const S = 2600;
    L.bx0 = -S / 2; L.bx1 = S / 2; L.by0 = -S / 2; L.by1 = S / 2;
    L.ly0 = L.by0; L.ly1 = L.by1;
    const isl = [];
    // Raiatea : grande île avec lagon et passe vers le large (vers le sud-est)
    isl.push({
      name: "Raiatea", x: 0, y: 0, r: 620, reefR: 940, kind: "island",
      passAng: Math.PI / 3, passW: 0.15,
      w1: 0.10 + rng() * 0.08, w2: 0.04 + rng() * 0.05, p1: rng() * TAU, p2: rng() * TAU, ph: rng() * TAU
    });
    const names = ["Tetiaroa", "Moorea", "Mehetia", "Mataiva", "Tikehau", "Fakarava", "Manihi", "Ahe"];
    let tries = 0;
    while (isl.length < 8 && tries++ < 500) {
      const x = (rng() - 0.5) * 2300, y = (rng() - 0.5) * 2300;
      const r = 120 + rng() * 280;
      if (isl.some(o => Math.hypot(o.x - x, o.y - y) < o.r + r + 220)) continue;
      // deux atolls garantis (index 3 et 5), les autres au hasard
      const atoll = rng() < 0.45 || isl.length === 3 || isl.length === 5;
      const nA = isl.reduce((n, i) => n + (i.kind === "atoll" ? 1 : 0), 0);
      isl.push({
        name: names[(isl.length - 1) % names.length], x, y, r,
        reefR: r * (1.2 + rng() * 0.6), kind: atoll ? "atoll" : "island",
        // atolls : un fermé (passW = 0), un ouvert, en alternance déterministe
        passAng: rng() * TAU, passW: atoll ? (nA % 2 === 0 ? 0 : 0.12) : 0.10 + rng() * 0.12,
        w1: 0.10 + rng() * 0.08, w2: 0.04 + rng() * 0.05, p1: rng() * TAU, p2: rng() * TAU, ph: rng() * TAU
      });
    }
    this.ARCH = isl;
    this.islands.length = 0;
    for (const i of isl) this.placeIsland(i.name, i.x, i.y, i.reefR, i.kind);

    // épaves en pleine mer (obstacles)
    L.wrecks = [];
    for (let i = 0; i < 80 && L.wrecks.length < 12; i++) {
      const x = (rng() - 0.5) * 2400, y = (rng() - 0.5) * 2400;
      const p = probeArch(x, y);
      if (p.k === K_OCEAN && p.d > 15) L.wrecks.push({ x, y, a: rng() * TAU, r: 3.5 + rng() * 3.5 });
    }
    // baleines + faune légère
    L.fauna = [];
    for (let i = 0; i < 6; i++) {
      const x = (rng() - 0.5) * 2300, y = (rng() - 0.5) * 2300;
      if (probeArch(x, y).d > 8) L.fauna.push(makeFauna("baleine", x, y, rng));
    }
    for (let i = 0; i < 14; i++) {
      const x = (rng() - 0.5) * 2300, y = (rng() - 0.5) * 2300;
      const p = probeArch(x, y);
      if (p.d > 2.5 && p.d < 30) L.fauna.push(makeFauna(["raie", "tortue", "banc", "dauphin"][(rng() * 4) | 0], x, y, rng));
    }
    // décor des îles : palmiers sur le cœur de terre, cailloux sur la plage
    L.palms = []; L.rocks = []; L.huts = []; L.crabs = [];
    for (const i of isl) {
      const nP = Math.round(i.r / 22);
      for (let k = 0; k < nP; k++) {
        const a = rng() * TAU, rr = i.r * (0.25 + rng() * 0.32);
        L.palms.push({
          x: i.x + Math.cos(a) * rr, y: i.y + Math.sin(a) * rr,
          r: 2.6 + rng() * 2.0, ph: rng() * TAU, fronds: 6 + (rng() * 3 | 0),
          lean: (rng() - 0.5) * 1.6, tone: rng()
        });
      }
      for (let k = 0; k < Math.round(i.r / 40); k++) {
        const a = rng() * TAU;
        L.rocks.push({ x: i.x + Math.cos(a) * i.r * 0.72, y: i.y + Math.sin(a) * i.r * 0.72, r: 1.3 + rng() * 2.0, ph: rng() * TAU });
      }
    }
    L.huts.push({ x: -isl[0].r * 0.45, y: -isl[0].r * 0.2, a: 0.3 });
    // départ : dans le lagon de Raiatea, face à la passe ; mouillage : au large
    const pa = isl[0].passAng, rf = isl[0].reefR;
    L.start = { x: Math.cos(pa) * rf * 0.86, y: Math.sin(pa) * rf * 0.86 };
    L.anch = { x: Math.cos(pa) * (rf + 160), y: Math.sin(pa) * (rf + 160), r: 15 };
    L.pat = []; L.sandP = [];
    buildBands();
  },

  get TILE_TEX() { return Math.round(this.TILE_M * CFG.TPM); },

  /* bornes du monde courant, en texels */
  texW() { return Math.ceil((L.bx1 - L.bx0) * CFG.TPM); },
  texH() { return Math.ceil((L.by1 - L.by0) * CFG.TPM); },

  reset() { this.tiles.clear(); },

  placeIsland(name, x, y, r, kind) {
    const isl = { id: this.islands.length, name, x, y, r: r || 14, kind: kind || "lagoon" };
    this.islands.push(isl);
    return isl;
  },

  /* garantit que toutes les tuiles visibles par la caméra sont cuites,
     et éjecte les plus anciennes au-delà de MAX_TILES (LRU)              */
  ensure(cx, cy, vw, vh) {
    const T = CFG.TPM, TS = this.TILE_TEX;
    const mx = 12;                       // marge : tremblement, ombre décalée
    const x0 = cx - vw / CFG.K / 2 - mx, x1 = cx + vw / CFG.K / 2 + mx;
    const y0 = cy - vh / CFG.K / 2 - mx, y1 = cy + vh / CFG.K / 2 + mx;
    let u0 = clamp(Math.floor((x0 - L.bx0) * T), 0, this.texW());
    let u1 = clamp(Math.ceil((x1 - L.bx0) * T), 0, this.texW());
    let v0 = clamp(Math.floor((L.by1 - y1) * T), 0, this.texH());
    let v1 = clamp(Math.ceil((L.by1 - y0) * T), 0, this.texH());
    if (u1 <= u0 || v1 <= v0) return;
    const tx0 = Math.floor(u0 / TS), tx1 = Math.floor((u1 - 1) / TS);
    const ty0 = Math.floor(v0 / TS), ty1 = Math.floor((v1 - 1) / TS);
    const keep = new Set();
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const k = tx + "," + ty;
      keep.add(k);
      let t = this.tiles.get(k);
      if (!t) { t = bakeTile(tx, ty); this.tiles.set(k, t); }
      else { this.tiles.delete(k); this.tiles.set(k, t); }   // refresh LRU
    }
    /* On n'évince JAMAIS une tuile visible : sinon, en zoom arrière (niveau 0),
       la vue couvre plus de MAX_TILES tuiles et les tuiles visibles manquantes
       apparaissaient comme des rectangles noirs à bords droits sur la grille
       du monde (le "quadrillage" qui cintille). Si tout le cache est visible,
       on le garde en entier.                                                */
    while (this.tiles.size > this.MAX_TILES) {
      let evicted = false;
      for (const k of this.tiles.keys()) {
        if (!keep.has(k)) { this.tiles.delete(k); evicted = true; break; }
      }
      if (!evicted) break;
    }
  }
};

/* Sondage du grand monde, en coordonnées MONDE : profil radial autour de
   chaque île (terre -> plage -> lagon -> barrière, percée ou non d'une
   passe -> large), plus les épaves. Renvoie {d, k} comme probe().        */
function probeArch(x, y) {
  let d = 40, k = K_OCEAN;
  for (const isl of World.ARCH) {
    const dx = x - isl.x, dy = y - isl.y;
    const dist = Math.hypot(dx, dy);
    const a = Math.atan2(dy, dx);
    const rr = isl.r * (1 + isl.w1 * Math.sin(3 * a + isl.p1) + isl.w2 * Math.sin(5 * a + isl.p2));
    const rf = isl.reefR * (1 + 0.06 * Math.sin(2 * a + isl.ph));
    if (dist > rf + 50) continue;
    let dd, kk;
    const u = dist / rr;
    if (isl.kind === "atoll") {
      if (u > 0.90 && u < 1.10) { dd = -0.6; kk = u > 1.0 ? K_DRY : K_VEG; }  // anneau de terre
      else if (dist < rf - 10) { dd = 2.4 + Math.sin(dist * 0.05 + isl.ph); kk = K_SAND; }  // lagon intérieur
      else if (dist <= rf + 8) {
        if (isl.passW > 0 && Math.abs(angDiff(a, isl.passAng)) < isl.passW) { dd = 7.0; kk = K_SAND; }
        else { dd = 0.9; kk = K_REEF; }
      } else { dd = 40; kk = K_OCEAN; }
    } else {
      if (u < 0.60) { dd = -2.2; kk = u < 0.42 ? K_VEG : K_DRY; }       // cœur de terre
      else if (u < 0.76) { dd = 0.5; kk = K_DRY; }                      // plage
      else if (dist < rf - 12) { dd = 2.2 + 1.4 * Math.sin(dist * 0.045 + isl.ph); kk = K_SAND; }  // lagon
      else if (dist <= rf + 8) {
        if (isl.passW > 0 && Math.abs(angDiff(a, isl.passAng)) < isl.passW) { dd = 7.5; kk = K_SAND; }  // LA PASSE
        else { dd = 0.9; kk = K_REEF; }                               // barrière
      } else { dd = 40; kk = K_OCEAN; }
    }
    if (dd < d) { d = dd; k = kk; }
  }
  // épaves : obstacles type corail
  if (L.wrecks) for (const w of L.wrecks) {
    const dx = x - w.x, dy = y - w.y, q = dx * dx + dy * dy, r2 = w.r * w.r;
    if (q < r2 && 0.6 < d) { d = 0.6; k = K_CORAL; }
  }
  return { d, k };
}
