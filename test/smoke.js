/* Test de fumée headless pour POE NINA.
   Charge le jeu dans Node avec des stubs navigateur (canvas 2D en no-op,
   audio, localStorage…), fait tourner ~110 frames et vérifie que le jeu
   démarre, passe en "play", cuit ses tuiles de décor et garde son cache LRU
   borné. Usage : node test/smoke.js   (exit 0 = OK, 1 = échec)          */
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");

/* ------------------------- stubs navigateur ------------------------- */
function mkCtx(canvas) {
  return new Proxy({}, {
    get(t, k) {
      if (k === "canvas") return canvas;
      if (k === "createImageData" || k === "getImageData")
        return (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h });
      if (k === "createPattern") return () => ({});
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop() { } });
      if (k === "measureText") return () => ({ width: 8 });
      return () => { };
    },
    set() { return true; }
  });
}
function mkCanvas() {
  const c = { width: 300, height: 150, style: {}, addEventListener() { }, remove() { },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 800 }) };
  c.getContext = () => mkCtx(c);
  return c;
}
const mainCv = mkCanvas();
globalThis.window = globalThis;
globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
const winHandlers = {};
globalThis.addEventListener = (type, cb) => { (winHandlers[type] = winHandlers[type] || []).push(cb); };
globalThis.localStorage = { getItem: () => null, setItem() { } };
globalThis.document = {
  getElementById: id => id === "cv" ? mainCv : { remove() { } },
  createElement: t => t === "canvas" ? mkCanvas() : { style: {}, addEventListener() { } }
};
globalThis.Image = class { set src(v) { } };
function deepStub() {
  const f = function () { return deepStub(); };
  return new Proxy(f, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => 0; return deepStub(); },
    set() { return true; },
    apply() { return deepStub(); }
  });
}
globalThis.AudioContext = class { constructor() { return deepStub(); } };
let rafCb = null;
globalThis.requestAnimationFrame = cb => { rafCb = cb; };

/* ------------------------- charge le jeu ---------------------------- */
const files = ["core.js", "audio.js", "level.js", "world.js", "terrain.js", "boat.js",
  "fauna.js", "render.js", "endshot.js", "hud.js", "mapui.js", "game.js"];
const code = files.map(f => fs.readFileSync(path.join(ROOT, "js", f), "utf8")).join("\n;\n");
vm.runInThisContext(code, { filename: "poenina-bundle.js" });

function frames(n, dtMs) {
  for (let i = 0; i < n; i++) {
    const cb = rafCb; rafCb = null;
    if (!cb) throw new Error("pas de callback rAF");
    cb(performance.now() + i * (dtMs || 16.7));
  }
}
function assert(cond, msg) { if (!cond) throw new Error("ASSERT: " + msg); }

/* ----------------------------- scénario ----------------------------- */
frames(5);                                              // écran titre
const boot = globalThis.__poenina.check();
assert(boot.ok && boot.path && boot.islands > 0, "boot invalide: " + JSON.stringify(boot));

vm.runInThisContext("globalThis.__t = { Game, L, B, World, Input, cam, CFG };");
const { Game, L, B, World, Input, cam, CFG } = globalThis.__t;

Game.confirm(); frames(3);                             // titre -> chargement
Game.confirm(); frames(40);                             // brief -> play
assert(Game.state === "play", "état attendu play, eu " + Game.state);
assert(World.tiles.size > 0, "aucune tuile cuite");
assert(globalThis.__poenina.check().ok, "check() en play");

/* la caméra se déplace loin : le cache LRU doit rester borné */
cam.x = L.bx0 + 5; cam.y = L.by0 + 5; frames(10);
cam.x = L.bx1 - 5; cam.y = L.by1 - 5; frames(10);
assert(World.tiles.size <= World.MAX_TILES, "LRU non borné: " + World.tiles.size);

/* le bateau avance, le jeu tourne sans erreur */
Input.up = 1; frames(60);
assert(B.alive, "le bateau est mort pendant le smoke");

/* niveau 0 : archipel en mode "explore" — monde seul, caméra aux flèches */
Game.goLevel(0); frames(3);
assert(Game.state === "explore", "niveau 0 -> explore, eu " + Game.state);
assert(L.mode === "arch" && L.explore === true, "niveau 0 en mode arch/explore");
assert(World.ARCH.length >= 6, "archipel généré");
assert(World.tiles.size > 0, "tuiles cuites sur la grande carte");
const cx0 = cam.x, cy0 = cam.y;
Input.up = 1; Input.right = 1; frames(30);
assert(cam.y > cy0 && cam.x > cx0, "les flèches déplacent la caméra en explore");
Input.up = 0; Input.right = 0;
cam.x = L.bx1 + 500; cam.y = L.by1 + 500; frames(5);
assert(cam.x <= L.bx1 + 80 && cam.y <= L.by1 + 80, "caméra bornée aux limites du monde");
/* zoom à la molette en explore : avant = zoom in, arrière = zoom out,
   centré sur le pointeur (hors centre -> la caméra se décale) */
const wheel = winHandlers.wheel[0];
const K0 = CFG.K, camX0 = cam.x;
wheel({ deltaY: -120, clientX: 100, clientY: 400 });
assert(CFG.K > K0, "wheel avant zoome (K=" + CFG.K + " <= " + K0 + ")");
assert(cam.x !== camX0, "zoom centré sur le pointeur : la caméra se décale");
wheel({ deltaY: 120, clientX: 100, clientY: 400 });
assert(Math.abs(CFG.K - K0) < 1e-9, "wheel arrière revient au zoom initial");
for (let i = 0; i < 60; i++) wheel({ deltaY: -120, clientX: 640, clientY: 400 });
assert(CFG.K <= 4.2 + 1e-9, "zoom borné au max 4.2, K=" + CFG.K);
for (let i = 0; i < 80; i++) wheel({ deltaY: 120, clientX: 640, clientY: 400 });
assert(CFG.K >= 1.2 - 1e-9, "zoom borné au min 1.2, K=" + CFG.K);

/* retour au jeu couloir : la grande carte s'ouvre toujours depuis le play */
Game.goLevel(1); frames(3);
assert(Game.state === "brief", "niveau 1 -> brief, eu " + Game.state);
Game.confirm(); frames(30);
assert(Game.state === "play" && L.mode === "corridor", "niveau 1 en play");
Game.toggleMap(); frames(5);
assert(Game.state === "map", "grande carte ouverte");
Game.toggleMap(); frames(5);
assert(Game.state === "play", "grande carte fermée");

console.log("SMOKE OK — état " + Game.state + ", niveau " + L.n +
  ", tuiles " + World.tiles.size + ", pos " + B.x.toFixed(1) + "," + B.y.toFixed(1) +
  ", archipel " + World.ARCH.length + " îles");
process.exit(0);
