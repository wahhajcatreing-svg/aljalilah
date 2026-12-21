/* Builds the Apps Script files that are generated from the website sources:
   1. backend/Pricing.gs  – a copy of the shared pricing engine (assets/pricing.js).
   2. the UI_DEFAULTS_ block in backend/Code.gs – texts the backend supplies itself when the live
      "UI" sheet has no row for them yet (texts added after the Sheet was first set up). Its keys are
      the keys already in that block plus every key of tools/seed/pay-texts.json; the wording always
      comes from tools/seed/ui-source.js, so website and backend can never disagree. */
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const src = fs.readFileSync(path.join(ROOT, "assets", "pricing.js"), "utf8").replace(/\nif \(typeof module[^\n]*\n?$/, "\n");
fs.writeFileSync(path.join(ROOT, "backend", "Pricing.gs"), "/* AUTO-COPIED from assets/pricing.js by tools/build-backend.js – edit the original. */\n" + src);
console.log("backend/Pricing.gs written");

const codePath = path.join(ROOT, "backend", "Code.gs"), code = fs.readFileSync(codePath, "utf8");
const m = code.match(/var UI_DEFAULTS_ = \{\n([\s\S]*?)\n\};/);
if (!m) throw new Error("UI_DEFAULTS_ block not found in backend/Code.gs");
const { ui } = require("./seed/ui-source.js");
const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
const have = [...m[1].matchAll(/^  "([^"]+)":/gm)].map(x => x[1]);
const PAYK = Object.keys(require("./seed/pay-texts.json"));
/* payment texts come only from pay-texts.json: earlier payment keys that were removed there are dropped */
const keys = have.filter(k => !/^(pay|adm|status\.(awaiting_payment|payment_review|deposit_verified|payment_issue)|done\.await)/.test(k) || PAYK.includes(k)).concat(PAYK.filter(k => !have.includes(k)));
const lines = keys.map(k => {
  if (!ui[k]) throw new Error("No text for " + k + " in tools/seed/ui-source.js");
  return `  ${JSON.stringify(k)}: { ${LANGS.map(l => `${l}: ${JSON.stringify(ui[k][l])}`).join(", ")} }`;
});
const out = code.replace(m[0], "var UI_DEFAULTS_ = {\n" + lines.join(",\n") + "\n};");
if (out !== code) fs.writeFileSync(codePath, out);
console.log("backend/Code.gs UI_DEFAULTS_: " + keys.length + " texts" + (out !== code ? " (updated)" : " (unchanged)"));

/* 3. assets/ui-fallback.js – the same payment / document texts for the website, used only when the live catalog
      does not have a text yet (e.g. a catalog cached by the previous backend version right after a deployment) */
const fb = {}; PAYK.forEach(k => { fb[k] = {}; LANGS.forEach(l => { fb[k][l] = ui[k][l]; }); });
fs.writeFileSync(path.join(ROOT, "assets", "ui-fallback.js"), "/* AUTO-GENERATED from tools/seed/pay-texts.json by tools/build-backend.js – edit the original. */\nwindow.AJ_UI_FALLBACK = " + JSON.stringify(fb) + ";\n");
console.log("assets/ui-fallback.js: " + PAYK.length + " texts");
