/* Payment ledger, provisional / approved documents and CliQ instructions in a real browser (Android Chrome profile + iPhone + desktop), against the
   real backend code in the in-memory emulator: checkout, confirmation screen, CliQ panel, invoice page,
   dashboard ledger + approval, promotion switch. No real orders, no real emails.   node tests/ledger.e2e.test.js */
process.argv[2] = process.argv[2] || "8098";
const { chromium, devices } = require("playwright");
const assert = require("assert");
const { g } = require("./server");
const BASE = "http://localhost:" + process.argv[2];
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
const api = body => fetch(BASE + "/api", { method: "POST", body: JSON.stringify(body) }).then(r => r.json());
const RAW = /\b(pay|done|status|adm|doc|led|ps|ap|pm)\.[a-zA-Z]+\b|\{(pct|over|amount|ref|id|status|at|link|method)\}/;

(async () => {
  const b = await chromium.launch({ args: ["--disable-features=Translate"] }), errors = [];
  await fetch(BASE + "/api?action=ping");
  const T = (await api({ action: "admin", op: "login", password: "test-password-123" })).token;
  const cat0 = await (await fetch(BASE + "/api?action=catalog")).json(), UI = cat0.ui, del0 = cat0.settings.delivery;
  const mails0 = g.outbox.length;
  const newPage = async (profile) => { const ctx = await b.newContext(Object.assign({}, profile || devices["Pixel 7"])); await ctx.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
    const p = await ctx.newPage(); p.on("pageerror", e => errors.push(e.message)); await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort()); return p; };
  async function checkout(p, lang, items) {
    await p.goto(BASE + "/order.html?lang=" + lang, { waitUntil: "networkidle" });
    await p.evaluate(items => { AJ.LS.del("aj.cat"); AJ.LS.del("aj.done"); Object.keys(AJ.cart ? AJ.cart() : {}).forEach(k => AJ.setQty(k, 0)); items.forEach(([id, q]) => AJ.setQty(id, q)); }, items);
    await p.reload({ waitUntil: "networkidle" });
    p.adv = await p.evaluate(() => (document.querySelector(".hero2 .adv2") || {}).textContent);
    await p.evaluate(() => document.querySelector("#toCheckout").click()); await p.waitForSelector("#f-time"); await p.waitForTimeout(300);
  }
  const fillForm = async p => { await p.fill("#f-name", "Deposit Browser"); await p.fill("#f-phone", "0791234567"); await p.fill("#f-neighborhood", "Abdoun");
    await p.fill("#f-address", "Street 5, Building 7"); await p.fill("#f-date", "2099-01-10"); await p.fill("#f-time", "18:00"); await p.waitForTimeout(150); };

  const row = ref => g.ctx.readTable_("Orders").find(r => r.ref === ref);
  const noOver = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

  /* ---------- checkout: suggested advance in all 8 languages ---------- */
  for (const lang of LANGS) {
    const p = await newPage();
    await checkout(p, lang, [["mansaf-local--2.5-kg", 1]]);
    const s = await p.evaluate(() => { const b = document.querySelector("#paybox"); return { txt: b.innerText, dir: getComputedStyle(b).direction, rows: b.querySelectorAll(".payamts .pr").length, inputs: b.querySelectorAll("input,button").length }; });
    ok(s.rows === 2 && s.txt.includes(UI["pay.suggested"][lang].replace("{pct}", lang === "ar" ? "50" : "50").slice(0, 6)) && s.txt.includes(UI["pay.after2"][lang].slice(0, 20)) && s.txt.includes(UI["pay.cliq"][lang]), lang + " checkout (JOD 60): order total + suggested advance, CliQ, 'confirmed after review and approval'");
    ok(!RAW.test(s.txt) && s.dir === (lang === "ar" ? "rtl" : "ltr") && await noOver(p) && s.inputs === 0, lang + " checkout: no raw keys, " + s.dir + ", no sideways scroll, no payment input");
    await p.context().close();
  }
  { const p = await newPage(); await checkout(p, "en", [["mansaf-local--2-kg", 1]]);
    ok(await p.evaluate(() => document.querySelector("#paybox").innerText.trim() === ""), "JOD 50 checkout: no advance section (as before)");
    await p.context().close(); }

  /* ---------- end to end: order → confirmation (CliQ information only) → provisional document ---------- */
  const flows = [["Android Chrome", devices["Pixel 7"], "en"], ["iPhone Safari profile", devices["iPhone 14"], "ar"], ["Desktop", { viewport: { width: 1366, height: 900 } }, "fr"]];
  const made = [];
  for (const [name, prof, lang] of flows) {
    const p = await newPage(prof);
    await checkout(p, lang, [["mansaf-local--2.5-kg", 1]]); await fillForm(p);
    await p.click("#send"); await p.waitForSelector(".done #paypanel .paycard", { timeout: 15000 });
    const r = g.ctx.readTable_("Orders").slice(-1)[0];
    ok(r.status === "new" && r.payStatus === "awaiting" && +r.received === 0 && r.approval === "provisional", name + " (" + lang + "): order saved as new / awaiting payment / provisional – nothing received");
    const d = await p.evaluate(() => ({ h: document.querySelector(".done h1").textContent, txt: document.querySelector(".done").innerText, inputs: document.querySelectorAll(".done input, .done textarea, [data-pay-done], [data-pay-open]").length,
      alias: (document.querySelector("#cliqPanel .cq-alias") || {}).textContent, link: document.querySelector(".done .acts a.go2").textContent }));
    ok(d.h === UI["done.title"][lang] && d.txt.includes(UI["done.review"][lang].slice(0, 20)) && d.link === UI["doc.viewProv"][lang], name + ": confirmation – under review; link to the provisional order summary");
    ok(d.alias === "WCATERING" && d.txt.includes("WAHHAJ ABURAYYAN") && d.txt.includes(UI["pay.any"][lang].slice(0, 20)) && d.txt.includes(r.ref), name + ": CliQ alias, beneficiary, 'any amount' note and the order number for the transfer note");
    ok(d.inputs === 0, name + ": no 'I have paid' button and no field to declare a payment");
    ok(!/IBAN|https?:\/\/|tel:|\+962/.test(await p.locator("#cliqPanel").innerText()) && !RAW.test(d.txt) && await noOver(p), name + ": no IBAN / deep link, no raw keys, no sideways scroll");
    await p.click("[data-pay-copy]"); await p.waitForTimeout(250);
    const copied = await p.evaluate(() => navigator.clipboard.readText().catch(() => ""));
    ok((await p.locator("[data-pay-copy]").textContent()).includes(UI["pay.copied"][lang]) && (copied === "WCATERING" || copied === ""), name + ": copy button copies the alias (" + (copied || "clipboard blocked in test, label checked") + ")");
    ok(+row(r.ref).received === 0 && row(r.ref).payStatus === "awaiting", name + ": nothing the customer did changed the payment record");
    made.push({ ref: r.ref, k: r.viewKey, lang });
    /* provisional document */
    await p.goto(BASE + `/invoice.html?ref=${r.ref}&k=${r.viewKey}`, { waitUntil: "networkidle" }); await p.waitForSelector(".sheet");
    const il = lang === "ar" ? "ar" : "en";
    const v = await p.evaluate(() => { const b = document.querySelector(".provban"); return { kind: document.querySelector(".sheet").dataset.doc, ban: b && b.innerText, vis: b && b.getBoundingClientRect().height > 20,
      h1: document.querySelector(".hd h1").textContent, txt: document.querySelector(".sheet").innerText, dir: document.documentElement.dir, ph: !!document.querySelector("table.ph") }; });
    ok(v.kind === "provisional" && v.vis && v.ban.toLowerCase().includes(UI["doc.provBanner"][il].toLowerCase().slice(0, 15)) && v.h1 === UI["doc.provTitle"][il], name + ": provisional document with the UNAPPROVED warning (" + il + ")");
    ok(v.txt.includes("P-" + r.ref) && v.txt.includes(UI["pay.suggested"][il].replace("{pct}", "50")) && !v.ph && !v.txt.includes(UI["doc.received"][il]) && !v.txt.includes(UI["doc.apprTitle"][il]), name + ": P-number, suggested advance; no received amount, no approved title");
    ok(v.dir === (il === "ar" ? "rtl" : "ltr") && !RAW.test(v.txt) && await noOver(p), name + ": document " + v.dir + ", no raw keys, fits the screen");
    await p.emulateMedia({ media: "print" }); ok(!(await p.locator("#paypanel").isVisible()) && await p.locator(".provban").isVisible(), name + ": print – warning printed, CliQ panel not printed"); await p.emulateMedia({ media: "screen" });
    await p.context().close();
  }
  ok(g.outbox.length === mails0 + flows.length, "one owner email per order, nothing else");

  /* ---------- dashboard: record payments, approve separately, reverse ---------- */
  const ref = made[0].ref;
  { const p = await newPage({ viewport: { width: 1280, height: 900 } });
    const asks = []; p.on("dialog", d => { asks.push(d.message()); d.type() === "prompt" ? d.accept("Entered twice by mistake") : d.accept(); });
    await p.goto(BASE + "/admin.html#orders", { waitUntil: "networkidle" });
    await p.fill("#pw", "test-password-123"); await p.click("#lf button"); await p.waitForSelector(".ord2");
    ok((await p.locator(".paybanner").innerText()).includes(UI["led.toApprove"].en) && (await p.locator(".paybanner").innerText()).includes(String(made.length)), "dashboard: banner 'Orders awaiting approval: " + made.length + "'");
    const det = () => p.locator(`.ord2[data-ref="${ref}"]`);
    await det().locator("summary").first().click();
    const figs = async () => (await det().locator(".figs").innerText()).replace(/\s+/g, " ");
    let t = await figs();
    ok(t.includes("JOD 60.000") && t.includes("JOD 30.000") && t.includes(UI["ps.awaiting"].en) && t.includes(UI["ap.provisional"].en), "order figures: total 60, suggested 30, awaiting payment, provisional");
    ok(await det().locator(`select[data-status="${ref}"] option[value="preparing"]`).isDisabled() && await det().locator(`select[data-status="${ref}"] option[value="confirmed"]`).isDisabled(), "Approved / Preparing cannot be chosen before approval");
    const fm = det().locator("form.recpay");
    await fm.locator('[name="amount"]').fill("20"); await fm.locator('[name="method"]').selectOption("cliq"); await fm.locator('[name="reference"]').fill("CLQ-5501"); await fm.locator('[name="by"]').fill("Noor");
    await fm.locator("button[type=submit]").dblclick(); await p.waitForTimeout(900);
    t = await figs();
    ok(JSON.parse(row(ref).json).payments.length === 1 && t.includes("JOD 20.000") && t.includes("JOD 40.000") && t.includes(UI["ps.partial"].en), "record JOD 20 (double-clicked): one entry, received 20, remaining 40, PARTIALLY PAID – updated immediately");
    ok(asks.some(m => m.includes("JOD 20.000") && m.includes(ref)), "owner confirms the amount before it is recorded");
    ok((await det().locator("table.led").innerText()).includes("CLQ-5501") && (await det().locator("table.led").innerText()).includes("Noor"), "payment history: reference and who recorded it");
    await det().locator(`[data-approve="${ref}"]`).click(); await p.waitForTimeout(900);
    t = await figs();
    ok(t.includes(UI["ap.approved"].en) && t.includes(UI["ps.partial"].en) && row(ref).status === "confirmed" && row(ref).approval === "approved", "approve while partly paid: company approved, payment still PARTIALLY PAID, order status Approved");
    ok(await det().locator(`[data-approve="${ref}"]`).count() === 0 && await det().locator('[data-kind="approved"]').count() === 1, "approve button gone (no second approval); approved PDF button shown");
    ok(!(await det().locator(`select[data-status="${ref}"] option[value="preparing"]`).isDisabled()), "after approval the order can move on to Preparing");
    const [dl] = await Promise.all([p.waitForEvent("download"), det().locator('[data-kind="approved"]').click()]);
    ok(dl.suggestedFilename() === "AlJalilah-Approved-Invoice-" + ref + "-EN.pdf", "approved invoice PDF downloads: " + dl.suggestedFilename());
    const [dl2] = await Promise.all([p.waitForEvent("download"), det().locator('[data-kind="provisional"]').click()]);
    ok(dl2.suggestedFilename() === "AlJalilah-Provisional-" + ref + "-EN.pdf", "provisional PDF still available: " + dl2.suggestedFilename());
    await fm.locator('[name="amount"]').fill("40"); await fm.locator('[name="method"]').selectOption("cash"); await fm.locator("button[type=submit]").click(); await p.waitForTimeout(900);
    t = await figs();
    ok(t.includes("JOD 60.000") && t.includes(UI["ps.paid"].en) && t.includes("JOD 0.000"), "+ JOD 40 cash → PAID IN FULL, remaining 0");
    await det().locator('[data-rev="P1"]').click(); await p.waitForTimeout(900);
    t = await figs();
    const lt = await det().locator("table.led").innerText();
    ok(t.includes(UI["ps.partial"].en) && t.includes("JOD 20.000") && lt.includes("P1") && lt.includes(UI["doc.reversed"].en) && lt.includes("Entered twice by mistake"), "reverse P1 (reason asked): back to partially paid, remaining 20; original row kept and marked reversed with the reason");
    ok(g.outbox.length === mails0 + flows.length, "recording, approving and reversing sent no email");
    /* mobile dashboard */
    await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(200);
    ok(await noOver(p), "dashboard order details fit a 390 px phone screen");
    await p.setViewportSize({ width: 1280, height: 900 });

    /* promotion switch: visible, OFF by default, ON, OFF */
    await p.click('[data-tab="settings"]'); await p.waitForSelector(".promoA");
    const pa = p.locator(".promoA").first();
    ok(await pa.isVisible() && !(await pa.getAttribute("class")).includes(" on") && (await pa.locator("[data-promo]").innerText()) === "Turn ON", "settings: promotion strip visible, OFF by default");
    await pa.locator("[data-promo]").click(); await p.waitForTimeout(600);
    let am = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas.find(a => a.id === "amman");
    ok(am.promoFree === true && am.fee === 5 && am.freeOver === 300, "settings: promotion ON (test backend only), fee 5 and JOD 300 kept");
    await p.locator(".promoA [data-promo]").first().click(); await p.waitForTimeout(600);
    am = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas.find(a => a.id === "amman");
    ok(am.promoFree === false && am.fee === 5, "settings: promotion OFF again");
    await api({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: del0 });
    ok(await p.locator("#payCard #palias").inputValue() === "WCATERING" && await p.locator("#payCard #pname").inputValue() === "WAHHAJ ABURAYYAN" && await p.locator("#pover").inputValue() === "50" && await p.locator("#ppct").inputValue() === "50", "settings: CliQ card (above 50, 50 %, WCATERING, WAHHAJ ABURAYYAN)");
    await p.context().close(); }
  ok((await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas.every(a => !a.promoFree), "promotion left OFF at the end of the test");

  /* ---------- customer: approved invoice ---------- */
  for (const [prof, lang] of [[devices["Pixel 7"], "en"], [{ viewport: { width: 1366, height: 900 } }, "en"]]) {
    const o = made[0], p = await newPage(prof);
    await p.goto(BASE + `/invoice.html?ref=${o.ref}&k=${o.k}`, { waitUntil: "networkidle" }); await p.waitForSelector(".sheet");
    const v = await p.evaluate(() => ({ kind: document.querySelector(".sheet").dataset.doc, h1: document.querySelector(".hd h1").textContent, txt: document.querySelector(".sheet").innerText, ban: !!document.querySelector(".provban"),
      rows: document.querySelectorAll("table.ph tbody tr").length, rev: document.querySelectorAll("table.ph tr.rev").length, rvl: document.querySelectorAll("table.ph tr.rvl").length }));
    ok(v.kind === "approved" && v.h1 === UI["doc.apprTitle"].en && !v.ban && v.txt.includes(UI["doc.apprNote"].en.slice(0, 30)), "customer link now shows the COMPANY APPROVED INVOICE (no provisional warning)");
    ok(v.txt.includes(UI["ps.partial"].en.toUpperCase()) || v.txt.includes(UI["ps.partial"].en), "approved invoice: PARTIALLY PAID");
    ok(v.rows === 3 && v.rev === 1 && v.rvl === 1 && v.txt.includes("CLQ-5501") && !v.txt.includes("Noor") && !v.txt.includes("Entered twice"), "approved invoice: payment history (3 rows incl. the reversal), no staff names or internal notes");
    ok(/JOD 40\.000/.test(v.txt) && /JOD 20\.000/.test(v.txt) && await noOver(p), "approved invoice: received 40, remaining 20; fits the screen");
    ok(await p.locator("#paypanel .paycard").count() === 1 && (await p.locator("#paypanel").innerText()).includes("JOD 20.000"), "remaining balance → CliQ details shown with the remaining JOD 20");
    await p.context().close();
  }
  /* Arabic approved invoice */
  { const o = made[1]; await api({ action: "admin", op: "recordPayment", token: T, ref: o.ref, amount: "60", method: "cliq", date: "2026-12-21", cid: "e2e-" + Date.now() });
    await api({ action: "admin", op: "approveOrder", token: T, ref: o.ref });
    const p = await newPage(devices["iPhone 14"]);
    await p.goto(BASE + `/invoice.html?ref=${o.ref}&k=${o.k}`, { waitUntil: "networkidle" }); await p.waitForSelector(".sheet");
    const v = await p.evaluate(() => ({ h1: document.querySelector(".hd h1").textContent, txt: document.querySelector(".sheet").innerText, dir: document.documentElement.dir, pp: document.querySelectorAll("#paypanel .paycard").length }));
    ok(v.h1 === "فاتورة معتمدة من الشركة" && v.txt.includes("مدفوع بالكامل") && v.dir === "rtl" && v.pp === 0 && !RAW.test(v.txt) && await noOver(p), "Arabic approved invoice (iPhone): title, مدفوع بالكامل, RTL, no CliQ panel once paid");
    await p.context().close(); }

  /* ---------- dashboard in Arabic (owner language) ---------- */
  { const ord0 = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.ordering;
    await api({ action: "admin", op: "saveSetting", token: T, key: "ordering", value: Object.assign({}, ord0, { ownerLang: "ar" }) });
    const p = await newPage({ viewport: { width: 1280, height: 900 } });
    await p.goto(BASE + "/admin.html#orders", { waitUntil: "networkidle" });
    await p.fill("#pw", "test-password-123"); await p.click("#lf button"); await p.waitForSelector(".ord2");
    const d = p.locator(`.ord2[data-ref="${made[2].ref}"]`); await d.locator("summary").first().click();
    const v = await d.locator("section.fin").evaluate(s => ({ dir: getComputedStyle(s).direction, txt: s.innerText }));
    ok(v.dir === "rtl" && v.txt.includes("الدفعات والفاتورة") && v.txt.includes("تسجيل دفعة") && v.txt.includes("اعتماد الطلب") && !RAW.test(v.txt), "dashboard payment section in Arabic (owner language), RTL, no raw keys");
    await api({ action: "admin", op: "saveSetting", token: T, key: "ordering", value: ord0 });
    await p.context().close(); }

  ok(!errors.length, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
  console.log("ledger browser tests passed: " + n);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
