/* Advance-notice rule and delivery hours (24 h / 12:00–midnight outside Ramadan, 3 h / 12:00–03:00 in Ramadan, Jordan time):
   shared rule (assets/pricing.js) + enforcement in the real backend (Code.gs, Apps Script emulator).
   Runs only in memory: no real orders, no real emails.   node tests/notice.test.js */
const assert = require("assert"), path = require("path"), fs = require("fs");
const { createGAS } = require("./gas-emulator");
const P = require("../assets/pricing.js");
const ROOT = path.join(__dirname, "..");
let n = 0; const ok = (c, m) => { assert(c, m); n++; console.log("  ✓ " + m); };

/* ---------- shared rule ---------- */
/* delivery hours: outside Ramadan 12:00 → midnight; Ramadan service day 12:00 → 03:00 next calendar day */
const R = { ordering: { ramadanStart: "2027-02-08", ramadanEnd: "2027-03-09" } };
let r = P.notice(R, "2026-12-22", "20:00", "2026-12-21 20:00");
ok(r.ok && !r.ramadan && r.hours === 24, "before Ramadan: exactly 24 h ahead is accepted");
r = P.notice(R, "2026-12-22", "19:59", "2026-12-21 20:00");
ok(!r.ok && r.field === "notice" && r.earliest === "2026-12-22 20:00", "before Ramadan: 23 h 59 min ahead is refused, earliest 2026-12-22 20:00");
r = P.notice(R, "2026-12-21", "23:00", "2026-12-21 20:00");
ok(!r.ok && r.sameDay, "before Ramadan: same-day order is refused (same-day)");
ok(!P.notice(R, "2026-12-22", "19:55", "2026-12-21 20:00", 15).ok, "no grace: 5 minutes short of 24 h is refused even if a grace is passed");
r = P.notice(R, "2027-02-10", "18:00", "2027-02-10 15:00");
ok(r.ok && r.ramadan && r.hours === 3, "during Ramadan: exactly 3 h ahead is accepted");
ok(!P.notice(R, "2027-02-10", "17:59", "2027-02-10 15:00").ok, "during Ramadan: 2 h 59 min ahead is refused");

/* delivery hours */
ok(P.notice(R, "2026-12-23", "11:55", "2026-12-21 10:00").field === "hours" && P.notice(R, "2026-12-23", "12:00", "2026-12-21 10:00").ok, "outside Ramadan: opens at 12:00 noon");
ok(P.notice(R, "2026-12-23", "23:59", "2026-12-21 10:00").ok && P.notice(R, "2026-12-24", "00:00", "2026-12-21 10:00").ok && P.notice(R, "2026-12-24", "00:05", "2026-12-21 10:00").field === "hours", "outside Ramadan: last delivery at midnight, 00:05 refused");
ok(P.notice(R, "2027-02-15", "11:55", "2027-02-14 10:00").field === "hours" && P.notice(R, "2027-02-15", "12:00", "2027-02-14 10:00").ok, "Ramadan: opens at 12:00 noon");
r = P.notice(R, "2027-02-16", "02:00", "2027-02-15 10:00");
ok(r.ok && r.ramadan && r.hours === 3, "Ramadan night: 02:00 on the next calendar day belongs to the Ramadan service day (3 h rule)");
ok(P.notice(R, "2027-02-16", "03:00", "2027-02-15 10:00").ok && P.notice(R, "2027-02-16", "03:05", "2027-02-15 10:00").field === "hours", "Ramadan night: last delivery 03:00, 03:05 refused");
ok(P.notice(R, "2027-03-10", "02:00", "2027-03-09 20:00").ok && P.notice(R, "2027-03-10", "02:00", "2027-03-09 20:00").ramadan
  && P.notice(R, "2027-03-10", "03:00", "2027-03-09 20:00").ok && P.notice(R, "2027-03-10", "03:05", "2027-03-09 20:00").field === "hours", "last day of Ramadan: deliveries until 03:00 the next morning, with the 3 h rule");
ok(P.notice(R, "2027-02-08", "01:00", "2027-02-07 20:00").field === "hours", "first day of Ramadan: 01:00 is not a delivery time (the evening before is not Ramadan, it closes at midnight)");
r = P.notice(R, "2027-02-08", "00:00", "2027-02-07 20:00");
ok(!r.ok && !r.ramadan && r.hours === 24, "midnight before the first Ramadan day still belongs to the normal day (24 h rule)");

/* rule follows the REQUESTED DELIVERY (its service day), not the day the order is placed */
r = P.notice(R, "2027-02-08", "18:00", "2027-02-07 20:00");
ok(r.ok && r.ramadan && r.hours === 3, "case 1: ordered before Ramadan (7 Feb 20:00) for the first iftar (8 Feb 18:00) → 3 h rule, accepted");
r = P.notice(R, "2027-03-10", "13:00", "2027-03-09 20:00");
ok(!r.ok && !r.ramadan && r.hours === 24 && r.field === "notice" && r.earliest === "2027-03-10 20:00", "case 2: ordered during Ramadan (9 Mar 20:00) for after Ramadan (10 Mar 13:00) → 24 h rule, refused, earliest 10 Mar 20:00");
ok(P.notice(R, "2027-03-10", "20:00", "2027-03-09 20:00").ok && !P.notice(R, "2027-03-10", "19:55", "2027-03-09 20:00").ok, "case 2: daytime after Ramadan needs the full 24 h (20:00 accepted, 19:55 refused)");
r = P.notice(R, "2027-03-09", "22:00", "2027-03-09 20:00");
ok(!r.ok && r.ramadan && r.earliest === "2027-03-09 23:00", "last day of Ramadan: 2 h ahead refused, earliest 23:00 the same day");
r = P.notice(R, "2027-03-09", "23:30", "2027-03-09 21:00");
ok(!r.ok && r.earliest === "2027-03-10 00:00" && r.earliestDate === "2027-03-10", "last day of Ramadan at 21:00: earliest is 00:00 (still the Ramadan night)");
r = P.notice(R, "2027-02-16", "02:25", "2027-02-15 23:30");
ok(!r.ok && r.earliest === "2027-02-16 02:30" && P.notice(R, "2027-02-16", "02:30", "2027-02-15 23:30").ok, "Ramadan: 3 h boundary across midnight (02:25 refused, 02:30 accepted)");
ok(P.notice(R, "", "", "2027-02-16 01:00").first === "2027-02-16 12:00", "Ramadan 01:00: tonight is no longer possible (03:00 closing), earliest is 12:00 noon");
ok(P.notice(R, "2027-02-15", "12:00", "2027-02-15 10:00").earliest === "2027-02-15 13:00", "Ramadan 10:00: same-day earliest is 13:00");

/* earliest available time and calendar */
ok(P.notice(R, "", "", "2026-12-21 10:00").first === "2026-12-22 12:00", "21 Dec 10:00 → earliest 22 Dec 12:00 noon (24 h would be 10:00, before opening)");
ok(P.notice(R, "", "", "2026-12-21 17:00").first === "2026-12-22 17:00", "21 Dec 17:00 → earliest 22 Dec 17:00");
ok(P.notice(R, "", "", "2026-12-21 23:59").first === "2026-12-23 00:00", "21 Dec 23:59 → earliest midnight (rounded to 5 minutes, still within hours)");
ok(P.notice(R, "", "", "2027-02-07 20:00").first === "2027-02-08 12:00", "7 Feb 20:00 → earliest is the first Ramadan day at 12:00 noon");
ok(P.notice(R, "", "", "2027-02-20 22:30").first === "2027-02-21 01:30", "Ramadan 22:30 → earliest 01:30 the same night");
ok(P.notice(R, "", "", "2027-02-07 20:00").ramadan && !P.notice(R, "", "", "2027-03-10 01:00").ramadan, "before a date is chosen the rule of the earliest bookable time is shown");
ok(!P.notice(R, "2027-03-10", "", "2027-03-10 00:00").sameDay && P.notice(R, "2027-03-10", "03:00", "2027-03-10 00:00").ok, "10 Mar 00:00: the 03:00 slot of the last Ramadan night is still possible (not same-day refused)");
r = P.notice(R, "2027-03-10", "", "2027-03-10 00:30");
ok(r.sameDay && r.earliest === "2027-03-11 12:00", "10 Mar 00:30: nothing left today outside Ramadan → same-day apology, earliest 11 Mar 12:00");
const toMin = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +s.slice(14, 16)) / 60000;
const fmt = m => new Date(m * 60000).toISOString().slice(0, 16).replace("T", " ");
let checked = 0, bad = [];
for (let m = toMin("2027-01-25 00:00"); m < toMin("2027-03-15 00:00"); m += 37) {
  const now = fmt(m), f = P.notice(R, "", "", now).first, prev = fmt(toMin(f) - 5);
  const fOk = P.notice(R, f.slice(0, 10), f.slice(11), now).ok, pOk = P.notice(R, prev.slice(0, 10), prev.slice(11), now).ok;
  if (!fOk || pOk) bad.push(now + " → " + f); checked++;
}
ok(bad.length === 0, `earliest suggestion is always a valid time inside delivery hours, and nothing earlier is valid (${checked} moments checked) ${bad.slice(0, 3)}`);

ok(!P.notice({ ordering: {} }, "2027-02-10", "18:00", "2027-02-10 15:00").ok && P.notice({}, "x", "y", "2027-02-10 15:00").hours === 24, "no Ramadan dates configured → 24 h rule");
ok(P.notice({ ordering: { ramadanStart: "2027-02-08" } }, "2027-02-10", "18:00", "2027-02-10 15:00").hours === 24, "only one Ramadan date → 24 h rule");
ok(P.notice({ ordering: { noticeHours: 48, ramadanNoticeHours: 5, ramadanStart: "2027-02-08", ramadanEnd: "2027-03-09" } }, "2027-02-10", "20:00", "2027-02-10 15:00").hours === 5
  && P.notice({ ordering: { noticeHours: 48 } }, "2026-12-23", "20:00", "2026-12-21 20:00").ok
  && !P.notice({ ordering: { noticeHours: 48 } }, "2026-12-23", "19:00", "2026-12-21 20:00").ok, "notice hours are configurable");
ok(P.notice(R, "2027-01-01", "12:00", "2026-12-31 10:00").ok && P.notice(R, "2027-03-01", "01:00", "2027-02-28 22:00").ok, "crosses midnight, month and year ends correctly");
ok(P.notice(R, "2026-12-22", "", "2026-12-21 10:00").field === "time" && P.notice(R, "2026-12-22", "25:00", "2026-12-21 10:00").field === "time", "missing or invalid time is reported as a time error");
ok(P.notice(R, "2027-02-30", "12:00", "2027-02-01 10:00").field === "date" && P.notice(R, "", "12:00", "2027-02-01 10:00").field === "date", "invalid date is reported as a date error");
ok(P.notice(R, "2026-12-22", "20:01", "2026-12-21 20:03").earliest === "2026-12-22 20:05", "earliest time is rounded up to the next 5 minutes");
ok(P.notice(R, "2027-02-16", "03:30", "2027-02-15 10:00").earliest === "2027-02-16 12:00" && P.notice(R, "2026-12-24", "01:00", "2026-12-21 10:00").earliest === "2026-12-24 12:00", "a time outside hours suggests the next opening at 12:00 noon");
ok(P.notice(R, "2026-12-22", "20:00:00", "2026-12-21 20:00").ok, "time with seconds (some phones) accepted");

/* ---------- copies stay in sync ---------- */
const gs = fs.readFileSync(path.join(ROOT, "backend", "Pricing.gs"), "utf8"), js = fs.readFileSync(path.join(ROOT, "assets", "pricing.js"), "utf8");
ok(gs.includes(js.replace(/\nif \(typeof module[^\n]*\n?$/, "\n")), "backend/Pricing.gs is an exact copy of assets/pricing.js");

/* ---------- backend enforcement (emulator, fixed clock) ---------- */
const g = createGAS({ root: ROOT, site: "http://site.test", props: { SITE_URL: "http://site.test", OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "correct-horse-battery" } });
ok(/Setup complete/.test(g.ctx.setup()), "setup");
const RealDate = Date;
function at(iso) { const t0 = new RealDate(iso).getTime(); class Fixed extends RealDate { constructor(...a) { if (a.length) super(...a); else super(t0); } static now() { return t0; } } g.ctx.Date = Fixed; }
const tok = () => "tok-" + Math.random().toString(36).slice(2) + RealDate.now();
const cust = (date, time) => ({ name: "Notice Test", phone: "0791234567", area: "amman", neighborhood: "Abdoun", address: "Street 1, Building 2", date, time });
const order = (date, time) => g.post({ action: "order", token: tok(), lang: "en", items: [{ id: "pickles--500-gr", qty: 1 }], customer: cust(date, time) });
const count = () => g.ctx.readTable_("Orders").length;

at("2026-12-21T17:00:00+03:00");                                                    // Monday 21 Dec 2026, 17:00 in Amman
const before = count(), mails0 = g.outbox.length;
r = order("2026-12-22", "16:40");
ok(r.ok === false && r.error === "NOTICE" && r.reason === "notice" && r.hours === 24 && r.ramadan === false && r.earliest === "2026-12-22 17:00", "backend refuses an order 23 h 40 min ahead (before Ramadan): " + JSON.stringify(r));
ok(order("2026-12-22", "16:55").error === "NOTICE", "backend: no grace – 5 minutes short of 24 h is refused");
ok(count() === before && g.outbox.length === mails0, "refused orders: nothing saved, no email sent");
r = order("2026-12-21", "21:00");
ok(r.error === "NOTICE" && r.sameDay === true, "backend refuses a same-day order before Ramadan");
r = order("2026-12-23", "11:00");
ok(r.error === "NOTICE" && r.reason === "hours" && r.earliest === "2026-12-23 12:00", "backend refuses a time outside delivery hours (11:00), suggests 12:00 noon");
ok(order("2026-12-24", "01:00").reason === "hours", "backend refuses 01:00 outside Ramadan (closes at midnight)");
r = order("2026-12-22", "");
ok(r.error === "FIELDS" && r.fields.includes("time"), "backend requires a delivery time");
r = order("2026-12-22", "17:00");
ok(r.ok && count() === before + 1, "backend accepts an order exactly 24 h ahead");
const saved = g.ctx.readTable_("Orders").find(o => o.ref === r.ref);
ok(saved && JSON.stringify(saved).includes("2026-12-22") && JSON.stringify(saved).includes("17:00"), "delivery date and time stored as chosen");

/* timezone: 09:30 UTC is 12:30 in Amman */
at("2026-12-21T09:30:00Z");
r = order("2026-12-22", "12:25");
ok(r.error === "NOTICE" && r.earliest === "2026-12-22 12:30", "Jordan time is used, not UTC (earliest " + r.earliest + ")");

/* Ramadan dates set in the dashboard */
at("2027-02-10T15:00:00+03:00");
const T = g.post({ action: "admin", op: "login", password: "correct-horse-battery" }).token;
const o0 = g.get({ action: "catalog" }).settings.ordering;
ok(g.post({ action: "admin", op: "saveSetting", token: T, key: "ordering", value: Object.assign({}, o0, { ramadanStart: "2027-02-08", ramadanEnd: "2027-03-09", noticeHours: 24, ramadanNoticeHours: 3 }) }).ok, "Ramadan dates saved from the dashboard");
const o1 = g.get({ action: "catalog" }).settings.ordering;
ok(o1.ramadanStart === "2027-02-08" && o1.open === o0.open && o1.ownerLang === o0.ownerLang, "other ordering settings kept");
r = order("2027-02-10", "17:30");
ok(r.error === "NOTICE" && r.ramadan === true && r.hours === 3 && r.earliest === "2027-02-10 18:00", "during Ramadan: 2 h 30 min ahead refused, earliest 18:00");
ok(order("2027-02-10", "18:00").ok, "during Ramadan: same-day order 3 h ahead accepted");
ok(order("2027-02-11", "02:30").ok && order("2027-02-11", "03:30").reason === "hours", "Ramadan night: 02:30 accepted, 03:30 outside hours");
at("2027-03-10T10:00:00+03:00");
ok(order("2027-03-10", "18:00").sameDay === true, "after Ramadan ends same-day delivery is refused again");

/* the backend follows the requested delivery */
at("2027-02-07T20:00:00+03:00");
ok(order("2027-02-08", "18:00").ok, "backend case 1: ordered 7 Feb 20:00 for the first iftar 8 Feb 18:00 → accepted (3 h rule)");
ok(order("2027-02-08", "01:00").reason === "hours", "backend: 01:00 on the first Ramadan day is outside hours (the night before is not Ramadan)");
at("2027-03-09T20:00:00+03:00");
r = order("2027-03-10", "13:00");
ok(r.error === "NOTICE" && r.reason === "notice" && r.ramadan === false && r.hours === 24 && r.earliest === "2027-03-10 20:00" && r.first === "2027-03-09 23:00", "backend case 2: ordered 9 Mar 20:00 for 10 Mar 13:00 → refused (24 h rule)");
ok(order("2027-03-09", "23:00").ok, "backend: last day of Ramadan, 3 h ahead accepted");
ok(order("2027-03-10", "02:00").ok, "backend: last Ramadan night, 02:00 the next morning accepted (3 h rule)");
ok(order("2027-03-10", "03:30").reason === "hours", "backend: 03:30 after the last Ramadan night is outside hours");
ok(order("2027-03-10", "20:00").ok, "backend: day after Ramadan, 24 h ahead accepted");
at("2027-02-15T23:30:00+03:00");
ok(order("2027-02-16", "02:25").error === "NOTICE" && order("2027-02-16", "02:30").ok, "backend: Ramadan 3 h boundary across midnight (Jordan time, no grace)");
at("2027-02-15T20:30:00Z");                                                      // = 15 Feb 23:30 in Amman
ok(order("2027-02-16", "02:25").error === "NOTICE", "backend uses Jordan time across midnight (UTC still 15 Feb 20:30)");

/* same-day delivery: refused outside Ramadan (flagged so the website can apologise), accepted in Ramadan with 3 h */
at("2027-01-20T08:00:00+03:00");
r = order("2027-01-20", "21:00");
ok(r.error === "NOTICE" && r.sameDay === true && r.hours === 24 && r.earliest === "2027-01-21 12:00", "backend: same-day order outside Ramadan refused with sameDay flag, earliest tomorrow 12:00 noon");
at("2027-01-20T14:00:00+03:00");
r = order("2027-01-21", "13:00");
ok(r.error === "NOTICE" && r.sameDay === false && r.earliest === "2027-01-21 14:00", "backend: tomorrow but under 24 h refused (not same-day), earliest 14:00");
at("2027-02-15T12:00:00+03:00");
ok(order("2027-02-15", "15:00").ok, "backend: same-day order during Ramadan accepted with 3 h notice");
r = order("2027-02-15", "14:00");
ok(r.error === "NOTICE" && r.sameDay === false && r.ramadan && r.earliest === "2027-02-15 15:00", "backend: same-day Ramadan order under 3 h refused, earliest 15:00");
at("2027-02-08T09:00:00+03:00");
ok(order("2027-02-08", "12:00").ok, "backend: first day of Ramadan, same-day 3 h accepted");
at("2027-03-09T09:00:00+03:00");
ok(order("2027-03-09", "12:00").ok, "backend: last day of Ramadan, same-day 3 h accepted");
at("2027-03-10T09:00:00+03:00");
r = order("2027-03-10", "21:00");
ok(r.error === "NOTICE" && r.sameDay === true, "backend: day after Ramadan, same-day refused (sameDay)");

/* duplicate submission of an accepted order is not re-checked */
at("2026-12-21T17:00:00+03:00");
const dupTok = tok(), body = { action: "order", token: dupTok, lang: "en", items: [{ id: "pickles--500-gr", qty: 1 }], customer: cust("2026-12-22", "17:05") };
const a1 = g.post(body); at("2026-12-21T17:30:00+03:00"); const a2 = g.post(body);
ok(a1.ok && a2.ok && a1.ref === a2.ref, "a retried submission of an already accepted order returns the same order");

/* texts */
const ui = g.get({ action: "catalog" }).ui;
const langs = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
const NEWKEYS = ["notice.normal", "notice.ramadan", "err.notice", "err.time", "f.timeReq", "home.advance", "sameday.msg", "sameday.options", "sameday.call", "sameday.move", "sameday.when", "sameday.thanks", "notice.moved", "hours.normal", "hours.ramadan", "err.hours"];
NEWKEYS.forEach(k => ok(langs.every(l => ui[k] && ui[k][l]), `text "${k}" available in all 8 languages`));
ok(ui["notice.normal"].en === "Please place your order at least {hours} hours before your requested delivery time." &&
   ui["notice.ramadan"].en === "During Ramadan, we accept same-day delivery orders, provided the order is placed at least {hours} hours before the delivery time." &&
   ui["notice.ramadan"].ar === "خلال شهر رمضان، نستقبل طلبات التوصيل في نفس اليوم، بشرط تقديم الطلب قبل موعد التوصيل ب{hoursAr} على الأقل." &&
   ui["home.advance"].ar === "نستقبل طلباتكم مسبقاً لنمنح كل طبق الوقت والعناية التي يستحقها." &&
   ui["home.advance"].en === "Advance orders only — allowing us the time to prepare every dish with the care it deserves." &&
   ui["sameday.msg"].ar === "نعتذر منك، لا يمكننا تلبية الطلب في نفس اليوم خارج شهر رمضان، لأننا نحتاج إلى وقت كافٍ لتحضير طلبك وتقديمه بأفضل جودة." &&
   ui["sameday.options"].ar === "يسعدنا خدمتك بأحد الخيارين:" && ui["sameday.thanks"].ar === "شكراً لاختيارك الجليلة للضيافة العربية.", "customer wording as requested (English and Arabic)");
ok(NEWKEYS.every(k => langs.every(l => !/\{(?!hours\}|hoursAr\}|earliest\}|when\})/.test(ui[k][l]))), "only known placeholders in the new texts");
ok(NEWKEYS.every(k => ["tr", "es", "fr", "bg", "ru", "uk"].every(l => ui[k][l] !== ui[k].en)), "every new text is really translated (not English copied)");
/* the live UI sheet was created before these texts existed: remove them and check the built-in texts are used */
const uiSheet = g.ctx.sheet_("UI");
for (let i = uiSheet.data.length; i >= 1; i--) if (NEWKEYS.includes(String(uiSheet.data[i - 1][0]))) uiSheet.deleteRow(i);
g.ctx.CacheService.getScriptCache().remove && g.ctx.CacheService.getScriptCache().remove("catalog"); g.ctx.bump_();
const ui2 = g.get({ action: "catalog" }).ui;
ok(!uiSheet.data.some(r => String(r[0]) === "notice.ramadan") && ui2["notice.ramadan"].ar === ui["notice.ramadan"].ar && ui2["err.notice"].uk === ui["err.notice"].uk, "texts work even when the UI sheet does not have them yet (no Sheet change needed)");
const { ui: seedUI } = require("../tools/seed/ui-source");
ok(NEWKEYS.every(k => JSON.stringify(seedUI[k]) === JSON.stringify(ui[k])), "built-in backend texts match the seed texts");
g.post({ action: "admin", op: "saveUI", token: T, key: "notice.normal", values: { en: "Owner edited text {hours}" } });
ok(g.get({ action: "catalog" }).ui["notice.normal"].en === "Owner edited text {hours}", "texts edited in the dashboard override the built-in ones");
ok(g.get({ action: "catalog" }).ui["f.time"].en === "Preferred delivery time (optional)", "existing texts untouched");
g.ctx.Date = RealDate;
console.log("\nnotice tests passed: " + n);
