"use strict";
/* ==========================================================================
   POE NINA — la grande carte (niveau 0 / exploration)
   Double-clic sur la minimap -> carte "papier" de tout l'archipel, avec le
   point du catamaran. L'image est une cuisson basse résolution du monde
   (probe tous les 3 m), faite une seule fois par niveau.
   ========================================================================== */

function mapColor(r) {
  if (r.k === K_OCEAN) return P.oceanDk;
  if (r.d < 0) return r.k === K_VEG ? P.veg : P.sandLt;
  if (r.k === K_REEF) return P.coralDk;
  if (r.k === K_CORAL) return P.coral;
  return BANDS[bandOf(r.d)].c;
}

const MapUI = {
  img: null, mw: 0, mh: 0,

  reset() { this.img = null; },

  bake() {
    if (this.img) return;
    const step = 3;                        // 3 m par pixel de carte
    const w = Math.max(2, Math.ceil((L.bx1 - L.bx0) / step));
    const h = Math.max(2, Math.ceil((L.by1 - L.by0) / step));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const g = c.getContext("2d");
    const img = g.createImageData(w, h), d = img.data;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = L.bx0 + (i + 0.5) * step, y = L.by1 - (j + 0.5) * step;
      const col = mapColor(probe(x, y));
      const o = (j * w + i) * 4;
      d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.img = c; this.mw = w; this.mh = h;
  },

  /* monde -> carte */
  mx(x) { return (x - L.bx0) / (L.bx1 - L.bx0) * this.mw; },
  my(y) { return (L.by1 - y) / (L.by1 - L.by0) * this.mh; },

  draw(t) {
    this.bake();
    // parchemin plein écran
    ctx.fillStyle = "rgba(6,20,30,0.88)"; ctx.fillRect(0, 0, W, H);
    const pad = 14, top = 34;
    const aw = W - pad * 2, ah = H - top - pad;
    const s = Math.min(aw / this.mw, ah / this.mh);
    const dw = this.mw * s, dh = this.mh * s;
    const ox = (W - dw) / 2, oy = top + (ah - dh) / 2;
    // cadre parchemin
    ctx.fillStyle = "#e8d9ae";
    ctx.fillRect(ox - 6, oy - 6, dw + 12, dh + 12);
    ctx.strokeStyle = "rgba(60,42,20,0.9)"; ctx.lineWidth = 2;
    ctx.strokeRect(ox - 6, oy - 6, dw + 12, dh + 12);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.img, 0, 0, this.mw, this.mh, ox, oy, dw, dh);
    // grille 500 m
    ctx.strokeStyle = "rgba(60,42,20,0.25)"; ctx.lineWidth = 1;
    for (let gx = L.bx0; gx <= L.bx1; gx += 500) {
      const px = ox + this.mx(gx) * s;
      ctx.beginPath(); ctx.moveTo(px, oy); ctx.lineTo(px, oy + dh); ctx.stroke();
    }
    for (let gy = L.by0; gy <= L.by1; gy += 500) {
      const py = oy + this.my(gy) * s;
      ctx.beginPath(); ctx.moveTo(ox, py); ctx.lineTo(ox + dw, py); ctx.stroke();
    }
    // îles nommées
    ctx.textAlign = "center";
    for (const isl of World.islands) {
      const px = ox + this.mx(isl.x) * s, py = oy + this.my(isl.y) * s;
      if (px < ox || px > ox + dw || py < oy || py > oy + dh) continue;
      txt(isl.name, px, py - 4 * s - 3, 7, "rgba(60,42,20,0.95)", "center");
    }
    // épaves
    ctx.fillStyle = "rgba(40,26,16,0.9)";
    if (L.wrecks) for (const w of L.wrecks)
      ctx.fillRect(ox + this.mx(w.x) * s - 1, oy + this.my(w.y) * s - 1, 2, 2);
    // baleines
    ctx.fillStyle = "rgba(230,240,250,0.85)";
    for (const f of L.fauna) if (f.kind === "baleine")
      ctx.fillRect(ox + this.mx(f.x) * s - 1, oy + this.my(f.y) * s - 1, 2, 2);
    // catamaran : point ROUGE pulsant + cap (bien visible sur le parchemin)
    const bx = ox + this.mx(B.x) * s, by = oy + this.my(B.y) * s;
    const pulse = 2.4 + Math.sin(t * 4) * 0.9;
    ctx.fillStyle = "rgba(230,40,30,0.35)";
    ctx.beginPath(); ctx.arc(bx, by, pulse + 2.5, 0, TAU); ctx.fill();
    ctx.fillStyle = "rgb(235,45,35)";
    ctx.beginPath(); ctx.arc(bx, by, pulse * 0.55, 0, TAU); ctx.fill();
    ctx.strokeStyle = "rgba(60,42,20,0.9)";
    ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.arc(bx, by, pulse * 0.55, 0, TAU); ctx.stroke();
    ctx.strokeStyle = "rgb(235,45,35)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(B.h) * 9, by - Math.sin(B.h) * 9); ctx.stroke();
    // titre + nord + aide
    txt("L'ARCHIPEL", W / 2, 20, 13, "#fff2cf", "center");
    txt("N", ox + dw - 10, oy + 12, 9, "rgba(60,42,20,0.9)", "center");
    ctx.strokeStyle = "rgba(60,42,20,0.9)";
    ctx.beginPath(); ctx.moveTo(ox + dw - 10, oy + 14); ctx.lineTo(ox + dw - 10, oy + 24); ctx.stroke();
    txt("double-clic sur la minimap, ESPACE ou ÉCHAP pour revenir", W / 2, H - 8, 7, "rgba(255,246,216,0.75)", "center");
  }
};
