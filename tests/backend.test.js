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
const DAY = g.ctx.Utilities.formatDate(new Date(), "Asia/Amman", "yyMMdd");
ok(o.ok && o.ref === DAY + "01" && o.invoiceNo === o.ref && o.quote.total === 284, "order placed – number " + o.ref + " = invoice number (YYMMDD01)");
const m0 = g.outbox[0], noPrice = s => !/JOD|د\.أ|\d+\.\d{3}|284|100|31\b|RAMADAN10|خصم|المجموع|الإجمالي/.test(s);
ok(g.outbox.length === 1 && m0.to === "owner@private.test" && !(m0.attachments || []).length, "one owner email, no priced PDF attached");
ok(m0.htmlBody.includes("dir='rtl'") && m0.htmlBody.includes("طلب جديد") && m0.subject.includes(o.ref) && m0.subject.includes("طلب جديد"), "owner email is Arabic (RTL) with the order number");
ok(["Test Customer", "0791234567", "Abdoun", "Street 1, Building 2", "2099-01-01", "18:00", "Ring twice", "منسف أردني بلحم بلدي", "أرز بالمكسرات", "صينية", "كغ", "3", "5", "خدمة ضيافة"].every(x => m0.htmlBody.includes(x)), "owner email: number, date, customer, phone, area, address, delivery time, Arabic products, quantities, units, notes, gift");
ok(noPrice(m0.htmlBody.replace(/<[^>]+>/g, " ").replace(/0791234567|2099-01-01|18:00|\d{8}|\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, "")) && noPrice(m0.body.replace(/0791234567|2099-01-01|18:00|\d{8}|\d{4}-\d{2}-\d{2} \d{2}:\d{2}/g, "")) && noPrice(m0.subject.replace(/\d{8}/, "")), "owner email has NO prices, totals, discounts or delivery fees (HTML, text and subject)");
ok(m0.body.includes("منسف أردني بلحم بلدي") && m0.body.includes("Ring twice"), "plain-text email is Arabic too");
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
ok(o.status === "new" && o.payment.required && o.payment.amount === 142 && o.doc === "provisional", "JOD 284 order: status new, suggested advance JOD 142, provisional document");
ok(g.post({ action: "admin", op: "setStatus", token: T, ref: o.ref, status: "confirmed" }).error === "NEED_APPROVAL", "cannot mark Approved/confirmed without the approval action");
{ const ap = g.post({ action: "admin", op: "approveOrder", token: T, ref: o.ref, by: "Owner" }); ok(ap.ok && ap.order.status === "confirmed" && ap.order.approval.status === "approved" && ap.order.fin.status === "awaiting", "owner approves the order (still awaiting payment)"); }
ok(g.post({ action: "admin", op: "setStatus", token: T, ref: o.ref, status: "preparing" }).ok && g.post({ action: "admin", op: "setStatus", token: T, ref: o.ref, status: "confirmed" }).ok, "status");
const d = g.post({ action: "admin", op: "data", token: T }); ok(d.orders[0].status && d.orders.find(x => x.ref === o.ref).status === "confirmed" && d.discounts.length === 1, "orders in dashboard");
const pdf = g.post({ action: "admin", op: "invoicePdf", token: T, ref: o.ref }); ok(pdf.ok && pdf.base64.length > 100 && pdf.filename === "AlJalilah-Provisional-" + o.ref + "-AR.pdf", "provisional pdf (Arabic order → Arabic document): " + pdf.filename);
const pdf2 = g.post({ action: "admin", op: "invoicePdf", token: T, ref: o.ref, kind: "approved" }); ok(pdf2.ok && pdf2.filename === "AlJalilah-Approved-Invoice-" + o.ref + "-AR.pdf", "approved invoice pdf: " + pdf2.filename);
{ const nt = g.post({ action: "admin", op: "uploadImage", token: T, name: "x.jpg", mime: "image/jpeg", data: "AAAA" }); ok(nt.error === "SERVER" && /GITHUB_TOKEN/.test(nt.message), "photo upload without GITHUB_TOKEN → clear message, nothing stored"); }
ok(!Object.values(g.files).some(f => f.sharing), "no Drive file is ever shared publicly");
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
// ---- invoice language rule + numbering ----
const gl = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery", CALLMEBOT_PHONE: "962700000000", CALLMEBOT_APIKEY: "k" } }); gl.ctx.setup();
const L = gl.ctx.Utilities.formatDate(new Date(), "Asia/Amman", "yyMMdd");
// the real historical test order, stored exactly as before (old reference + old invoice number)
gl.ctx.writeRecord_("Orders", { ref: "AJ-261219-H3WN", invoiceNo: "INV-2026-00001", createdAt: "2026-12-19 13:59", status: "new", lang: "ar", name: "TEST ORDER – PLEASE IGNORE", viewKey: "legacykey", total: 499,
  json: JSON.stringify({ ref: "AJ-261219-H3WN", invoiceNo: "INV-2026-00001", createdAt: "2026-12-19 13:59", status: "new", lang: "ar", customer: Object.assign({}, cust, { name: "TEST ORDER – PLEASE IGNORE", areaName: { en: "Amman", ar: "عمّان" } }), quote: { lines: [], delivery: {}, subtotal: 499, total: 499 }, gift: null, viewKey: "legacykey" }) });
gl.props.INVOICE_SEQ = "1";
const files0 = () => Object.values(gl.files).filter(f => /\.pdf$/.test(f.name) && !f.trashed).length;
const place = (lang, extra) => gl.post(Object.assign({ action: "order", token: tok(), lang, items: [{ id: "hummus--500-gr", qty: 3 }, { id: "whole-lamb-rice--local-12-14-kg-price-per-kg", qty: 12 }], gift: "kunafa", customer: Object.assign({}, cust, { notes: "Please call before delivery." }) }, extra || {}));
const before = files0(), oe = place("en"), afterEn = files0();
ok(oe.ok && oe.ref === L + "01" && oe.invoiceNo === oe.ref, "first order of the day → " + oe.ref + " (legacy test order does not affect numbering)");
ok(afterEn - before === 1 && Object.values(gl.files).some(f => f.name === "AlJalilah-Provisional-" + oe.ref + "-EN.pdf"), "English order → exactly ONE invoice, in English");
const results = ["ar", "tr", "es", "fr", "bg", "ru", "uk"].map(lg => [lg, place(lg)]);
results.forEach(([lg, r], i) => ok(r.ok && r.ref === L + String(i + 2).padStart(2, "0"), lg + " order → consecutive number " + r.ref));
results.forEach(([lg, r]) => { const want = lg === "ar" ? "AR" : "EN"; ok(Object.values(gl.files).filter(f => f.name.startsWith("AlJalilah-Provisional-" + r.ref + "-")).map(f => f.name).join() === "AlJalilah-Provisional-" + r.ref + "-" + want + ".pdf", lg + " order → only the " + want + " invoice"); });
ok(files0() - before === 8, "8 orders → 8 invoice PDFs (not 8 per order)");
const pdfHtml = n => Object.values(gl.files).find(f => f.name === n).blob.bytes.toString("utf8");
const arHtml = pdfHtml("AlJalilah-Provisional-" + results[0][1].ref + "-AR.pdf"), enHtml = pdfHtml("AlJalilah-Provisional-" + results[1][1].ref + "-EN.pdf");
ok(arHtml.includes("فاتورة") && arHtml.includes("حمص") && arHtml.includes("JOD 309.000") && enHtml.includes("PROVISIONAL ORDER SUMMARY") && enHtml.includes("UNAPPROVED – NOT AN OFFICIAL INVOICE") && enHtml.includes("Hummus") && enHtml.includes("JOD 309.000"), "invoices keep all prices (AR + EN)");
ok(!arHtml.includes("INV-") && !/AJ-\d/.test(arHtml) && (arHtml.match(new RegExp(results[0][1].ref, "g")) || []).length >= 1, "invoice shows only the YYMMDDNN number");
gl.ctx.saveUI_("unit.box", { en: "500 g box", ar: "علبة 500 غ", tr: "500 g kap", es: "envase de 500 g", fr: "barquette de 500 g", bg: "кутия 500 г", ru: "контейнер 500 г", uk: "My own text" }); gl.ctx.bump_();   // as in the live Sheet today (+ one owner edit)
ok(/Updated languages: en, ar, tr, es, fr, bg, ru$/.test(gl.ctx.updateBoxUnitText()) && gl.get({ action: "catalog" }).ui["unit.box"].uk === "My own text" && /none/.test(gl.ctx.updateBoxUnitText()), "updateBoxUnitText changes only the original wording, once");
ok(gl.get({ action: "catalog" }).ui["unit.box"].ar === "علبة", "catalog now says علبة / box");
// every owner email: Arabic, no prices – whatever the customer language
const mails = gl.outbox; ok(mails.length === 8 && mails.every(m => m.htmlBody.includes("dir='rtl'") && m.htmlBody.includes("حمص") && m.htmlBody.includes("علبة") && m.htmlBody.includes("Please call before delivery.") && !/JOD|د\.أ|\d+\.\d{3}|309/.test(m.htmlBody.replace(/<[^>]+>/g, " ") + m.body + m.subject)), "8 orders in 8 languages → all 8 owner emails Arabic, with products/units/notes and no prices");
ok(mails.every(m => m.htmlBody.includes("الوزن التقريبي") && m.htmlBody.includes("كنافة")), "owner email includes the lamb weight instruction and the chosen gift");
const wa = gl.fetches.filter(u => u.includes("callmebot")).map(u => decodeURIComponent(u.split("text=")[1]));
ok(wa.length === 8 && wa.every(t => t.includes("حمص") && !/JOD|309|\d+\.\d{3}/.test(t)), "WhatsApp alerts (if set up) are Arabic with no prices too");
// cancelled numbers are never reused; next day restarts at 01; a stored number is never handed out twice
const T3 = gl.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
ok(gl.post({ action: "admin", op: "setStatus", token: T3, ref: results[6][1].ref, status: "cancelled" }).ok, "cancel order " + results[6][1].ref);
const after = place("en"); ok(after.ref === L + "09", "after cancelling " + results[6][1].ref + " the next order is " + after.ref + " (no reuse)");
ok(gl.ctx.orderNoFor_("261220", "261219:09").no === "26122001" && gl.ctx.orderNoFor_("261219", "261219:09").no === "26121910" && gl.ctx.orderNoFor_("261219", "").no === "26121901" && gl.ctx.orderNoFor_("261219", "261219:99").no === "261219100", "rule: next day → 01, same day → +1, first ever → 01, after 99 → 100");
gl.props.ORDER_SEQ = L + ":0"; const sk = place("en"); ok(sk.ref === L + "10", "safety net: numbers already stored are skipped (" + sk.ref + ")");
const RealDate = Date; class Tomorrow extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + 86400000); } static now() { return RealDate.now() + 86400000; } }
gl.ctx.Date = Tomorrow; const L2 = gl.ctx.Utilities.formatDate(new Tomorrow(), "Asia/Amman", "yyMMdd");
const n1 = place("en"), n2 = place("ar"); gl.ctx.Date = RealDate;
ok(L2 !== L && n1.ref === L2 + "01" && n2.ref === L2 + "02" && gl.props.ORDER_SEQ === L2 + ":2", "next calendar day restarts at 01: " + n1.ref + ", " + n2.ref);
const all = gl.ctx.readTable_("Orders").map(r => String(r.ref)); ok(new Set(all).size === all.length, "all " + all.length + " order numbers unique");
// legacy test order untouched and still viewable, in Arabic, with its original numbers
const lg = gl.get({ action: "invoice", ref: "AJ-261219-H3WN", k: "legacykey" });
ok(lg.ok && lg.order.invoiceNo === "INV-2026-00001" && lg.order.ref === "AJ-261219-H3WN" && lg.order.invoiceLang === "ar", "historical test order keeps AJ-261219-H3WN / INV-2026-00001, Arabic invoice");
ok(gl.props.INVOICE_SEQ === "1", "old invoice counter left untouched");
const dd = gl.post({ action: "admin", op: "data", token: T3 }); ok(dd.orders.some(x => x.ref === "AJ-261219-H3WN") && dd.orders.filter(x => /^\d{8}$/.test(x.ref)).every(x => x.invoiceNo === x.ref), "dashboard: legacy order listed, new orders show one number");
// ---- product photos (stored in the website repository through the GitHub API) ----
const gp = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery", GITHUB_TOKEN: "gh-test-token" } }); gp.ctx.setup();
const TP = gp.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
const before0 = gp.get({ action: "catalog" }), priceMap = c => JSON.stringify(c.items.map(i => [i.id, i.dish, i.price, i.unit, i.size, i.minQty, i.available, i.orderable]));
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0, 4, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(400, 7)]).toString("base64");
const JPG = Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF, 0xE0]), Buffer.alloc(400, 9)]).toString("base64");
const SVG = Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'>" + "x".repeat(400) + "</svg>").toString("base64");
const setI = x => gp.post(Object.assign({ action: "admin", op: "setImage", token: TP }, x));
ok(setI({ kind: "dish", id: "mansaf-imported", mime: "image/webp", w: WEBP, t: WEBP, token: "forged" }).error === "AUTH", "photo changes need the admin login");
const s1 = setI({ kind: "dish", id: "mansaf-imported", mime: "image/webp", w: WEBP, t: WEBP });
ok(s1.ok && /^u-mansaf-imported-\d{12}[a-z0-9]{3}$/.test(s1.image), "upload → " + s1.image);
const c1 = gp.github.commits[gp.github.head];
ok(gp.github.files["img/w/" + s1.image + ".webp"] && gp.github.files["img/t/" + s1.image + ".webp"] && Object.keys(c1.files).length === 2 && c1.author.email.endsWith("noreply.github.com"), "both sizes saved in ONE commit, anonymous dashboard author");
ok(gp.github.calls.every(c => c.auth === "Bearer gh-test-token"), "token sent only to api.github.com");
let cat1 = gp.get({ action: "catalog" }); ok(cat1.dishes.find(d => d.id === "mansaf-imported").image === s1.image, "dish photo saved in the Sheet (file name only)");
ok(cat1.items.filter(i => i.dish === "mansaf-imported").length === 6 && cat1.items.filter(i => i.dish === "mansaf-imported").every(i => !i.image), "all 6 Mansaf (imported) sizes use the one dish photo");
ok(cat1.version !== before0.version, "catalog version bumped → website refreshes");
const s2 = setI({ kind: "dish", id: "mansaf-imported", mime: "image/jpeg", w: JPG, t: JPG });
ok(s2.ok && /\.jpg$/.test(s2.image) && s2.previous === s1.image && gp.github.files["img/t/" + s2.image], "replace with a JPEG → " + s2.image + " (previous kept in history)");
const rec0 = gp.get({ action: "catalog" }).dishes.find(d => d.id === "mansaf-local").image;
ok(setI({ kind: "dish", id: "mansaf-local", mime: "image/svg+xml", w: SVG, t: SVG }).error === "SERVER" && gp.get({ action: "catalog" }).dishes.find(d => d.id === "mansaf-local").image === rec0, "SVG / non-photo rejected, record unchanged");
ok(/1\.5 MB/.test(setI({ kind: "dish", id: "mansaf-local", mime: "image/jpeg", w: Buffer.concat([Buffer.from([0xFF, 0xD8, 0xFF]), Buffer.alloc(1600 * 1024)]).toString("base64"), t: JPG }).message), "oversized photo rejected");
ok(/empty or damaged/.test(setI({ kind: "dish", id: "mansaf-local", mime: "image/jpeg", w: Buffer.from([0xFF, 0xD8, 0xFF, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).toString("base64") }).message), "tiny/damaged file rejected");
gp.github.fail = 1; const hb = gp.github.head;
ok(setI({ kind: "dish", id: "mansaf-local", mime: "image/webp", w: WEBP, t: WEBP }).error === "SERVER" && gp.github.head === hb && !gp.get({ action: "catalog" }).dishes.find(d => d.id === "mansaf-local").image, "GitHub failure → error shown, product record unchanged");
gp.github.race = 1; const s3 = setI({ kind: "dish", id: "mansaf-local", mime: "image/webp", w: WEBP, t: WEBP });
ok(s3.ok && gp.github.files["img/w/" + s3.image + ".webp"], "simultaneous website change → upload retried safely");
const s4 = setI({ kind: "item", id: "charity-meal--rice-with-imported-meat", library: "rice-meat-green" });
cat1 = gp.get({ action: "catalog" });
ok(s4.ok && cat1.items.find(i => i.id === "charity-meal--rice-with-imported-meat").image === "rice-meat-green" && !cat1.items.find(i => i.id === "charity-meal--rice-with-chicken").image && cat1.dishes.find(d => d.id === "charity-meal").image === "chicken-rice-platter", "option photo: meat meal gets its own photo, chicken meal keeps the dish photo");
ok(setI({ kind: "item", id: "charity-meal--rice-with-chicken", library: "../../etc" }).error === "SERVER" && setI({ kind: "dish", id: "no-such-dish", library: "kunafa" }).error === "SERVER", "invalid library name / unknown product rejected");
ok(setI({ kind: "dish", id: "hummus", remove: true }).ok && !gp.get({ action: "catalog" }).dishes.find(d => d.id === "hummus").image, "remove photo → placeholder");
ok(setI({ kind: "dish", id: "hummus", library: "hummus-trio" }).ok && gp.get({ action: "catalog" }).dishes.find(d => d.id === "hummus").image === "hummus-trio", "restore a library photo");
const after0 = gp.get({ action: "catalog" });
ok(after0.items.length === 91 && after0.dishes.length === 36 && after0.categories.length === 7 && new Set(after0.items.map(i => i.id)).size === 91, "still 7 categories, 36 dishes, 91 items, no duplicates");
ok(priceMap(after0) === priceMap(before0), "no price, unit, size, minimum or availability changed by any photo action");
ok(JSON.stringify(after0.dishes.map(d => [d.id, d.name, d.desc, d.category])) === JSON.stringify(before0.dishes.map(d => [d.id, d.name, d.desc, d.category])) && JSON.stringify(after0.ui) === JSON.stringify(before0.ui), "names, descriptions, categories and all translations unchanged");
const gb = createGAS({ root: ROOT, site: SITE, githubToken: "other", props: { SITE_URL: SITE, OWNER_EMAIL: "o@x.y", ADMIN_PASSWORD: "correct-horse-battery", GITHUB_TOKEN: "expired" } }); gb.ctx.setup();
const TB = gb.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
ok(/GitHub refused/.test(gb.post({ action: "admin", op: "setImage", token: TB, kind: "dish", id: "hummus", mime: "image/webp", w: WEBP, t: WEBP }).message), "invalid/expired token → clear message");
ok(!JSON.stringify(gp.get({ action: "catalog" })).includes("gh-test-token"), "token never in the public catalog");
gp.ctx.writeRecord_("Items", { id: "charity-meal--rice-with-imported-meat", dish: "charity-meal", image: "" }); gp.ctx.writeRecord_("Dishes", { id: "fattoush", image: "u-my-own-photo" });
ok(/charity-meal--rice-with-imported-meat/.test(gp.ctx.applyPhotoLibrary()) && /none/.test(gp.ctx.applyPhotoLibrary()) && gp.get({ action: "catalog" }).items.find(i => i.id === "charity-meal--rice-with-imported-meat").image === "rice-meat-green" && gp.get({ action: "catalog" }).dishes.find(d => d.id === "fattoush").image === "u-my-own-photo", "applyPhotoLibrary fills only empty photos, once");
// save the invoice HTML renders for visual check
const fs = require("fs"); fs.mkdirSync(path.join(__dirname, "out"), { recursive: true });
Object.values(g.files).filter(f => /\.pdf$/.test(f.name)).forEach(f => fs.writeFileSync(path.join(__dirname, "out", f.name.replace(/\.pdf$/, ".html")), f.blob.bytes));
console.log("backend tests passed:", n);
