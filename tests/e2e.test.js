/* End-to-end test in a real browser (Chromium) against the local server,
   which runs the real backend code in the Apps Script emulator.
   node tests/e2e.test.js            (starts its own server on port 8091) */
process.argv[2] = process.argv[2] || "8091";
const { chromium } = require("playwright");
const assert = require("assert");
const { g } = require("./server");
const BASE = "http://localhost:" + process.argv[2];
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const api = (body) => fetch(BASE + "/api", { method: "POST", body: JSON.stringify(body) }).then(r => r.json());

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.dismiss());

  /* ---------- menu ---------- */
  await page.goto(BASE + "/index.html", { waitUntil: "networkidle" });
  ok(await page.locator(".hero .btn.order").count() === 1, "menu: ORDER ONLINE button in the hero");
  ok(await page.locator("nav.cats .go").count() === 1, "menu: ORDER ONLINE in the sticky bar");
  ok((await page.locator(".hero [data-dl]").getAttribute("href")).includes("print.html?lang=en") || (await page.locator(".hero [data-dl]").getAttribute("href")).includes(".pdf"), "menu: DOWNLOAD MENU link");
  const priceEn = await page.locator("#mansaf .pgrid tbody tr").first().innerText();
  for (const [code, word] of [["ar", "المنسف"], ["tr", "Mansaf"], ["es", "Mansaf"], ["fr", "Mansaf"], ["bg", "Мансаф"], ["ru", "Мансаф"], ["uk", "Мансаф"], ["en", "Mansaf"]]) {
    await page.locator(".hero .lang-btn").click();
    await page.locator(`.hero .lang-list [data-lang=${code}]`).click();
    await page.waitForTimeout(150);
    const dir = await page.evaluate(() => document.documentElement.dir), lang = await page.evaluate(() => document.documentElement.lang);
    ok(lang === code && dir === (code === "ar" ? "rtl" : "ltr") && (await page.locator("#mansaf h2").innerText()).toLowerCase().includes(word.toLowerCase()), `menu: language ${code} (${dir})`);
    const nums = (await page.locator("#mansaf .pgrid tbody tr").first().innerText()).match(/\d+/g).slice(-3).join(",");
    ok(nums === priceEn.match(/\d+/g).slice(-3).join(","), `menu: prices unchanged in ${code}`);
  }

  /* ---------- order page ---------- */
  await page.goto(BASE + "/order.html", { waitUntil: "networkidle" });
  async function add(id, qty) {
    const dish = id.split("--")[0];
    const card = page.locator(`[data-dish="${dish}"]`);
    if (await card.locator(`[data-pick="${id}"]`).count()) await card.locator(`[data-pick="${id}"]`).click();
    if (qty != null) { const inp = card.locator(".sel .step input"); await inp.fill(String(qty)); await inp.dispatchEvent("change"); }
    await card.locator(`[data-add="${id}"]`).click();
  }
  const total = async () => (await page.locator(".cart .grand span").last().innerText()).replace(/[^\d.]/g, "");
  await add("mansaf-local--5-kg", 3);
  ok(await total() === "305", "cart: 3 × 100 + JOD 5 delivery (exactly 300 is NOT free) = 305");
  ok((await page.locator(".cart").innerText()).includes("You are JOD 0.001 away"), "cart: free-delivery hint at exactly 300");
  await add("pickles--500-gr");
  ok(await total() === "301", "cart: 301 → free delivery in Amman");
  ok((await page.locator(".cart .hint2.ok").first().innerText()).includes("Free delivery"), "cart: free delivery message");
  // quantity change and remove
  await page.locator('.cart .cl:has-text("Pickles") .step button[data-d="1"]').click();
  ok(await total() === "302", "cart: + quantity");
  await page.locator('.cart .cl:has-text("Pickles") .rm').click();
  ok(await page.locator(".cart .cl").count() === 1, "cart: remove item");
  // charity minimum (40 meals in total, any combination)
  ok(await page.locator('[data-dish="charity-meal"] .sel .step input').inputValue() === "40", "charity: quantity starts at the 40-meal minimum");
  await add("charity-meal--rice-with-chicken", 39);
  ok((await page.locator(".cart .cerr").innerText()).includes("minimum 40") && await page.locator("#toCheckout").isDisabled(), "charity: 39 meals → error, checkout blocked");
  await page.locator('.cart .cl:has-text("Individual Meal") .step button[data-d="1"]').click();
  ok(await page.locator(".cart .cerr").count() === 0 && !(await page.locator("#toCheckout").isDisabled()), "charity: 40 meals accepted");
  await page.locator('.cart .cl:has-text("Individual Meal") .rm').click();
  // whole roasted lamb local – flagged, not orderable
  await page.locator('[data-dish="whole-roasted-lamb"] [data-pick="whole-roasted-lamb--local-12-14-kg"]').click();
  ok(await page.locator('[data-dish="whole-roasted-lamb"] [data-add]').count() === 0 && (await page.locator('[data-dish="whole-roasted-lamb"] .note2').innerText()).includes("to be confirmed"), "flagged item (unit to confirm) cannot be added – contact instead");

  // promo codes
  const T = (await api({ action: "admin", op: "login", password: "test-password-123" })).token;
  ok(!!T, "admin login via API");
  await api({ action: "admin", op: "saveDiscount", token: T, record: { code: "RAMADAN10", type: "percent", value: 10, active: true } });
  await api({ action: "admin", op: "saveDiscount", token: T, record: { code: "OLD5", type: "fixed", value: 5, active: true, end: "2020-01-01" } });
  await page.fill("#promo", "nope"); await page.click("#applyPromo"); await page.waitForTimeout(700);
  ok((await page.locator(".pmsg").innerText()).includes("not valid"), "promo: invalid code message");
  await page.fill("#promo", "old5"); await page.click("#applyPromo"); await page.waitForTimeout(700);
  ok((await page.locator(".pmsg").innerText()).includes("expired"), "promo: expired code message");
  await page.fill("#promo", "ramadan10"); await page.click("#applyPromo"); await page.waitForTimeout(700);
  const ct = await page.locator(".cart .tot").innerText();
  ok(/RAMADAN10/.test(ct) && /30/.test(ct) && await total() === "275", "promo: 10% off 300 = 270 + JOD 5 delivery (threshold uses the discounted total) = 275");

  // checkout
  await page.click("#toCheckout");
  await page.click("#send");
  ok(await page.locator(".fld.bad").count() >= 5, "checkout: empty form shows field errors");
  await page.fill("#f-name", "E2E Customer"); await page.fill("#f-phone", "0791234567"); await page.fill("#f-neighborhood", "Abdoun");
  await page.fill("#f-address", "Street 5, Building 7, Floor 2"); await page.fill("#f-date", "2099-03-01"); await page.fill("#f-time", "18:30"); await page.fill("#f-notes", "Please call on arrival");
  ok(await page.locator(".giftbox").count() === 1, "checkout: gift choice shown for orders above JOD 200");
  await page.click("#send");
  ok((await page.locator("#ferr").innerText()).includes("gift"), "checkout: gift must be chosen");
  await page.locator('.gopt:has(input[value="kunafa"])').click();
  await page.click("#send");
  await page.waitForSelector(".done", { timeout: 15000 });
  const ref = (await page.locator(".done .ref b").innerText()).trim();
  ok(/^\d{8}$/.test(ref) && ref.endsWith("01"), "order placed – number " + ref + " (YYMMDDNN)");
  const box = g.outbox[g.outbox.length - 1];
  ok(box && box.to === "owner@private.test" && box.subject.includes(ref) && box.htmlBody.includes("dir='rtl'") && !/JOD|\d+\.\d{3}/.test(box.htmlBody.replace(/<[^>]+>/g, " ")), "owner email sent – Arabic, no prices");
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem("aj.cart") || "[]").length) === 0, "cart cleared after order");
  // invoice
  const [inv] = await Promise.all([ctx.waitForEvent("page"), page.click(".done .acts a.go2:not(.alt)")]);
  await inv.waitForSelector(".sheet", { timeout: 15000 });
  const it = await inv.locator(".sheet").innerText();
  ok(it.includes(ref) && !it.includes("INV-") && it.includes("E2E Customer") && it.includes("RAMADAN10") && it.includes("275.000") && it.includes("Kunafa"), "customer invoice shows ref, items, code, total, gift");
  ok(!it.includes("owner@private.test"), "invoice never shows the private owner email");
  ok(await inv.locator(".lang-btn").count() === 0 && (await inv.locator(".sheet h1").innerText()) === "Provisional Order Summary", "English order → English provisional order summary, no language switch");
  const invUrl = inv.url(); await inv.goto(invUrl.replace(/lang=[a-z]+/, "lang=ar")); await inv.waitForSelector(".sheet");
  ok((await inv.locator(".sheet h1").innerText()) === "Provisional Order Summary", "?lang=ar cannot change the invoice language of an English order");
  ok(await inv.evaluate(() => { const s = document.querySelector(".st"); return s.getBoundingClientRect().height < 50 && (!!s.querySelector("span") || s.classList.contains("pay")); }), "status box: tidy, no broken wrap (provisional)");
  await inv.close();
  // Arabic order → Arabic invoice; Turkish order → English invoice
  const mk = lang => page.evaluate(async lang => { const r = await AJ.post({ action: "order", token: "lang-" + lang + "-" + Date.now(), lang, items: [{ id: "hummus--500-gr", qty: 3 }, { id: "mansaf-imported--3-kg", qty: 8 }], gift: "kunafa", customer: { name: "Lang Test", phone: "0791111111", area: "amman", neighborhood: "Abdoun", address: "Street 9", date: "2099-01-01", time: "18:00", notes: "Call on arrival." } }); return r; }, lang);
  for (const [lang, h1, dir] of [["ar", "ملخص طلب مبدئي", "rtl"], ["tr", "Provisional Order Summary", "ltr"]]) {
    const r = await mk(lang); const p3 = await ctx.newPage(); await p3.goto(BASE + `/invoice.html?ref=${r.ref}&k=${r.viewKey}&lang=${lang}`); await p3.waitForSelector(".sheet");
    const info = await p3.evaluate(() => ({ dir: document.documentElement.dir || "ltr", h1: document.querySelector(".sheet h1").innerText, txt: document.querySelector(".sheet").innerText,
      ig: [...document.querySelectorAll(".ft bdi")].map(x => x.dir + ":" + x.textContent).join("|"), over: document.documentElement.scrollWidth > innerWidth }));
    ok(info.h1 === h1 && info.dir === dir && !info.over, lang + " order → " + (lang === "ar" ? "Arabic (RTL)" : "English") + " invoice " + r.ref);
    ok(/3 (box|علبة)/.test(info.txt) && !/500 g box|علبة 500/.test(info.txt), lang + " invoice: quantity reads '3 " + (lang === "ar" ? "علبة" : "box") + "' (no duplicated size)");
    ok(info.ig.includes("ltr:@Aljalilahjo") && !/>\s*JOD 300\)/.test(info.txt) && info.txt.includes(lang === "ar" ? "توصيل مجاني داخل" : "Free delivery within"), lang + " invoice: footer handles isolated, free-delivery line in words");
    await p3.close();
  }
  // duplicate prevention: a second order with the same token returns the same reference
  const dup = await page.evaluate(async () => { const t = "dup-test-token-123456"; const body = { action: "order", token: t, items: [{ id: "pickles--500-gr", qty: 1 }], customer: { name: "Dup Test", phone: "0791111111", area: "amman", neighborhood: "X Y", address: "Street 1", date: "2099-01-01", time: "18:00" } };
    const a = await AJ.post(body), c = await AJ.post(body); return [a.ref, c.ref, c.duplicate]; });
  ok(dup[0] && dup[0] === dup[1] && dup[2] === true, "duplicate submission returns the same order");

  /* ---------- devices: no horizontal scroll ---------- */
  for (const [name, w, h] of [["small phone", 320, 640], ["large phone", 430, 932], ["iPad", 820, 1180], ["laptop", 1366, 768], ["desktop", 1920, 1080]]) {
    for (const url of ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"].flatMap(l => ["/index.html?lang=" + l, "/order.html?lang=" + l])) {
      const p2 = await b.newPage({ viewport: { width: w, height: h } });
      await p2.goto(BASE + url, { waitUntil: "load" }); await p2.waitForSelector("#app section, #app .shop", { timeout: 15000 });
      const ov = await p2.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      ok(ov <= 0, `${name} ${w}px ${url}: no horizontal scroll`);
      await p2.close();
    }
  }
  /* checkout form on phones, every language (incl. Arabic RTL) */
  for (const l of ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"]) {
    const p3 = await b.newPage({ viewport: { width: 360, height: 760 } });
    await p3.goto(BASE + "/order.html?lang=" + l, { waitUntil: "load" }); await p3.waitForSelector(".shop");
    await p3.evaluate(() => { AJ.setQty("mansaf-local--5-kg", 3); });
    await p3.click("#openCart"); await p3.click("#toCheckout"); await p3.waitForSelector("#cform");
    const ov = await p3.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    ok(ov <= 0, `checkout ${l} 360px: no horizontal scroll`);
    await p3.close();
  }
  ok(errors.length === 0, "no JavaScript errors " + JSON.stringify(errors));
  await b.close();
  console.log(`\ne2e tests passed: ${n}`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
