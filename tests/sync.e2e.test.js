/* Dashboard → website synchronization in a real browser (Android Chrome profile + iPhone + desktop): menu and
   order page, already open or freshly loaded, follow delivery-fee, threshold, area and promotion changes.
   Real backend code in the emulator. No real orders, no real emails.   node tests/sync.e2e.test.js */
process.argv[2] = process.argv[2] || "8101";
const { chromium, devices } = require("playwright");
const assert = require("assert");
require("./server");
const BASE = "http://localhost:" + process.argv[2];
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const api = body => fetch(BASE + "/api", { method: "POST", body: JSON.stringify(body) }).then(r => r.json());

(async () => {
  const b = await chromium.launch(), errors = [];
  await fetch(BASE + "/api?action=ping");
  const T = (await api({ action: "admin", op: "login", password: "test-password-123" })).token;
  const d0 = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery;
  const setAmman = o => api({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: Object.assign({}, d0, { areas: d0.areas.map(a => a.id === "amman" ? Object.assign({}, a, o) : a) }) });
  const page = async prof => { const ctx = await b.newContext(prof); const p = await ctx.newPage(); p.on("pageerror", e => errors.push(e.message)); await p.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort()); return p; };
  const del = p => p.locator(".del").innerText().then(s => s.replace(/\s+/g, " "));
  const tot = p => p.locator(".tot").first().innerText().then(s => s.replace(/\s+/g, " "));
  const settle = p => p.waitForTimeout(700);

  for (const [name, prof] of [["Android Chrome", devices["Pixel 7"]], ["iPhone Safari profile", devices["iPhone 14"]], ["Desktop", { viewport: { width: 1280, height: 900 } }]]) {
    await setAmman({ fee: 5, freeOver: 300, promoFree: false });
    const menu = await page(prof), shop = await page(prof), co = await page(prof);
    await menu.goto(BASE + "/index.html?lang=en", { waitUntil: "networkidle" });
    await shop.goto(BASE + "/order.html?lang=en", { waitUntil: "networkidle" }); await shop.evaluate(() => AJ.setQty("pickles--500-gr", 2)); await shop.reload({ waitUntil: "networkidle" });
    await co.goto(BASE + "/order.html?lang=en", { waitUntil: "networkidle" }); await co.evaluate(() => AJ.setQty("pickles--500-gr", 2)); await co.reload({ waitUntil: "networkidle" });
    await co.evaluate(() => document.querySelector("#toCheckout").click()); await co.waitForSelector("#f-name");
    await co.fill("#f-name", "Typed Name"); await co.fill("#f-address", "Street 9, Building 4");
    ok(/JOD 5\b/.test(await del(menu)) && /JOD 300/.test(await del(menu)) && /JOD 5\b/.test(await tot(shop)), name + ": open pages show JOD 5 / above 300");

    await setAmman({ fee: 7, freeOver: 250, promoFree: false });
    await menu.evaluate(() => dispatchEvent(new Event("focus"))); await shop.evaluate(() => dispatchEvent(new Event("focus"))); await co.evaluate(() => dispatchEvent(new Event("focus")));
    await settle(menu);
    ok(/JOD 7\b/.test(await del(menu)) && /JOD 250/.test(await del(menu)), name + ": open menu updates to JOD 7 / above 250 when the customer returns to it");
    ok(/JOD 7\b/.test(await tot(shop)) && /JOD 9\b/.test(await tot(shop)), name + ": open order page updates to JOD 7 (total JOD 9)");
    ok(/JOD 7\b/.test(await tot(co)) && await co.inputValue("#f-name") === "Typed Name" && await co.inputValue("#f-address") === "Street 9, Building 4", name + ": checkout totals update; nothing the customer typed is lost");

    await setAmman({ fee: 7, freeOver: 250, promoFree: true });
    await menu.evaluate(() => AJ.refreshLive(true)); await shop.evaluate(() => AJ.refreshLive(true)); await co.evaluate(() => AJ.refreshLive(true)); await settle(menu);   // the 3-minute check
    ok((await menu.locator(".del s.was").count()) === 1 && /FREE/i.test(await del(menu)), name + ": promotion ON – menu shows JOD 7 crossed out, FREE");
    ok(/FREE/i.test(await tot(shop)) && /Total JOD 2\b/.test(await tot(shop)), name + ": promotion ON – order page total JOD 2");
    ok(/FREE/i.test(await tot(co)) && await co.inputValue("#f-name") === "Typed Name", name + ": promotion ON – checkout updated, form kept");

    await setAmman({ fee: 7, freeOver: 250, promoFree: false });
    const fresh = await page(prof);                                   // a returning visitor: the browser still holds the old copy
    await fresh.goto(BASE + "/index.html?lang=en", { waitUntil: "networkidle" }); await fresh.evaluate(() => AJ.LS.set("aj.cat", Object.assign({}, AJ.cat(), { version: "old" })));
    await fresh.reload({ waitUntil: "networkidle" }); await settle(fresh);
    ok(!(await fresh.locator(".del s.was").count()) && /JOD 7\b/.test(await del(fresh)), name + ": promotion OFF – a newly opened page shows JOD 7 again, replacing the browser's old copy");
    await fresh.goto(BASE + "/order.html?lang=en", { waitUntil: "networkidle" }); await fresh.evaluate(() => AJ.setQty("pickles--500-gr", 2)); await fresh.reload({ waitUntil: "networkidle" }); await settle(fresh);
    ok(/JOD 7\b/.test(await tot(fresh)) && !/FREE/i.test(await tot(fresh)), name + ": promotion OFF – order page charges JOD 7");
    for (const p of [menu, shop, co, fresh]) await p.context().close();
  }

  /* the 3-minute check on a page left open, without any customer action */
  { await setAmman({ fee: 5, freeOver: 300, promoFree: false });
    const ctx = await b.newContext(devices["Pixel 7"]); const p = await ctx.newPage(); p.on("pageerror", e => errors.push(e.message));
    await p.clock.install(); await p.goto(BASE + "/index.html?lang=en", { waitUntil: "networkidle" });
    await setAmman({ fee: 6, freeOver: 300, promoFree: false });
    await p.clock.runFor(181000); await p.waitForTimeout(800);
    ok(/JOD 6\b/.test(await del(p)), "a menu left open updates by itself within 3 minutes (JOD 6)");
    await ctx.close(); }

  await setAmman({ fee: 5, freeOver: 300, promoFree: false });
  const end = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas.find(a => a.id === "amman");
  ok(end.fee === 5 && end.freeOver === 300 && !end.promoFree, "test backend left at JOD 5 / above 300 / promotion OFF");
  ok(!errors.length, "no JavaScript errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await b.close();
  console.log("sync browser tests passed: " + n);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
