/* AUTO-COPIED from assets/pricing.js by tools/build-backend.js – edit the original. */
/* =====================================================================
   AL JALILAH – PRICING ENGINE (shared)
   The SAME file runs in the browser (instant cart totals) and inside the
   Google Apps Script backend (backend/Code.gs embeds a copy).  Only the
   server's result is trusted for orders and promo codes: the browser
   never sends prices, only item IDs and quantities.
   All money is calculated in fils (1 JOD = 1000 fils) to avoid rounding
   errors, then returned in JOD.
   ===================================================================== */
var Pricing = (function () {
  function fils(x) { return Math.round(Number(x) * 1000); }
  function jod(f) { return Math.round(f) / 1000; }
  function index(cat) {
    var c = {}, d = {}, it = {};
    (cat.categories || []).forEach(function (x) { c[x.id] = x; });
    (cat.dishes || []).forEach(function (x) { d[x.id] = x; });
    (cat.items || []).forEach(function (x) { it[x.id] = x; });
    return { cat: c, dish: d, item: it };
  }
  function bool(v) { return v === true || v === "TRUE" || v === "true" || v === 1 || v === "1"; }
  function normPhone(p) {
    var s = String(p || "").replace(/[^\d+]/g, "");
    if (s.indexOf("+") === 0) s = s.slice(1);
    if (s.indexOf("00") === 0) s = s.slice(2);
    if (s.indexOf("962") === 0) s = s.slice(3);
    if (s.indexOf("0") === 0) s = s.slice(1);
    return s;                                   // e.g. 797735820
  }
  function list(v) {
    if (Array.isArray(v)) return v.map(String).map(function (s) { return s.trim(); }).filter(Boolean);
    return String(v || "").split(/[,;\n]/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function dateStr(v) {
    if (!v) return "";
    if (v instanceof Date) return v.getFullYear() + "-" + ("0" + (v.getMonth() + 1)).slice(-2) + "-" + ("0" + v.getDate()).slice(-2);
    return String(v).slice(0, 10);
  }
  function orderable(ix, item) {
    if (!item) return "ITEM_UNKNOWN";
    var dish = ix.dish[item.dish], cat = dish && ix.cat[dish.category];
    if (!dish || !cat) return "ITEM_UNKNOWN";
    if (!bool(item.active) || !bool(dish.active) || !bool(cat.active)) return "ITEM_UNAVAILABLE";
    if (!bool(item.available)) return "ITEM_UNAVAILABLE";
    if (item.orderable === false || item.orderable === "FALSE" || item.unit === "tbc") return "ITEM_NOT_ORDERABLE";
    return null;
  }
  function qtyError(item, q) {
    q = Number(q);
    var min = Number(item.minQty) || 1, max = Number(item.maxQty) || 999, step = Number(item.step) || 1;
    if (!isFinite(q) || q <= 0) return "BAD_QTY";
    if (q < min - 1e-9 || q > max + 1e-9) return "BAD_QTY";
    var k = Math.round(q * 1000), s = Math.round(step * 1000);
    if (k % s !== 0) return "BAD_QTY";
    return null;
  }

  /* Validate a discount record. ctx: {today:"YYYY-MM-DD", subtotal (fils), phone, strictPhone} */
  function discountError(d, ctx) {
    if (!d || !bool(d.active)) return "INVALID";
    var start = dateStr(d.start), end = dateStr(d.end);
    if (start && ctx.today < start) return "NOT_STARTED";
    if (end && ctx.today > end) return "EXPIRED";
    var max = Number(d.maxUses) || 0;
    if (max > 0 && (Number(d.used) || 0) >= max) return "USED_UP";
    if (fils(d.minOrder || 0) > 0 && ctx.subtotal < fils(d.minOrder)) return "MIN_ORDER";
    var phones = list(d.phones).map(normPhone);
    if (phones.length) {
      var p = normPhone(ctx.phone);
      if (!p) return ctx.strictPhone ? "RESTRICTED" : "NEED_PHONE";
      if (phones.indexOf(p) < 0) return "RESTRICTED";
    }
    return null;
  }

  /* cat: catalog; req: {items:[{id,qty}], area, gift};
     opt: {discount: record|null, code, today, phone, strictPhone} */
  function quote(cat, req, opt) {
    opt = opt || {};
    var ix = index(cat), s = cat.settings || {}, errors = [], lines = [], sub = 0;
    var seen = {};
    (req.items || []).forEach(function (r) {
      if (!r || !r.id) return;
      var item = ix.item[r.id];
      if (seen[r.id]) return; seen[r.id] = 1;
      var e = orderable(ix, item);
      if (e) { errors.push({ code: e, id: r.id }); return; }
      var qe = qtyError(item, r.qty);
      if (qe) { errors.push({ code: qe, id: r.id, min: Number(item.minQty) || 1, step: Number(item.step) || 1, max: Number(item.maxQty) || 999 }); return; }
      var dish = ix.dish[item.dish], q = Number(r.qty), pf = fils(item.price), tf = Math.round(pf * q);
      sub += tf;
      lines.push({ id: item.id, dish: dish.id, category: dish.category, name: dish.name, size: item.size, unit: item.unit,
        qty: q, price: jod(pf), total: jod(tf), weightRange: bool(item.weightRange) });
    });
    if (!lines.length && !errors.length) errors.push({ code: "EMPTY" });

    /* category minimums (e.g. charity meals ≥ 40) */
    (cat.categories || []).forEach(function (c) {
      var min = Number(c.minQty) || 0; if (!min) return;
      var have = 0, any = false;
      lines.forEach(function (l) { if (l.category === c.id) { have += l.qty; any = true; } });
      if (any && have < min) errors.push({ code: "MIN_QTY", category: c.id, min: min, have: have });
    });

    /* promo code – evaluated only on the server (opt.discount is the stored record) */
    var disc = null, discErr = null, dFils = 0, freeByCode = false;
    if (opt.code) {
      var d = opt.discount;
      discErr = discountError(d, { today: opt.today || "", subtotal: sub, phone: opt.phone, strictPhone: opt.strictPhone });
      if (!discErr && d) {
        var scope = list(d.scope), elig = 0;
        lines.forEach(function (l) {
          if (!scope.length || scope.indexOf(l.category) >= 0 || scope.indexOf(l.dish) >= 0 || scope.indexOf(l.id) >= 0) elig += fils(l.total);
        });
        var type = String(d.type || "").toLowerCase();
        if (type === "free_delivery") { freeByCode = true; }
        else if (elig <= 0) discErr = "NOT_ELIGIBLE";
        else if (type === "percent" || type === "offer") dFils = Math.round(elig * Number(d.value || 0) / 100);
        else if (type === "fixed") dFils = Math.min(fils(d.value || 0), elig);
        else discErr = "INVALID";
        if (!discErr && fils(d.maxDiscount || 0) > 0) dFils = Math.min(dFils, fils(d.maxDiscount));
        if (!discErr) disc = { code: String(d.code).toUpperCase(), type: type, value: Number(d.value) || 0,
          amount: jod(dFils), freeDelivery: freeByCode, scope: scope, label: d.label || null };
        else dFils = 0;
      }
    }
    var after = Math.max(0, sub - dFils);

    /* delivery */
    var areas = ((s.delivery || {}).areas || []);
    var area = null;
    for (var i = 0; i < areas.length; i++) if (areas[i].id === req.area && bool(areas[i].active === undefined ? true : areas[i].active)) area = areas[i];
    if (!area && !req.area) area = areas[0] || null;
    var del = { area: area ? area.id : null, fee: 0, tbc: false, free: false, reason: null, freeOver: null, left: null, regular: null };
    if (area) {
      var known = area.fee !== null && area.fee !== "" && area.fee !== undefined;
      del.freeOver = (area.freeOver === null || area.freeOver === "" || area.freeOver === undefined) ? null : Number(area.freeOver);
      /* opening promotion: free delivery in an area with a saved fee; the fee itself stays saved
         (shown crossed out) and applies again as soon as the promotion is switched off */
      if (known && bool(area.promoFree)) { del.free = true; del.reason = "promo"; del.regular = Number(area.fee); }
      else if (freeByCode) { del.free = true; del.reason = "code"; }
      else if (del.freeOver !== null && after > fils(del.freeOver)) { del.free = true; del.reason = "threshold"; }
      else if (!known) { del.tbc = true; }
      else del.fee = Number(area.fee);
      if (del.freeOver !== null && !del.free) del.left = jod(Math.max(0, fils(del.freeOver) - after)); // the order must EXCEED the threshold
    } else if (req.area) errors.push({ code: "BAD_AREA" });
    var delF = del.free || del.tbc ? 0 : fils(del.fee);

    /* Ramadan gift – ONE option, orders strictly above the threshold (after discount) */
    var g = s.gift || {}, gift = { eligible: false, threshold: Number(g.threshold) || 0, choice: null, left: null };
    if (bool(g.enabled === undefined ? true : g.enabled) && gift.threshold > 0) {
      gift.eligible = after > fils(gift.threshold);
      if (!gift.eligible) gift.left = jod(Math.max(0, fils(gift.threshold) - after));
      var opts = (g.options || []).map(function (o) { return o.id; });
      if (gift.eligible && req.gift && opts.indexOf(req.gift) >= 0) gift.choice = req.gift;
    }

    return {
      ok: errors.length === 0, errors: errors, lines: lines,
      subtotal: jod(sub), discount: disc, discountError: discErr, afterDiscount: jod(after),
      delivery: del, total: jod(after + delF), gift: gift, currency: s.currency || "JOD",
      deposit: deposit(s, after + delF)
    };
  }

  /* Advance payment: when the FINAL payable total (after discounts, with the delivery charge)
     is strictly above settings.payment.depositOver (JOD 50), pct % of that total (50 %) is paid
     in advance; the rest is the remaining balance. Exactly JOD 50 or less: no advance payment.
     A delivery fee still to be confirmed by phone is not part of the total, so not of the deposit.
     Fils only (1 JOD = 1000 fils): an odd number of fils rounds the advance half up by 1 fil. */
  function deposit(s, totalFils) {
    var p = (s && s.payment) || {};
    var on = p.enabled === undefined || p.enabled === "" ? true : bool(p.enabled);
    var over = p.depositOver === undefined || p.depositOver === null || p.depositOver === "" ? 50 : Number(p.depositOver);
    var pct = p.depositPct === undefined || p.depositPct === null || p.depositPct === "" ? 50 : Number(p.depositPct);
    if (!(over >= 0)) over = 50;
    if (!(pct > 0 && pct <= 100)) pct = 50;
    var req = on && totalFils > fils(over);
    var amt = req ? Math.round(totalFils * pct / 100) : 0;
    return { required: req, over: over, pct: pct, total: jod(totalFils), amount: jod(amt), balance: jod(totalFils - amt), method: req ? "cliq" : null };
  }

  /* Payment ledger. The company records each amount it has actually received (kind "payment");
     a wrong entry is never deleted – it is cancelled by a "reversal" entry that points to it.
     Total received = payments − reversals; remaining = order total − received (never below 0);
     anything above the order total is an excess (credit / refund due), never extra revenue.
     Status follows the figures only: awaiting (nothing received), partial, paid (exactly the total), overpaid.
     The suggested advance (deposit) plays no part here: a customer may pay less, the same or more. */
  var PAY_METHODS = ["cliq", "cash", "bank", "card", "other"];
  function ledger(total, entries) {
    var tF = fils(total || 0), rec = 0, rows = [], reversedBy = {};
    (entries || []).forEach(function (e) { if (e && e.kind === "reversal" && e.reverses) reversedBy[e.reverses] = e.id; });
    (entries || []).forEach(function (e) {
      if (!e) return;
      var a = fils(e.amount || 0);
      if (e.kind === "reversal") rec -= a; else rec += a;
      var r = {}; Object.keys(e).forEach(function (k) { r[k] = e[k]; });
      r.kind = e.kind === "reversal" ? "reversal" : "payment";
      if (r.kind === "payment" && reversedBy[e.id]) { r.reversed = true; r.reversedBy = reversedBy[e.id]; }
      rows.push(r);
    });
    var status = rec > tF ? "overpaid" : (rec === tF && tF > 0) ? "paid" : rec <= 0 ? "awaiting" : "partial";
    return { total: jod(tF), received: jod(rec), remaining: jod(Math.max(0, tF - rec)), excess: jod(Math.max(0, rec - tF)), status: status, rows: rows };
  }

  /* Advance notice and delivery hours. All times are Jordan wall-clock times ("YYYY-MM-DD" +
     "HH:mm", Asia/Amman). Each delivery belongs to a SERVICE DAY:
       outside Ramadan  12:00 → 24:00 (midnight)                 notice: noticeHours (default 24)
       Ramadan day      12:00 → 03:00 the following calendar day  notice: ramadanNoticeHours (default 3)
     A service day is a Ramadan day when its date is from settings.ordering.ramadanStart to
     ramadanEnd (both included). The rule follows the requested delivery (its service day), not
     the day the order is placed. Same-day delivery is never possible outside Ramadan.
     nowAmman: current Jordan time "YYYY-MM-DD HH:mm". No grace: the notice is never shortened. */
  var DAY = 1440, OPEN = 12 * 60, CLOSE = 24 * 60, CLOSE_RAMADAN = 27 * 60;
  function wall(d, t) {
    var dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || "")), tm = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(String(t || ""));
    if (!dm || !tm || +tm[1] > 23 || +tm[2] > 59) return null;
    var ms = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]), x = new Date(ms);
    if (x.getUTCDate() !== +dm[3] || x.getUTCMonth() !== +dm[2] - 1) return null;   // e.g. 2027-02-30
    return ms / 60000;
  }
  function wallStr(min) {
    var x = new Date(min * 60000), p = function (n) { return ("0" + n).slice(-2); };
    return x.getUTCFullYear() + "-" + p(x.getUTCMonth() + 1) + "-" + p(x.getUTCDate()) + " " + p(x.getUTCHours()) + ":" + p(x.getUTCMinutes());
  }
  function hoursOr(v, d) { var n = Number(v); return v !== "" && v !== null && v !== undefined && isFinite(n) && n >= 0 && n <= 720 ? n : d; }
  /* rule for one service day (date) */
  function noticeRule(settings, date) {
    var o = (settings && settings.ordering) || {}, ymd = /^\d{4}-\d{2}-\d{2}$/, d = String(date || "").slice(0, 10);
    var ramadan = ymd.test(d) && ymd.test(o.ramadanStart || "") && ymd.test(o.ramadanEnd || "") && d >= o.ramadanStart && d <= o.ramadanEnd;
    return { ramadan: ramadan, hours: ramadan ? hoursOr(o.ramadanNoticeHours, 3) : hoursOr(o.noticeHours, 24) };
  }
  /* the service day a delivery time belongs to, or null when it is outside delivery hours */
  function serviceDay(settings, t) {
    var day = Math.floor(t / DAY) * DAY;
    if (t - day >= OPEN) return day;
    var prev = day - DAY, close = noticeRule(settings, wallStr(prev).slice(0, 10)).ramadan ? CLOSE_RAMADAN : CLOSE;
    return t <= prev + close ? prev : null;
  }
  /* earliest acceptable delivery time at or after fromMin: inside delivery hours and with the full notice */
  function earliestFrom(settings, now, fromMin) {
    for (var day = Math.floor(fromMin / DAY) * DAY - DAY, i = 0; i < 45; i++, day += DAY) {
      var r = noticeRule(settings, wallStr(day).slice(0, 10));
      var t = Math.ceil(Math.max(day + OPEN, now + r.hours * 60, fromMin) / 5) * 5;
      if (t <= day + (r.ramadan ? CLOSE_RAMADAN : CLOSE)) return t;
    }
    return null;
  }
  function notice(settings, date, time, nowAmman) {
    var now = wall(String(nowAmman).slice(0, 10), String(nowAmman).slice(11, 16)), today = String(nowAmman).slice(0, 10);
    var first = earliestFrom(settings, now, now), validDate = /^\d{4}-\d{2}-\d{2}$/.test(String(date || "")) && wall(date, "00:00") !== null;
    var want = validDate ? wall(date, time) : null, svc = want !== null ? serviceDay(settings, want) : null;
    /* the rule shown: the service day of the chosen time, else the chosen date, else the earliest bookable date */
    var r = noticeRule(settings, svc !== null ? wallStr(svc) : validDate ? date : wallStr(serviceDay(settings, first)));
    r.first = wallStr(first); r.earliestDate = r.first.slice(0, 10);
    /* earliest suggestion: at or after the chosen time (or the chosen date when no time yet) */
    r.earliest = validDate ? wallStr(earliestFrom(settings, now, Math.max(want !== null ? want : wall(date, "00:00"), now))) : r.first;
    r.sameDay = validDate && date === today && !noticeRule(settings, date).ramadan && r.earliest.slice(0, 10) !== date;
    if (!validDate) { r.ok = false; r.field = "date"; return r; }
    if (want === null) { r.ok = false; r.field = "time"; return r; }
    if (svc === null) { r.ok = false; r.field = "hours"; return r; }
    r.ok = !r.sameDay && want >= now + r.hours * 60;
    if (!r.ok) r.field = "notice";
    return r;
  }

  return { quote: quote, discountError: discountError, normPhone: normPhone, fils: fils, jod: jod, qtyError: qtyError, notice: notice, noticeRule: noticeRule, deposit: deposit, ledger: ledger, PAY_METHODS: PAY_METHODS };
})();
