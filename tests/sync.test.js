/* Dashboard → website synchronization of delivery settings (fee, free-delivery threshold, areas, opening
   promotion), on the REAL backend (Code.gs) in the in-memory Apps Script emulator.
   No real orders, no real emails.   node tests/sync.test.js */
const assert = require("assert"), path = require("path");
const { createGAS } = require("./gas-emulator");
const ROOT = path.join(__dirname, ".."), SITE = "http://site.test";
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };

const g = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery" } });
g.ctx.setup();
const T = g.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
const cat = () => g.get({ action: "catalog" });
const amman = c => c.settings.delivery.areas.find(a => a.id === "amman");
const save = del => g.post({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: del });
const quote = () => g.post({ action: "quote", items: [{ id: "pickles--500-gr", qty: 2 }], area: "amman" });

const c0 = cat(), d0 = c0.settings.delivery;
ok(amman(c0).fee === 5 && amman(c0).freeOver === 300 && !amman(c0).promoFree, "start: Amman JOD 5, free above 300, promotion off");
ok(cat().version === c0.version, "catalog served from the cache: same version on the next request");
ok(g.cache.has("cat:" + c0.version + ":n") && g.cache.has("settings:" + c0.version), "cached copies are stored under their catalog version");

const withAmman = (o) => Object.assign({}, d0, { areas: d0.areas.map(a => a.id === "amman" ? Object.assign({}, a, o) : a) });
ok(save(withAmman({ fee: 7, freeOver: 250 })).ok, "dashboard: Amman fee 7, free above 250");
const c1 = cat();
ok(c1.version !== c0.version, "a save moves the catalog version on (pages see the change)");
ok(amman(c1).fee === 7 && amman(c1).freeOver === 250, "the very next catalog request has fee 7 / above 250 (no waiting for the cache)");
let q = quote();
ok(q.delivery.fee === 7 && q.total === q.subtotal + 7, "server price check uses the new fee at once (orders and checkout agree)");

ok(save(withAmman({ fee: 7, freeOver: 250, promoFree: true })).ok, "dashboard: opening promotion ON");
const c2 = cat(); q = quote();
ok(c2.version !== c1.version && amman(c2).promoFree === true && q.delivery.free && q.delivery.reason === "promo", "promotion ON reaches the catalog and the server price check at once");
ok(save(withAmman({ fee: 7, freeOver: 250, promoFree: false })).ok && !amman(cat()).promoFree && quote().delivery.fee === 7, "promotion OFF: fee 7 charged again at once");

const zarqa = { id: "zarqa", fee: 8, freeOver: null, active: true, name: { en: "Zarqa" } };
ok(save(Object.assign({}, d0, { areas: d0.areas.concat([zarqa]) })).ok, "dashboard: new delivery area added");
const c3 = cat();
ok(c3.settings.delivery.areas.some(a => a.id === "zarqa" && a.fee === 8), "new area in the catalog at once");
ok(g.post({ action: "quote", items: [{ id: "pickles--500-gr", qty: 2 }], area: "zarqa" }).delivery.fee === 8, "new area priced by the server at once");

/* the timing case: a visitor's request that read the data just before a save finished keeps that copy only
   under the OLD version, so it can never be served once the version has moved on */
const vOld = cat().version;
ok(save(d0).ok, "dashboard: back to the original areas (JOD 5, above 300)");
const vNew = cat().version;
const stale = JSON.stringify(Object.assign({}, c3.settings, { delivery: withAmman({ fee: 99 }) }));
g.cache.set("settings:" + vOld, stale); g.cache.set("settings", stale);        // a late writer of old data (old and pre-v6 cache keys)
g.cache.delete("cat:" + vNew + ":n");                                          // force the catalog to be rebuilt from settings
const c4 = cat();
ok(c4.version === vNew && amman(c4).fee === 5 && amman(c4).freeOver === 300, "a late copy of old settings is never served after a save (fee 5, not 99)");
ok(quote().delivery.fee === 5, "server price check ignores the late copy too");

/* every dashboard change that shows on the website moves the version on */
const vers = [cat().version];
const step = (m, r) => { ok(r.ok, m); const v = cat().version; ok(!vers.includes(v), m + " → new catalog version"); vers.push(v); };
const item = cat().items.find(i => i.id === "pickles--500-gr");
step("dashboard: item saved", g.post({ action: "admin", op: "saveItem", token: T, record: Object.assign({}, item) }));
step("dashboard: gift setting saved", g.post({ action: "admin", op: "saveSetting", token: T, key: "gift", value: cat().settings.gift }));
step("dashboard: advance-payment setting saved", g.post({ action: "admin", op: "saveSetting", token: T, key: "payment", value: cat().settings.payment }));
step("dashboard: text saved", g.post({ action: "admin", op: "saveUI", token: T, key: "delivery.title", values: cat().ui["delivery.title"] }));
ok(cat().items.find(i => i.id === "pickles--500-gr").price === item.price, "prices unchanged by these saves");
ok(!JSON.stringify(cat()).includes("owner@private.test"), "owner email never in public data");

console.log("sync tests passed: " + n);
