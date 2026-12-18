/* Builds data/catalog.json (seed + offline fallback) from tools/seed/*.js */
const fs = require("fs"), path = require("path");
const { categories, dishes, items } = require("./seed/catalog-source");
const { ui, settings } = require("./seed/ui-source");
categories.forEach((c, i) => { c.order = i + 1; c.active = true; c.minQty = c.minQty || 0; });
dishes.forEach(d => { d.active = true; });
const cat = { version: "seed-" + new Date().toISOString().slice(0, 10), settings, ui, categories, dishes, items };
fs.writeFileSync(path.join(__dirname, "..", "data", "catalog.json"), JSON.stringify(cat));
console.log("categories", categories.length, "dishes", dishes.length, "items", items.length, "ui", Object.keys(ui).length,
  "bytes", fs.statSync(path.join(__dirname, "..", "data", "catalog.json")).size);
const ids = items.map(i => i.id); console.log("unique ids", new Set(ids).size === ids.length);
