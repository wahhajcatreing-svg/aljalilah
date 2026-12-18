const assert = require("assert"), path = require("path"); const { createGAS } = require("./gas-emulator");
const ROOT = path.join(__dirname, ".."), SITE = "http://site.test";
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const g = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery" } });
ok(/Setup complete: 91/.test(g.ctx.setup()), "setup");
const cat = g.get({ action: "catalog" }); ok(cat.ok && cat.items.length === 91 && cat.ui["btn.order"].fr === "Commander en ligne", "catalog");
ok(!JSON.stringify(cat).includes("owner@private.test"), "owner email never in public catalog");
const tok = () => "tok-" + Math.random().toString(36).slice(2) + Date.now();
const cust = { name: "Test Customer", phone: "0791234567", area: "amman", neighborhood: "Abdoun", address: "Street 1, Building 2", date: "2099-01-01", time: "18:00", notes: "Ring twice" };
// quote w/o code
let q = g.post({ action: "quote", items: [{ id: "mansaf-imported--1.5-kg", qty: 2 }], area: "amman" });
ok(q.ok && q.total === 55, "quote");
// admin login + discount creation
ok(g.post({ action: "admin", op: "login", password: "wrong" }).error === "WRONG_PASSWORD", "wrong pw");
const T = g.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token; ok(T, "login");
ok(g.post({ action: "admin", op: "data", token: "forged" }).error === "AUTH", "forged token rejected");
ok(g.post({ action: "admin", op: "saveDiscount", token: T, record: { code: "ramadan10", type: "percent", value: 10, active: true, maxUses: 2, used: 0 } }).ok, "create code");
q = g.post({ action: "quote", items: [{ id: "mansaf-local--5-kg", qty: 3 }, { id: "rice-nuts--1-kg", qty: 5 }], area: "amman", code: "Ramadan10" });
ok(q.discount && q.discount.amount === 31 && q.total === 284, "server discount + threshold after discount");
ok(g.post({ action: "quote", items: [{ id: "pickles--500-gr", qty: 1 }], code: "NOPE" }).discountError === "INVALID", "invalid code");
// order with tampered price → server price used
const t1 = tok();
let o = g.post({ action: "order", token: t1, lang: "ar", gift: "service", code: "RAMADAN10", items: [{ id: "mansaf-local--5-kg", qty: 3, price: 1 }, { id: "rice-nuts--1-kg", qty: 5 }], customer: cust });
ok(o.ok && /^AJ-\d{6}-[A-Z0-9]{4}$/.test(o.ref) && o.quote.total === 284, "order placed " + JSON.stringify(o).slice(0, 200));
ok(g.outbox.length === 1 && g.outbox[0].to === "owner@private.test" && g.outbox[0].attachments.length === 2, "owner email with 2 PDFs (ar + en)");
ok(g.outbox[0].htmlBody.includes("Test Customer") && g.outbox[0].htmlBody.includes("RAMADAN10") && g.outbox[0].htmlBody.includes("JOD 284.000"), "email content");
// duplicate submit with same token → same order, no new email, usage counted once
let o2 = g.post({ action: "order", token: t1, lang: "ar", gift: "service", code: "RAMADAN10", items: [{ id: "mansaf-local--5-kg", qty: 3 }, { id: "rice-nuts--1-kg", qty: 5 }], customer: cust });
ok(o2.ok && o2.duplicate && o2.ref === o.ref && g.outbox.length === 1, "duplicate prevented");
// usage limit 2
ok(g.post({ action: "order", token: tok(), code: "RAMADAN10", items: [{ id: "pickles--500-gr", qty: 1 }], customer: cust }).ok, "2nd use");
const o3 = g.post({ action: "order", token: tok(), code: "RAMADAN10", items: [{ id: "pickles--500-gr", qty: 1 }], customer: cust });
ok(!o3.ok && o3.promoError === "USED_UP", "usage limit enforced");
// charity minimum, gift required, field validation, past date, honeypot
ok(g.post({ action: "order", token: tok(), items: [{ id: "charity-meal--rice-with-chicken", qty: 39 }], customer: cust }).error === "ITEMS", "39 meals rejected");
ok(g.post({ action: "order", token: tok(), items: [{ id: "mansaf-local--5-kg", qty: 3 }], customer: cust }).error === "GIFT", "gift choice required");
ok(g.post({ action: "order", token: tok(), gift: "kunafa", items: [{ id: "mansaf-local--5-kg", qty: 3 }], customer: cust }).ok, "gift order ok");
const bad = g.post({ action: "order", token: tok(), items: [{ id: "pickles--500-gr", qty: 1 }], customer: Object.assign({}, cust, { phone: "12", date: "2000-01-01", name: "" }) });
ok(bad.error === "FIELDS" && ["name", "phone", "date"].every(f => bad.fields.includes(f)), "field validation");
ok(g.post({ action: "order", website: "http://spam", token: tok(), items: [{ id: "pickles--500-gr", qty: 1 }], customer: cust }).error === "SPAM", "honeypot");
ok(g.post({ action: "order", token: tok(), expectTotal: 5, items: [{ id: "pickles--500-gr", qty: 1 }], customer: cust }).error === "CHANGED", "changed-total guard");
// customer invoice needs the view key; no owner email leaked
ok(g.get({ action: "invoice", ref: o.ref, k: "wrong" }).error === "NOT_FOUND", "invoice key required");
const inv = g.get({ action: "invoice", ref: o.ref, k: o.viewKey }); ok(inv.ok && inv.order.quote.total === 284 && !JSON.stringify(inv).includes("owner@private.test"), "customer invoice");
// admin: price change affects NEW orders only, old order keeps its price
ok(g.post({ action: "admin", op: "saveItem", token: T, record: { id: "mansaf-local--5-kg", dish: "mansaf-local", price: 110 } }).ok, "price change");
ok(g.get({ action: "catalog" }).items.find(i => i.id === "mansaf-local--5-kg").price === 110, "catalog shows new price");
ok(g.get({ action: "invoice", ref: o.ref, k: o.viewKey }).order.quote.lines[0].price === 100, "historical order keeps old price");
// add product, deactivate code, set status, invoice pdf, upload image, add language
ok(g.post({ action: "admin", op: "saveDish", token: T, record: { id: "kunafa-tray", category: "appetizers", order: 99, active: true, image: "", name: { en: "Kunafa Tray", ar: "صينية كنافة" }, desc: { en: "Warm cheese kunafa." } } }).ok, "add dish");
ok(g.post({ action: "admin", op: "saveItem", token: T, record: { id: "kunafa-tray--3-kg", dish: "kunafa-tray", order: 1, active: true, available: true, orderable: true, price: 18, unit: "tray", minQty: 1, step: 1, maxQty: 50, size: { en: "3 KG" } } }).ok, "add item");
ok(g.get({ action: "catalog" }).items.some(i => i.id === "kunafa-tray--3-kg" && i.price === 18), "new product live");
ok(g.post({ action: "quote", items: [{ id: "kunafa-tray--3-kg", qty: 2 }] }).subtotal === 36, "new product orderable");
ok(g.post({ action: "admin", op: "saveDiscount", token: T, record: { code: "RAMADAN10", type: "percent", value: 10, active: false } }).ok, "deactivate");
ok(g.post({ action: "quote", items: [{ id: "pickles--500-gr", qty: 1 }], code: "RAMADAN10" }).discountError === "INVALID", "deactivated code rejected");
ok(g.post({ action: "admin", op: "setStatus", token: T, ref: o.ref, status: "confirmed" }).ok, "status");
const d = g.post({ action: "admin", op: "data", token: T }); ok(d.orders[0].status && d.orders.find(x => x.ref === o.ref).status === "confirmed" && d.discounts.length === 1, "orders in dashboard");
const pdf = g.post({ action: "admin", op: "invoicePdf", token: T, ref: o.ref }); ok(pdf.ok && pdf.base64.length > 100 && /INV-\d{4}-00001/.test(pdf.filename), "invoice pdf");
ok(/^https:\/\/lh3\.googleusercontent\.com\/d\//.test(g.post({ action: "admin", op: "uploadImage", token: T, name: "x.jpg", mime: "image/jpeg", data: "AAAA" }).url), "image upload");
ok(g.post({ action: "admin", op: "uploadImage", token: T, name: "x.svg", mime: "image/svg+xml", data: "AAAA" }).error === "SERVER", "svg upload refused");
ok(g.post({ action: "admin", op: "addLanguage", token: T, code: "de", name: "Deutsch", dir: "ltr" }).ok && g.get({ action: "catalog" }).settings.languages.length === 9, "add language");
ok(g.post({ action: "admin", op: "saveUI", token: T, key: "btn.order", values: { de: "Online bestellen" } }).ok && g.get({ action: "catalog" }).ui["btn.order"].de === "Online bestellen", "translation edit");
ok(g.post({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: { areas: [{ id: "amman", fee: 5, freeOver: 300, active: true, name: { en: "Amman" } }, { id: "zarqa", fee: 8, freeOver: null, active: true, name: { en: "Zarqa" } }] } }).ok, "areas");
ok(g.post({ action: "quote", items: [{ id: "pickles--500-gr", qty: 1 }], area: "zarqa" }).total === 9, "configured outside fee");
// email failure is recorded, order still saved
const g2 = createGAS({ root: ROOT, site: SITE, failEmail: true, props: { SITE_URL: SITE, OWNER_EMAIL: "x@y.z", ADMIN_PASSWORD: "correct-horse-battery" } }); g2.ctx.setup();
const of = g2.post({ action: "order", token: tok(), items: [{ id: "pickles--500-gr", qty: 1 }], customer: cust });
const T2 = g2.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
ok(of.ok && /FAILED/.test(g2.post({ action: "admin", op: "data", token: T2 }).orders[0].emailStatus), "email failure recorded");
// brute force lockout
for (let i = 0; i < 8; i++) g2.post({ action: "admin", op: "login", password: "nope" });
ok(g2.post({ action: "admin", op: "login", password: "correct-horse-battery" }).error === "LOCKED", "lockout");
// save the invoice HTML renders for visual check
const fs = require("fs"); fs.mkdirSync(path.join(__dirname, "out"), { recursive: true });
Object.values(g.files).filter(f => /\.pdf$/.test(f.name)).forEach(f => fs.writeFileSync(path.join(__dirname, "out", f.name.replace(/\.pdf$/, ".html")), f.blob.bytes));
console.log("backend tests passed:", n);
