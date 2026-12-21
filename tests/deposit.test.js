/* 50 % advance payment via CliQ: the shared deposit rule and the REAL backend (Code.gs) in the
   in-memory Apps Script emulator. No real orders, no real emails.   node tests/deposit.test.js */
const assert = require("assert"), path = require("path");
const { createGAS } = require("./gas-emulator");
const Pricing = require("../assets/pricing.js");
const ROOT = path.join(__dirname, ".."), SITE = "http://site.test";
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
const F = j => Math.round(j * 1000);

/* ---------- the rule: final total strictly above JOD 50 → 50 % advance ---------- */
const D = (j, s) => Pricing.deposit(s || {}, F(j));
for (const [tot, req, amt, bal] of [[40, false, 0, 40], [50, false, 0, 50], [50.001, true, 25.001, 25], [50.01, true, 25.005, 25.005], [60, true, 30, 30], [60.005, true, 30.003, 30.002], [100, true, 50, 50], [250, true, 125, 125]]) {
  const d = D(tot);
  ok(d.required === req && d.amount === amt && d.balance === bal && d.total === tot && F(d.amount) + F(d.balance) === F(tot), `total JOD ${tot} → advance ${req ? amt : "none"}, balance ${bal}`);
}
ok(D(40).method === null && D(60).method === "cliq", "method CliQ only when an advance is required");
ok(D(60, { payment: { depositOver: 100, depositPct: 30 } }).required === false && D(150, { payment: { depositOver: 100, depositPct: 30 } }).amount === 45, "threshold and percent configurable (above 100, 30 %)");
ok(D(60, { payment: { enabled: false } }).required === false && D(60, { payment: { enabled: "FALSE" } }).required === false, "advance can be switched off in the dashboard");
ok(D(60, { payment: { depositOver: "", depositPct: "" } }).amount === 30 && D(60, { payment: { depositPct: 500 } }).amount === 30 && D(60, { payment: { depositPct: -1 } }).amount === 30, "empty / invalid settings fall back to 50 % above JOD 50");
let maxErr = 0; for (let f = 0; f <= 400000; f += 7) { const d = Pricing.deposit({}, f); if (d.required) maxErr = Math.max(maxErr, Math.abs(F(d.amount) + F(d.balance) - f)); }
ok(maxErr === 0, "no rounding drift: advance + balance = total for 57 000 totals (fils)");

const cat = require("../data/catalog.json");
const S = areas => Object.assign({}, cat, { settings: Object.assign({}, cat.settings, { delivery: { areas } }) });
const AMMAN = { id: "amman", fee: 5, freeOver: 300, active: true, name: { en: "Amman" } }, OUT = { id: "outside", fee: null, freeOver: null, active: true, name: { en: "Outside" } };
const OFF = S([AMMAN, OUT]), ON = S([Object.assign({}, AMMAN, { promoFree: true }), OUT]);
let q = Pricing.quote(OFF, { items: [{ id: "mansaf-local--2-kg", qty: 1 }], area: "amman" }, {});
ok(q.total === 50 && !q.deposit.required, "JOD 45 dish + JOD 5 delivery = JOD 50 → no advance (not strictly above)");
q = Pricing.quote(ON, { items: [{ id: "mansaf-local--2.5-kg", qty: 1 }], area: "amman" }, {});
ok(q.total === 55 && q.deposit.amount === 27.5, "promotion ON: JOD 55 without delivery → advance 27.500 (free delivery not counted)");
q = Pricing.quote(OFF, { items: [{ id: "mansaf-local--2.5-kg", qty: 1 }], area: "amman" }, {});
ok(q.total === 60 && q.deposit.amount === 30 && q.deposit.balance === 30, "delivery included: JOD 55 + 5 = 60 → advance 30");
q = Pricing.quote(OFF, { items: [{ id: "mansaf-local--2-kg", qty: 1 }, { id: "pickles--500-gr", qty: 1 }], area: "amman" }, {});
ok(q.total === 51 && q.deposit.amount === 25.5, "JOD 51 → advance 25.500");
const pct = { code: "X20", type: "percent", value: 20, active: true };
q = Pricing.quote(OFF, { items: [{ id: "mansaf-local--2.5-kg", qty: 1 }], area: "amman" }, { code: "X20", discount: pct, today: "2026-12-21" });
ok(q.total === 49 && !q.deposit.required, "discount applied before the rule: 55 − 20 % + 5 = 49 → no advance");
q = Pricing.quote(OFF, { items: [{ id: "mansaf-local--5-kg", qty: 1 }], area: "amman" }, { code: "X20", discount: pct, today: "2026-12-21" });
ok(q.total === 85 && q.deposit.amount === 42.5, "100 − 20 % + 5 = 85 → advance 42.500");
q = Pricing.quote(OFF, { items: [{ id: "mansaf-local--3-kg", qty: 1 }], area: "outside" }, {});
ok(q.delivery.tbc && q.total === 65 && q.deposit.amount === 32.5, "outside Amman (delivery to be confirmed): advance on the known JOD 65");

/* ---------- real backend ---------- */
const g = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery" } });
g.ctx.setup();
const T = g.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
const live = g.get({ action: "catalog" });
ok(live.settings.payment && live.settings.payment.cliqAlias === "WCATERING" && live.settings.payment.cliqName === "WAHHAJ ABURAYYAN" && +live.settings.payment.depositOver === 50 && +live.settings.payment.depositPct === 50, "public settings: CliQ alias WCATERING, WAHHAJ ABURAYYAN, above 50 → 50 %");
const pkeys = Object.keys(require("../tools/seed/pay-texts.json"));
ok(pkeys.length >= 40 && pkeys.every(k => LANGS.every(l => typeof live.ui[k][l] === "string" && live.ui[k][l].trim() && live.ui[k][l] !== k)), pkeys.length + " payment texts served in all 8 languages, no raw keys");
ok(live.ui["pay.cliq"].en === "CliQ – Bank Transfer" && live.ui["pay.button"].en === "Pay {pct}% Advance via CliQ" && live.ui["pay.done"].en === "I have completed the transfer", "approved English wording");
ok(/[\u0600-\u06FF]/.test(live.ui["pay.button"].ar) && LANGS.every(l => /\{pct\}/.test(live.ui["pay.button"][l])), "Arabic button text, {pct} placeholder in every language");
const pub = JSON.stringify(live);
ok(!pub.includes("owner@private.test") && !/IBAN|JO\d{2}[A-Z]{4}/.test(pub), "public data: no owner email, no IBAN or account number");

const cust = { name: "Deposit Test", phone: "0791234567", area: "amman", neighborhood: "Abdoun", address: "Street 1, Building 2", date: "2099-01-01", time: "18:00" };
const tok = () => "dep-" + Math.random().toString(36).slice(2) + Date.now();
const order = (items, lang) => g.post({ action: "order", token: tok(), lang: lang || "en", items, customer: cust });
const row = ref => g.ctx.readTable_("Orders").find(r => r.ref === ref);

const out0 = g.outbox.length;
const small = order([{ id: "mansaf-local--2-kg", qty: 1 }]);
ok(small.ok && small.quote.total === 50 && small.status === "new" && !small.payment.required, "JOD 50 order: status 'new', no advance (original flow)");
ok(row(small.ref).status === "new" && !(+row(small.ref).deposit), "JOD 50 order: sheet row status new, no deposit");
ok(g.post({ action: "admin", op: "setStatus", token: T, ref: small.ref, status: "confirmed" }).ok, "JOD 50 order can be confirmed directly, as before");

const big = order([{ id: "mansaf-local--2.5-kg", qty: 1 }]);
ok(big.ok && big.quote.total === 60 && big.status === "awaiting_payment", "JOD 60 order: status awaiting advance payment");
ok(big.payment.required && big.payment.amount === 30 && big.payment.balance === 30 && big.payment.received === 0 && big.payment.status === "awaiting", "response: advance 30, balance 30, received 0");
const r1 = row(big.ref);
ok(r1.status === "awaiting_payment" && r1.payStatus === "awaiting" && +r1.deposit === 30 && +r1.balance === 30 && r1.invoiceNo && String(r1.invoiceNo).length === String(row(small.ref).invoiceNo).length && +big.ref === +small.ref + 1, "sheet row: deposit 30, balance 30, invoice/order numbering kept");
const mails = g.outbox.slice(out0).filter(m => m.to === "owner@private.test");
ok(mails.length === 2, "one owner email per order (as before)");
const bigMail = mails[1], mailText = (bigMail.htmlBody || "") + (bigMail.body || "");
ok(mailText.includes("CliQ") && mailText.includes("لا تؤكّد الطلب قبل التحقق") && !/JOD|د\.أ|\b30(\.000)?\b|\b60(\.000)?\b/.test(mailText.replace(/AJ-[\w-]+|INV-[\w-]+|0791234567|2099-01-01|18:00/g, "")), "owner email: Arabic CliQ note, no prices");
const inv0 = g.get({ action: "invoice", ref: big.ref, k: big.viewKey });
ok(inv0.ok && inv0.order.payment.amount === 30 && inv0.order.payment.received === 0 && inv0.cliq.alias === "WCATERING" && inv0.cliq.name === "WAHHAJ ABURAYYAN", "customer invoice data: advance 30, received 0, CliQ alias and name");
const pdfOf = r => Object.values(g.files).filter(f => f.name.startsWith("AlJalilah-Invoice-" + r + "-")).map(f => f.blob.bytes.toString("utf8"));
let pdf = pdfOf(big.ref)[0];
ok(pdf.includes("Advance payment (50%)") && pdf.includes("Remaining balance") && !pdf.includes("Advance payment received") && pdf.includes("Awaiting advance payment"), "invoice PDF: advance and balance rows; nothing shown as received");

/* customer reports the transfer: reference only, never verification */
ok(g.post({ action: "payref", ref: big.ref, k: "wrong", reference: "ABC123" }).error === "NOT_FOUND", "reference with a wrong invoice key: refused");
for (const bad of ["", "a", "<script>", "x".repeat(41), "-start"]) ok(g.post({ action: "payref", ref: big.ref, k: big.viewKey, reference: bad }).error === "REF", "invalid reference " + JSON.stringify(bad.slice(0, 12)) + " refused");
ok(g.post({ action: "payref", ref: small.ref, k: small.viewKey, reference: "ABC123" }).error === "NO_PAYMENT", "order without advance: no reference needed");
const out1 = g.outbox.length;
const rep = g.post({ action: "payref", ref: big.ref, k: big.viewKey, reference: "CLIQ 2026/12-21#77" });
ok(rep.ok && rep.status === "payment_review" && rep.payment.status === "reported" && rep.payment.received === 0, "'I have completed the transfer': pending verification, received still 0");
ok(row(big.ref).payRef === "CLIQ 2026/12-21#77" && row(big.ref).payStatus === "reported" && row(big.ref).status === "payment_review", "reference captured in the sheet");
ok(g.outbox.length === out1, "reporting a transfer sends no email");
const refused = g.post({ action: "admin", op: "setStatus", token: T, ref: big.ref, status: "confirmed" });
ok(!refused.ok && /Verify the advance payment/.test(refused.message), "owner cannot confirm before verifying the advance");
for (const s of ["preparing", "out", "completed", "deposit_verified"]) ok(!g.post({ action: "admin", op: "setStatus", token: T, ref: big.ref, status: s }).ok, "status '" + s + "' blocked until verified");
const list = g.post({ action: "admin", op: "orders", token: T });
const lo = (list.orders || []).find(o => o.ref === big.ref);
ok(lo && lo.payment.reference === "CLIQ 2026/12-21#77" && lo.payment.amount === 30 && lo.payment.balance === 30 && lo.payment.history.length === 2, "dashboard sees advance, balance, reference and history");

/* owner follows up, customer re-sends, owner verifies */
ok(g.post({ action: "admin", op: "paymentIssue", token: T, ref: big.ref, note: "not found yet" }).status === "payment_issue", "owner marks 'needs follow-up'");
ok(g.get({ action: "invoice", ref: big.ref, k: big.viewKey }).order.payment.status === "issue", "customer invoice shows the follow-up state");
ok(g.post({ action: "payref", ref: big.ref, k: big.viewKey, reference: "CLIQ-778899" }).status === "payment_review", "customer sends a corrected reference");
const v = g.post({ action: "admin", op: "verifyPayment", token: T, ref: big.ref, note: "seen in bank app" });
ok(v.ok && v.status === "deposit_verified" && v.payment.received === 30 && v.payment.status === "verified", "owner verifies: advance received 30");
ok(/already verified/.test(g.post({ action: "admin", op: "verifyPayment", token: T, ref: big.ref }).message), "verifying twice is refused");
const keep = g.post({ action: "payref", ref: big.ref, k: big.viewKey, reference: "OTHER-1" });
ok(keep.ok && keep.payment.status === "verified" && row(big.ref).payRef === "CLIQ-778899", "after verification the customer cannot change anything");
ok(g.post({ action: "admin", op: "setStatus", token: T, ref: big.ref, status: "confirmed" }).ok && row(big.ref).status === "confirmed", "confirmed only after verification");
const hist = JSON.parse(row(big.ref).json).payment.history.map(h => h.event + ":" + h.by).join(",");
ok(hist === "awaiting:system,reported:customer,issue:owner,reported:customer,verified:owner", "full payment history: " + hist);
ok(/reported/.test(row(big.ref).log) && /verified/.test(row(big.ref).log), "order log lines kept");
const inv1 = g.get({ action: "invoice", ref: big.ref, k: big.viewKey });
ok(inv1.order.payment.received === 30 && inv1.order.payment.balance === 30, "customer invoice: received 30 after verification, balance 30");
const pdfR = g.post({ action: "admin", op: "invoicePdf", token: T, ref: big.ref });
pdf = Buffer.from(pdfR.base64, "base64").toString("utf8");
ok(pdf.includes("Advance payment received") && pdf.includes("JOD 30.000") && pdf.includes("Remaining balance"), "invoice PDF regenerated: advance received shown after verification");

/* Arabic order, cancelled order, promotion + deposit on the server */
const ar = order([{ id: "mansaf-local--5-kg", qty: 1 }], "ar");
ok(ar.ok && ar.payment.amount === 52.5 && ar.payment.balance === 52.5, "Arabic JOD 105 order → advance 52.500");
const pdfAr = pdfOf(ar.ref)[0];
ok(pdfAr.includes("الدفعة المقدّمة (50٪)") && pdfAr.includes("المبلغ المتبقي") && pdfAr.includes("بانتظار الدفعة المقدّمة"), "Arabic invoice PDF: advance, balance and status in Arabic");
ok(g.post({ action: "admin", op: "setStatus", token: T, ref: ar.ref, status: "cancelled" }).ok, "an unpaid order can still be cancelled");
ok(g.post({ action: "payref", ref: ar.ref, k: ar.viewKey, reference: "ABC123" }).error === "CLOSED", "no reference on a cancelled order");
const areas = live.settings.delivery.areas.map(a => a.id === "amman" ? Object.assign({}, a, { promoFree: true }) : a);
g.post({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: Object.assign({}, live.settings.delivery, { areas }) });
const pr = order([{ id: "mansaf-local--2.5-kg", qty: 1 }]);
ok(pr.quote.total === 55 && pr.payment.amount === 27.5, "promotion ON on the server: JOD 55 → advance 27.500");
g.post({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: live.settings.delivery });

/* dashboard settings */
ok(g.post({ action: "admin", op: "saveSetting", token: T, key: "payment", value: { enabled: true, depositOver: 100, depositPct: 30, cliqAlias: "WCATERING", cliqName: "WAHHAJ ABURAYYAN" } }).ok, "owner changes the rule to above 100 / 30 %");
const o100 = order([{ id: "mansaf-local--4-kg", qty: 1 }]);
ok(o100.quote.total === 85 && o100.status === "new" && !o100.payment.required, "JOD 85 with the new rule: no advance");
const o105 = order([{ id: "mansaf-local--5-kg", qty: 1 }]);
ok(o105.payment.amount === 31.5, "JOD 105 with the new rule: 30 % = 31.500");
ok(g.post({ action: "admin", op: "saveSetting", token: T, key: "payment", value: { depositOver: -5, depositPct: 0 } }).error, "invalid payment settings refused");
ok(g.post({ action: "admin", op: "saveSetting", token: T, key: "payment", value: { enabled: true, depositOver: 50, depositPct: 50, cliqAlias: "", cliqName: "" } }).error, "an empty CliQ alias is refused");
ok(inv0.order.payment.amount === 30 && g.get({ action: "invoice", ref: big.ref, k: big.viewKey }).order.payment.amount === 30, "earlier orders keep their advance when the rule changes");
ok(!JSON.stringify(g.get({ action: "catalog" })).includes("owner@private.test"), "owner email never in public data");

console.log("deposit tests passed: " + n);
