/* Charge les fichiers du jeu (scripts classiques à globales) dans Node,
   sans navigateur : seule la logique "pure" (génération, sondage, courants)
   est testable ici — le rendu reste couvert par test/smoke.js.
   Chaque fichier de test charge UNE fois (les const globales se déclarent
   dans le scope du process).                                            */
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const ROOT = path.resolve(__dirname, "../..");

/* stubs DOM minimaux : core.js lit document/window au chargement */
function installStubs() {
  if (globalThis.document) return;
  const mkCanvas = () => {
    const c = { width: 300, height: 150, style: {}, addEventListener() { } };
    c.getContext = () => new Proxy({}, {
      get(t, k) {
        if (k === "canvas") return c;
        if (k === "createImageData" || k === "getImageData")
          return (w, h) => ({ data: new Uint8ClampedArray(Math.max(1, w * h * 4)), width: w, height: h });
        if (k === "measureText") return () => ({ width: 8 });
        return () => { };
      },
      set() { return true; }
    });
    return c;
  };
  globalThis.window = globalThis;
  globalThis.addEventListener = () => { };
  globalThis.localStorage = { getItem: () => null, setItem() { } };
  globalThis.document = {
    getElementById: () => mkCanvas(),
    createElement: t => t === "canvas" ? mkCanvas() : { style: {} }
  };
}

function load(files) {
  installStubs();
  const code = files.map(f => fs.readFileSync(path.join(ROOT, "js", f), "utf8")).join("\n;\n");
  vm.runInThisContext(code, { filename: "poenina-" + files.join("+") + ".js" });
  return vm.runInThisContext(
    "({ L, World, probe, probeLocal, currentAt, buildLevel, pathExists, reefGap })");
}

module.exports = { load, ROOT };
