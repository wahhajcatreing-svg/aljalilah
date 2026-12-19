/* Product photos end-to-end test: dashboard Photos tab + Order Online page (real browser, real backend code,
   mock GitHub). No orders are placed and no emails are sent.   node tests/photos.e2e.test.js */
process.argv[2] = process.argv[2] || "8093";
const { chromium } = require("playwright");
const assert = require("assert"), path = require("path");
const { g } = require("./server");
const BASE = "http://localhost:" + process.argv[2];
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const PHOTO = path.join(__dirname, "..", "img", "p", "freekeh-lamb.jpg"), PHOTO2 = path.join(__dirname, "..", "img", "p", "kunafa.jpg");

(async () => {
  const b = await chromium.launch(); const errors = [];
  await fetch(BASE + "/api?action=ping");                                           // first call runs setup()
  g.ctx.writeRecord_("Items", { id: "charity-meal--rice-with-imported-meat", dish: "charity-meal", image: "" }); g.ctx.bump_();   // as in the live Sheet today
  const page = await b.newPage({ viewport: { width: 1366, height: 900 } });
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept());
  await page.goto(BASE + "/order.html", { waitUntil: "networkidle" });
  const cat0 = await page.evaluate(async () => AJ.get({ action: "catalog" }));
  const outbox0 = g.outbox.length, orders0 = g.ctx.readTable_("Orders").length;

  /* ---------- order page: photos per base product ---------- */
  const srcOf = async (p, dish) => p.locator(`[data-dish="${dish}"] .ph img`).getAttribute("src").catch(() => null);
  ok((await srcOf(page, "mandi-meat")) === "img/t/mandi-platter.webp" && (await srcOf(page, "mandi-chicken")) === "img/t/chicken-mandi.webp", "meat mandi and chicken mandi show different photos");
  ok(await page.locator('[data-dish="mansaf-imported"] .ph.ty').count() === 1, "dish without photo shows the elegant branded placeholder");
  const loaded = await page.evaluate(() => [...document.querySelectorAll(".dish .ph img")].map(i => i.complete && i.naturalWidth > 0));
  ok(loaded.length >= 16, `${loaded.length} product photos on the page`);
  for (const pick of ["mandi-meat--3-kg", "mandi-meat--5-kg"]) { await page.locator(`[data-pick="${pick}"]`).click(); ok((await srcOf(page, "mandi-meat")) === "img/t/mandi-platter.webp", "size " + pick + " keeps the same dish photo"); }

  /* ---------- dashboard ---------- */
  await page.goto(BASE + "/admin.html#photos", { waitUntil: "networkidle" });
  await page.fill("#pw", "test-password-123"); await page.click("#lf button"); await page.waitForSelector(".pgrid");
  ok(await page.locator('.pc[data-pk^="dish:"]').count() === 36, "Photos tab lists all 36 base products");
  ok((await page.locator('[data-pk="dish:mandi-meat"] .pic img').getAttribute("src")) === "img/t/mandi-platter.webp", "current photo shown");
  ok((await page.locator('[data-pk="dish:mansaf-imported"] .pic').innerText()).includes("No photo"), "missing photo clearly marked");
  ok((await page.locator('[data-pk="dish:mansaf-imported"]').innerText()).includes("used for all 6 sizes"), "explains the photo is shared by all 6 sizes");
  // upload → preview → cancel
  await page.locator('[data-pfile="dish:mansaf-imported"]').setInputFiles(PHOTO);
  await page.waitForSelector('[data-pk="dish:mansaf-imported"] .pill.new');
  ok((await page.locator('[data-pk="dish:mansaf-imported"] .pic img').getAttribute("src")).startsWith("data:image/"), "preview shown before saving");
  ok(g.github.calls.length === 0, "nothing uploaded before Save");
  await page.locator('[data-pcancel="dish:mansaf-imported"]').click();
  ok((await page.locator('[data-pk="dish:mansaf-imported"] .pic').innerText()).includes("No photo"), "Cancel discards the preview");
  // upload → save
  await page.locator('[data-pfile="dish:mansaf-imported"]').setInputFiles(PHOTO);
  await page.waitForSelector('[data-psave="dish:mansaf-imported"]'); await page.locator('[data-psave="dish:mansaf-imported"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-psave="dish:mansaf-imported"]'));
  const name1 = g.ctx.readTable_("Dishes").find(d => d.id === "mansaf-imported").image;
  ok(/^u-mansaf-imported-\d{12}[a-z0-9]{3}(\.jpg)?$/.test(name1), "photo saved: " + name1);
  const wFile = Object.keys(g.github.files).find(k => k.startsWith("img/w/" + name1)), tFile = Object.keys(g.github.files).find(k => k.startsWith("img/t/" + name1));
  ok(wFile && tFile && g.github.files[wFile].length > g.github.files[tFile].length && g.github.files[wFile].length < 1500 * 1024, `optimised: large ${Math.round(g.github.files[wFile].length / 1024)} KB, card ${Math.round(g.github.files[tFile].length / 1024)} KB`);
  // refresh → persists
  await page.reload({ waitUntil: "networkidle" }); await page.waitForSelector(".pgrid");
  ok((await page.locator('[data-pk="dish:mansaf-imported"] .pic img').getAttribute("src")).includes(name1), "photo still assigned after refreshing the dashboard");
  // replace
  await page.locator('[data-pfile="dish:mansaf-imported"]').setInputFiles(PHOTO2);
  await page.waitForSelector('[data-psave="dish:mansaf-imported"]'); await page.locator('[data-psave="dish:mansaf-imported"]').click();
  await page.waitForFunction(n1 => !document.querySelector('[data-psave="dish:mansaf-imported"]'), name1);
  const name2 = g.ctx.readTable_("Dishes").find(d => d.id === "mansaf-imported").image; ok(name2 && name2 !== name1, "Replace photo → " + name2);
  // option photo (charity meat) from the library
  await page.locator('[data-pk="dish:charity-meal"]').locator("xpath=..").locator("details summary").click();
  await page.locator('[data-plib="item:charity-meal--rice-with-imported-meat"]').selectOption("rice-meat-green");
  await page.waitForFunction(() => document.querySelector('[data-pk="item:charity-meal--rice-with-imported-meat"] .pic img'));
  ok(g.ctx.readTable_("Items").find(i => i.id === "charity-meal--rice-with-imported-meat").image === "rice-meat-green", "option photo assigned from the library (meat meal)");
  // remove
  await page.locator('[data-pdel="dish:pickles"]').click();
  await page.waitForFunction(() => document.querySelector('[data-pk="dish:pickles"] .pic').innerText.includes("No photo"));
  ok(!g.ctx.readTable_("Dishes").find(d => d.id === "pickles").image, "Remove photo");
  // invalid file
  page.removeAllListeners("dialog"); let alertMsg = ""; page.on("dialog", d => { alertMsg = d.message(); d.accept(); });
  await page.locator('[data-pfile="dish:hummus"]').setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
  await page.waitForTimeout(400); ok(/photo/i.test(alertMsg) && g.ctx.readTable_("Dishes").find(d => d.id === "hummus").image === "hummus-trio", "a non-photo file is refused, existing photo kept");
  page.removeAllListeners("dialog"); page.on("dialog", d => d.accept());

  /* ---------- public order page after the changes ---------- */
  for (const [label, vp] of [["desktop", { width: 1366, height: 900 }], ["tablet", { width: 820, height: 1180 }], ["mobile", { width: 390, height: 844 }]]) {
    const p = await b.newPage({ viewport: vp }); p.on("pageerror", e => errors.push(label + ": " + e.message));
    await p.goto(BASE + "/order.html?lang=" + (label === "mobile" ? "ar" : "en"), { waitUntil: "networkidle" }); await p.waitForTimeout(500);
    const r = await p.evaluate(n2 => { const im = document.querySelector('[data-dish="mansaf-imported"] .ph img'); im && im.scrollIntoView(); return { src: im && im.getAttribute("src"), over: document.documentElement.scrollWidth > innerWidth }; }, name2);
    await p.waitForTimeout(600);
    const okLoad = await p.evaluate(() => { const im = document.querySelector('[data-dish="mansaf-imported"] .ph img'); return im && im.complete && im.naturalWidth > 0; });
    ok(r.src && r.src.includes(name2) && okLoad && !r.over, label + ": new Mansaf photo loads, no horizontal scroll");
    if (label === "desktop") {
      await p.locator('[data-pick="mansaf-imported--5-kg"]').click(); ok((await srcOf(p, "mansaf-imported")).includes(name2), "all Mansaf sizes show the same uploaded photo");
      ok((await srcOf(p, "charity-meal")) === "img/t/chicken-rice-platter.webp", "chicken meal shows the chicken photo");
      await p.locator('[data-pick="charity-meal--rice-with-imported-meat"]').click(); ok((await srcOf(p, "charity-meal")) === "img/t/rice-meat-green.webp", "choosing the meat meal switches to its own photo");
      await p.locator('[data-pick="charity-meal--rice-with-chicken"]').click(); ok((await srcOf(p, "charity-meal")) === "img/t/chicken-rice-platter.webp", "back to the chicken photo");
      ok(await p.locator('[data-dish="pickles"] .ph.ty').count() === 1, "removed photo → placeholder on the website");
    }
    if (label === "mobile") ok(await p.evaluate(() => document.documentElement.dir) === "rtl", "Arabic RTL with photos");
    await p.close();
  }
  // all 8 languages render the photos
  for (const l of ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"]) {
    const p = await b.newPage(); await p.goto(BASE + "/order.html?lang=" + l, { waitUntil: "networkidle" });
    const k = await p.evaluate(() => ({ imgs: document.querySelectorAll(".dish .ph img").length, cards: document.querySelectorAll(".dish").length, lang: document.documentElement.lang }));
    ok(k.lang === l && k.cards === 36 && k.imgs >= 16, `${l}: 36 product cards, ${k.imgs} photos`); await p.close();
  }
  // a photo that fails to load (e.g. while the site is still publishing) falls back to the placeholder
  process.env.NO_PUBLISH = "1";
  const pf = await b.newPage(); await pf.goto(BASE + "/order.html", { waitUntil: "networkidle" }); await pf.waitForTimeout(800);
  await pf.locator('[data-dish="mansaf-imported"]').scrollIntoViewIfNeeded(); await pf.waitForTimeout(800);
  ok(await pf.locator('[data-dish="mansaf-imported"] .ph.ty').count() === 1, "photo not published yet → placeholder instead of a broken image"); await pf.close();
  delete process.env.NO_PUBLISH;
  // cart still works with photos (no order is placed)
  const pc = await b.newPage(); await pc.goto(BASE + "/order.html", { waitUntil: "networkidle" });
  await pc.locator('[data-add="mansaf-imported--1.5-kg"]').click(); await pc.waitForTimeout(300);
  ok(await pc.evaluate(() => JSON.parse(localStorage.getItem("aj.cart")).some(r => r.id === "mansaf-imported--1.5-kg")), "add to cart still works");
  const q = await pc.evaluate(() => AJ.post({ action: "quote", items: [{ id: "mansaf-imported--1.5-kg", qty: 2 }, { id: "charity-meal--rice-with-imported-meat", qty: 40 }], area: "amman" }));
  ok(q.subtotal === 220 && q.delivery.fee === 5 && q.total === 225, "prices and delivery unchanged: 2×25 + 40×4.25 + 5 = 225");
  await pc.close();
  // catalog unchanged apart from photos
  const cat1 = await page.evaluate(async () => (await AJ.get({ action: "catalog" })));
  const strip = c => JSON.stringify({ i: c.items.map(({ image, ...r }) => r), d: c.dishes.map(({ image, ...r }) => r), c: c.categories, ui: c.ui, s: c.settings });
  if (strip(cat1) !== strip(cat0)) { const A1 = JSON.parse(strip(cat0)), B1 = JSON.parse(strip(cat1)); for (const k of Object.keys(A1)) if (JSON.stringify(A1[k]) !== JSON.stringify(B1[k])) A1[k].forEach((x, i) => { if (JSON.stringify(x) !== JSON.stringify(B1[k][i])) console.log("DIFF", k, JSON.stringify(x), "\n  →", JSON.stringify(B1[k][i])); }); }
  ok(cat1.items.length === 91 && strip(cat1) === strip(cat0), "all 91 items, prices, names, translations and settings identical apart from photos");
  ok(g.outbox.length === outbox0 && g.ctx.readTable_("Orders").length === orders0, "no orders created, no emails sent");
  ok(errors.length === 0, "no JavaScript errors " + JSON.stringify(errors));
  await b.close(); console.log(`\nphoto e2e tests passed: ${n}`); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
