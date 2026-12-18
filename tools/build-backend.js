/* Copies the shared pricing engine into the Apps Script project (backend/Pricing.gs). */
const fs = require("fs"), path = require("path");
const src = fs.readFileSync(path.join(__dirname, "..", "assets", "pricing.js"), "utf8").replace(/\nif \(typeof module[^\n]*\n?$/, "\n");
fs.writeFileSync(path.join(__dirname, "..", "backend", "Pricing.gs"), "/* AUTO-COPIED from assets/pricing.js by tools/build-backend.js – edit the original. */\n" + src);
console.log("backend/Pricing.gs written");
