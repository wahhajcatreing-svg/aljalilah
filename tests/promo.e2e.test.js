/* Opening delivery promotion in a real browser (Android Chrome profile + desktop), against the real
   backend code in the in-memory emulator: homepage, PDF menu page, checkout, invoice, dashboard.
   No real orders, no real emails.   node tests/promo.e2e.test.js */
process.argv[2] = process.argv[2] || "8095";
const { chromium, devices } = require("playwright");
const assert = require("assert");
const { g } = require("./server");
const BASE = "http://localhost:" + process.argv[2];
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
const api = body => fetch(BASE + "/api", { method: "POST", body: JSON.stringify(body) }).then(r => r.json());

(async () => {
  const b = await chromium.launch(), errors = [];
  await fetch(BASE + "/api?action=ping");
  const T = (await api({ action: "admin", op: "login", password: "test-password-123" })).token;
  const cat0 = await (await fetch(BASE + "/api?action=catalog")).json();
  const UI = cat0.ui, del0 = cat0.settings.delivery;
  const setPromo = on => api({ action: "admin", op: "saveSetting", token: T, key: "delivery", value: Object.assign({}, del0, { areas: del0.areas.map(a => a.id === "amman" ? Object.assign({}, a, { promoFree: on }) : a) }) });
  const mails0 = g.outbox.length;

  const newPage = async (profile) => { const ctx = await b.newContext(profile || devices["Pixel 7"]); const p = await ctx.newPage(); p.on("pageerror", e => errors.push(e.message)); return p; };
  const fresh = async (p, url) => { await p.goto(url, { waitUntil: "networkidle" }); await p.evaluate(() => AJ.LS.del("aj.cat")); await p.reload({ waitUntil: "networkidle" }); };
  const money = (lang, n) => lang === "ar" ? `${n} ${UI.cur.ar}` : `${UI.cur[lang]} ${n}`;

  /* ---------------- promotion ON ---------------- */
  ok((await setPromo(true)).ok, "promotion switched ON (test backend only)");
  for (const lang of LANGS) {
    const p = await newPage();
    await fresh(p, BASE + "/index.html?lang=" + lang);
    const h = await p.evaluate(() => { const d = document.querySelector(".del"); return { html: d.innerHTML, txt: d.textContent, was: (d.querySelector("s.was") || {}).textContent, free: (d.querySelector("b.free") || {}).textContent,
      over: document.documentElement.scrollWidth > innerWidth, tn: document.documentElement.getAttribute("translate") }; });
    const free = UI["order.free"][lang].toLocaleUpperCase(lang);
    ok(h.was === money(lang, 5) && h.free === free, lang + " homepage: Amman fee " + h.was + " crossed out, then " + h.free);
    ok(h.txt.includes(UI["delivery.promo"][lang]) && !/delivery\.(promo|promoLine)|\{was\}|\{free\}|\{area\}/.test(h.txt), lang + " homepage: opening-gift message, no raw keys or placeholders");
    ok(!h.txt.includes(UI["delivery.freeLine"][lang].split("{")[0].trim()) || lang === "tr", lang + " homepage: the 'free above JOD 300' line is hidden during the promotion");
    ok(!h.over && h.tn === "no", lang + " homepage: no sideways scroll; translation protection kept");

    await p.evaluate(() => AJ.setQty("pickles--500-gr", 2)); await fresh(p, BASE + "/order.html?lang=" + lang);
    const c = await p.evaluate(() => { const t = document.querySelector(".tot"); return { was: (t.querySelector("s.was") || {}).textContent, tag: (t.querySelector(".freeTag") || {}).textContent,
      msg: (document.querySelector(".promoDel") || {}).textContent, grand: t.querySelector(".grand span:last-child").textContent, sub: t.querySelector(".s span:last-child").textContent }; });
    ok(c.was === money(lang, 5), lang + " checkout: " + c.was + " crossed out");
    ok(c.tag === free && c.msg === UI["delivery.promo"][lang], lang + " checkout: " + c.tag + " + opening-gift message");
    ok(c.grand === c.sub, lang + " checkout: total = subtotal (" + c.grand + ")");
    if (lang === "ar") ok(await p.evaluate(() => getComputedStyle(document.querySelector(".promoDel")).letterSpacing) === "normal", "ar checkout: no letter-spacing on the Arabic promotion message");
    await p.context().close();
  }
  // Arabic word check on Android (the earlier Android Arabic fix stays in place)
  { const p = await newPage(); await fresh(p, BASE + "/index.html?lang=ar");
    ok((await p.locator(".del").innerText()).includes("التوصيل هدية منا بمناسبة الافتتاح"), "Android ar: Arabic promotion text rendered as written");
    await p.context().close(); }

  // the PDF menu page (built by the website workflow) shows the same lines
  for (const lang of ["en", "ar"]) {
    const p = await newPage({ viewport: { width: 1200, height: 900 } }); await fresh(p, BASE + "/print.html?lang=" + lang);
    const r = await p.evaluate(() => { const d = document.querySelector(".p-close .del"); const o = [...d.querySelectorAll(".v")].some(v => v.scrollWidth > d.clientWidth + 1);
      return { was: (d.querySelector("s.was") || {}).textContent, free: (d.querySelector("b.free") || {}).textContent, txt: d.textContent, over: o }; });
    ok(r.was === money(lang, 5) && r.free && r.txt.includes(UI["delivery.promo"][lang].replace(" 🎁", "")) && !r.over, lang + " PDF menu page: " + r.was + " crossed out, FREE, opening-gift line, fits the page");
    await p.context().close();
  }

  // order placed during the promotion → invoice page shows JOD 0 delivery
  for (const lang of ["en", "ar"]) {
    const p = await newPage({ viewport: { width: 1200, height: 900 } }); await p.goto(BASE + "/order.html", { waitUntil: "networkidle" });
    const o = await p.evaluate(async lang => AJ.post({ action: "order", token: "promo-e2e-" + lang + Date.now(), lang, items: [{ id: "pickles--500-gr", qty: 2 }],
      customer: { name: "Promo Test", phone: "0790000001", area: "amman", neighborhood: "Sweifieh", address: "Street 1", date: "2099-02-02", time: "19:00" } }), lang);
    ok(o.ok && o.quote.delivery.fee === 0 && o.quote.delivery.reason === "promo" && o.quote.total === o.quote.subtotal, lang + " order during the promotion: delivery JOD 0, total " + o.quote.total);
    await p.goto(BASE + `/invoice.html?ref=${o.ref}&k=${o.viewKey}&lang=${lang}`); await p.waitForSelector(".sheet");
    const r = await p.evaluate(() => { const rows = [...document.querySelectorAll(".tt tr")]; const d = rows.find(tr => tr.querySelector("s.was")); return { was: d && d.querySelector("s.was").textContent, cell: d && d.lastElementChild.textContent,
      sub: d && (d.querySelector(".sub") || {}).textContent, total: document.querySelector(".tt tr.g td:last-child").textContent, over: document.documentElement.scrollWidth > innerWidth }; });
    ok(r.was === "JOD 5.000" && r.cell.includes(UI["order.free"][lang].toLocaleUpperCase(lang)) && r.sub === UI["delivery.promo"][lang], lang + " invoice: JOD 5.000 crossed out, " + UI["order.free"][lang] + ", opening-gift note");
    ok(r.total.includes((o.quote.subtotal).toFixed(3)) && !r.over, lang + " invoice: total due = subtotal (" + r.total.trim() + ")");
    await p.context().close();
  }

  /* ---------------- dashboard control ---------------- */
  { const p = await newPage({ viewport: { width: 1366, height: 900 } });
    p.on("dialog", d => d.accept());
    await p.goto(BASE + "/admin.html", { waitUntil: "networkidle" });
    await p.fill("#pw", "test-password-123"); await p.click("#lf button"); await p.waitForSelector(".ord2, #tabs");
    await p.click('[data-tab="settings"]'); await p.waitForSelector('[data-area="0"]');
    const row = () => p.evaluate(() => [...document.querySelectorAll(".tb tr")].find(tr => tr.textContent.includes("amman")).textContent);
    ok((await row()).includes("ON – free delivery"), "dashboard Settings → Delivery areas & fees: Amman shows 'Opening promo: ON'");
    await p.click('[data-area="0"]'); await p.waitForSelector(".modal");
    ok(await p.locator('.modal [data-k="promoFree"]').isChecked() && (await p.locator('.modal [data-k="fee"]').inputValue()) === "5", "Edit Amman: 'Opening promotion' ticked, fee 5 still there");
    await p.locator('.modal [data-k="promoFree"]').uncheck(); await p.locator(".modal [data-save]").click(); await p.waitForTimeout(600);
    let s = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas;
    ok(s.find(a => a.id === "amman").promoFree === false && s.find(a => a.id === "amman").fee === 5 && s.find(a => a.id === "amman").freeOver === 300, "unticked + Save: promotion OFF, fee 5 and the JOD 300 rule unchanged");
    ok(JSON.stringify(s.find(a => a.id === "outside")) === JSON.stringify(del0.areas.find(a => a.id === "outside")), "outside-Amman area unchanged by the dashboard save");
    ok(!(await row()).includes("ON – free delivery"), "dashboard table: promotion shown as off");
    // the outside area (fee confirmed by phone) cannot take the promotion
    await p.click('[data-area="1"]'); await p.waitForSelector(".modal"); await p.locator('.modal [data-k="promoFree"]').check(); await p.locator(".modal [data-save]").click(); await p.waitForTimeout(400);
    ok((await p.locator(".modal").innerText()).includes("needs a saved delivery fee"), "promotion refused for the area without a fee (confirmed by phone)");
    await p.keyboard.press("Escape"); await p.goto(BASE + "/admin.html", { waitUntil: "networkidle" });
    s = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.delivery.areas;
    ok(!s.find(a => a.id === "outside").promoFree, "outside area still without promotion");
    await p.context().close(); }

  /* ---------------- promotion OFF ---------------- */
  for (const lang of ["en", "ar"]) {
    const p = await newPage(); await fresh(p, BASE + "/index.html?lang=" + lang);
    const h = await p.evaluate(() => { const d = document.querySelector(".del"); return { s: !!d.querySelector("s.was"), txt: d.textContent }; });
    ok(!h.s && h.txt.includes(UI["delivery.line"][lang].replace("{area}", cat0.settings.delivery.areas[0].name[lang]).replace("{fee}", "5")) && !h.txt.includes(UI["delivery.promo"][lang]), lang + " homepage with the promotion off: normal 'Delivery within Amman – JOD 5' line");
    await p.evaluate(() => AJ.setQty("pickles--500-gr", 2)); await fresh(p, BASE + "/order.html?lang=" + lang);
    const c = await p.evaluate(() => { const t = document.querySelector(".tot"); return { s: !!t.querySelector("s.was"), txt: t.textContent, msg: !!document.querySelector(".promoDel") }; });
    ok(!c.s && !c.msg && c.txt.includes(money(lang, 5)), lang + " checkout with the promotion off: JOD 5 delivery, no promotion message");
    await p.context().close();
  }
  { const p = await newPage({ viewport: { width: 1200, height: 900 } }); await p.goto(BASE + "/order.html", { waitUntil: "networkidle" });
    const o = await p.evaluate(async () => AJ.post({ action: "order", token: "promo-off-" + Date.now(), lang: "en", items: [{ id: "pickles--500-gr", qty: 2 }],
      customer: { name: "Promo Test", phone: "0790000001", area: "amman", neighborhood: "Sweifieh", address: "Street 1", date: "2099-02-02", time: "19:00" } }));
    ok(o.ok && o.quote.delivery.fee === 5 && o.quote.total === o.quote.subtotal + 5, "order with the promotion off: JOD 5 delivery charged");
    await p.goto(BASE + `/invoice.html?ref=${o.ref}&k=${o.viewKey}`); await p.waitForSelector(".sheet");
    ok(await p.locator(".tt s.was").count() === 0 && (await p.locator(".tt").innerText()).includes("JOD 5.000"), "invoice with the promotion off: JOD 5.000, nothing crossed out");
    await p.context().close(); }

  ok(errors.length === 0, "no browser errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  ok(g.outbox.every((m, i) => i < mails0 || m.to === "owner@private.test"), "only the in-memory test outbox was used");
  console.log("promo e2e tests passed: " + n);
  await b.close(); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
