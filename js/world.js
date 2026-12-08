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
  MAX_TILES: 16,               // cache LRU autour de la caméra
  tiles: new Map(),            // "tx,ty" -> { water, land, shade }
  islands: [],                 // îles nommées (carte papier, missions, lore)
  ISLAND_R: 900,               // rayon de l'île principale (les 7 niveaux y vivent)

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
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const k = tx + "," + ty;
      let t = this.tiles.get(k);
      if (!t) { t = bakeTile(tx, ty); this.tiles.set(k, t); }
      else { this.tiles.delete(k); this.tiles.set(k, t); }   // refresh LRU
    }
    while (this.tiles.size > this.MAX_TILES)
      this.tiles.delete(this.tiles.keys().next().value);
  }
};
