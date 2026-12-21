/* Checkout advance-notice rule + Arabic text handling, in a real browser (Android, iPhone and desktop
   Chrome profiles) against the real backend code. Only the in-memory test backend is used:
   no real orders, no real emails.   node tests/notice.e2e.test.js */
process.argv[2] = process.argv[2] || "8094";
const { chromium, devices } = require("playwright");
const assert = require("assert");
const { g } = require("./server");
const BASE = "http://localhost:" + process.argv[2];
const RAM = "During Ramadan, we accept same-day delivery orders, provided the order is placed at least 3 hours before the delivery time. During Ramadan we deliver from 12:00 noon until 3:00 AM.";
const NORM = "Please place your order at least 24 hours before your requested delivery time. We deliver daily from 12:00 noon until midnight.";
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };
const RealDate = Date;
function serverAt(iso) { const t0 = new RealDate(iso).getTime(); class Fixed extends RealDate { constructor(...a) { if (a.length) super(...a); else super(t0); } static now() { return t0; } } g.ctx.Date = Fixed; }
const api = body => fetch(BASE + "/api", { method: "POST", body: JSON.stringify(body) }).then(r => r.json());

const PROFILES = [
  ["Android – Chrome (Pixel 7)", devices["Pixel 7"]],
  ["iPhone – Safari profile (iPhone 14)", Object.assign({}, devices["iPhone 14"], { defaultBrowserType: undefined })],
  ["Desktop Chrome", { viewport: { width: 1366, height: 900 } }]
];
const WORDS = ["منسف", "زربيان", "مقلوبة", "ورق عنب", "الجليلة للضيافة العربية"];

(async () => {
  const b = await chromium.launch(), errors = [];
  await fetch(BASE + "/api?action=ping");
  const T = (await api({ action: "admin", op: "login", password: "test-password-123" })).token;
  const o0 = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.ordering;
  const setOrdering = v => api({ action: "admin", op: "saveSetting", token: T, key: "ordering", value: Object.assign({}, o0, v) });
  const orders0 = g.ctx.readTable_("Orders").length, mails0 = g.outbox.length;

  async function checkout(profile, lang, iso) {
    const ctx = await b.newContext(profile); const page = await ctx.newPage();
    page.on("pageerror", e => errors.push(e.message));
    await page.clock.setFixedTime(new RealDate(iso));
    await page.goto(BASE + "/order.html?lang=" + lang, { waitUntil: "networkidle" });
    await page.evaluate(() => { AJ.LS.del("aj.cat"); });
    await page.evaluate(() => AJ.setQty("pickles--500-gr", 1));
    await page.reload({ waitUntil: "networkidle" });
    await page.evaluate(() => document.querySelector("#toCheckout").click());
    await page.waitForSelector("#f-time");
    return { ctx, page };
  }
  const fill = async (page, date, time) => { await page.fill("#f-date", date); await page.fill("#f-time", time); await page.waitForTimeout(150); };

  /* ---------- before Ramadan: 24 h ---------- */
  await setOrdering({ ramadanStart: "2027-02-08", ramadanEnd: "2027-03-09", noticeHours: 24, ramadanNoticeHours: 3 });
  for (const [name, prof] of PROFILES) {
    const { ctx, page } = await checkout(prof, "en", "2026-12-21T17:00:00+03:00");
    const nt = await page.locator("#dnotice").innerText();
    ok(nt === NORM, `${name}: 24-hour notice shown at checkout`);
    const near = await page.evaluate(() => { const t = document.querySelector('.fld[data-f="time"]').getBoundingClientRect(), d = document.querySelector("#dnotice").getBoundingClientRect(); return d.top - t.bottom; });
    ok(near >= 0 && near < 60, `${name}: notice placed right under the date/time fields (${Math.round(near)} px)`);
    ok(await page.getAttribute("#f-date", "min") === "2026-12-21", `${name}: outside Ramadan the calendar starts today (picking today shows the apology)`);
    ok((await page.locator('.fld[data-f="time"] label').innerText()).toLowerCase().includes("delivery time") && await page.getAttribute("#f-time", "required") !== null, `${name}: delivery time is required`);
    await fill(page, "2026-12-22", "15:00");
    ok(await page.locator('.fld[data-f="time"].bad').count() === 1, `${name}: too-soon time is flagged straight away`);
    const em = await page.locator('.fld[data-f="time"] .em').innerText();
    ok(em.includes("too soon") && em.includes("17:00") && (await page.locator("#dnotice").innerText()).includes("24 hours"), `${name}: explains why (24-hour rule shown below) and gives the earliest time: "${em}"`);
    await fill(page, "2026-12-22", "17:00");
    ok(await page.locator('.fld[data-f="time"].bad').count() === 0, `${name}: a valid time clears the message`);
    await ctx.close();
  }

  /* ---------- the same in Arabic ---------- */
  {
    const { ctx, page } = await checkout(PROFILES[0][1], "ar", "2026-12-21T17:00:00+03:00");
    ok(await page.locator("#dnotice").innerText() === "يرجى تقديم طلبك قبل 24 ساعة على الأقل من موعد التوصيل المطلوب. نوصّل طلباتكم يومياً من الساعة 12 ظهراً حتى منتصف الليل.", "Arabic: 24-hour notice with delivery hours");
    await fill(page, "2026-12-22", "15:00");
    const em = await page.locator('.fld[data-f="time"] .em').innerText();
    ok(em.includes("قريب جداً") && em.includes("17:00"), "Arabic: too-soon message with earliest time: " + em);
    await ctx.close();
  }

  /* ---------- during Ramadan: 3 h ---------- */
  for (const [name, prof] of PROFILES) {
    const { ctx, page } = await checkout(prof, "en", "2027-02-10T15:00:00+03:00");
    ok(await page.locator("#dnotice").innerText() === RAM, `${name}: Ramadan 3-hour notice with Ramadan delivery hours`);
    ok(await page.getAttribute("#f-date", "min") === "2027-02-10", `${name}: same-day delivery possible during Ramadan`);
    await fill(page, "2027-02-10", "17:30");
    ok((await page.locator('.fld[data-f="time"] .em').innerText()).includes("18:00"), `${name}: 2 h 30 min ahead refused, earliest 18:00`);
    await fill(page, "2027-02-10", "18:15");
    ok(await page.locator('.fld[data-f="time"].bad').count() === 0, `${name}: 3 h 15 min ahead accepted`);
    await ctx.close();
  }
  /* ---------- the rule follows the selected delivery date ---------- */
  for (const [name, prof] of PROFILES) {
    let { ctx, page } = await checkout(prof, "en", "2027-02-07T20:00:00+03:00");         // evening before Ramadan
    ok(await page.getAttribute("#f-date", "min") === "2027-02-07", `${name}: on 7 Feb 20:00 (outside Ramadan) the calendar starts today`);
    ok(await page.evaluate(() => Pricing.notice(AJ.cat().settings, "", "", AJ.nowAmman()).first) === "2027-02-08 12:00", `${name}: earliest available time is the first day of Ramadan at 12:00 noon`);
    ok(await page.locator("#dnotice").innerText() === RAM, `${name}: before a date is chosen, the rule of the earliest bookable date is shown`);
    await fill(page, "2027-02-08", "18:00");
    ok(await page.locator('.fld[data-f="time"].bad').count() === 0 && await page.locator("#dnotice").innerText() === RAM, `${name}: case 1 – first iftar (8 Feb 18:00) ordered 7 Feb 20:00 is accepted (3 h rule)`);
    await fill(page, "2027-02-12", "");
    ok(await page.locator("#dnotice").innerText() === RAM, `${name}: notice follows the chosen date even before a time is picked`);
    await ctx.close();
    ({ ctx, page } = await checkout(prof, "en", "2027-03-09T20:00:00+03:00"));            // last day of Ramadan
    ok(await page.getAttribute("#f-date", "min") === "2027-03-09", `${name}: on the last Ramadan day at 20:00 the same day is still bookable`);
    await fill(page, "2027-03-09", "22:00");
    ok(await page.locator("#dnotice").innerText() === RAM && (await page.locator('.fld[data-f="time"] .em').innerText()).includes("23:00"), `${name}: last day of Ramadan – 2 h ahead refused, earliest 23:00`);
    await fill(page, "2027-03-09", "23:00");
    ok(await page.locator('.fld[data-f="time"].bad').count() === 0, `${name}: last day of Ramadan – 3 h ahead accepted`);
    await fill(page, "2027-03-10", "13:00");
    ok(await page.locator("#dnotice").innerText() === NORM, `${name}: choosing a date after Ramadan switches the notice to 24 hours`);
    const em = await page.locator('.fld[data-f="time"] .em').innerText();
    ok(await page.locator('.fld[data-f="time"].bad').count() === 1 && em.includes("20:00") && em.includes("March 10"), `${name}: case 2 – 10 Mar 13:00 ordered 9 Mar 20:00 is refused, earliest 10 Mar 20:00: ${em}`);
    await fill(page, "2027-03-10", "20:00");
    ok(await page.locator('.fld[data-f="time"].bad').count() === 0, `${name}: case 2 – 24 h ahead accepted`);
    await ctx.close();
    ({ ctx, page } = await checkout(prof, "en", "2027-03-09T21:00:00+03:00"));
    ok(await page.getAttribute("#f-date", "min") === "2027-03-10" && await page.locator("#dnotice").innerText() === RAM, `${name}: after 21:00 on the last Ramadan day the calendar starts the next day (its first hours are still the Ramadan night)`);
    await fill(page, "2027-03-10", "00:00");
    ok(await page.locator(".fld.bad").count() === 0, `${name}: 00:00 after the last Ramadan day is accepted (3 h, within Ramadan night hours)`);
    await fill(page, "2027-03-10", "03:30");
    const eh = await page.locator('.fld[data-f="time"] .em').innerText();
    ok(eh.includes("outside our delivery hours") && eh.includes("March 10 at 21:00") && await page.locator("#dnotice").innerText() === NORM, `${name}: 03:30 is outside delivery hours, suggests 10 Mar 21:00 (24 h, inside hours): ${eh}`);
    await ctx.close();
  }
  serverAt("2027-03-09T20:00:00+03:00");
  {
    const { ctx, page } = await checkout(PROFILES[0][1], "en", "2027-03-09T17:00:00+03:00");   // phone clock 3 h behind
    await page.fill("#f-name", "Notice Test"); await page.fill("#f-phone", "0791234567"); await page.fill("#f-neighborhood", "Abdoun");
    await page.fill("#f-address", "Street 5, Building 7"); await fill(page, "2027-03-10", "18:00");
    const before = g.ctx.readTable_("Orders").length;
    await page.click("#send"); await page.waitForSelector(".ferr", { timeout: 15000 });
    const fe = await page.locator(".ferr").innerText();
    ok(fe.includes("24 hours") && fe.includes("20:00") && g.ctx.readTable_("Orders").length === before, "server applies the 24 h rule to a post-Ramadan delivery (Jordan clock), nothing saved: " + fe);
    ok(await page.getAttribute("#f-date", "min") === "2027-03-09", "calendar corrected from the server's answer");
    await ctx.close();
  }
  g.ctx.Date = RealDate;
  for (const l of ["ar", "tr", "es", "fr", "bg", "ru", "uk"]) {
    const { ctx, page } = await checkout(PROFILES[2][1], l, "2027-02-10T15:00:00+03:00");
    const t = await page.locator("#dnotice").innerText();
    ok((l === "ar" ? t.includes("ثلاث ساعات") : t.includes("3")) && !t.includes("{") && !/During Ramadan/.test(t), `${l}: Ramadan notice translated – ${t}`);
    if (l === "ar") ok(t === "خلال شهر رمضان، نستقبل طلبات التوصيل في نفس اليوم، بشرط تقديم الطلب قبل موعد التوصيل بثلاث ساعات على الأقل. خلال شهر رمضان نوصّل طلباتكم من الساعة 12 ظهراً حتى الساعة 3 فجراً.", "ar: Ramadan notice exactly as requested, with Ramadan delivery hours");
    ok(!t.includes("{") && t.length > 60, `${l}: Ramadan delivery hours shown – ${t}`);
    await ctx.close();
  }

  /* ---------- backend enforcement (frontend bypassed or customer's clock wrong) ---------- */
  serverAt("2027-02-10T15:00:00+03:00");
  {
    const { ctx, page } = await checkout(PROFILES[0][1], "en", "2027-02-10T12:00:00+03:00");   // phone clock 3 h behind
    await page.fill("#f-name", "Notice Test"); await page.fill("#f-phone", "0791234567"); await page.fill("#f-neighborhood", "Abdoun");
    await page.fill("#f-address", "Street 5, Building 7"); await fill(page, "2027-02-10", "16:30");
    ok(await page.locator('.fld[data-f="time"].bad').count() === 0, "phone with a wrong clock lets the time through in the browser");
    const before = g.ctx.readTable_("Orders").length;
    await page.click("#send"); await page.waitForSelector(".ferr", { timeout: 15000 });
    const fe = await page.locator(".ferr").innerText();
    ok(fe.includes("18:00") && g.ctx.readTable_("Orders").length === before, "server refuses it with the correct earliest time (Jordan clock) – nothing saved: " + fe);
    ok(await page.locator('.fld[data-f="time"].bad').count() === 1, "time field highlighted after the server refusal");
    await ctx.close();
  }
  const direct = await api({ action: "order", token: "direct-" + RealDate.now(), lang: "en", items: [{ id: "pickles--500-gr", qty: 1 }],
    customer: { name: "Direct", phone: "0791234567", area: "amman", neighborhood: "Abdoun", address: "Street 1", date: "2027-02-10", time: "16:00" } });
  ok(direct.error === "NOTICE" && direct.ramadan === true && direct.earliest === "2027-02-10 18:00", "direct API call without the website is refused too");
  ok(g.ctx.readTable_("Orders").length === orders0 && g.outbox.length === mails0, "no orders saved and no emails sent by these checks");
  g.ctx.Date = RealDate;
  await setOrdering({});

  /* ---------- same-day delivery outside Ramadan: apology with two options ---------- */
  const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
  await setOrdering({ ramadanStart: "2027-02-08", ramadanEnd: "2027-03-09", noticeHours: 24, ramadanNoticeHours: 3 });
  const ui = (await (await fetch(BASE + "/api?action=catalog")).json()).ui;
  for (const [name, prof] of PROFILES) {
    const { ctx, page } = await checkout(prof, "en", "2027-01-20T08:00:00+03:00");
    ok(await page.getAttribute("#f-date", "min") === "2027-01-20", `${name}: outside Ramadan today can be picked (so the apology can be shown)`);
    await fill(page, "2027-01-20", "21:00");
    const box = page.locator("#sameday .sday");
    ok(await box.count() === 1 && (await box.innerText()).includes(ui["sameday.msg"].en) && (await box.innerText()).includes(ui["sameday.thanks"].en), `${name}: same-day apology shown outside Ramadan`);
    ok(await page.getAttribute("#sdCall", "href") === "tel:+962797735820" && (await page.locator("#sdCall").innerText()).includes("+962 7 9773 5820"), `${name}: option 1 calls the configured business number`);
    ok((await page.locator("#sdMove").innerText()).includes("Thursday, January 21 at 12:00"), `${name}: option 2 offers the earliest available time inside delivery hours (21 Jan 12:00 noon)`);
    ok(await page.locator('.fld[data-f="date"].bad').count() === 1 && await page.locator('.fld[data-f="time"].bad').count() === 0, `${name}: date highlighted, no confusing time error`);
    await page.click("#sdMove"); await page.waitForTimeout(150);
    ok(await page.inputValue("#f-date") === "2027-01-21" && await page.inputValue("#f-time") === "12:00", `${name}: option 2 moves the delivery to 21 Jan 12:00 noon`);
    ok((await page.locator("#sameday .ok").innerText()).includes("Your delivery is now set for Thursday, January 21 at 12:00") && await page.locator(".fld.bad").count() === 0, `${name}: confirmation shown, no errors left`);
    ok(await page.locator("#dnotice").innerText() === NORM, `${name}: 24-hour notice for the new date`);
    await fill(page, "2027-01-20", "23:00");
    await page.fill("#f-name", "Same Day"); await page.fill("#f-phone", "0791234567"); await page.fill("#f-neighborhood", "Abdoun"); await page.fill("#f-address", "Street 5, Building 7");
    const before = g.ctx.readTable_("Orders").length;
    await page.click("#send"); await page.waitForTimeout(300);
    ok(g.ctx.readTable_("Orders").length === before && await page.locator("#sameday .sday").count() === 1, `${name}: submitting a same-day order is blocked in the browser`);
    await fill(page, "2027-01-21", "07:55");
    ok(await page.locator("#sameday .sday").count() === 0 && (await page.locator('.fld[data-f="time"] .em').innerText()).includes("outside our delivery hours") && (await page.locator('.fld[data-f="time"] .em').innerText()).includes("12:00"), `${name}: tomorrow 07:55 → outside delivery hours, earliest 12:00 noon`);
    await ctx.close();
  }
  for (const l of LANGS) {
    const { ctx, page } = await checkout(PROFILES[0][1], l, "2027-01-20T08:00:00+03:00");
    await fill(page, "2027-01-20", "21:00");
    const txt = await page.locator("#sameday").innerText(), dir = await page.evaluate(() => document.documentElement.dir);
    ok(["sameday.msg", "sameday.options", "sameday.call", "sameday.move", "sameday.thanks"].every(k => txt.includes(ui[k][l])) && !/\{|sameday\.|notice\./.test(txt) && dir === (l === "ar" ? "rtl" : "ltr"),
      `${l}: same-day apology and both options in ${l} (${dir})`);
    await page.click("#sdMove"); await page.waitForTimeout(100);
    const okTxt = await page.locator("#sameday").innerText();
    ok(okTxt.length > 20 && !/\{|notice\./.test(okTxt) && (l === "en" || !okTxt.includes("Your delivery")), `${l}: confirmation – ${okTxt}`);
    await fill(page, "2027-01-22", "10:00");
    const he = await page.locator('.fld[data-f="time"] .em').innerText(), dn = await page.locator("#dnotice").innerText();
    ok(he.startsWith(ui["err.hours"][l].split("{earliest}")[0]) && he.includes("12:00") && !he.includes("{") && dn.includes(ui["hours.normal"][l]), `${l}: outside-hours message and delivery hours – ${he}`);
    await ctx.close();
  }
  serverAt("2027-01-20T08:00:00+03:00");
  {
    const { ctx, page } = await checkout(PROFILES[0][1], "ar", "2027-01-19T08:00:00+03:00");   // phone clock a day behind
    await page.fill("#f-name", "Same Day"); await page.fill("#f-phone", "0791234567"); await page.fill("#f-neighborhood", "Abdoun"); await page.fill("#f-address", "Street 5, Building 7");
    await fill(page, "2027-01-20", "21:00");
    const before = g.ctx.readTable_("Orders").length;
    await page.click("#send"); await page.waitForSelector("#sameday .sday", { timeout: 15000 });
    ok(g.ctx.readTable_("Orders").length === before && (await page.locator(".ferr").innerText()) === ui["sameday.msg"].ar, "server refuses a same-day order outside Ramadan and the Arabic apology is shown");
    await ctx.close();
  }
  serverAt("2027-02-15T12:00:00+03:00");
  for (const [name, prof] of PROFILES) {
    const { ctx, page } = await checkout(prof, "en", "2027-02-15T12:00:00+03:00");
    ok(await page.getAttribute("#f-date", "min") === "2027-02-15", `${name}: during Ramadan today is bookable`);
    await fill(page, "2027-02-15", "15:00");
    ok(await page.locator("#sameday .sday").count() === 0 && await page.locator(".fld.bad").count() === 0 && await page.locator("#dnotice").innerText() === RAM, `${name}: same-day order in Ramadan with 3 h notice accepted, no apology`);
    await fill(page, "2027-02-15", "14:30");
    ok((await page.locator('.fld[data-f="time"] .em').innerText()).includes("15:00") && await page.locator("#sameday .sday").count() === 0, `${name}: same-day Ramadan order under 3 h → earliest 15:00`);
    if (name.startsWith("Android")) {
      await page.fill("#f-name", "Ramadan Same Day"); await page.fill("#f-phone", "0791234567"); await page.fill("#f-neighborhood", "Abdoun"); await page.fill("#f-address", "Street 5, Building 7");
      await fill(page, "2027-02-15", "15:30");
      const before = g.ctx.readTable_("Orders").length;
      await page.click("#send"); await page.waitForSelector(".done, #done, .ok-box, h2", { timeout: 15000 }); await page.waitForTimeout(500);
      ok(g.ctx.readTable_("Orders").length === before + 1, "same-day Ramadan order goes through end to end (test backend only)");
    }
    await ctx.close();
  }
  g.ctx.Date = RealDate;
  await setOrdering({});

  /* ---------- homepage: advance orders notice ---------- */
  for (const [name, prof] of PROFILES) {
    const ctx = await b.newContext(prof), page = await ctx.newPage();
    for (const l of LANGS) {
      await page.goto(BASE + "/index.html?lang=" + l, { waitUntil: "networkidle" }); await page.waitForTimeout(2300);
      const r = await page.evaluate(() => { const a = document.querySelector(".hero .adv"), k = document.querySelector(".hero .k"), cta = document.querySelector(".hero .cta");
        const ra = a.getBoundingClientRect(), rk = k.getBoundingClientRect(), rc = cta.getBoundingClientRect(), cs = getComputedStyle(a);
        return { text: a.textContent, below: ra.top >= rk.bottom - 1, clear: ra.bottom <= rc.top + 1, visible: ra.width > 0 && cs.opacity === "1" && cs.visibility === "visible", inView: ra.bottom <= innerHeight, dir: document.documentElement.dir }; });
      if (!(r.text === ui["home.advance"][l] && r.below && r.clear && r.visible && r.inView)) console.log(JSON.stringify(r), ui["home.advance"][l]);
      ok(r.text === ui["home.advance"][l] && r.below && r.clear && r.visible && r.inView && r.dir === (l === "ar" ? "rtl" : "ltr"), `${name} ${l}: advance-orders notice under the heading, above the buttons, on the first screen`);
    }
    await ctx.close();
  }
  for (const l of LANGS) for (const pg of ["index.html", "order.html"]) {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }), page = await ctx.newPage();
    await page.goto(BASE + "/" + pg + "?lang=" + l, { waitUntil: "networkidle" });
    const raw = await page.evaluate(() => (document.body.innerText.match(/\b(?:notice|sameday|home|err|f|order|checkout|brand|btn|nav|gift)\.[a-zA-Z]+\b/g) || []));
    ok(raw.length === 0, `${pg} ${l}: no raw text keys shown ${JSON.stringify(raw.slice(0, 3))}`);
    await ctx.close();
  }

  /* ---------- dashboard: Ramadan dates ---------- */
  {
    const ctx = await b.newContext({ viewport: { width: 1366, height: 900 } }), page = await ctx.newPage(); page.on("pageerror", e => errors.push(e.message));
    let dialog = ""; page.on("dialog", d => { dialog = d.message(); d.accept(); });
    await page.goto(BASE + "/admin.html#settings", { waitUntil: "networkidle" });
    await page.fill("#pw", "test-password-123"); await page.click("#lf button"); await page.waitForSelector("#rs");
    ok(await page.inputValue("#nh") === "24" && await page.inputValue("#rnh") === "3", "dashboard: notice hours shown (24 / 3)");
    await page.fill("#rs", "2027-03-09"); await page.fill("#re", "2027-02-08"); await page.click("#saveO"); await page.waitForTimeout(400);
    const txt = await page.locator("body").innerText();
    ok(/end date must be on or after/.test(txt + dialog), "dashboard: end date before start date is refused");
    await page.fill("#rs", "2027-02-08"); await page.fill("#re", "2027-03-09"); await page.click("#saveO"); await page.waitForTimeout(800);
    const o2 = (await (await fetch(BASE + "/api?action=catalog")).json()).settings.ordering;
    ok(o2.ramadanStart === "2027-02-08" && o2.ramadanEnd === "2027-03-09" && o2.noticeHours === 24 && o2.ramadanNoticeHours === 3 && o2.open === o0.open && o2.ownerLang === o0.ownerLang, "dashboard: Ramadan dates saved, other ordering settings unchanged");
    await ctx.close(); await setOrdering({});
  }

  /* ---------- Arabic text ---------- */
  for (const f of ["index.html", "order.html", "invoice.html", "print.html", "admin.html"]) {
    const html = await (await fetch(BASE + "/" + f)).text();
    ok(/<html lang="en" translate="no">/.test(html) && html.includes('<meta name="google" content="notranslate">'), f + ": automatic browser translation switched off");
  }
  const cat = await (await fetch(BASE + "/api?action=catalog")).json();
  const allAr = JSON.stringify(cat).match(/"ar":"[^"]*"/g).join("");
  const odd = [...allAr].filter(c => { const x = c.codePointAt(0); return (x >= 0xFB50 && x <= 0xFDFF) || (x >= 0xFE70 && x <= 0xFEFF) || (x >= 0x200B && x <= 0x200F) || (x >= 0x202A && x <= 0x202E) || (x >= 0x2066 && x <= 0x2069); });
  ok(odd.length === 0, "Arabic texts use standard Arabic letters only (no presentation forms, no hidden direction marks)");
  ok(allAr.includes("منسف") && !allAr.includes("منصف"), "catalog spells منسف correctly and never منصف");
  for (const [name, prof] of PROFILES) {
    const ctx = await b.newContext(prof); const page = await ctx.newPage(); page.on("pageerror", e => errors.push(e.message));
    for (const pg of ["index.html", "order.html"]) {
      await page.goto(BASE + "/" + pg + "?lang=ar", { waitUntil: "networkidle" }); await page.evaluate(() => document.fonts.ready);
      const r = await page.evaluate(words => {
        const txt = document.body.innerText, h = document.documentElement;
        const fontsOk = document.fonts.check('16px "Amiri"', "منسف") && document.fonts.check('16px "Plex Arabic"', "منسف");
        const loaded = [...document.fonts].filter(f => /Amiri|Plex Arabic/.test(f.family) && f.status === "loaded").length;
        /* joining: a joined word is narrower than its letters drawn one by one */
        const c = document.createElement("canvas").getContext("2d"), joined = {};
        for (const fam of ['"Amiri"', '"Plex Arabic"']) { c.font = "40px " + fam;
          joined[fam] = words.every(w => { const nb = w.replace(/ /g, ""); return c.measureText(nb).width < [...nb].reduce((s, ch) => s + c.measureText(ch).width, 0) - 4; }); }
        /* no letter-spacing on Arabic text (letter-spacing breaks Arabic joining in some browsers) */
        const spaced = [...document.querySelectorAll("body *")].filter(e => e.childNodes.length && [...e.childNodes].some(x => x.nodeType === 3 && /[\u0600-\u06FF]/.test(x.textContent)))
          .filter(e => { const ls = getComputedStyle(e).letterSpacing; return ls !== "normal" && parseFloat(ls) !== 0; }).map(e => e.className || e.tagName).slice(0, 5);
        return { lang: h.lang, dir: h.dir, translate: h.getAttribute("translate"), has: words.filter(w => txt.includes(w)), mansaf: txt.includes("منسف"), wrong: txt.includes("منصف"), fontsOk, loaded, joined, spaced };
      }, WORDS.concat(["منسف أردني بلحم بلدي", "زرب لحم مستورد", "ورق عنب محشي"]));
      ok(r.lang === "ar" && r.dir === "rtl" && r.translate === "no", `${name} ${pg}: Arabic page is lang=ar, right-to-left, not translatable`);
      ok(r.mansaf && !r.wrong, `${name} ${pg}: shows منسف exactly as stored (never منصف)`);
      ok(r.fontsOk && r.loaded >= 2, `${name} ${pg}: Arabic fonts loaded (${r.loaded} font files)`);
      ok(r.joined['"Amiri"'] && r.joined['"Plex Arabic"'], `${name} ${pg}: letters join correctly in both Arabic fonts`);
      ok(r.spaced.length === 0, `${name} ${pg}: no letter-spacing on Arabic text ${JSON.stringify(r.spaced)}`);
      if (pg === "order.html") ok(["منسف أردني بلحم بلدي", "زرب لحم مستورد", "ورق عنب محشي"].every(w => r.has.includes(w)), `${name}: product names (منسف أردني بلحم بلدي, زرب لحم مستورد, ورق عنب محشي) shown exactly`);
    }
    await page.goto(BASE + "/index.html?lang=ar", { waitUntil: "networkidle" });
    const test = await page.evaluate(words => { const d = document.createElement("div"); d.id = "artest"; d.dir = "rtl"; d.style.cssText = "font-family:Amiri;font-size:28px;padding:10px;background:#fff";
      d.innerHTML = words.map(w => `<div>${w}</div>`).join(""); document.body.prepend(d); return [...d.children].map(x => x.textContent); }, WORDS);
    ok(JSON.stringify(test) === JSON.stringify(WORDS), `${name}: test words rendered with characters unchanged and in order`);
    if (name.startsWith("Android")) await page.locator("#artest").screenshot({ path: process.env.SHOT_DIR ? process.env.SHOT_DIR + "/android-arabic.png" : "/dev/null" }).catch(() => { });
    await ctx.close();
  }
  ok(errors.length === 0, "no JavaScript errors " + JSON.stringify(errors.slice(0, 3)));
  await b.close();
  console.log("\nnotice e2e tests passed: " + n);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
