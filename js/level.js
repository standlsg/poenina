"use strict";
/* ==========================================================================
   POE NINA — génération du lagon, sondage du fond, courants

   Repère local du chenal : w = à travers (0 = côte, croissant vers le large),
   s = le long du chenal (0 = départ, croissant vers le but). Le niveau est
   généré dans ce repère, puis posé dans le MONDE par une rotation d'angle
   L.ang autour de l'île principale (World.islands[0], centre 0,0) : le
   couloir peut partir dans n'importe quelle direction (N, S, E, O…).
   Toutes les coordonnées stockées (entités, caméra, bateau) sont MONDE ;
   seules les formes gardent leurs coordonnées locales (lx, ly) pour le
   sondage. probe()/currentAt() prennent des coordonnées monde.
   ========================================================================== */

const K_WATER = 0, K_CORAL = 1, K_REEF = 2, K_SAND = 3, K_DRY = 4, K_VEG = 5, K_OCEAN = 6;
const L = {};

function levelSpec(n) {
  /* Chaque niveau occupe un segment différent de la côte de la même île :
     angle en "angle d'or" pour varier les orientations sans hasard. */
  const ang = ((n * 137.508) % 360) * D2R;
  if (n >= CFG.MAXLEVEL) {
    /* Le dernier niveau : LA TEMPÊTE, TRAVERS AVANT TRIBORD AMURE. Même lagon
       que le niveau 5 (mêmes dimensions, mêmes patates, même lumière, même
       orientation) — mais vent 3× plus fort, courant 2× plus fort, et le vent
       vient de l'avant : il faut lutter contre la tourmente.       */
    const base = levelSpec(5);
    return {
      n, len: base.len, width: base.width,
      patates: base.patates,
      sandPatches: base.sandPatches,
      clearance: base.clearance,
      baseCur: base.baseCur * 2,
      windPow: base.windPow * 3,
      failRate: 0,
      night: false,
      dayLength: base.dayLength,
      spineAmp: base.spineAmp,
      storm: true,
      ang: base.ang
    };
  }
  const len = 238 + 37 * (n - 1);          // +~15 % par palier (moitié moins raide)
  const width = 138 - 11 * (n - 1);
  return {
    n, len, width,
    // densités, donc elles suivent la longueur sans qu'on y touche
    patates: Math.round(len * width * [0, 6.3, 7.5, 8.7, 9.9, 11.0, 9.5][n] / 10000),
    sandPatches: Math.round((6 + 3 * n) * 0.7),
    clearance: Math.max(10.5, 16.5 - (n - 1)),
    baseCur: n <= 1 ? 0.16 : 0.22 + 0.085 * (n - 1),
    /* windPow : la force du vent telle qu'elle agit sur la voile et sur le
       fardage (calée sur 12). windKn : ce qu'affiche l'anémomètre, moitié
       moins — les valeurs précédentes n'étaient pas crédibles en lagon.  */
    windPow: 9 + 1.6 * n,
    /* Probabilité de panne PAR SECONDE de moteur en marche : jamais au
       niveau 1, puis de l'ordre d'une panne sur la traversée au niveau 2
       à deux au niveau 6. Un moteur capricieux, pas un moteur mort.     */
    failRate: n < 2 ? 0.0016 : (0.0022 + 0.0014 * (n - 2)) * 1.15,
    /* Le jour est calibré sur le temps qu'il faut vraiment pour traverser :
       une course propre arrive avec encore de la lumière, une course
       hésitante finit dans le noir. L'avant-dernier niveau est nocturne
       (le dernier est la tempête, de jour).                      */
    night: n === 6,
    dayLength: len * (0.40 + 0.021 * (n - 1)) * 1.2,
    spineAmp: 0.16 + 0.055 * n,
    ang
  };
}

/* ---------------- index spatial : bandes le long du chenal -------------- */
/* Le chenal est long et étroit : ranger les formes par tranches de s (local)
   suffit et évite toute allocation pendant le sondage (appelé ~1 M de fois). */
const HBAND = 30;
function buildBands() {
  const nb = Math.ceil((L.ly1 - L.ly0) / HBAND) + 2;
  L.bands = Array.from({ length: nb }, () => []);
  const add = (list, sand) => list.forEach(p => {
    const rout = p.r * (1 + p.w1 + p.w2);
    const j0 = clamp(Math.floor((p.ly - rout - L.ly0) / HBAND), 0, nb - 1);
    const j1 = clamp(Math.floor((p.ly + rout - L.ly0) / HBAND), 0, nb - 1);
    const o = {
      x: p.lx, y: p.ly, r: p.r, rout2: rout * rout, peak: p.peak, sand,
      w1: p.w1, w2: p.w2, p1: p.p1, p2: p.p2
    };
    for (let j = j0; j <= j1; j++) L.bands[j].push(o);
  });
  add(L.pat, 0); add(L.sandP, 1);
  L.nbands = nb;
}
function shapesAt(s) {
  const j = Math.floor((s - L.ly0) / HBAND);
  return (j < 0 || j >= L.nbands) ? null : L.bands[j];
}

/* ------------------------- sondage du fond ----------------------------- */
/* probe(x, y) en coordonnées MONDE ; probeLocal(w, s) dans le repère du chenal.
   Renvoie {d: profondeur en m (<0 = émergé), k: nature du fond}            */
function probe(x, y) {
  if (L.mode === "arch") return probeArch(x, y);      // grande carte (niveau 0)
  const l = L.toLocal(x, y);
  return probeLocal(l.w, l.s);
}
function probeLocal(w, s) {
  const base = L.depth(w, s);
  let d = base, k = K_SAND;

  const sx = L.shore(s);
  const ds = (w - sx) * 0.105;              // talus de plage
  if (ds < d) { d = ds; k = ds < 0 ? K_DRY : K_SAND; }
  if (w < sx - 16) { d = ds; k = K_VEG; }

  const rd = L.reef(s) - w;                 // > 0 : dans le lagon
  if (rd < 26) {
    if (rd <= -8) return { d: 40, k: K_OCEAN };
    const dr = rd >= 0 ? 0.22 + Math.pow(rd / 26, 0.85) * (base - 0.22) : 0.22 + (-rd) * 0.03;
    // la nature du fond suit le haut-fond, pas une distance arbitraire
    if (dr < d) { d = dr; k = dr < 2.6 ? K_REEF : K_SAND; }
  }

  const near = shapesAt(s);
  if (near) for (let i = 0; i < near.length; i++) {
    const p = near[i], dx = w - p.x, dy = s - p.y, q = dx * dx + dy * dy;
    if (q >= p.rout2) continue;
    const rr = shapeR(p, dx, dy);
    if (q >= rr * rr) continue;
    const dp = p.peak + (base - p.peak) * smoothstep(Math.pow(Math.sqrt(q) / rr, p.sand ? 1.4 : 1.5));
    if (dp < d) { d = dp; k = p.sand ? K_SAND : K_CORAL; }
  }
  return { d, k };
}
/* distance à la barrière de récif, en m (pour le ressac audio) */
function reefGap(x, y) {
  const l = L.toLocal(x, y);
  return L.reef(l.s) - l.w;
}

/* rayon d'une patate selon la direction : des formes lobées, pas des ronds */
function shapeR(p, dx, dy) {
  const a = Math.atan2(dy, dx);
  return p.r * 0.86 * (1 + p.w1 * Math.sin(3 * a + p.p1) + p.w2 * Math.sin(5 * a + p.p2));
}
/* ------------------------- champ de courant ----------------------------
   L'eau d'un lagon ne part pas dans n'importe quelle direction : elle
   longe le chenal, et elle contourne les obstacles en accélérant sur
   leurs flancs. Trois termes, dans cet ordre. On calcule en local, on
   renvoie le vecteur en coordonnées MONDE.                               */
function currentAt(x, y, t) {
  if (L.mode === "arch") {
    // grande carte : houle douce, deux veines lentes qui se croisent
    return [
      0.10 * Math.sin(y * 0.004 + L.curPhase) + 0.05 * Math.sin(x * 0.006 - t * 0.05),
      0.10 * Math.cos(x * 0.005 + L.curPhase) + 0.05 * Math.sin(y * 0.007 + t * 0.04)
    ];
  }
  const l = L.toLocal(x, y);
  const w = l.w, s = l.s;
  /* 1. Le courant suit le chenal : on prend la tangente à l'épine dorsale,
        d'amplitude qui respire le long du lagon (le flot s'inverse comme
        une marée) et lentement dans le temps.                           */
  const sl = (L.spine(s + 8) - L.spine(s - 8)) / 16;
  const inv = 1 / Math.hypot(sl, 1);
  const ux = sl * inv, uy = inv;
  /* Deux échelles (≈300 m et ≈840 m) pour que même le lagon le plus court
     traverse plusieurs veines, avec des renverses où le courant redescend
     le lagon. Sans ça, un niveau entier pouvait tomber dans une zone morte. */
  let a0 = 0.15
    + 0.85 * Math.sin(s * 0.021 + L.curPhase)
    + 0.40 * Math.sin(s * 0.0075 - L.curPhase * 1.7);
  // plancher : une renverse ralentit le courant, elle ne l'annule jamais
  a0 = (a0 < 0 ? -1 : 1) * Math.max(0.5, Math.abs(a0));
  const amp = L.baseCur * a0 * (1 + 0.22 * Math.sin(t * 0.06 + L.curPhase));
  let cx = ux * amp, cy = uy * amp;

  /* 2. Venturi : autour d'une patate, l'eau ne traverse pas, elle passe
        à côté en accélérant. C'est l'écoulement potentiel autour d'un
        cylindre : nul au nez de l'obstacle, doublé par le travers.      */
  const near = shapesAt(s);
  if (near) for (let i = 0; i < near.length; i++) {
    const p = near[i];
    if (p.sand) continue;                       // un haut-fond de sable ne bloque pas
    const dx = w - p.x, dy = s - p.y;
    const a = p.r * 1.1, a2 = a * a;
    let r2 = dx * dx + dy * dy;
    if (r2 > a2 * 30) continue;                 // influence jusqu'à ~5 rayons
    if (r2 < a2) r2 = a2;
    const r = Math.sqrt(r2), rx = dx / r, ry = dy / r;
    const k = a2 / r2 * amp * 1.25, dot = ux * rx + uy * ry;
    cx -= k * (2 * dot * rx - ux);
    cy -= k * (2 * dot * ry - uy);
    // tourbillon : rotation autour de la patate, plus forte pres de l'obstacle
    // (decroissance 1/r, pas 1/r²) et alternance sens/horaire. Le courant
    // dominant reste le moteur principal, le tourbillon dechire le sillage.
    const spin = Math.sin(t * 0.5 + p.x * 0.07 + p.y * 0.05);
    const wk = (a / r) * 0.55 * amp * spin;
    cx += -ry * wk;
    cy += rx * wk;
  }

  /* 3. Ni la plage ni la barrière ne laissent passer l'eau : on éteint
        progressivement la composante qui pointe dedans.                 */
  const dS = w - L.shore(s), dR = L.reef(s) - w;
  if (cx < 0) cx *= clamp(dS / 24, 0, 1);
  else cx *= clamp(dR / 24, 0, 1);
  // vecteur local -> monde (rotation d'angle L.ang)
  return [cx * L.ca - cy * L.sa, cx * L.sa + cy * L.ca];
}

/* ------------------- validation : le chenal passe-t-il ? ---------------- */
function pathExists() {
  const C = 3, need = CFG.DRAFT + 0.4, needC = CFG.PATATE + 0.4;
  const x0 = L.bx0, y0 = L.by0, w = Math.ceil((L.bx1 - x0) / C), h = Math.ceil((L.by1 - y0) / C);
  const free = new Uint8Array(w * h);
  const dep = new Float32Array(w * h), knd = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const pr = probe(x0 + i * C + C / 2, y0 + j * C + C / 2);
    dep[j * w + i] = pr.d; knd[j * w + i] = pr.k;
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const th = knd[j * w + i] === K_CORAL ? needC : need;
    let good = dep[j * w + i] > th ? 1 : 0;
    for (let dj = -1; dj <= 1 && good; dj++) for (let di = -1; di <= 1; di++) {
      const jj = j + dj, ii = i + di;
      if (jj < 0 || jj >= h || ii < 0 || ii >= w) { good = 0; break; }
      const th2 = knd[jj * w + ii] === K_CORAL ? needC : need;
      if (dep[jj * w + ii] <= th2) { good = 0; break; }
    }
    free[j * w + i] = good;
  }
  const ci = (x, y) => [Math.round((x - x0 - C / 2) / C), Math.round((y - y0 - C / 2) / C)];
  const [si, sj] = ci(L.start.x, L.start.y), [ai, aj] = ci(L.anch.x, L.anch.y);
  if (si < 0 || sj < 0 || si >= w || sj >= h || !free[sj * w + si]) return false;
  const target = clamp(aj, 0, h - 1) * w + clamp(ai, 0, w - 1);
  const seen = new Uint8Array(w * h), st = [sj * w + si]; seen[sj * w + si] = 1;
  while (st.length) {
    const id = st.pop(); if (id === target) return true;
    const i = id % w, j = (id / w) | 0;
    for (let q = 0; q < 4; q++) {
      const ii = i + (q === 0 ? 1 : q === 1 ? -1 : 0), jj = j + (q === 2 ? 1 : q === 3 ? -1 : 0);
      if (ii < 0 || ii >= w || jj < 0 || jj >= h) continue;
      const nid = jj * w + ii;
      if (seen[nid] || !free[nid]) continue;
      seen[nid] = 1; st.push(nid);
    }
  }
  return false;
}

/* --------------------------- construction ------------------------------ */
function buildLevel(n, seedExtra) {
  if (n === 0) return buildArchipelagoLevel(seedExtra);   // la grande carte
  L.mode = "corridor";
  L.explore = false;
  CFG.K = 4.2;                               // zoom des niveaux couloir
  const S = levelSpec(n);
  const rng = mulberry32(1337 + n * 7919 + (seedExtra | 0) * 104729);
  L.storm = false;                 // la tempête n'existe qu'au dernier niveau
  for (const k in S) L[k] = S[k];
  L.rng = rng;

  /* ---- pose du chenal dans le monde : rotation d'angle S.ang autour de
     l'île principale (centre monde 0,0, rayon World.ISLAND_R). L'origine
     local (w=0, s=0) tombe à distance ISLAND_R du centre, côté océan. ---- */
  L.ang = S.ang; L.ca = Math.cos(L.ang); L.sa = Math.sin(L.ang);
  const IR = World.ISLAND_R;
  L.org = { x: -IR * L.ca, y: -IR * L.sa };
  L.toWorld = (w, s) => ({
    x: L.org.x + w * L.ca - s * L.sa,
    y: L.org.y + w * L.sa + s * L.ca
  });
  L.toLocal = (x, y) => {
    const dx = x - L.org.x, dy = y - L.org.y;
    return { w: dx * L.ca + dy * L.sa, s: -dx * L.sa + dy * L.ca };
  };
  L.reefGap = reefGap;

  const sp = [rng() * TAU, rng() * TAU, rng() * TAU, rng() * TAU];
  /* géométrie du chenal, en coordonnées LOCALES (w à travers, s le long) */
  L.shore = s => -4 + 7.5 * Math.sin(s * 0.0112 + sp[0]) + 4 * Math.sin(s * 0.0281 + sp[1]);
  L.reef = s => S.width + 6.5 * Math.sin(s * 0.0086 + sp[2]) + 3.5 * Math.sin(s * 0.0203 + sp[3]);
  // fond marbré : les bandes de couleur dessinent des contours organiques
  L.depth = (w, s) => clamp(5.5
    + 2.3 * Math.sin(w * 0.019 + s * 0.0074 + sp[0])
    + 1.5 * Math.sin(s * 0.0163 - w * 0.0102 + sp[1])
    + 0.9 * Math.sin(w * 0.047 + s * 0.031 + sp[2])
    + 0.45 * Math.sin(s * 0.084 - w * 0.062 + sp[3]), 3.3, 11.0);

  const q = [rng() * TAU, rng() * TAU, rng() * TAU];
  L.spine = s => {
    const sh = L.shore(s), r = L.reef(s), m = 25;
    const u = 0.5 + S.spineAmp * Math.sin(s * 0.0093 + q[0])
      + S.spineAmp * 0.62 * Math.sin(s * 0.0211 + q[1])
      + S.spineAmp * 0.35 * Math.sin(s * 0.0407 + q[2]);
    return sh + m + clamp(u, 0.04, 0.96) * (r - sh - 2 * m);
  };

  // départ et mouillage, local -> monde
  const stL = { x: L.spine(20), y: 20 };
  const anL = { x: L.spine(S.len - 26), y: S.len - 26, r: 13.5 };
  const stW = L.toWorld(stL.x, stL.y), anW = L.toWorld(anL.x, anL.y);
  L.start = { x: stW.x, y: stW.y };
  L.anch = { x: anW.x, y: anW.y, r: anL.r };

  // bornes locales du monde utile, puis AABB monde (le couloir est tourné)
  let xmin = 1e9, xmax = -1e9;
  for (let s = -40; s <= S.len + 70; s += 8) { xmin = Math.min(xmin, L.shore(s)); xmax = Math.max(xmax, L.reef(s)); }
  const lx0 = Math.floor(xmin - 58), lx1 = Math.ceil(xmax + 34);
  L.ly0 = -46; L.ly1 = S.len + 72;
  const cs = [L.toWorld(lx0, L.ly0), L.toWorld(lx1, L.ly0), L.toWorld(lx0, L.ly1), L.toWorld(lx1, L.ly1)];
  L.bx0 = Math.floor(Math.min(...cs.map(c => c.x)));
  L.bx1 = Math.ceil(Math.max(...cs.map(c => c.x)));
  L.by0 = Math.floor(Math.min(...cs.map(c => c.y)));
  L.by1 = Math.ceil(Math.max(...cs.map(c => c.y)));

  /* ---- patates & taches de sable (générées en local, stockées en monde) ---- */
  let tries = 0, ok = false, want = S.patates;
  while (!ok && tries < 20) {
    tries++;
    L.pat = []; L.sandP = [];
    const clash = (x, y, r) => L.pat.some(p => Math.hypot(p.lx - x, p.ly - y) < p.r + r + 3);
    let guard = 0;
    while (L.pat.length < want && guard < want * 500) {
      guard++;
      const y = 30 + rng() * (S.len - 62);
      const sx = L.shore(y), rx = L.reef(y);
      const x = sx + 15 + rng() * (rx - sx - 28);
      const r = 3.8 + rng() * (5.8 + n * 0.55);
      if (Math.abs(x - L.spine(y)) < r + S.clearance) continue;
      if (Math.hypot(x - anL.x, y - anL.y) < r + 21) continue;
      if (Math.hypot(x - stL.x, y - stL.y) < r + 26) continue;
      if (clash(x, y, r)) continue;
      const emerg = rng() < 0.36;
      const nk = 3 + (rng() * 4 | 0);
      const wp = L.toWorld(x, y);
      L.pat.push({
        x: wp.x, y: wp.y, lx: x, ly: y, r, emerg, ph: rng() * TAU,
        w1: 0.10 + rng() * 0.14, w2: 0.04 + rng() * 0.08, p1: rng() * TAU, p2: rng() * TAU,
        peak: emerg ? -0.55 - rng() * 0.95 : 0.16 + rng() * 0.8,
        lobes: Array.from({ length: nk }, () => ({
          a: rng() * TAU, d: 0.15 + rng() * 0.5, s: 0.2 + rng() * 0.3, h: 0.3 + rng() * 1.1
        }))
      });
    }
    guard = 0;
    while (L.sandP.length < S.sandPatches && guard < S.sandPatches * 400) {
      guard++;
      const y = 30 + rng() * (S.len - 60);
      const sx = L.shore(y), rx = L.reef(y);
      const x = sx + 18 + rng() * (rx - sx - 34);
      const r = 12 + rng() * 20;
      if (Math.hypot(x - stL.x, y - stL.y) < r + 10) continue;
      if (L.pat.some(p => Math.hypot(p.lx - x, p.ly - y) < p.r + r + 2)) continue;
      const wp = L.toWorld(x, y);
      L.sandP.push({
        x: wp.x, y: wp.y, lx: x, ly: y, r, peak: 1.35 + rng() * 1.7,
        w1: 0.12 + rng() * 0.18, w2: 0.05 + rng() * 0.1, p1: rng() * TAU, p2: rng() * TAU
      });
    }
    buildBands();
    ok = pathExists();
    if (!ok) want = Math.max(4, Math.round(want * 0.86));
  }
  L.patates = L.pat.length;

  /* ---- courant : une seule phase à tirer, le reste est géométrique ---- */
  L.curPhase = rng() * TAU;
  L.baseCur = S.baseCur;
  // pointe atteignable : respiration (×1,40 × 1,22) puis venturi au travers (×2)
  L.maxCur = S.baseCur * 1.4 * 1.22 * 2;

  /* ---- vent : direction tirée au sort EN LOCAL, mais l'allure qu'impose l'axe
     du lagon se durcit de niveau en niveau. Niveau 1 : du largue au vent
     arrière, on se laisse pousser. Niveau 6 : du travers au vent debout,
     il faut tirer des bords dans un chenal étroit. Le vent stocké est MONDE. */
  const u = clamp((n - 1) / (CFG.MAXLEVEL - 1), 0, 1);
  if (S.storm) {
    /* Tempête : TRAVERS AVANT TRIBORD AMURE. Le vent vient de l'avant-droit
       mais pas vent debout : entre le près et le travers, la grand-voile
       pousse encore — mais le vent 3× plus fort et les rafales à contre
       en font une lutte. On garde l'amure tribord forcée.            */
    L.windTwa = 62 + rng() * 16;
  } else {
    const twaMin = lerp(82, 14, u), twaMax = lerp(178, 94, u);
    L.windTwa = twaMin + rng() * (twaMax - twaMin);        // allure dans l'axe
  }
  if (L.night) {
    // Niveau nocturne : brise de terre de biais, cap boussole 300-330°.
    // En convention locale (avant rotation) : windFrom ∈ [2π/3, 5π/6].
    L.windFrom = lerp(2 * Math.PI / 3, 5 * Math.PI / 6, rng());
    L.windTwa = (L.windFrom - Math.PI / 2) * R2D;
  } else {
    // tempête : signe forcé, vent de TRIBORD (windFrom = π/2 - twa) ;
    // ailleurs il reste tiré au sort (bâbord ou tribord).
    const sgn = S.storm ? -1 : (rng() < 0.5 ? 1 : -1);
    L.windFrom = Math.PI / 2 + sgn * L.windTwa * D2R;
  }
  L.windFrom = (L.windFrom + L.ang) % TAU;   // local -> monde, normalisé
  L.windFrom0 = L.windFrom;          // cap de référence pour la dérive lente
  // tempête : le vent tourne beaucoup, la rose des vents est vivante
  L.windDrift = (rng() < 0.5 ? 1 : -1) * (S.storm ? 0.05 : 0.014 + 0.012 * n / CFG.MAXLEVEL); // rad/s
  L.windPow0 = S.windPow;              // vent nominal (brise de mer établie)
  L.windPow = S.windPow;               // vent effectif (recalculé chaque frame)
  L.windKn = S.windPow / 2;            // anémomètre (suit le vent effectif)
  L.gustPhase = rng() * TAU;           // phase des rafales de transition thermique
  L.duskFlash = L.night;               // repères de transition vent (déjà passés la nuit)
  L.landFlash = L.night;

  /* ---- décor (local -> monde) ---- */
  L.palms = [];
  for (let y = L.ly0; y < L.ly1; y += 6 + rng() * 11) {
    const sx = L.shore(y), nP = 1 + (rng() * 2 | 0);
    for (let i = 0; i < nP; i++) {
      const wp = L.toWorld(sx - 7 - rng() * 34, y + (rng() - 0.5) * 7);
      L.palms.push({
        x: wp.x, y: wp.y,
        r: 3.0 + rng() * 2.2, ph: rng() * TAU,
        fronds: 6 + (rng() * 3 | 0), lean: (rng() - 0.5) * 1.6,
        tone: rng()
      });
    }
  }
  L.rocks = [];
  for (let y = L.ly0; y < L.ly1; y += 24 + rng() * 60) {
    const wp = L.toWorld(L.shore(y) + (rng() - 0.5) * 8, y);
    L.rocks.push({ x: wp.x, y: wp.y, r: 1.4 + rng() * 2.4, ph: rng() * TAU });
  }
  L.crabs = [];
  for (let y = L.ly0; y < L.ly1; y += 11) {
    if (rng() < 0.82) continue;
    const wp = L.toWorld(L.shore(y) - 3 - rng() * 6, y);
    L.crabs.push({
      x: wp.x, y: wp.y, amp: 2.4 + rng() * 2.2, ph: rng() * TAU,
      spd: 0.10 + rng() * 0.05
    });
  }
  L.huts = [];
  for (let i = 0; i < 2 + (n > 2 ? 1 : 0); i++) {
    const y = 70 + rng() * (S.len - 140), sx = L.shore(y);
    const wp = L.toWorld(sx - 13 - rng() * 12, y);
    L.huts.push({ x: wp.x, y: wp.y, a: (rng() - 0.5) * 0.6 });
  }

  /* ---- faune ---- (absente dans la tempête : les animaux ont fui)
     Coordonnées MONDE, caps MONDE. */
  L.fauna = [];
  if (!S.storm) {
    const kinds = ["raie", "tortue", "banc", "requin", "dauphin", "banc", "raie", "banc", "tortue"];
    for (let i = 0; i < 18 + n * 3; i++) {
      const y = rng() * S.len, sx = L.shore(y), rx = L.reef(y);
      const wp = L.toWorld(sx + 14 + rng() * (rx - sx - 28), y);
      L.fauna.push(makeFauna(kinds[(rng() * kinds.length) | 0], wp.x, wp.y, rng));
    }
  }

  /* ---- pêcheurs : barques locales qui errent dans le lagon ----
     Niveaux 3 à 5 seulement (le 6 est nocturne : ils sont rentrés).
     bx,by = base en LOCAL ; x,y = position MONDE courante.                */
  L.fishers = [];
  if (n >= 3 && n < CFG.MAXLEVEL) {
    for (let y = 70; y < S.len - 70; y += 100 + rng() * 22) {
      const sx = L.shore(y), rx = L.reef(y);
      const cx = sx + (rx - sx) * (0.30 + rng() * 0.40);
      const mode = rng() < 0.5 ? "circle" : "pendulum";
      const wp = L.toWorld(cx, y);
      L.fishers.push({
        bx: cx, by: y, x: wp.x, y: wp.y, h: rng() * TAU + L.ang, ph: rng() * TAU,
        mode, amp: 7 + rng() * 6, spd: 0.34 + rng() * 0.16, h0: rng() * TAU,
        sunken: 0, drifted: false, dx: 0, dy: 0, beached: false
      });
    }
  }

  L.time = 0;
  L.sun = L.night ? NIGHT_SUN : 0;      // le niveau nocturne démarre de nuit
  L.nightFlashed = L.night;
  L.trail = [];
  SUN = sunParams(L.sun);

  /* îles nommées du monde (carte papier, missions, lore) : l'île principale
     (fixe, centre 0,0 — les 7 niveaux sont des segments de SA côte) et la
     pointe de mouillage du niveau courant */
  World.islands.length = 0;
  World.placeIsland("Raiatea", 0, 0, IR, "island");
  World.placeIsland("Mouillage", L.anch.x, L.anch.y, L.anch.r, "anchorage");
}

/* Soleil en balancier : triangle 0 -> 1 -> 0 -> 1… (nuit noire atteinte puis
   le jour revient, et inversement). Niveau nocturne : calé en haut du cycle. */
function sunCycle(t, dayLength, night) {
  const ph = (t / dayLength) % 2;
  const tri = ph < 1 ? ph : 2 - ph;
  return night ? NIGHT_SUN + (1 - NIGHT_SUN) * tri : tri;
}

/* --------------------- niveau 0 : l'archipel ---------------------------
   Une seule grande carte (2600 x 2600 m) générée par World.buildArchipelago :
   Raiatea et son lagon avec UNE passe dans la barrière, atolls ouverts ou
   fermés, épaves, baleines. Le bateau démarre dans le lagon face à la
   passe ; le mouillage est au large, de l'autre côté. Zoom arrière.        */
function buildArchipelagoLevel(seedExtra) {
  L.mode = "arch";
  L.explore = true;                          // monde seul : pas de cata, pas de HUD
  L.n = 0; L.storm = false; L.night = false;
  L.len = 2600; L.width = 2600;
  L.dayLength = 7200; L.time = 0; L.sun = 0.35; L.nightFlashed = true;
  L.curPhase = 1.7; L.baseCur = 0.12; L.maxCur = 0.5;
  L.windTwa = 120; L.windFrom = 2.4; L.windFrom0 = 2.4;
  L.windDrift = 0.01; L.windPow0 = 8; L.windPow = 8; L.windKn = 4;
  L.gustPhase = 0; L.duskFlash = true; L.landFlash = true;
  L.fishers = [];
  L.trail = [];
  CFG.K = 1.6;                               // zoom arrière sur la grande carte
  // repères "couloir" dégénérés mais sûrs hors du chenal
  L.toWorld = (w, s) => ({ x: w, y: s });
  L.toLocal = (x, y) => ({ w: x, s: y });
  L.shore = () => -1e9; L.reef = () => 1e9; L.spine = () => 0; L.depth = () => 40;
  L.reefGap = () => -100;
  World.buildArchipelago(1337 + (seedExtra | 0) * 104729);
  SUN = sunParams(L.sun);
}
