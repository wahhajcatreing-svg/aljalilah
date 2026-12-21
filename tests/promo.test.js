/* Opening delivery promotion (free delivery in an area, the saved fee kept): the shared price rule
   and the REAL backend (Code.gs) in the in-memory Apps Script emulator.
   No real orders, no real emails.   node tests/promo.test.js */
const assert = require("assert"), path = require("path");
const { createGAS } = require("./gas-emulator");
const Pricing = require("../assets/pricing.js");
const ROOT = path.join(__dirname, ".."), SITE = "http://site.test";
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];

/* ---------- shared rule (website and server use the same file) ---------- */
const cat = require("../data/catalog.json");
const withAreas = areas => Object.assign({}, cat, { settings: Object.assign({}, cat.settings, { delivery: { areas } }) });
const AMMAN = { id: "amman", fee: 5, freeOver: 300, active: true, name: { en: "Amman" } };
const OUT = { id: "outside", fee: null, freeOver: null, active: true, name: { en: "Outside Amman" } };
const ON = withAreas([Object.assign({}, AMMAN, { promoFree: true }), Object.assign({}, OUT, { promoFree: true })]);
const OFF = withAreas([Object.assign({}, AMMAN, { promoFree: false }), OUT]);
const OLD = withAreas([AMMAN, OUT]);                       // settings saved before the promotion existed
const small = { items: [{ id: "pickles--500-gr", qty: 1 }], area: "amman" };

let q = Pricing.quote(ON, small, {});
ok(q.ok && q.delivery.free && q.delivery.reason === "promo" && q.delivery.fee === 0 && q.delivery.regular === 5, "promotion ON: Amman delivery charged JOD 0, regular fee 5 kept for display");
ok(q.total === q.subtotal, "promotion ON: total = subtotal (no delivery added)");
ok(q.delivery.left === null, "promotion ON: no 'JOD x away from free delivery' hint");
q = Pricing.quote(OFF, small, {});
ok(!q.delivery.free && q.delivery.fee === 5 && q.total === q.subtotal + 5 && q.delivery.reason === null, "promotion OFF: normal JOD 5 fee applies again");
q = Pricing.quote(OLD, small, {});
ok(!q.delivery.free && q.delivery.fee === 5 && q.total === q.subtotal + 5, "no promotion setting (as today): JOD 5 fee, unchanged behaviour");
for (const s of ["TRUE", "true", true]) ok(Pricing.quote(withAreas([Object.assign({}, AMMAN, { promoFree: s })]), small, {}).delivery.reason === "promo", "promotion flag stored as " + JSON.stringify(s) + " is understood");
for (const s of ["FALSE", "", null, 0, false]) ok(Pricing.quote(withAreas([Object.assign({}, AMMAN, { promoFree: s })]), small, {}).delivery.fee === 5, "promotion flag " + JSON.stringify(s) + " = off");
q = Pricing.quote(ON, Object.assign({}, small, { area: "outside" }), {});
ok(q.delivery.tbc && !q.delivery.free && q.delivery.reason === null, "outside Amman stays 'confirmed by phone' even if the flag is set there");
q = Pricing.quote(OFF, Object.assign({}, small, { area: "outside" }), {});
ok(q.delivery.tbc && !q.delivery.free, "outside Amman unchanged with the promotion off");
const big = { items: [{ id: "mansaf-local--5-kg", qty: 4 }], area: "amman", gift: "kunafa" };
const qOn = Pricing.quote(ON, big, {}), qOff = Pricing.quote(OFF, big, {});
ok(qOff.delivery.free && qOff.delivery.reason === "threshold" && qOn.delivery.free && qOn.total === qOff.total, "orders above JOD 300: free either way, same total");
ok(JSON.stringify(qOn.lines) === JSON.stringify(qOff.lines) && qOn.subtotal === qOff.subtotal, "product prices identical with the promotion on or off");
ok(JSON.stringify(qOn.gift) === JSON.stringify(qOff.gift), "gift rule identical with the promotion on or off");
const pct = { code: "X10", type: "percent", value: 10, active: true };
const dOn = Pricing.quote(ON, { items: [{ id: "mansaf-local--5-kg", qty: 1 }], area: "amman" }, { code: "X10", discount: pct, today: "2026-12-21" });
const dOff = Pricing.quote(OFF, { items: [{ id: "mansaf-local--5-kg", qty: 1 }], area: "amman" }, { code: "X10", discount: pct, today: "2026-12-21" });
ok(dOn.discount.amount === dOff.discount.amount && dOn.total === dOff.total - 5, "discount codes unchanged; only the JOD 5 delivery differs");

/* ---------- real backend in the emulator ---------- */
const g = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery" } });
g.ctx.setup();
const T = g.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
const live = g.get({ action: "catalog" });
const areas0 = live.settings.delivery.areas;
ok(areas0.find(a => a.id === "amman").fee === 5 && !areas0.some(a => a.promoFree), "starting point: Amman JOD 5, no promotion");
for (const k of ["delivery.promo", "delivery.promoLine"]) ok(LANGS.every(l => typeof live.ui[k][l] === "string" && live.ui[k][l].length > 3), k + " served in all 8 languages");
ok(live.ui["delivery.promo"].ar === "التوصيل هدية منا بمناسبة الافتتاح 🎁" && live.ui["delivery.promo"].en.startsWith("Complimentary Delivery – Our Opening Gift to You!"), "promotion message: approved Arabic and English wording");
ok(LANGS.every(l => /\{area\}/.test(live.ui["delivery.promoLine"][l]) && /\{was\}/.test(live.ui["delivery.promoLine"][l]) && /\{free\}/.test(live.ui["delivery.promoLine"][l])), "promotion line has {area} {was} {free} in every language");

const setPromo = on => g.post({ action: "admin", op: "saveSetting", token: T, key: "delivery",
  value: Object.assign({}, live.settings.delivery, { areas: areas0.map(a => a.id === "amman" ? Object.assign({}, a, { promoFree: on }) : a) }) });
const cust = { name: "Promo Test", phone: "0791234567", area: "amman", neighborhood: "Abdoun", address: "Street 1, Building 2", date: "2099-01-01", time: "18:00" };
const tok = () => "promo-" + Math.random().toString(36).slice(2) + Date.now();
const order = (lang, area) => g.post({ action: "order", token: tok(), lang, items: [{ id: "pickles--500-gr", qty: 2 }], customer: Object.assign({}, cust, { area: area || "amman" }) });

ok(setPromo(true).ok, "dashboard save: promotion ON for Amman (existing delivery setting)");
const c1 = g.get({ action: "catalog" });
const am1 = c1.settings.delivery.areas.find(a => a.id === "amman");
ok(am1.promoFree === true && am1.fee === 5 && am1.freeOver === 300, "promotion ON: the JOD 5 fee and the JOD 300 rule stay saved");
ok(JSON.stringify(c1.settings.delivery.areas.find(a => a.id === "outside")) === JSON.stringify(areas0.find(a => a.id === "outside")), "outside-Amman area untouched");
ok(JSON.stringify(c1.items) === JSON.stringify(live.items) && JSON.stringify(c1.settings.gift) === JSON.stringify(live.settings.gift) && JSON.stringify(c1.settings.ordering) === JSON.stringify(live.settings.ordering), "products, prices, gift and ordering settings unchanged");
q = g.post({ action: "quote", items: [{ id: "pickles--500-gr", qty: 2 }], area: "amman" });
ok(q.delivery.free && q.delivery.reason === "promo" && q.delivery.regular === 5 && q.total === q.subtotal, "server quote: delivery JOD 0 during the promotion");
const tampered = g.post({ action: "order", token: tok(), lang: "en", expectTotal: q.total + 5, items: [{ id: "pickles--500-gr", qty: 2 }], customer: cust });
ok(tampered.error === "CHANGED", "a browser still expecting the JOD 5 fee is asked to review the new total");
const o1 = order("en");
ok(o1.ok && o1.quote.delivery.free && o1.quote.delivery.reason === "promo" && o1.quote.total === o1.quote.subtotal, "server order: delivery JOD 0, total = subtotal");
const row1 = g.ctx.readTable_("Orders").find(r => r.ref === o1.ref);
ok(row1.delivery === 0 && row1.total === o1.quote.subtotal, "Orders sheet row: delivery 0, total without delivery");
const inv1 = g.get({ action: "invoice", ref: o1.ref, k: o1.viewKey });
ok(inv1.ok && inv1.order.quote.delivery.fee === 0 && inv1.order.quote.delivery.reason === "promo" && inv1.order.quote.total === o1.quote.subtotal, "customer invoice data: delivery 0 with the promotion reason");
const pdfName = r => Object.values(g.files).find(f => f.name.startsWith("AlJalilah-Provisional-" + r + "-")).blob.bytes.toString("utf8");
const pdf1 = pdfName(o1.ref);
ok(/Free/.test(pdf1) && pdf1.includes("Complimentary Delivery – Our Opening Gift to You!") && !pdf1.includes("🎁") && !pdf1.includes("JOD 5.000"), "English invoice PDF: delivery Free, opening-gift line, no JOD 5 charge");
const oa = order("ar"); const pdfA = pdfName(oa.ref);
ok(oa.ok && pdfA.includes("مجاني") && pdfA.includes("التوصيل هدية منا بمناسبة الافتتاح") && !pdfA.includes("🎁"), "Arabic invoice PDF: مجاني + opening-gift line");
const oOut = order("en", "outside");
ok(oOut.ok && oOut.quote.delivery.tbc && !oOut.quote.delivery.free && JSON.parse(g.ctx.readTable_("Orders").find(r => r.ref === oOut.ref).json).quote.delivery.tbc, "outside Amman during the promotion: still 'to be confirmed'");

ok(setPromo(false).ok, "dashboard save: promotion OFF");
const am2 = g.get({ action: "catalog" }).settings.delivery.areas.find(a => a.id === "amman");
ok(am2.promoFree === false && am2.fee === 5, "promotion OFF: fee JOD 5 still saved");
const o2 = order("en");
ok(o2.ok && !o2.quote.delivery.free && o2.quote.delivery.fee === 5 && o2.quote.total === o2.quote.subtotal + 5, "promotion OFF: server charges JOD 5 again automatically");
ok(g.ctx.readTable_("Orders").find(r => r.ref === o2.ref).delivery === 5, "Orders sheet row: delivery 5");
const pdf2 = pdfName(o2.ref);
ok(pdf2.includes("JOD 5.000") && !pdf2.includes("Opening Gift"), "invoice PDF with the promotion off: JOD 5.000, no promotion line");
ok(g.get({ action: "invoice", ref: o1.ref, k: o1.viewKey }).order.quote.delivery.fee === 0, "earlier promotion order keeps its JOD 0 delivery after the promotion ends");
ok(!JSON.stringify(g.get({ action: "catalog" })).includes("owner@private.test"), "owner email never in public data");

console.log("promo tests passed: " + n);
