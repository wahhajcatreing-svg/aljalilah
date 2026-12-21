/* Payment ledger, suggested 50 % advance, invoice approval – the shared rules (assets/pricing.js) and the REAL backend (Code.gs) in the
   in-memory Apps Script emulator. No real orders, no real emails.   node tests/ledger.test.js */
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
ok(D(50.01).required && D(50.01).amount === 25.005, "JOD 50.01 → suggested advance 25.005 (strictly above 50)");

/* ---------- the ledger: amounts the company has actually received ---------- */
const LG = (tot, list) => Pricing.ledger(tot, list.map((a, i) => typeof a === "number" ? { id: "P" + (i + 1), kind: "payment", amount: a } : a));
let f = LG(100, []);
ok(f.received === 0 && f.remaining === 100 && f.status === "awaiting", "JOD 100, nothing recorded → awaiting payment, remaining 100");
f = LG(100, [30]); ok(f.received === 30 && f.remaining === 70 && f.status === "partial", "JOD 30 of 100 (less than the 50 % suggestion) → partially paid, remaining 70");
f = LG(100, [30, 40]); ok(f.received === 70 && f.remaining === 30 && f.status === "partial", "+ JOD 40 → received 70, remaining 30, partially paid");
f = LG(100, [30, 40, 30]); ok(f.received === 100 && f.remaining === 0 && f.excess === 0 && f.status === "paid", "+ JOD 30 → received 100, remaining 0, PAID IN FULL");
f = LG(100, [50]); ok(f.status === "partial" && f.remaining === 50, "exactly the 50 % suggestion → still only partially paid (remaining 50)");
f = LG(100, [80]); ok(f.status === "partial" && f.remaining === 20, "more than 50 % (80) → partially paid, remaining 20");
f = LG(100, [100]); ok(f.status === "paid" && f.remaining === 0, "100 % in one payment → paid in full");
f = LG(60, [30.005, 29.995]); ok(f.status === "paid" && f.received === 60, "fils-exact: 30.005 + 29.995 = 60 → paid in full (no rounding drift)");
f = LG(60, [59.999]); ok(f.status === "partial" && f.remaining === 0.001, "one fil short → not paid in full");
f = LG(100, [70, 50]); ok(f.status === "overpaid" && f.received === 120 && f.remaining === 0 && f.excess === 20, "overpayment → OVERPAID, remaining 0, excess 20 shown separately");
f = LG(100, [30, 40, { id: "R3", kind: "reversal", reverses: "P2", amount: 40 }]);
ok(f.received === 30 && f.remaining === 70 && f.status === "partial" && f.rows.length === 3 && f.rows[1].reversed && f.rows[1].reversedBy === "R3", "reversal: original kept and marked reversed, received back to 30");
f = LG(100, [40, { id: "R2", kind: "reversal", reverses: "P1", amount: 40 }]); ok(f.status === "awaiting" && f.received === 0, "only payment reversed → awaiting payment again");
let many = []; for (let i = 0; i < 25; i++) many.push(4); f = LG(100, many); ok(f.status === "paid" && f.rows.length === 25, "any number of payments (25 × JOD 4) → paid in full");

/* ---------- real backend ---------- */
const g = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery" } });
g.ctx.setup();
const T = g.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
const live = g.get({ action: "catalog" });
ok(live.settings.payment && live.settings.payment.cliqAlias === "WCATERING" && live.settings.payment.cliqName === "WAHHAJ ABURAYYAN" && +live.settings.payment.depositOver === 50 && +live.settings.payment.depositPct === 50, "public settings: CliQ alias WCATERING, WAHHAJ ABURAYYAN, above 50 → 50 %");
const pkeys = Object.keys(require("../tools/seed/pay-texts.json"));
ok(pkeys.length >= 80 && pkeys.every(k => LANGS.every(l => typeof live.ui[k][l] === "string" && live.ui[k][l].trim() && live.ui[k][l] !== k)), pkeys.length + " payment / document / dashboard texts served in all 8 languages, no raw keys");
ok(live.ui["doc.provBanner"].ar === "فاتورة مبدئية – غير معتمدة من الشركة ولا تعتبر فاتورة نهائية." && live.ui["doc.apprTitle"].ar === "فاتورة معتمدة من الشركة" && live.ui["doc.apprTitle"].en === "Company Approved Invoice", "required wording: provisional warning + approved title (EN/AR)");
ok(["pay.button", "pay.done", "pay.refLabel", "pay.errRef", "adm.verify", "status.payment_review"].every(k => !live.ui[k]), "the customer 'I have completed the transfer' texts are gone");
const pub = JSON.stringify(live);
ok(!pub.includes("owner@private.test") && !/IBAN|JO\d{2}[A-Z]{4}/.test(pub), "public data: no owner email, no IBAN or account number");

const cust = { name: "Ledger Test", phone: "0791234567", area: "amman", neighborhood: "Abdoun", address: "Street 1, Building 2", date: "2099-01-01", time: "18:00" };
const tok = () => "led-" + Math.random().toString(36).slice(2) + Date.now();
const order = (items, lang) => g.post({ action: "order", token: tok(), lang: lang || "en", items, customer: cust });
const row = ref => g.ctx.readTable_("Orders").find(r => r.ref === ref);
const adm = (op, x) => g.post(Object.assign({ action: "admin", op, token: T }, x));
const cid = () => "cid-" + Math.random().toString(36).slice(2) + Date.now();
const pay = (ref, amount, x) => adm("recordPayment", Object.assign({ ref, amount, method: "cliq", date: "2026-12-20", cid: cid(), by: "StaffNoor" }, x));

const out0 = g.outbox.length;
const small = order([{ id: "mansaf-local--2-kg", qty: 1 }]);
ok(small.ok && small.quote.total === 50 && small.status === "new" && !small.payment.required && small.doc === "provisional", "JOD 50 order: no advance, status new, provisional document");
const big = order([{ id: "mansaf-local--2.5-kg", qty: 1 }]);
ok(big.ok && big.quote.total === 60 && big.status === "new" && big.payment.required && big.payment.amount === 30, "JOD 60 order: status new (not 'awaiting payment'), suggested advance 30");
ok(!("received" in big.payment) && !("status" in big.payment), "order response has no 'received' or payment-status field the customer could rely on");
const r1 = row(big.ref);
ok(r1.payStatus === "awaiting" && +r1.received === 0 && +r1.balance === 60 && +r1.deposit === 30 && r1.approval === "provisional" && +big.ref === +small.ref + 1 && r1.invoiceNo === big.ref, "sheet row: awaiting, received 0, remaining 60, suggested 30, provisional; numbering continues");
const mails = g.outbox.slice(out0).filter(m => m.to === "owner@private.test");
ok(mails.length === 2, "one owner email per order (as before)");
const mailText = (mails[1].htmlBody || "") + (mails[1].body || "");
ok(mailText.includes("CliQ") && mailText.includes("سجّل في لوحة التحكم المبالغ التي تصل فعلياً") && !/JOD|د\.أ|\b30(\.000)?\b|\b60(\.000)?\b/.test(mailText.replace(/\d{8}|0791234567|2099-01-01|18:00/g, "")), "owner email: Arabic, suggested-advance note, no prices");

/* customers cannot report or confirm payments */
ok(g.post({ action: "payref", ref: big.ref, k: big.viewKey, reference: "ABC123" }).error === "UNKNOWN_ACTION", "the old customer 'payref' endpoint no longer exists");
for (const op of ["recordPayment", "reversePayment", "approveOrder"]) ok(g.post({ action: "admin", op, ref: big.ref, amount: 60, method: "cliq", date: "2026-12-20", cid: cid() }).error === "AUTH" && g.post({ action: "admin", op, token: "guess", ref: big.ref }).error === "AUTH", op + " without the admin session: refused");
ok(+row(big.ref).received === 0, "nothing was recorded by those attempts");

/* provisional document */
const inv0 = g.get({ action: "invoice", ref: big.ref, k: big.viewKey });
ok(inv0.ok && inv0.doc === "provisional" && !inv0.fin && !inv0.approval && inv0.order.provNo === "P-" + big.ref && inv0.order.payment.amount === 30 && inv0.cliq.alias === "WCATERING", "customer link before approval: provisional only (no approved data, no ledger), suggested 30, CliQ details");
ok(g.get({ action: "invoice", ref: big.ref, k: "wrong" }).error === "NOT_FOUND", "wrong view key: nothing");
const pdfOf = (r, kind) => Object.values(g.files).filter(f => f.name.startsWith("AlJalilah-" + kind + r + "-")).map(f => f.blob.bytes.toString("utf8"));
let pdf = pdfOf(big.ref, "Provisional-")[0];
ok(pdf.includes("PROVISIONAL ORDER SUMMARY") && pdf.includes("UNAPPROVED – NOT AN OFFICIAL INVOICE") && pdf.includes("awaiting review and approval") && pdf.includes("P-" + big.ref) && pdf.includes("Suggested advance (50%)") && !/Total received|PAID IN FULL|Company Approved/i.test(pdf), "provisional PDF: warning, P-number, suggested advance; nothing shown as received or approved");
ok(adm("invoicePdf", { ref: big.ref, kind: "approved" }).error === "NOT_APPROVED", "no approved PDF before approval");

/* record payments: less than 50 %, then more, validation, duplicates */
const out1 = g.outbox.length, fetch1 = g.fetches.length;
let p1 = pay(big.ref, "20", { reference: "CLQ-1001", note: "seen in bank app" });
ok(p1.ok && p1.entry.id === "P1" && p1.order.fin.received === 20 && p1.order.fin.remaining === 40 && p1.order.fin.status === "partial", "record JOD 20 (less than the 30 suggestion) → partially paid, remaining 40");
ok(p1.order.approval.status === "provisional" && p1.order.status === "new", "a payment never approves the order");
for (const [bad, why] of [["0", "zero"], ["-5", "negative"], ["abc", "text"], ["1.2345", "4 decimals"], ["", "empty"]]) ok(pay(big.ref, bad).error === "AMOUNT", "amount " + why + " refused");
ok(pay(big.ref, "5", { method: "bitcoin" }).error === "METHOD" && pay(big.ref, "5", { date: "2999-01-01" }).error === "DATE" && pay(big.ref, "5", { date: "21/12/2026" }).error === "DATE", "unknown method / future or badly written date refused");
ok(pay(big.ref, "5", { cid: "x" }).error === "CID", "a save without its one-time id is refused");
const same = cid(), d1 = pay(big.ref, "10", { cid: same, method: "cash" }), d2 = pay(big.ref, "10", { cid: same, method: "cash" });
ok(d1.ok && !d1.duplicate && d2.ok && d2.duplicate && d2.entry.id === d1.entry.id && d2.order.fin.received === 30, "the same save sent twice (double click / retry) is recorded ONCE");
ok(pay(big.ref, "20", { reference: "clq-1001" }).error === "DUP_REF", "same amount + method + reference as an existing payment → refused unless confirmed");
const forced = pay(big.ref, "20", { reference: "CLQ-1001", force: true });
ok(forced.ok && forced.order.fin.received === 50 && forced.order.fin.status === "partial", "owner confirms it really is a second payment → recorded (received 50)");
ok(g.outbox.length === out1 && g.fetches.length === fetch1, "recording payments sends no email and no WhatsApp message");

/* reversal */
const rv = adm("reversePayment", { ref: big.ref, id: forced.entry.id, reason: "entered twice by mistake", by: "StaffNoor", cid: cid() });
ok(rv.ok && rv.entry.kind === "reversal" && rv.entry.reverses === forced.entry.id && rv.order.fin.received === 30 && rv.order.fin.remaining === 30, "reversal: received back to 30, remaining 30");
ok(rv.order.payments.length === 4 && rv.order.fin.rows.find(r => r.id === forced.entry.id).reversed, "the reversed payment is kept in the history (4 entries)");
ok(adm("reversePayment", { ref: big.ref, id: forced.entry.id, reason: "again", cid: cid() }).error === "NOT_REVERSIBLE", "a payment cannot be reversed twice");
ok(adm("reversePayment", { ref: big.ref, id: "P1", reason: "x", cid: cid() }).error === "REASON", "a reversal needs a reason");
ok(adm("reversePayment", { ref: big.ref, id: rv.entry.id, reason: "reverse the reversal", cid: cid() }).error === "NOT_FOUND", "a reversal entry itself cannot be reversed");

/* approval: independent of payment */
ok(adm("setStatus", { ref: big.ref, status: "preparing" }).error === "NEED_APPROVAL" && adm("setStatus", { ref: big.ref, status: "confirmed" }).error === "NEED_APPROVAL", "Preparing / Approved need the approval action first");
ok(adm("setStatus", { ref: big.ref, status: "deposit_verified" }).error === "SERVER", "the old payment statuses can no longer be chosen");
const out2 = g.outbox.length;
const ap = adm("approveOrder", { ref: big.ref, by: "StaffNoor" });
ok(ap.ok && ap.order.approval.status === "approved" && ap.order.approval.by === "StaffNoor" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(ap.order.approval.at) && ap.order.status === "confirmed", "approve while partly paid: approved (date + user recorded), order status Approved");
ok(ap.order.fin.status === "partial" && ap.order.fin.received === 30 && ap.order.fin.remaining === 30, "approval does NOT mark anything paid: still partially paid, remaining 30");
ok(adm("approveOrder", { ref: big.ref }).error === "ALREADY_APPROVED", "approving twice is refused");
ok(pdfOf(big.ref, "Approved-Invoice-").length === 1 && pdfOf(big.ref, "Provisional-").length === 1, "exactly one approved PDF generated; the provisional PDF is kept");
ok(g.outbox.length === out2, "approval sends no email");
pdf = pdfOf(big.ref, "Approved-Invoice-")[0];
ok(pdf.includes("COMPANY APPROVED INVOICE") && pdf.includes("not a tax invoice") && pdf.includes("PARTIALLY PAID") && pdf.includes("Total received") && pdf.includes("JOD 30.000") && pdf.includes("CLQ-1001") && pdf.includes("Reversed") && !pdf.includes("UNAPPROVED") && !pdf.includes("seen in bank app") && !pdf.includes("StaffNoor"), "approved PDF: title, not-a-tax-invoice note, PARTIALLY PAID, history with reversal; no internal notes or staff names");
const inv1 = g.get({ action: "invoice", ref: big.ref, k: big.viewKey });
ok(inv1.doc === "approved" && inv1.approval.invoiceNo === big.ref && inv1.fin.total === 60 && inv1.fin.received === 30 && inv1.fin.remaining === 30 && inv1.fin.status === "partial" && inv1.fin.rows.length === 4, "customer link after approval: approved invoice with total 60, received 30, remaining 30, history");
ok(!JSON.stringify(inv1).includes("seen in bank app") && !JSON.stringify(inv1).includes("StaffNoor") && !JSON.stringify(inv1).includes("cid-"), "customer data: no internal notes, staff names or ids");
ok(adm("setStatus", { ref: big.ref, status: "preparing" }).ok, "after approval the order can move to Preparing");

/* complete the payment, then overpay */
const p3 = pay(big.ref, "30", { method: "bank", reference: "TRF-77" });
ok(p3.order.fin.status === "paid" && p3.order.fin.remaining === 0 && p3.order.fin.received === 60, "JOD 30 more → PAID IN FULL only when the recorded total reaches 60");
ok(+row(big.ref).received === 60 && +row(big.ref).balance === 0 && row(big.ref).payStatus === "paid", "sheet columns updated: received 60, remaining 0, paid");
ok(!row(big.ref).approvedPdfId, "approved PDF is remade after a payment change (old copy stays in Drive)");
const re = adm("invoicePdf", { ref: big.ref, kind: "approved" });
ok(re.ok && Buffer.from(re.base64, "base64").toString("utf8").includes("PAID IN FULL") && row(big.ref).approvedPdfId, "approved PDF on demand: PAID IN FULL");
const p4 = pay(big.ref, "5", { method: "cash", date: "2026-12-21" });
ok(p4.order.fin.status === "overpaid" && p4.order.fin.excess === 5 && p4.order.fin.remaining === 0, "overpaid by 5 → OVERPAID, excess 5 as credit / refund due");
ok(g.get({ action: "invoice", ref: big.ref, k: big.viewKey }).fin.excess === 5, "customer approved invoice shows the excess");

/* payment completed first, approval later: payment never approves */
const o3 = order([{ id: "mansaf-local--5-kg", qty: 1 }], "ar");
ok(o3.payment.amount === 52.5 && o3.quote.total === 105, "Arabic JOD 105 order → suggested 52.500");
const full = pay(o3.ref, "105");
ok(full.order.fin.status === "paid" && full.order.approval.status === "provisional" && g.get({ action: "invoice", ref: o3.ref, k: o3.viewKey }).doc === "provisional", "paid in full but NOT approved → customer still sees only the provisional document");
const ap3 = adm("approveOrder", { ref: o3.ref });
ok(ap3.ok && pdfOf(o3.ref, "Approved-Invoice-")[0].includes("فاتورة معتمدة من الشركة") && pdfOf(o3.ref, "Approved-Invoice-")[0].includes("مدفوع بالكامل") && pdfOf(o3.ref, "Provisional-")[0].includes("فاتورة مبدئية – غير معتمدة من الشركة ولا تعتبر فاتورة نهائية."), "Arabic: provisional warning and approved invoice (paid in full) in Arabic");
ok(adm("setStatus", { ref: small.ref, status: "cancelled" }).ok && adm("approveOrder", { ref: small.ref }).error === "CANCELLED", "a cancelled order cannot be approved");

/* audit trail */
const log = row(big.ref).log;
ok(/payment P1 JOD 20\.000 cliq ref CLQ-1001 recorded by StaffNoor/.test(log) && /reversed \(R\d, JOD 20\.000\) by StaffNoor: entered twice by mistake/.test(log) && /approved – company approved invoice/.test(log), "order history: who / when / amount / method / reference / reversal reason / approval");
const js = JSON.parse(row(big.ref).json);
ok(js.payments.every(e => e.at && e.by && e.id && e.cid) && js.payments.length === 6, "every ledger entry keeps id, time, user and its one-time id");

/* older orders (before the ledger) */
const legacy = (ref, st, payment) => g.ctx.writeRecord_("Orders", { ref, invoiceNo: ref, createdAt: "2026-12-21 10:00", status: st, lang: "en", viewKey: "k" + ref, total: 60,
  json: JSON.stringify({ ref, invoiceNo: ref, createdAt: "2026-12-21 10:00", status: st, lang: "en", customer: Object.assign({ areaName: { en: "Amman" } }, cust), quote: { lines: [], delivery: {}, subtotal: 55, total: 60 }, payment, viewKey: "k" + ref }) });
legacy("26122190", "deposit_verified", { required: true, pct: 50, over: 50, total: 60, amount: 30, balance: 30, status: "verified", received: 30, reference: "OLD-REF-9", verifiedAt: "2026-12-21 11:00" });
legacy("26122191", "payment_review", { required: true, pct: 50, over: 50, total: 60, amount: 30, balance: 30, status: "reported", received: 0, reference: "CUST-SAID-PAID" });
legacy("26122192", "new", undefined);
const lst = adm("orders", {}).orders, L1 = lst.find(o => o.ref === "26122190"), L2 = lst.find(o => o.ref === "26122191"), L3 = lst.find(o => o.ref === "26122192");
ok(L1.fin.received === 30 && L1.fin.status === "partial" && L1.payments[0].legacy && L1.payments[0].reference === "OLD-REF-9" && L1.status === "new" && L1.rawStatus === "deposit_verified", "older order with a VERIFIED advance: exactly 30 carried over as a legacy entry; status shown as new, original kept");
ok(L2.fin.received === 0 && L2.fin.status === "awaiting" && L2.legacyRef === "CUST-SAID-PAID" && !L2.payments.length, "older order with only a customer report: NOT counted as received; reference shown for information");
ok(L3.fin.status === "awaiting" && L3.approval.status === "provisional" && L3.payment.required === false, "older order without payment data: awaiting payment, provisional");
ok(row("26122190").status === "deposit_verified" && JSON.parse(row("26122190").json).payment.status === "verified", "reading never rewrites older orders");
const lp = pay("26122190", "30", { method: "cash" });
ok(lp.order.fin.status === "paid" && lp.order.payments.map(e => e.id).join() === "L1,P2", "a new payment on an older order: legacy entry kept + new entry → paid in full");

/* dashboard settings */
ok(adm("saveSetting", { key: "payment", value: { enabled: true, depositOver: 100, depositPct: 30, cliqAlias: "WCATERING", cliqName: "WAHHAJ ABURAYYAN" } }).ok, "owner changes the rule to above 100 / 30 %");
const o100 = order([{ id: "mansaf-local--4-kg", qty: 1 }]);
ok(o100.quote.total === 85 && !o100.payment.required, "JOD 85 with the new rule: no suggested advance");
ok(adm("saveSetting", { key: "payment", value: { depositOver: -5, depositPct: 0 } }).error, "invalid payment settings refused");
ok(g.get({ action: "invoice", ref: big.ref, k: big.viewKey }).order.payment.amount === 30, "earlier orders keep their suggested advance when the rule changes");
ok(!JSON.stringify(g.get({ action: "catalog" })).includes("owner@private.test") && !JSON.stringify(g.get({ action: "invoice", ref: big.ref, k: big.viewKey })).includes("owner@private.test"), "owner email never in public data or customer documents");

console.log("ledger tests passed: " + n);
