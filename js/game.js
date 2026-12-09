"use strict";
/* ==========================================================================
   POE NINA — états, entrées, boucle
   ========================================================================== */

const SAVE_KEY = "poenina.best";

const Game = {
  state: "title",            // title | loading | brief | play | pause | dead | win | done | explore
  msg: null, msgT: 0,
  best: 1, seedBump: 0,
  deadT: 0, winT: 0,
  pending: 0,

  flash(m, d) { this.msg = m; this.msgT = d || 2; },
  shake(v) { cam.shake = Math.max(cam.shake, v); },

  boot() {
    // (on récupère au passage la progression enregistrée sous l'ancien nom)
    try {
      const v = localStorage.getItem(SAVE_KEY) || localStorage.getItem("avanui.best") || "1";
      this.best = clamp(parseInt(v), 1, CFG.MAXLEVEL);
    } catch (e) { }
    kbDetect();
    resize();
    initCaustics();
    buildLevel(1, 0);
    World.reset();
    resetBoat();
    cam.x = B.x; cam.y = B.y;
    initCurrentParticles();
    const b = document.getElementById("boot"); if (b) b.remove();
  },

  /* charge un niveau : on affiche un voile le temps de peindre le lagon */
  goLevel(n) {
    this.state = "loading"; this.pending = n;
  },
  doLoad() {
    const n = this.pending;
    buildLevel(n, this.seedBump);
    World.reset();
    MapUI.reset();
    resetBoat();
    parts.length = 0;
    resetRain();
    cam.x = n === 0 ? L.start.x : B.x;       // niveau 0 : on observe depuis le lagon
    cam.y = n === 0 ? L.start.y : B.y;
    cam.shake = 0;
    initCurrentParticles();
    this.msg = null; this.msgT = 0;
    this.state = n === 0 ? "explore" : "brief";   // niveau 0 : le monde seul, caméra libre
  },
  play() {
    this.state = "play";
    Snd.init();
    Snd.intensity = L.n >= 3 ? 2 : 1;
    Snd.transpose = ((L.n - 1) % 3) * 2;
    Snd.startMusic(); Snd.setSurf(1);
    Snd.setStorm(L.storm ? 1 : 0);        // hurlement de tempête : niveau 7 seulement
  },
  /* choc encaissé : on perd une chance mais on flotte encore */
  impact(cause, left) {
    Snd.sHit(); this.shake(5.5);
    for (let i = 0; i < 12; i++) spawnSpray(B.x, B.y, 2.4);
    for (let i = 0; i < 3; i++) spawnDebris(B.x, B.y);
    spawnRipple(B.x, B.y, 1.5);
    const what = cause === "patate" ? "PATATE" : cause === "barriere" ? "BARRIÈRE" : cause === "barque" ? "BARQUE" : "ÉCHOUAGE";
    this.flash(what + " ! COQUE ENDOMMAGÉE — " + left +
      (left > 1 ? " CHANCES RESTANTES" : " DERNIÈRE CHANCE"), 3);
    setTimeout(() => Snd.sBeep(false), 260);
  },

  die(reason) {
    if (!B.alive) return;
    B.alive = false; B.dead = reason; this.deadT = 0;
    Snd.setEngine(0, 0); Snd.setSurf(0.4); Snd.setStorm(0);
    if (reason === "sable") {
      Snd.sGround(); this.shake(5);
      for (let i = 0; i < 10; i++) spawnSpray(B.x, B.y, 2);
      Snd.sStingLose(0.6);
    } else if (reason === "nuit") {
      Snd.sStingLose(0.3);
    } else {
      Snd.sSink(); this.shake(9);
      for (let i = 0; i < 22; i++) spawnSpray(B.x, B.y, 3.2);
      for (let i = 0; i < 9; i++) spawnDebris(B.x, B.y);
      Snd.sStingLose(3.0);            // le stinger attend la fin du naufrage
    }
    this.state = "dead";
  },
  win() {
    if (this.state === "win") return;
    this.state = "win"; this.winT = 0;
    Snd.setEngine(0, 0); Snd.setStorm(0);
    Snd.sAnchorSet(); Snd.sStingWin(1.35);
    for (let i = 0; i < 5; i++) spawnRipple(B.x, B.y, 1 + i * 2);
    if (L.n >= this.best) {
      this.best = Math.min(CFG.MAXLEVEL, L.n + 1);
      try { localStorage.setItem(SAVE_KEY, String(this.best)); } catch (e) { }
    }
  },
  retry() { this.seedBump++; this.goLevel(L.n); },
  next() {
    if (L.n >= CFG.MAXLEVEL) { this.state = "done"; Snd.stopMusic(); return; }
    this.seedBump = 0; this.goLevel(L.n + 1);
  },
  confirm() {                       // touche ESPACE selon l'état
    switch (this.state) {
      // on reprend au niveau débloqué : la progression est conservée
      case "title": Snd.init(); this.seedBump = 0; this.goLevel(this.best); break;
      case "brief": this.play(); break;
      case "play":
        B.sail = !B.sail;
        Snd.sSail(!B.sail);
        this.flash(B.sail ? "ON HISSE LA GRAND-VOILE…" : "ON AFFALE…", 3.5);
        break;
      case "pause": this.togglePause(); break;
      case "dead": this.retry(); break;
      case "win": this.next(); break;
      case "done": this.seedBump = 0; this.goLevel(this.best); break;
    }
  },

  togglePause() {
    if (this.state !== "play" && this.state !== "pause") return;
    this.state = this.state === "play" ? "pause" : "play";
    CHEAT.buf = "";                       // on repart d'une séquence vierge
    if (this.state === "pause") { Snd.stopMusic(); Snd.setEngine(0, 0); Snd.setStorm(0); }
    else { Snd.startMusic(); for (const k in Input) Input[k] = 0; }
  },
  mapPrev: "play",
  /* grande carte "papier" : ouverte par double-clic sur la minimap */
  toggleMap() {
    if (this.state === "map") this.state = this.mapPrev === "map" ? "play" : this.mapPrev;
    else if (this.state === "play" || this.state === "pause") { this.mapPrev = this.state; this.state = "map"; }
  },
  newGame() {
    this.seedBump = 0;
    this.goLevel(1);
  },
  // repartir du niveau débloqué (depuis le titre ou la fin de partie)
  resumeGame() {
    this.seedBump = 0;
    this.goLevel(this.best);
  },
  toggleEngine() {
    if (this.state !== "play" || !B.alive) return;
    if (B.engineDead > 0) { this.flash("LE MOTEUR EST EN PANNE", 1.6); Snd.sBeep(false); return; }
    B.engineOn = !B.engineOn;
    if (B.engineOn) {
      B.starting = 0.95; B.engineOk = 0;
      Snd.sStart(); this.flash("DÉMARRAGE DU MOTEUR…", 1.6);
    } else {
      Snd.sStop(); Snd.setEngine(0, 0); this.flash("MOTEUR COUPÉ", 1.6);
    }
  }
};

/* ----------------------------- entrées --------------------------------- */
const Input = { up: 0, down: 0, left: 0, right: 0, anchor: 0 };
/* On lit le code PHYSIQUE de la touche : sur AZERTY, Z=KeyW, Q=KeyA, A=KeyQ. */
const CODEMAP = {
  KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down",
  KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right",
  KeyQ: "anchor", Enter: "anchor"
};
const KEYMAP = { z: "up", w: "up", s: "down", q: "left", d: "right", a: "anchor" };

/* ---- accès dev : dans la pause, taper ZQSDZQSD saute le niveau ----------
   On lit les touches physiques, donc la même gestuelle du bout des doigts
   marche en AZERTY (Z Q S D) comme en QWERTY (W A S D).                  */
const CHEAT = { seq: "WASDWASD", buf: "" };
function cheatKey(e) {
  if (Game.state !== "pause") { CHEAT.buf = ""; return; }
  const m = /^Key([A-Z])$/.exec(e.code || "");
  const c = m ? m[1] : (e.key || "").toUpperCase();
  if (!/^[A-Z]$/.test(c)) return;
  CHEAT.buf = (CHEAT.buf + c).slice(-CHEAT.seq.length);
  if (CHEAT.buf !== CHEAT.seq) return;
  CHEAT.buf = "";
  Snd.sBeep(true);
  if (L.n >= CFG.MAXLEVEL) { Game.state = "done"; Snd.stopMusic(); return; }
  Game.flash("ACCÈS DEV — NIVEAU " + (L.n + 1), 3);
  Game.seedBump = 0; Game.goLevel(L.n + 1);
}

function onKey(e, down) {
  kbLearn(e);                     // on apprend le vrai nom des touches
  const act = CODEMAP[e.code] || KEYMAP[(e.key || "").toLowerCase()];
  if (act) { Input[act] = down ? 1 : 0; e.preventDefault(); }
  if (!down) return;
  cheatKey(e);
  const k = (e.key || "").toLowerCase();
  if (Game.state === "map") {
    if (e.code === "Space" || e.code === "Enter" || e.key === "Escape" || k === "p") { e.preventDefault(); Game.toggleMap(); }
    return;
  }
  if (Game.state === "explore") {
    // mode création : seules les flèches (caméra, gérées plus haut) et
    // ÉCHAP (retour au titre) ont un effet ; la molette zoome (wheel ci-dessus)
    if (e.key === "Escape") Game.state = "title";
    return;
  }
  if (k === "0" && Game.state === "title") { Game.seedBump = 0; Game.goLevel(0); }
  if (e.code === "Space" || e.key === " " || e.key === "Spacebar") { e.preventDefault(); Game.confirm(); }
  if (k === "r" && (Game.state === "play" || Game.state === "dead" || Game.state === "pause")) Game.retry();
  if (k === "p" || e.code === "Escape" || e.key === "Escape") { e.preventDefault(); Game.togglePause(); }
  if (k === "n" && (Game.state === "pause" || Game.state === "title" || Game.state === "done")) Game.newGame();
  if (e.code === "KeyE" || k === "e") Game.toggleEngine();
  if (k === "m") Game.flash(Snd.toggleMute() ? "SON COUPÉ" : "SON ACTIVÉ", 1.2);
}
window.addEventListener("keydown", e => onKey(e, true));
window.addEventListener("keyup", e => onKey(e, false));
window.addEventListener("blur", () => { for (const k in Input) Input[k] = 0; });
/* zoom à la molette : on peut se rapprocher du cata (K max = niveaux couloir)
   ou s'éloigner pour voir plus de la grande carte (niveau 0) */
window.addEventListener("wheel", (e) => {
  if (Game.state !== "play" && Game.state !== "pause" && Game.state !== "map" && Game.state !== "explore") return;
  const f = e.deltaY > 0 ? 1 / 1.18 : 1.18;
  const K0 = CFG.K, K1 = clamp(CFG.K * f, 1.2, 4.2);
  if (K1 === K0) return;
  /* zoom centré sur le pointeur : le point du monde sous la souris reste
     fixe à l'écran (comportement standard d'une carte)                     */
  const r = cv.getBoundingClientRect();
  const mx = (e.clientX - r.left) * (W / r.width), my = (e.clientY - r.top) * (H / r.height);
  const wx = cam.x + (mx - W / 2) / K0, wy = cam.y - (my - H / 2) / K0;
  CFG.K = K1;
  cam.x = wx - (mx - W / 2) / K1;
  cam.y = wy + (my - H / 2) / K1;
}, { passive: true });
/* double-clic sur la minimap -> grande carte (dblclick est fiable partout,
   e.detail sur pointerdown ne l'est pas sur tous les navigateurs) */
function openMapIfOnMinimap(clientX, clientY) {
  if (Game.state !== "play" && Game.state !== "pause" && Game.state !== "map") return false;
  const r = cv.getBoundingClientRect();
  const px = (clientX - r.left) * (W / r.width), py = (clientY - r.top) * (H / r.height);
  if (px >= MINIMAP.x && px <= MINIMAP.x + MINIMAP.w && py >= MINIMAP.y && py <= MINIMAP.y + MINIMAP.h) {
    Game.toggleMap(); return true;
  }
  return false;
}
cv.addEventListener("pointerdown", (e) => {
  Snd.init();
  if (e.detail === 2 && openMapIfOnMinimap(e.clientX, e.clientY)) return;
  if (Game.state === "title" || Game.state === "brief") Game.confirm();
});
cv.addEventListener("dblclick", (e) => { openMapIfOnMinimap(e.clientX, e.clientY); });

/* ------------------------------ boucle --------------------------------- */
let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  Snd.__t += dt;
  Game.msgT -= dt;
  const st = Game.state;

  /* ---------------------------- mise à jour --------------------------- */
  if (st === "play") {
    const tgt = Input.up ? 1 : Input.down ? -0.4 : 0;
    B.thr += (tgt - B.thr) * Math.min(1, dt * 2.2);
    const s = (Input.right ? 1 : 0) - (Input.left ? 1 : 0);
    B.steer += (s - B.steer) * Math.min(1, dt * 6);

    L.time += dt;
    /* Cycle jour/nuit en BALLANCIER : L.sun oscille 0 -> 1 -> 0 -> 1…
       Atteinte la nuit noire, le jour revient doucement, et inversement.
       La nuit reste un durcissement (couleurs perdues, vue réduite).      */
    L.sun = sunCycle(L.time, L.dayLength, L.night);
    SUN = sunParams(L.sun);
    // ---- vent : brise de mer -> tombée du soir -> brise de terre ----
    // Le soleil ne se lève jamais : L.sun ne fait que monter vers la nuit.
    // Plein jour (sun<0.80) : brise de mer établie, vent nominal.
    // Crépuscule (sun 0.80->0.90) : le vent tombe (contraste thermique meurt).
    // Nuit (sun 0.90->1.0) : la brise de terre prend le relais, plus faible
    // mais exagérée (78 %) pour ne pas laisser le joueur en pétole.
    const s80 = clamp((L.sun - 0.80) / 0.10, 0, 1);   // 0->1 sur le crépuscule
    const s90 = clamp((L.sun - 0.90) / 0.10, 0, 1);   // 0->1 sur la nuit
    let therm;
    if (L.storm) therm = 1.0;                       // la tempête ne faiblit pas
    else if (L.sun < 0.80) therm = 1.0;
    else if (L.sun < 0.90) therm = lerp(1.0, 0.70, s80);
    else therm = lerp(0.70, 0.78, s90);
    // rafales de transition thermique (±20 %, ~12 s) sur la fenêtre de bascule
    const trans = (L.sun >= 0.80 && L.sun <= 0.97);
    // tempête : grosses rafales permanentes (±35 %, ~9 s) — le vent respire
    // fort autour du nominal, c'est lui qui donne le rythme du niveau.
    const gust = L.storm ? 1 + 0.35 * Math.sin(L.time * 0.7 + L.gustPhase)
      : trans ? 1 + 0.20 * Math.sin(L.time * 0.5 + L.gustPhase) : 1;
    L.windPow = L.windPow0 * therm * gust;
    L.windKn = L.windPow / 2;
    // le vent dérive lentement : la rose des vents est vivante. Borne élargie
    // à ±30°, dérive accélérée pendant la transition (brise qui se cherche).
    const wd = angDiff(L.windFrom, L.windFrom0);
    const driftMul = trans ? 1.8 : 1.0;
    if (Math.abs(wd) < 0.52) L.windFrom += L.windDrift * dt * driftMul;
    /* tempête : RAFALES À CONTRE. Toutes les 20-40 s, le vent saute de
       40-60° pendant 3-6 s (souvent dans le sens qui nous contrarie :
       une vraie dévente forcée, le bateau perd sa route) puis revient.
       C'est elles qui font rater un virement ou embarder un barré.  */
    if (L.storm) {
      if (L.gustNext === undefined || L.gustNext === null) { L.gustNext = 20 + Math.random() * 20; L.gustT = 0; L.gustA = 0; }
      if (L.gustT > 0) {
        L.gustT -= dt;
        L.windPow *= 1 + 0.18 * Math.sin(L.gustT * 6);   // la bourrasque tremble
        if (L.gustT <= 0) { L.gustNext = 20 + Math.random() * 20; L.gustA = 0; }
      } else {
        L.gustNext -= dt;
        if (L.gustNext <= 0) {
          L.gustA = (Math.random() < 0.5 ? 1 : -1) * (40 + Math.random() * 20) * D2R;
          L.gustT = 3 + Math.random() * 3;
          Snd.sGust();
          Game.flash("RAFALE À CONTRE !", 1.5);
        }
      }
      // relaxation continue vers windFrom0 + rafale : la dérive lente ne
      // peut pas laisser le vent figé hors de sa rose après une bourrasque
      L.windFrom += (L.gustA - angDiff(L.windFrom, L.windFrom0)) * Math.min(1, dt * 1.8);
    }
    // repérés visuels de la transition
    if (!L.duskFlash && L.sun > 0.80) { L.duskFlash = true; Game.flash("LE VENT TOMBE — FIN DE JOURNÉE", 3); }
    if (!L.landFlash && L.sun > 0.90) { L.landFlash = true; Game.flash("BRISE DE TERRE — RAFRALES", 3); }
    if (!L.nightFlashed && L.sun > 0.97) {
      L.nightFlashed = true;
      Game.flash("LA NUIT EST TOMBÉE — ON NAVIGUE À LA CARTE", 4);
      Snd.sBeep(false);
    }
    // balancier : quand le jour revient, on réarme l'annonce de nuit
    if (L.nightFlashed && L.sun < 0.85) L.nightFlashed = false;

    updateBoat(dt, L.time);
    updateFauna(dt, L.time);
    updateFishers(dt, L.time);
    // collision barques de peche : test cercle vs coque (OBB) du catamaran,
    // pas centre-a-centre (la proue et le bau comptaient avant -> trop permissif).
    if (L.fishers && B.alive && B.invuln <= 0) {
      const FR = 2.1;                  // rayon d'encombrement de la barque (m)
      const HL = 5.1, HW = 2.6;        // demi-longueur / demi-largeur coque cata (m)
      const ch = Math.cos(B.h), sh = Math.sin(B.h);
      for (const f of L.fishers) {
        if (f.sunken > 0) continue;
        const dx = f.x - B.x, dy = f.y - B.y;
        const lx = dx * ch + dy * sh;           // repere bateau : avant (+x)
        const ly = -dx * sh + dy * ch;           //                tribord (+y)
        const cx = clamp(lx, -HL, HL);          // point le plus proche sur la coque
        const cy = clamp(ly, -HW, HW);
        if (Math.hypot(lx - cx, ly - cy) < FR) {
          f.sunken = 0.001;
          B.hull--;
          if (B.hull <= 0) { Game.die("barque"); break; }
          B.invuln = 1.9; B.hitFlash = 1;
          Game.impact("barque", B.hull);
          for (let i = 0; i < 8; i++) spawnSpray(f.x, f.y, 1.6);
          spawnRipple(f.x, f.y, 1.2);
          break;
        }
      }
    }
    updateCurrentParticles(dt, L.time);
    updateEddies(dt, L.time);
    updateParts(dt);
    updateBird(dt);
    updateRain(dt);
    // cri d'oiseau épisodique (l'ambiance lagon, plus rare au moteur)
    if (Math.random() < dt * 0.06 && B.engineDead === 0 && Math.abs(B.thr) < 0.3) Snd.sBird();

    const running = B.engineOn && B.engineDead === 0 && B.starting <= 0;
    Snd.setEngine(running ? 0.55 + 0.45 * Math.abs(B.thr) : 0, running ? clamp(Math.abs(B.thr), 0, 1) : 0);
    Snd.setSurf(clamp(1.25 - L.reefGap(B.x, B.y) / 55, 0.15, 1.25));
    Snd.intensity = (B.engineDead > 0) ? 0.5 : (L.n >= 3 ? 2 : 1);

    // vapeur au capot moteur quand ça cuit vraiment
    if (B.temp > 0.86 && Math.random() < dt * 7) {
      const c = Math.cos(B.h), s2 = Math.sin(B.h);
      spawnSpray(B.x - 4.2 * c, B.y - 4.2 * s2, 0.5);
    }
    // étincelles jaillissent du capot en surchauffe sévère
    if (B.temp > 0.88 && B.alive && Math.random() < dt * 22) {
      const c = Math.cos(B.h), s2 = Math.sin(B.h);
      const ox = B.x - 4.2 * c - 0.5 * s2, oy = B.y - 4.2 * s2 + 0.5 * c;
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * TAU;
        const sp = 0.8 + Math.random() * 1.4;
        spawnSpark(ox, oy, -c * 0.3 + Math.cos(a) * sp, -s2 * 0.3 + Math.sin(a) * sp);
      }
    }
    // fumée grise pendant le toussement : annonce la panne
    if (B.sputter > 0 && B.alive && Math.random() < dt * 10) {
      const c = Math.cos(B.h), s2 = Math.sin(B.h);
      const ox = B.x - 4.2 * c - 0.5 * s2, oy = B.y - 4.2 * s2 + 0.5 * c;
      const vx = -c * 0.5 + B.cx * 0.5 + (Math.random() - 0.5) * 0.3;
      const vy = -s2 * 0.5 + B.cy * 0.5 + (Math.random() - 0.5) * 0.3;
      spawnHaze(ox, oy, vx, vy);
    }
    // fumée noire à l'échappement quand le moteur est en panne : il tousse
    if (B.engineDead > 0 && B.alive && Math.random() < dt * 14) {
      const c = Math.cos(B.h), s2 = Math.sin(B.h);
      // capot moteur à l'arrière de la nacelle, légèrement tribord
      const ox = B.x - 4.2 * c - 0.5 * s2, oy = B.y - 4.2 * s2 + 0.5 * c;
      // dérive vers l'arrière + un peu de courant
      const vx = -c * 0.6 + B.cx * 0.5 + (Math.random() - 0.5) * 0.4;
      const vy = -s2 * 0.6 + B.cy * 0.5 + (Math.random() - 0.5) * 0.4;
      spawnSmoke(ox, oy, vx, vy);
    }
  }
  else if (st === "dead") {
    Game.deadT += dt;
    updateBoat(dt, L.time); updateParts(dt); updateFauna(dt, L.time);
    updateFishers(dt, L.time);
    updateCurrentParticles(dt, L.time);
    updateEddies(dt, L.time);
    updateBird(dt);
    // bulles et remous pendant que le bateau s'enfonce
    if (B.dead !== "sable" && B.dead !== "nuit") {
      if (B.sinking < 0.95 && Math.random() < dt * 22) spawnRipple(B.x + (Math.random() - 0.5) * 8, B.y + (Math.random() - 0.5) * 8, 0.25);
      if (B.sinking < 0.5 && Math.random() < dt * 6) spawnDebris(B.x, B.y);
    }
    Snd.setEngine(0, 0);
  }
  else if (st === "win") {
    Game.winT += dt;
    updateBoat(dt, L.time); updateParts(dt); updateFauna(dt, L.time);
    updateFishers(dt, L.time);
    updateCurrentParticles(dt, L.time);
    updateEddies(dt, L.time);
    updateBird(dt);
  }
  else if (st === "brief") { updateFauna(dt, 0); updateFishers(dt, 0); }
  else if (st === "explore") {
    /* Niveau 0 "création" : le monde seul (archipel, décor, faune), sans
       cata ni HUD. La caméra se déplace aux flèches — temporaire, pour
       observer le monde pendant sa construction ; le zoom reste à la molette. */
    L.time += dt;
    L.sun = sunCycle(L.time, L.dayLength, L.night);
    SUN = sunParams(L.sun);
    updateFauna(dt, L.time);
    updateCurrentParticles(dt, L.time);
    updateEddies(dt, L.time);
    updateParts(dt);
    updateBird(dt);
    updateRain(dt);
    const sp = 520 / CFG.K;                  // vitesse écran constante (px/s -> m/s)
    const ax = (Input.right ? 1 : 0) - (Input.left ? 1 : 0);
    const ay = (Input.up ? 1 : 0) - (Input.down ? 1 : 0);
    cam.x = clamp(cam.x + ax * sp * dt, L.bx0 - 80, L.bx1 + 80);
    cam.y = clamp(cam.y + ay * sp * dt, L.by0 - 80, L.by1 + 80);
    cam.shake = 0; SHX = 0; SHY = 0;
  }

  /* ------------------------------ caméra ------------------------------ */
  if (st === "play" || st === "dead" || st === "win" || st === "pause" || st === "brief") {
    const lead = 16;
    const tx = B.x + Math.cos(B.h) * lead * 0.35 + (B.vx + B.cx + B.lx) * 2.4;
    const ty = B.y + Math.sin(B.h) * lead * 0.35 + (B.vy + B.cy + B.ly) * 2.4;
    const k = Math.min(1, dt * 2.6);
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    cam.shake *= Math.pow(0.02, dt);
    SHX = (Math.random() - 0.5) * cam.shake * 2.4;
    SHY = (Math.random() - 0.5) * cam.shake * 2.4;
  }

  /* ------------------------------ rendu ------------------------------- */
  if (st === "title") { titleScreen(Snd.__t); requestAnimationFrame(frame); return; }
  if (st === "done") { doneScreen(Snd.__t); requestAnimationFrame(frame); return; }
  if (st === "loading") {
    loadingOverlay();
    requestAnimationFrame(() => { Game.doLoad(); last = performance.now(); requestAnimationFrame(frame); });
    return;
  }
  if (st === "map") {
    drawWorld(Snd.__t);
    drawHUD(Snd.__t);
    MapUI.draw(Snd.__t);
    requestAnimationFrame(frame);
    return;
  }
  if (st === "explore") {
    drawWorld(Snd.__t);                      // monde seul : pas de HUD, pas de minimap
    requestAnimationFrame(frame);
    return;
  }

  drawWorld(Snd.__t);
  drawHUD(Snd.__t);
  if (st === "brief") briefScreen(Snd.__t);
  if (st === "pause") pauseOverlay(Snd.__t);
  // on laisse l'animation de naufrage se dérouler avant le panneau
  const wait = (B.dead === "sable" || B.dead === "nuit") ? 1.3 : 3.4;
  if (st === "dead" && Game.deadT > wait) overlayEnd(Snd.__t);
  if (st === "win" && Game.winT > 1.35) overlayEnd(Snd.__t);

  requestAnimationFrame(frame);
}

Game.boot();
requestAnimationFrame(frame);

/* handle de debug : vérif rapide sans outil externe */
window.__poenina = {
  Game, L, B, World, probe, pathExists,
  check() {
    try {
      return {
        ok: pathExists() && World.tiles.size >= 0 && World.islands.length > 0,
        path: pathExists(), tiles: World.tiles.size,
        islands: World.islands.length, level: L.n
      };
    } catch (e) { return { ok: false, err: String(e) }; }
  }
};
