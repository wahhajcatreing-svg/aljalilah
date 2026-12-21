/* Admin dashboard end-to-end test (real browser, real backend code in the emulator).
   node tests/admin.e2e.test.js */
process.argv[2] = process.argv[2] || "8092";
const { chromium } = require("playwright");
const assert = require("assert");
const { g } = require("./server");
const BASE = "http://localhost:" + process.argv[2];
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };

(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1366, height: 900 } });
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => { if (d.type() !== "confirm") console.log("    [alert] " + d.message()); d.type() === "confirm" ? d.accept() : d.dismiss(); });

  // one customer order so the Orders tab has something
  await page.goto(BASE + "/order.html", { waitUntil: "networkidle" });
  const ord = await page.evaluate(() => AJ.post({ action: "order", token: "admin-test-token-1", lang: "fr", items: [{ id: "mansaf-chicken--2-kg", qty: 2 }],
    customer: { name: "Client Test", phone: "0790000001", area: "amman", neighborhood: "Sweifieh", address: "Rue 1", date: "2099-02-02", time: "19:00" } }));
  ok(ord.ok, "test order placed " + ord.ref);

  await page.goto(BASE + "/admin.html", { waitUntil: "networkidle" });
  ok(await page.locator("#pw").count() === 1 && !(await page.content()).includes("owner@private.test"), "login screen; private email not in the page");
  await page.fill("#pw", "wrong-password-x"); await page.click("#lf button");
  await page.waitForSelector(".err2"); ok((await page.locator(".err2").innerText()).includes("Wrong password"), "wrong password rejected");
  await page.fill("#pw", "test-password-123"); await page.click("#lf button");
  await page.waitForSelector(".ord2"); ok((await page.locator(".ord2").first().innerText()).includes(ord.ref), "orders list shows the new order");
  ok(!(await page.content()).includes("owner@private.test"), "dashboard never shows the private owner email");

  // status change
  await page.locator(".ord2").first().locator("> summary").click();
  ok(await page.locator(`[data-status="${ord.ref}"] option[value="confirmed"]`).isDisabled(), "'Approved' cannot be picked in the status list – it needs the approval action");
  await page.locator(`[data-approve="${ord.ref}"]`).click(); await page.waitForTimeout(600);
  ok(g.ctx.readTable_("Orders").find(o => o.ref === ord.ref).status === "confirmed" && g.ctx.readTable_("Orders").find(o => o.ref === ord.ref).approval === "approved", "order approved by the owner (status Approved, saved in the Sheet)");
  await page.locator(`[data-status="${ord.ref}"]`).selectOption("preparing"); await page.waitForTimeout(400);
  ok(g.ctx.readTable_("Orders").find(o => o.ref === ord.ref).status === "preparing", "status changed to Preparing (saved in the Sheet)");
  // PDF download
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator(`[data-pdf="${ord.ref}"][data-kind="provisional"]`).click()]);
  ok(dl.suggestedFilename() === "AlJalilah-Provisional-" + ord.ref + "-EN.pdf", "provisional PDF downloads (one language): " + dl.suggestedFilename());

  // price change
  await page.click('[data-tab="menu"]');
  const inp = page.locator('[data-price="mansaf-chicken--2-kg"]');
  await inp.fill("26"); await inp.press("Enter"); await inp.blur(); await page.waitForTimeout(500);
  ok(g.ctx.readTable_("Items").find(i => i.id === "mansaf-chicken--2-kg").price === 26, "price changed 25 → 26 in the Sheet");
  ok(page.locator(".pill.flag").first() && (await page.locator(".card2").first().innerText()).includes("Needs your confirmation"), "Whole Roasted Lamb (local) shown as needing confirmation");
  // sold out toggle
  await page.locator('[data-avail="pickles--500-gr"]').uncheck(); await page.waitForTimeout(400);
  ok(g.ctx.readTable_("Items").find(i => i.id === "pickles--500-gr").available === false, "item marked sold out");

  // add a dish with a size
  await page.click("#addDish");
  await page.locator('.modal [data-k="name"][data-l="en"]').fill("Lamb Kofta Tray");
  await page.locator('.modal [data-k="name"][data-l="ar"]').fill("صينية كفتة");
  await page.locator('.modal [data-k="category"]').selectOption("traditional");
  await page.locator(".modal [data-save]").click(); await page.waitForTimeout(400);
  await page.locator('[data-additem="lamb-kofta-tray"]').click();
  await page.locator('.modal [data-k="size"][data-l="en"]').fill("2 KG");
  await page.locator('.modal [data-k="price"]').fill("30");
  await page.locator(".modal [data-save]").click(); await page.waitForTimeout(400);
  ok(g.ctx.readTable_("Items").some(i => i.id === "lamb-kofta-tray--2-kg" && i.price === 30), "new dish + size added");

  // promo code via UI
  await page.click('[data-tab="discounts"]');
  await page.click("#addD");
  await page.locator('.modal [data-k="code"]').fill("eid15");
  await page.locator('.modal [data-k="value"]').fill("15");
  await page.locator('.modal [data-k="minOrder"]').fill("50");
  await page.locator(".modal [data-save]").click(); await page.waitForSelector('[data-tg="EID15"]');
  ok(g.ctx.readTable_("Discounts").some(d => d.code === "EID15" && d.value === 15 && d.active === true), "promo code EID15 created");
  await page.click('[data-tg="EID15"]'); await page.waitForTimeout(400);
  ok(g.ctx.readTable_("Discounts").find(d => d.code === "EID15").active === false, "promo code deactivated");

  // language + translation
  await page.click('[data-tab="texts"]');
  await page.fill("#lc", "de"); await page.fill("#ln", "Deutsch"); await page.click("#addL"); await page.waitForTimeout(600);
  ok(g.ctx.readSettings_().languages.some(l => l.code === "de"), "language Deutsch added");
  await page.fill("#tq", "btn.order"); await page.waitForTimeout(600);
  const ta = page.locator('[data-tr="btn.order"]'); await ta.fill("Online bestellen"); await ta.blur(); await page.waitForTimeout(500);
  ok(g.ctx.readUI_()["btn.order"].de === "Online bestellen", "translation saved");

  // settings: delivery fee for a new area, ordering pause
  await page.click('[data-tab="settings"]');
  await page.click("#addA");
  await page.locator('.modal [data-k="name"][data-l="en"]').fill("Zarqa"); await page.locator('.modal [data-k="fee"]').fill("8");
  await page.locator(".modal [data-save]").click(); await page.waitForTimeout(500);
  ok(g.ctx.readSettings_().delivery.areas.some(a => a.id === "zarqa" && a.fee === 8), "delivery area Zarqa JOD 8 added");
  await page.click("#test"); await page.waitForSelector("#testr .ok2, #testr .err2");
  ok((await page.locator("#testr").innerText()).includes("sent"), "test notification email sent");

  // the public site reflects the changes (fresh visitor)
  const p2 = await b.newPage(); await p2.goto(BASE + "/order.html?lang=de", { waitUntil: "networkidle" });
  ok((await p2.locator('[data-dish="mansaf-chicken"] [data-pick="mansaf-chicken--2-kg"]').innerText()).includes("26"), "public order page shows the new price");
  ok(await p2.locator('[data-dish="lamb-kofta-tray"]').count() === 1, "public order page shows the new dish");
  ok((await p2.locator(".lang-btn").innerText()).includes("Deutsch") && (await p2.locator("footer.mini").count()) === 1, "German appears in the language menu");
  ok(await p2.locator('[data-pick="pickles--500-gr"]').isDisabled(), "sold-out item cannot be chosen");
  const opts = await p2.evaluate(() => AJ.cat().settings.delivery.areas.map(a => a.id).join(","));
  ok(opts.includes("zarqa"), "new delivery area available at checkout");
  ok(g.ctx.readTable_("Orders").find(o => o.ref === ord.ref).total === 55, "historical order keeps its original price (2 × 25 + 5)");

  ok(errors.length === 0, "no JavaScript errors " + JSON.stringify(errors));
  await b.close(); console.log(`\nadmin e2e tests passed: ${n}`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
