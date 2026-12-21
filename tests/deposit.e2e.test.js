/* 50 % advance payment via CliQ in a real browser (Android Chrome profile + iPhone + desktop), against the
   real backend code in the in-memory emulator: checkout, confirmation screen, CliQ panel, invoice page,
   dashboard verification, promotion switch. No real orders, no real emails.   node tests/deposit.e2e.test.js */
process.argv[2] = process.argv[2] || "8098";
const { chromium, devices } = require("playwright");
const assert = require("assert");
const { g } = require("./server");
const BASE = "http://localhost:" + process.argv[2];
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
const api = body => fetch(BASE + "/api", { method: "POST", body: JSON.stringify(body) }).then(r => r.json());
const RAW = /\b(pay|done|status|adm)\.[a-zA-Z]+\b|\{(pct|over|amount|ref)\}/;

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

  /* ---------- checkout: payment section in all 8 languages ---------- */
  for (const lang of LANGS) {
    const p = await newPage();
    await checkout(p, lang, [["mansaf-local--2.5-kg", 1]]);
    const s = await p.evaluate(() => { const b = document.querySelector("#paybox"); return { txt: b.innerText, dir: getComputedStyle(b).direction, rows: b.querySelectorAll(".payamts .pr").length, sel: !!b.querySelector(".paymeth.sel"),
      over: document.documentElement.scrollWidth > innerWidth }; });
    ok(s.rows === 3 && s.sel && s.txt.includes(UI["pay.cliq"][lang]) && s.txt.includes(UI["pay.title"][lang]), lang + " checkout (JOD 60): total / advance / balance + CliQ – Bank Transfer");
    ok(!RAW.test(s.txt) && s.dir === (lang === "ar" ? "rtl" : "ltr") && !s.over, lang + " checkout: no raw keys, " + s.dir + ", no sideways scroll");
    ok(p.adv === UI["home.advance"][lang], lang + " order page: advance-orders message in the header");
    await p.context().close();
  }
  { const p = await newPage(); await checkout(p, "en", [["mansaf-local--2-kg", 1]]);
    ok(await p.evaluate(() => document.querySelector("#paybox").innerText.trim() === ""), "JOD 50 checkout: no payment section (original flow)");
    await p.context().close(); }
  { const p = await newPage(); await checkout(p, "en", [["mansaf-local--2.5-kg", 1]]);
    const t = await p.locator("#paybox").innerText();
    ok(/JOD 60/.test(t) && /JOD 30/.test(t) && t.includes(UI["pay.afterOrder"].en.slice(0, 20)), "en checkout: JOD 60 total, JOD 30 advance, 'details after you send the order'");
    await p.context().close(); }

  /* ---------- end to end: order → CliQ panel → reference → invoice ---------- */
  const flows = [["Android Chrome", devices["Pixel 7"], "en"], ["iPhone Safari profile", devices["iPhone 14"], "ar"], ["Desktop", { viewport: { width: 1366, height: 900 } }, "fr"]];
  const made = [];
  for (const [name, prof, lang] of flows) {
    const p = await newPage(prof);
    await checkout(p, lang, [["mansaf-local--2.5-kg", 1]]); await fillForm(p);
    const before = g.ctx.readTable_("Orders").length;
    await p.click("#send"); await p.waitForSelector(".done.await #paypanel", { timeout: 15000 });
    const row = g.ctx.readTable_("Orders").slice(-1)[0];
    ok(g.ctx.readTable_("Orders").length === before + 1 && row.status === "awaiting_payment" && +row.deposit === 30, name + " (" + lang + "): order sent → awaiting advance payment, deposit 30");
    const d = await p.evaluate(() => ({ h: document.querySelector(".done h1").textContent, txt: document.querySelector(".done").innerText, panel: document.querySelector("#cliqPanel") ? "shown" : "none" }));
    ok(d.h === UI["done.awaitTitle"][lang] && d.panel === "none" && !RAW.test(d.txt), name + ": confirmation says awaiting advance; CliQ details hidden until the button");
    await p.click("[data-pay-open]");
    const c = await p.evaluate(() => { const q = document.querySelector("#cliqPanel"); return { vis: getComputedStyle(q).display !== "none", txt: q.innerText, alias: q.querySelector(".cq-alias").textContent.trim() }; });
    ok(c.vis && c.alias === "WCATERING" && c.txt.includes("WAHHAJ ABURAYYAN") && c.txt.includes("30"), name + ": CliQ panel shows alias WCATERING, WAHHAJ ABURAYYAN and the JOD 30 advance");
    ok(!/IBAN|https?:\/\/|tel:|\+962/.test(c.txt) && !(await p.locator("#cliqPanel a[href]").count()), name + ": no IBAN, account number, phone or deep link in the panel");
    await p.click("[data-pay-copy]"); await p.waitForTimeout(250);
    const copied = await p.evaluate(() => navigator.clipboard.readText().catch(() => ""));
    ok((await p.locator("[data-pay-copy]").textContent()).includes(UI["pay.copied"][lang]) && (copied === "WCATERING" || copied === ""), name + ": copy button copies the alias (" + (copied || "clipboard blocked in test, label checked") + ")");
    await p.click("[data-pay-done]"); await p.waitForTimeout(200);
    ok((await p.locator("#paypanel .paymsg.bad").innerText()).includes(UI["pay.errRef"][lang].slice(0, 12)) && g.ctx.readTable_("Orders").slice(-1)[0].payStatus === "awaiting", name + ": empty reference refused in the browser, nothing sent");
    await p.fill("#payRef", "TRX-" + lang.toUpperCase() + "-4471"); await p.click("[data-pay-done]");
    await p.waitForFunction(() => document.querySelector("#paypanel").innerText.includes("4471"), null, { timeout: 10000 });
    const r2 = g.ctx.readTable_("Orders").slice(-1)[0];
    const msg = await p.locator("#paypanel").innerText();
    ok(r2.payStatus === "reported" && r2.status === "payment_review" && r2.payRef === "TRX-" + lang.toUpperCase() + "-4471", name + ": reference captured; status pending verification");
    ok(msg.includes(UI["pay.sent"][lang].slice(0, 15)) && !msg.includes(UI["pay.verified"][lang].slice(0, 15)), name + ": customer told 'pending verification', never 'verified'");
    made.push({ ref: row.ref, k: row.viewKey, lang });
    await p.context().close();
  }
  ok(g.outbox.length === mails0 + flows.length, "one owner email per order; reference reports send no email");

  /* invoice page */
  { const o = made[0], p = await newPage();
    await p.goto(BASE + `/invoice.html?ref=${o.ref}&k=${o.k}&lang=en`, { waitUntil: "networkidle" }); await p.waitForSelector(".tt");
    const t = await p.locator(".tt").innerText();
    ok(t.includes(UI["pay.advance"].en.replace("{pct}", "50")) && t.includes(UI["pay.balance"].en) && !t.includes(UI["pay.received"].en), "invoice page: advance and balance rows, nothing received yet");
    ok((await p.locator("#paypanel").innerText()).includes("TRX-EN-4471"), "invoice page: shows the reported reference (pending)");
    await p.emulateMedia({ media: "print" }); ok(!(await p.locator("#paypanel").isVisible()), "invoice print: payment panel hidden"); await p.emulateMedia({ media: "screen" });
    await p.context().close(); }

  /* ---------- dashboard: verify before confirm ---------- */
  { const p = await newPage({ viewport: { width: 1280, height: 900 } });
    p.on("dialog", d => d.accept());
    await p.goto(BASE + "/admin.html#orders", { waitUntil: "networkidle" });
    await p.fill("#pw", "test-password-123"); await p.click("#lf button"); await p.waitForSelector(".ord2");
    ok(await p.locator(".paybanner").count() === 1 && (await p.locator(".paybanner").innerText()).includes("3"), "dashboard: banner '3 advance payments to verify'");
    await p.click(".paybanner"); ok(await p.locator(".ord2").count() === 3, "dashboard: banner filters to orders pending verification");
    const ref = made[0].ref, det = p.locator(".ord2", { has: p.locator(`[data-verify="${ref}"]`) });
    await det.locator("summary").first().click();
    const blk = await det.locator(".payA").innerText();
    ok(blk.includes("TRX-EN-4471") && /JOD 30/.test(blk) && /JOD 60/.test(blk), "dashboard: advance, total and customer reference visible");
    ok(await det.locator(`select[data-status="${ref}"] option[value="confirmed"]`).isDisabled(), "dashboard: 'Confirmed' disabled until the advance is verified");
    await det.locator(`[data-verify="${ref}"]`).click(); await p.waitForTimeout(600);
    const rr = g.ctx.readTable_("Orders").find(r => r.ref === ref);
    ok(rr.status === "deposit_verified" && rr.payStatus === "verified", "dashboard: 'Mark advance as verified' → advance received");
    await p.selectOption("#fs", ""); await p.waitForTimeout(100);
    const det2 = p.locator(".ord2", { has: p.locator(`select[data-status="${ref}"]`) }); await det2.locator("summary").first().click();
    ok(!(await det2.locator(`select[data-status="${ref}"] option[value="confirmed"]`).isDisabled()), "dashboard: 'Confirmed' available after verification");
    await det2.locator(`select[data-status="${ref}"]`).selectOption("confirmed"); await p.waitForTimeout(600);
    ok(g.ctx.readTable_("Orders").find(r => r.ref === ref).status === "confirmed", "dashboard: order confirmed after verification");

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
    await p.locator(".promoA [data-promo]").first().click(); await p.waitForTimeout(600);
    ok((await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas.find(a => a.id === "amman").promoFree === true, "settings: promotion ON again (ON/OFF/ON)");
    await api({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: del0 });
    ok(await p.locator("#payCard #palias").inputValue() === "WCATERING" && await p.locator("#payCard #pname").inputValue() === "WAHHAJ ABURAYYAN" && await p.locator("#pover").inputValue() === "50" && await p.locator("#ppct").inputValue() === "50", "settings: advance-payment card (above 50, 50 %, WCATERING, WAHHAJ ABURAYYAN)");
    await p.context().close(); }
  ok((await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas.every(a => !a.promoFree), "promotion left OFF at the end of the test");

  /* verified invoice for the customer */
  { const o = made[0], p = await newPage();
    await p.goto(BASE + `/invoice.html?ref=${o.ref}&k=${o.k}&lang=en`, { waitUntil: "networkidle" }); await p.waitForSelector(".tt");
    const t = await p.locator(".tt").innerText();
    ok(t.includes(UI["pay.received"].en) && await p.locator("#paypanel [data-pay-open]").count() === 0, "invoice page after verification: advance received row, no payment button");
    await p.context().close(); }

  ok(!errors.length, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
  console.log("deposit browser tests passed: " + n);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
