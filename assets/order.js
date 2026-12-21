/* Al Jalilah – Order Online (cart, promo codes, checkout, confirmation).
   Prices shown here are previews: the server recalculates every order. */
(function () {
  "use strict";
  const A = AJ, E = A.esc, t = A.t, $ = s => document.querySelector(s);
  const SS = { get(k, d) { try { const v = sessionStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }, del(k) { try { sessionStorage.removeItem(k); } catch (e) { } } };
  const sel = {}, pend = {};
  let noticeMsg = "";
  let view = "shop", code = SS.get("aj.code", ""), promoMsg = null, sq = null, qTimer = null, busy = false, fieldErr = {}, formErr = "", giftChoice = SS.get("aj.gift", "");
  let form = SS.get("aj.form", {});
  let area = A.LS.get("aj.area", "");

  const C = () => A.cat();
  const money = n => `<bdi>${E(A.money(n))}</bdi>`;
  const areas = () => (C().settings.delivery.areas || []).filter(a => a.active !== false);
  const ordering = () => C().settings.ordering || {};
  const canOrder = () => !!A.API && ordering().open !== false;
  const isOrderable = i => i.active !== false && i.available !== false && i.orderable !== false && i.unit !== "tbc";
  const r3 = x => Math.round(x * 1000) / 1000;
  const ensureArea = () => { if (!areas().some(a => a.id === area)) area = (areas()[0] || {}).id || ""; };

  /* ---------------- quotes ---------------- */
  const sig = () => JSON.stringify([A.cart(), area, code, (form.phone || "").trim(), giftChoice]);
  function localQuote() { return Pricing.quote(C(), { items: A.cart(), area, gift: giftChoice }, {}); }
  function quote() { return (code && sq && sq.sig === sig()) ? sq.q : localQuote(); }
  function requote(now) {
    clearTimeout(qTimer);
    if (!code || !A.API || !A.cart().length) { sq = null; return Promise.resolve(); }
    return new Promise(res => { qTimer = setTimeout(async () => {
      const s = sig();
      try {
        const q = await A.post({ action: "quote", items: A.cart(), area, code, phone: form.phone || "", gift: giftChoice }, 20000);
        if (s !== sig()) return res();
        if (q.discountError && q.discountError !== "NEED_PHONE") { promoMsg = { bad: true, text: promoText(q.discountError, q.discountMin) }; if (view === "shop") { code = ""; SS.del("aj.code"); } }
        else if (q.discountError === "NEED_PHONE") promoMsg = { bad: false, text: t("promo.NEED_PHONE") };
        else if (q.discount) promoMsg = { bad: false, text: t("promo.applied", { code: q.discount.code }) };
        sq = code ? { sig: s, q } : null;
      } catch (e) { promoMsg = { bad: true, text: t("promo.NETWORK") }; }
      paintTotals(); res();
    }, now ? 0 : 450); });
  }
  const promoText = (err, min) => t("promo." + err, { amount: A.num(min || 0) });

  /* ---------------- layout ---------------- */
  function shell() {
    const b = C().settings.business;
    document.title = `${t("order.title")} – Al Jalilah`;
    $("#app").innerHTML = `
      <header class="top"><div class="in"><a class="brand" href="index.html" aria-label="Al Jalilah"><img src="assets/al-jalilah-logo-gold.png" alt="Al Jalilah"></a>
        <div class="ttl">${E(t("order.title"))}</div><div class="lang" id="lang"></div>
        <a class="back" href="index.html"><span class="arr">←</span> <span>${E(t("order.backToMenu"))}</span></a></div></header>
      <main id="main"></main>
      <footer class="mini">Al Jalilah – ${E(t("brand.tagline"))} · <a href="${E(A.waLink())}" target="_blank" rel="noopener">WhatsApp <bdi>${E(b.whatsapp)}</bdi></a></footer>
      <div id="sheetwrap"></div>`;
    A.langSwitcher($("#lang"));
    draw();
  }

  function draw() {
    ensureArea();
    if (view === "checkout" && !A.cart().length) view = "shop";
    if (view === "done") return drawDone();
    if (view === "checkout") return drawCheckout();
    drawShop();
  }

  /* ---------------- shop ---------------- */
  function banner() {
    if (!A.API) return `<div class="banner-msg"><div><span>${E(t("order.notConnected"))}</span><a href="${E(A.waLink())}" target="_blank" rel="noopener">WhatsApp <span class="arr">→</span></a></div></div>`;
    if (ordering().open === false) return `<div class="banner-msg"><div><span>${E(t("order.closed"))}</span><a href="${E(A.waLink())}" target="_blank" rel="noopener">WhatsApp <span class="arr">→</span></a></div></div>`;
    return "";
  }
  function drawShop() {
    const cats = C().categories.filter(c => c.active !== false && C().dishes.some(d => d.category === c.id && d.active !== false && d._items.some(i => i.active !== false)));
    $("#main").innerHTML = `
      <section class="hero2">${JR.crescent()}<h1>${E(t("order.title"))}</h1><p>${E(t("order.intro"))}</p><div class="adv2"><span class="dot"></span>${E(t("home.advance"))}</div></section>
      <nav class="tabs" aria-label="${E(t("nav.menu"))}"><div class="row">${cats.map(c => `<a href="#${c.id}" data-id="${c.id}">${E(A.tr(c.short) || A.tr(c.name))}</a>`).join("")}</div></nav>
      ${banner()}
      <div class="shop"><div class="prods">${cats.map(catBlock).join("")}</div>
        <aside class="cart" id="cart" aria-label="${E(t("order.yourOrder"))}"></aside></div>
      <div class="mbar" id="mbar"></div><div class="scrim" id="scrim"></div>`;
    paintCart();
    $("#scrim").onclick = () => sheet(false);
    $("#main").addEventListener("click", onShopClick);
    $("#main").addEventListener("change", onShopChange);
    spy();
  }
  function catBlock(c) {
    const ds = C().dishes.filter(d => d.category === c.id && d.active !== false && d._items.some(i => i.active !== false)).sort((a, b) => (a.order || 0) - (b.order || 0));
    return `<section class="ocat" id="${c.id}"><div class="h"><span class="k">${E(c.number || "")}</span><h2>${E(A.tr(c.name))}</h2></div>
      ${A.tr(c.intro) ? `<p class="intro">${E(A.tr(c.intro))}</p>` : ""}
      ${c.minQty > 1 ? `<div class="mininfo">${E(t("order.minInfo", { n: c.minQty }))}</div>` : ""}
      <div class="dgrid">${ds.map(dishCard).join("")}</div></section>`;
  }
  function dishCard(d) {
    const its = d._items.filter(i => i.active !== false);
    if (!sel[d.id] || !its.some(i => i.id === sel[d.id])) sel[d.id] = (its.find(isOrderable) || its[0]).id;
    return `<article class="dish" id="d-${E(d.id)}" data-dish="${E(d.id)}">${dishPhoto(d)}<div class="bd">
      <h3>${E(A.tr(d.name))}</h3>${A.tr(d.desc) ? `<p class="ds">${E(A.tr(d.desc))}</p>` : ""}
      <div class="dsel">${dishSel(d)}</div></div></article>`;
  }
  /* photo of the selected option if it has its own, otherwise the dish photo (shared by all sizes); placeholder if none or if it fails to load */
  const photoName = d => { const it = C()._item[sel[d.id]]; return (it && it.image) || d.image || ""; };
  const placeholder = d => `<div class="ph ty" aria-hidden="true">${JR.crescent()}<div class="nm">${E(A.tr(d.name))}</div>${JR.rule()}</div>`;
  function dishPhoto(d) {
    const n = photoName(d);
    return n ? `<div class="ph"><img src="${E(A.img(n, "t"))}" alt="${E(A.tr(d.name))}" loading="lazy" decoding="async" data-ph="${E(d.id)}"></div>` : placeholder(d);
  }
  function dishSel(d) {
    const its = d._items.filter(i => i.active !== false), it = C()._item[sel[d.id]];
    const chips = its.length > 1 || A.tr(its[0].size) ? `<div class="chips" role="group" aria-label="${E(t("order.choose"))}">${its.map(i => {
      const inC = A.cartQty(i.id);
      return `<button type="button" class="chip" data-pick="${E(i.id)}" aria-pressed="${i.id === it.id}" ${i.available === false ? "disabled" : ""}>
        <span>${E(A.tr(i.size) || A.unitName(i.unit))}</span><b>${money(i.price)}</b>${inC ? `<span class="inc">${E(A.num(inC))}</span>` : ""}</button>`; }).join("")}</div>` : "";
    let body;
    if (it.available === false) body = `<div class="note2">${E(t("order.unavailable"))}</div>`;
    else if (!isOrderable(it)) body = `<div class="note2">${E(A.tr(it.note) || t("order.contactToOrder"))} <a href="${E(A.waLink(`${A.tr(d.name)} – ${A.tr(it.size)}`))}" target="_blank" rel="noopener">WhatsApp <span class="arr">→</span></a></div>`;
    else {
      const q = pend[it.id] != null ? pend[it.id] : defQty(it), inC = A.cartQty(it.id);
      body = `${it.weightRange ? `<div class="note2">${E(t("order.weightNote"))}</div>` : ""}
        <div class="sel"><div class="pr"><b>${money(it.price)}</b><span>${E(A.per(it.unit))}${inC ? " · " + E(t("order.inCart", { n: A.num(inC) })) : ""}</span></div>
        ${stepper(it, q, "p")}</div>
        <button type="button" class="add" data-add="${E(it.id)}">${E(t("order.add"))} · ${money(r3(it.price * q))}</button>`;
    }
    return chips + body;
  }
  /* default quantity: the item minimum, or what is still needed for a category minimum (e.g. 40 charity meals) */
  function defQty(it) {
    const min = Number(it.minQty) || 1, cat = C()._cat[C()._dish[it.dish].category], cmin = Number(cat && cat.minQty) || 0;
    if (cmin > 1) { const have = A.cart().reduce((s, r) => { const x = C()._item[r.id]; return s + (x && C()._dish[x.dish].category === cat.id ? r.qty : 0); }, 0);
      if (have < cmin) return snap(it, cmin - have); }
    return min;
  }
  function stepper(it, q, kind) {
    const min = Number(it.minQty) || 1, step = Number(it.step) || 1, max = Number(it.maxQty) || 999;
    return `<div class="step" data-step="${E(it.id)}" data-kind="${kind}">
      <button type="button" data-d="-1" aria-label="${E(t("order.decrease"))}" ${q <= min ? "disabled" : ""}>−</button>
      <input type="number" inputmode="decimal" min="${min}" max="${max}" step="${step}" value="${A.num(q)}" aria-label="${E(t("order.qty"))} (${E(A.unitName(it.unit))})">
      <button type="button" data-d="1" aria-label="${E(t("order.increase"))}" ${q >= max ? "disabled" : ""}>+</button></div>`;
  }
  function snap(it, q) {
    const min = Number(it.minQty) || 1, step = Number(it.step) || 1, max = Number(it.maxQty) || 999;
    q = Number(q); if (!isFinite(q)) q = min;
    q = Math.round(q / step) * step;
    return r3(Math.min(max, Math.max(min, q)));
  }
  function repaintDish(id) {
    const d = C()._dish[id], card = document.querySelector(`[data-dish="${CSS.escape(id)}"]`), el = card && card.querySelector(".dsel"); if (!d || !el) return;
    el.innerHTML = dishSel(d);
    const ph = card.querySelector(".ph"), img = ph && ph.querySelector("img"), want = photoName(d);
    if ((img ? img.getAttribute("src") : "") !== (want ? A.img(want, "t") : "")) ph.outerHTML = dishPhoto(d);   // option with its own photo
  }
  /* a photo that cannot load (e.g. a new upload while the site is still publishing) shows the elegant placeholder */
  document.addEventListener("error", e => { const im = e.target; if (im && im.dataset && im.dataset.ph && C()) { const d = C()._dish[im.dataset.ph]; if (d) im.closest(".ph").outerHTML = placeholder(d); } }, true);

  function onShopClick(e) {
    const pick = e.target.closest("[data-pick]");
    if (pick) { const it = C()._item[pick.dataset.pick]; sel[it.dish] = it.id; return repaintDish(it.dish); }
    const sb = e.target.closest(".step button");
    if (sb) {
      const box = sb.closest(".step"), it = C()._item[box.dataset.step], step = Number(it.step) || 1, dir = Number(sb.dataset.d);
      if (box.dataset.kind === "p") { pend[it.id] = snap(it, (pend[it.id] != null ? pend[it.id] : defQty(it)) + dir * step); repaintDish(it.dish); }
      else { const nq = r3(A.cartQty(it.id) + dir * step); if (nq < (Number(it.minQty) || 1)) return; A.setQty(it.id, snap(it, nq)); }
      return;
    }
    const add = e.target.closest("[data-add]");
    if (add) {
      const it = C()._item[add.dataset.add], q = pend[it.id] != null ? pend[it.id] : defQty(it);
      A.setQty(it.id, Math.min(Number(it.maxQty) || 999, r3(A.cartQty(it.id) + q)));
      delete pend[it.id];
      A.toast(t("order.added"));
      repaintDish(it.dish);
      const b = document.querySelector(`[data-dish="${CSS.escape(it.dish)}"] .add`); if (b) { b.classList.add("done"); setTimeout(() => b.classList.remove("done"), 900); }
      return;
    }
    const rm = e.target.closest("[data-rm]");
    if (rm) { const it = C()._item[rm.dataset.rm]; A.setQty(rm.dataset.rm, 0); if (it) repaintDish(it.dish); return; }
    if (e.target.closest("#openCart")) return sheet(true);
    if (e.target.closest("#closeCart")) return sheet(false);
    if (e.target.closest("#applyPromo")) return applyPromo();
    if (e.target.closest("#removePromo")) { code = ""; SS.del("aj.code"); sq = null; promoMsg = null; return paintCart(); }
    if (e.target.closest("#toCheckout")) return goCheckout();
  }
  function onShopChange(e) {
    const inp = e.target.closest(".step input");
    if (inp) {
      const box = inp.closest(".step"), it = C()._item[box.dataset.step], q = snap(it, inp.value);
      if (box.dataset.kind === "p") { pend[it.id] = q; repaintDish(it.dish); } else A.setQty(it.id, q);
      return;
    }
    if (e.target.id === "area") { area = e.target.value; A.LS.set("aj.area", area); requote(); paintTotals(); }
  }
  function sheet(open) { const c = $("#cart"); if (!c) return; c.classList.toggle("open", open); $("#scrim").classList.toggle("on", open); document.body.style.overflow = open ? "hidden" : ""; }

  async function applyPromo() {
    const v = ($("#promo").value || "").trim().toUpperCase();
    if (!v) return;
    code = v; SS.set("aj.code", v); promoMsg = { bad: false, text: t("promo.checking") }; paintTotals();
    await requote(true);
  }

  /* ---------------- cart ---------------- */
  function paintCart() {
    const el = $("#cart"); if (!el) return;
    const rows = A.cart().map(r => ({ r, it: C()._item[r.id] })).filter(x => x.it);
    el.innerHTML = `<div class="ch"><h2>${E(t("order.yourOrder"))}</h2><button type="button" class="x" id="closeCart">${E(t("order.close"))}</button></div>
      <div class="cb">${rows.length ? rows.map(({ r, it }) => { const d = C()._dish[it.dish];
        return `<div class="cl"><div><div class="n">${E(A.tr(d.name))}</div><div class="s">${E(A.tr(it.size))}</div></div><div class="t">${money(r3(it.price * r.qty))}</div>
          <div class="ctl">${stepper(it, r.qty, "c")}<span class="u">${E(A.num(r.qty))} × ${money(it.price)} ${E(A.per(it.unit))}</span><button type="button" class="rm" data-rm="${E(it.id)}">${E(t("order.remove"))}</button></div></div>`; }).join("")
        : `<div class="empty">${E(t("order.empty"))}</div>`}<div id="cerrs"></div></div>
      <div class="cf" id="cf"></div>`;
    paintTotals();
  }
  function errText(q) {
    return (q.errors || []).filter(e => e.code !== "EMPTY").map(e => {
      if (e.code === "MIN_QTY") { const c = C()._cat[e.category]; return t("order.min", { category: A.tr(c && c.name), n: e.min, have: A.num(e.have) }); }
      const it = C()._item[e.id], d = it && C()._dish[it.dish];
      return `${d ? A.tr(d.name) + " – " + A.tr(it.size) + ": " : ""}${e.code === "BAD_QTY" ? t("order.qty") + " ✕" : t("order.unavailable")}`;
    });
  }
  function totalsHtml(q, opts = {}) {
    const S = C().settings, ar = areas().find(a => a.id === area), d = q.delivery;
    const delHtml = d.free && d.reason === "promo" ? `<s class="was"><bdi>${E(A.money(d.regular))}</bdi></s> <b class="freeTag">${E(t("order.free").toLocaleUpperCase(A.lang()))}</b>`
      : E(d.free ? t("order.free") : d.tbc ? t("order.tbc") : A.money(d.fee));
    let h = `<div class="tot"><div class="s"><span>${E(t("order.subtotal"))}</span><span>${money(q.subtotal)}</span></div>`;
    if (q.discount && q.discount.amount > 0) h += `<div class="disc"><span>${E(t("order.discount"))} (${E(q.discount.code)})</span><span>−${money(q.discount.amount)}</span></div>
      <div class="s"><span>${E(t("order.afterDiscount"))}</span><span>${money(q.afterDiscount)}</span></div>`;
    h += `<div class="s"><span>${E(t("order.delivery"))}${ar ? " · " + E(A.tr(ar.name)) : ""}</span><span><bdi>${delHtml}</bdi></span></div>
      <div class="grand"><span>${E(t("order.total"))}</span><span>${money(q.total)}</span></div></div>`;
    if (q.lines.length) {
      if (d.free && d.reason === "promo") h += `<div class="hint2 ok promoDel">${E(t("delivery.promo"))}</div>`;
      else if (d.free && d.reason === "code") h += `<div class="hint2 ok">${E(t("order.freeByCode"))}</div>`;
      else if (d.free) h += `<div class="hint2 ok">${E(t("order.freeEarned", { area: A.tr(ar && ar.name), amount: A.num(d.freeOver) }))}</div>`;
      else if (d.freeOver != null) h += `<div class="hint2">${E(t("order.freeHint", { area: A.tr(ar && ar.name), amount: A.num(d.freeOver), left: A.num(Math.max(d.left, 0.001)) }))}</div>`;
      if (q.deposit && q.deposit.required && !opts.noPay) h += `<div class="hint2 payhint">${E(t("pay.policy", { over: A.num(q.deposit.over), pct: A.num(q.deposit.pct) }))}</div>`;
      const g = S.gift;
      if (g && g.enabled && !opts.noGift) h += q.gift.eligible ? `<div class="hint2 ok">${E(t("gift.eligible"))}</div>`
        : `<div class="hint2">${E(t("gift.hint", { amount: A.num(q.gift.threshold), left: A.num(Math.max(q.gift.left, 0.001)) }))}</div>`;
    }
    return h;
  }
  function paintTotals() {
    if (view === "checkout") return paintSummary();
    const cf = $("#cf"); if (!cf) return;
    const q = quote(), errs = errText(q), n = A.cart().length;
    $("#cerrs").innerHTML = errs.map(x => `<div class="cerr">${E(x)}</div>`).join("");
    if (!n) { cf.innerHTML = ""; paintBar(q); return; }
    const as = areas();
    cf.innerHTML = `<div class="fld"><label for="area">${E(t("f.area"))}</label><select id="area">${as.map(a => `<option value="${E(a.id)}" ${a.id === area ? "selected" : ""}>${E(A.tr(a.name))}</option>`).join("")}</select></div>
      <div class="lbl2" style="margin-top:12px">${E(t("promo.title"))}</div>
      ${code && sq && sq.q.discount ? `<div class="promo"><input value="${E(code)}" disabled aria-label="${E(t("promo.title"))}"><button type="button" id="removePromo">${E(t("promo.remove"))}</button></div>`
        : `<div class="promo"><input id="promo" placeholder="${E(t("promo.placeholder"))}" value="${E(code)}" autocomplete="off" autocapitalize="characters" ${A.API ? "" : "disabled"} aria-label="${E(t("promo.title"))}"><button type="button" id="applyPromo" ${A.API ? "" : "disabled"}>${E(t("promo.apply"))}</button></div>`}
      ${promoMsg ? `<div class="pmsg ${promoMsg.bad ? "bad" : "ok"}" role="status">${E(promoMsg.text)}</div>` : ""}
      ${totalsHtml(q)}
      ${canOrder() ? `<button type="button" class="go2" id="toCheckout" ${q.ok ? "" : "disabled"}>${E(t("order.checkout"))}</button>`
        : `<a class="go2" href="${E(A.waLink(waCart(q)))}" target="_blank" rel="noopener">WhatsApp <span class="arr">→</span></a>`}`;
    const pi = $("#promo"); if (pi) pi.onkeydown = e => { if (e.key === "Enter") applyPromo(); };
    paintBar(q);
  }
  function paintBar(q) {
    const b = $("#mbar"); if (!b) return;
    const n = A.cart().length;
    b.innerHTML = `<div class="i">${E(t("order.items", { n }))}<b>${money(q.total)}</b></div><button type="button" id="openCart">${E(t("order.view"))}</button>`;
    b.style.display = n ? "" : "none";
  }
  function waCart(q) {
    return [t("order.yourOrder") + ":"].concat(q.lines.map(l => `${A.num(l.qty)} × ${A.tr(l.name)} – ${A.tr(l.size)} = ${A.money(l.total)}`), [t("order.total") + ": " + A.money(q.total)]).join("\n");
  }

  /* ---------------- checkout ---------------- */
  function goCheckout() {
    if (!SS.get("aj.tok", "")) SS.set("aj.tok", (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2)));
    view = "checkout"; history.pushState({ v: "checkout" }, "", "#checkout"); document.body.style.overflow = ""; draw(); scrollTo(0, 0);
  }
  function fld(name, type, opts = {}) {
    const v = form[name] || (name === "area" ? area : "");
    const lab = `<label for="f-${name}">${E(t(opts.lab || "f." + name))}</label>`, em = `<div class="em">${E(opts.em || t("err." + name))}</div>`;
    let inp;
    if (type === "select") inp = `<select id="f-${name}" name="${name}" required>${areas().map(a => `<option value="${E(a.id)}" ${a.id === v ? "selected" : ""}>${E(A.tr(a.name))}</option>`).join("")}</select>`;
    else if (type === "textarea") inp = `<textarea id="f-${name}" name="${name}" maxlength="${opts.max || 800}" ${opts.req ? "required" : ""}>${E(v)}</textarea>`;
    else inp = `<input id="f-${name}" name="${name}" type="${type}" value="${E(v)}" ${opts.attrs || ""} ${opts.req ? "required" : ""}>`;
    return `<div class="fld ${opts.full ? "full" : ""} ${fieldErr[name] ? "bad" : ""}" data-f="${name}">${lab}${inp}${opts.hint ? `<div class="hint">${E(opts.hint)}</div>` : ""}${em}</div>`;
  }
  function drawCheckout() {
    const g = C().settings.gift;
    $("#main").innerHTML = `<div class="co"><form id="cform" novalidate autocomplete="on">
      <h2>${E(t("checkout.title"))}</h2>
      <p style="margin:0 0 18px"><a href="#" id="backShop" style="color:var(--muted)"><span class="arr">←</span> ${E(t("order.keepShopping"))}</a></p>
      <div class="form">
        ${fld("name", "text", { req: true, full: true, attrs: 'autocomplete="name" maxlength="80"' })}
        ${fld("phone", "tel", { req: true, attrs: 'autocomplete="tel" inputmode="tel" maxlength="30" dir="ltr"' })}
        ${fld("whatsapp", "tel", { attrs: 'inputmode="tel" maxlength="30" dir="ltr"' })}
        ${fld("area", "select", { req: true })}
        ${fld("neighborhood", "text", { req: true, attrs: 'maxlength="80"' })}
        ${fld("address", "textarea", { req: true, full: true, max: 300, hint: t("f.addressHint") })}
        ${fld("date", "date", { req: true, attrs: `min="${minDate()}"` })}
        ${fld("time", "time", { req: true, lab: "f.timeReq", em: noticeMsg || t("err.time") })}
        <div class="full hint2" id="dnotice">${E(noticeText())}</div>
        <div class="full" id="sameday" aria-live="polite"></div>
        ${fld("notes", "textarea", { full: true, max: 800 })}
        <div class="full" id="giftwrap"></div>
        <div class="full" id="paybox" aria-live="polite"></div>
        <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
        <div class="full notice">${E(t("checkout.notice"))}</div>
        <div class="full" id="ferr">${formErr ? `<div class="ferr" role="alert">${E(formErr)}</div>` : ""}</div>
        <div class="full"><button type="submit" class="go2" id="send">${E(t("checkout.submit"))}</button></div>
      </div></form>
      <aside class="sumbox"><div class="ch">${E(t("order.yourOrder"))}</div><div class="cb" id="sum"></div></aside></div>`;
    paintSummary();
    const f = $("#cform");
    f.addEventListener("input", e => { const n = e.target.name; if (!n || n === "website" || n === "gift") return; form[n] = e.target.value; SS.set("aj.form", form);
      if (n === "area") { area = e.target.value; A.LS.set("aj.area", area); paintSummary(); }
      if (n === "phone" && code) { requote(); }
      if (fieldErr[n]) { fieldErr[n] = false; const fe = e.target.closest(".fld"); if (fe) fe.classList.remove("bad"); }
      if (n === "date" || n === "time") liveNotice(); });
    f.addEventListener("change", e => { if (e.target.name === "gift") { giftChoice = e.target.value; SS.set("aj.gift", giftChoice); fieldErr.gift = false; const ge = $("#gifterr"); if (ge) ge.style.display = "none"; paintSummary(); } });
    f.addEventListener("submit", e => { e.preventDefault(); submit(); });
    $("#backShop").onclick = e => { e.preventDefault(); history.back(); };
    if (code) requote(true);
    if (form.date && form.time) liveNotice();
  }
  function paintSummary() {
    const s = $("#sum"); if (!s) return;
    const q = quote(), g = C().settings.gift, gw = $("#giftwrap");
    s.innerHTML = q.lines.map(l => `<div class="sl"><div><div class="n">${E(A.tr(l.name))}</div><div class="s">${E(A.tr(l.size))} · ${E(A.num(l.qty))} × ${money(l.price)} ${E(A.per(l.unit))}</div></div><div>${money(l.total)}</div></div>`).join("")
      + (code ? `<div class="pmsg ${promoMsg && promoMsg.bad ? "bad" : "ok"}" style="margin-top:10px">${E(promoMsg ? promoMsg.text : code)}</div>` : "")
      + totalsHtml(q, { noGift: true, noPay: true }) + errText(q).map(x => `<div class="cerr">${E(x)}</div>`).join("");
    paintPayBox(q);
    if (gw && g && g.enabled) {
      if (q.gift.eligible) {
        if (!gw.dataset.on) {
          gw.dataset.on = "1";
          gw.innerHTML = `<div class="giftbox ${fieldErr.gift ? "bad" : ""}"><div class="kicker">${E(t("gift.kicker"))}</div><h3>${E(A.tr(g.title))}</h3>
            <p style="margin-bottom:12px">${E(A.tr(g.lead).replace("{amount}", A.num(g.threshold)))}</p>
            <div class="gifts" role="radiogroup" aria-label="${E(t("gift.choose"))}">${g.options.map(o => `<label class="gopt"><input type="radio" name="gift" value="${E(o.id)}" ${giftChoice === o.id ? "checked" : ""}>
              ${o.image ? `<img src="${E(A.img(o.image, "t"))}" alt="" loading="lazy">` : ""}<span><span class="l">${E(A.tr(o.label))}</span><span class="t" style="display:block">${E(A.tr(o.title))}</span><span class="x">${E(A.tr(o.text))}</span></span></label>`).join("")}</div>
            <div class="closing">${E(A.tr(g.closing))}</div><div class="em" id="gifterr" style="${fieldErr.gift ? "display:block;color:#9b2c1a;margin-top:8px" : "display:none"}">${E(t("err.gift"))}</div></div>`;
        }
      } else { gw.dataset.on = ""; gw.innerHTML = `<div class="hint2">${E(t("gift.hint", { amount: A.num(q.gift.threshold), left: A.num(Math.max(q.gift.left, 0.001)) }))}</div>`; if (giftChoice) { giftChoice = ""; SS.del("aj.gift"); } }
    }
  }
  /* advance payment: orders above the threshold (final total) pay pct % via CliQ after sending the order */
  function paintPayBox(q) {
    const b = $("#paybox"); if (!b) return;
    const d = q.deposit;
    if (!d || !d.required) { b.innerHTML = ""; return; }
    b.innerHTML = `<section class="paysec"><div class="pk">${E(t("pay.title"))}</div>
      <p class="paypol">${E(t("pay.policy", { over: A.num(d.over), pct: A.num(d.pct) }))}</p>
      ${AJPay.amountsHtml(Object.assign({ status: "awaiting" }, d), t, A.money)}
      <div class="paymeth sel"><span>${E(t("pay.method"))}</span><b>${E(t("pay.cliq"))}</b></div>
      ${q.delivery.tbc ? `<p class="paynote">${E(t("pay.tbcNote"))}</p>` : ""}
      <p class="paynote">${E(t("pay.afterOrder"))}</p></section>`;
  }
  /* ---------------- advance notice: follows the requested delivery date (24 h, or 3 h for a date in Ramadan) ---------------- */
  const rule = (date, time) => Pricing.notice(C().settings, date || "", time || "", A.nowAmman());
  const AR_N = { 3: "ثلاث", 4: "أربع", 5: "خمس", 6: "ست", 7: "سبع", 8: "ثماني", 9: "تسع", 10: "عشر" };
  const arHours = h => h === 1 ? "ساعة واحدة" : h === 2 ? "ساعتين" : AR_N[h] ? AR_N[h] + " ساعات" : A.num(h) + " ساعة";
  const noticeFor = r => t(r.ramadan ? "notice.ramadan" : "notice.normal", { hours: A.num(r.hours), hoursAr: arHours(r.hours) }) + " " + t(r.ramadan ? "hours.ramadan" : "hours.normal");
  /* outside Ramadan, a delivery today is never possible (24 h notice): apologise and offer the two options */
  const isSameDay = date => !!date && rule(date).sameDay;
  const minDate = () => { const today = A.todayAmman(); return rule(today).sameDay ? today : rule().earliestDate; };
  function telHref() { const p = String((C().settings.business || {}).phone || "").replace(/[^\d+]/g, ""); return p.replace(/\D/g, "").length >= 7 ? "tel:" + p : ""; }
  function paintSameDay(r) {
    const box = $("#sameday"), de = document.querySelector('.fld[data-f="date"]'), em = de && de.querySelector(".em");
    if (!box) return;
    if (!r) { if (box.dataset.k === "sd") { box.innerHTML = ""; box.dataset.k = ""; } if (em) em.textContent = t("err.date"); return; }
    const when = whenText(r.earliest), tel = telHref(), ph = (C().settings.business || {}).phone || "";
    box.dataset.k = "sd";
    box.innerHTML = `<div class="hint2 sday" role="alert"><p>${E(t("sameday.msg"))}</p><p class="sdq">${E(t("sameday.options"))}</p>
      <div class="sdo">${tel ? `<a class="opt2" id="sdCall" href="${E(tel)}"><span class="no">1</span><span>${E(t("sameday.call"))}<bdi dir="ltr" class="ph">${E(ph)}</bdi></span></a>` : ""}
      <button type="button" class="opt2" id="sdMove"><span class="no">${tel ? 2 : 1}</span><span>${E(t("sameday.move"))}<span class="ph">${E(t("sameday.when", { when }))}</span></span></button></div>
      <p class="sdt">${E(t("sameday.thanks"))}</p></div>`;
    if (em) em.textContent = t("sameday.when", { when });
    if (de) de.classList.add("bad");
    $("#sdMove").onclick = () => moveTo(r.earliest);
  }
  /* option 2: move the delivery to the earliest acceptable date and time */
  function moveTo(when) {
    const [d, tm] = String(when).split(" ");
    form.date = d; form.time = tm; SS.set("aj.form", form);
    const di = $("#f-date"), ti = $("#f-time"); if (di) di.value = d; if (ti) ti.value = tm;
    fieldErr.date = fieldErr.time = false; liveNotice();
    document.querySelectorAll('.fld[data-f="date"], .fld[data-f="time"]').forEach(x => x.classList.remove("bad"));
    const box = $("#sameday"); if (box) { box.dataset.k = "moved"; box.innerHTML = `<div class="hint2 ok" role="status">${E(t("notice.moved", { when: whenText(when) }))}</div>`; }
    setFormErr("");
  }
  const noticeText = () => noticeFor(rule(form.date));
  function whenText(s) {          // "YYYY-MM-DD HH:mm" (Jordan time) → localised date and time
    const [d, h] = String(s).split(" "), [y, m, dd] = d.split("-").map(Number), [hh, mi] = h.split(":").map(Number);
    try { return new Intl.DateTimeFormat(A.lang() + "-u-nu-latn", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(Date.UTC(y, m - 1, dd, hh, mi))); }
    catch (e) { return s; }
  }
  function setNoticeMsg(r) {
    noticeMsg = r ? t((r.reason || r.field) === "hours" ? "err.hours" : "err.notice", { earliest: whenText(r.earliest) }) : "";
    const em = document.querySelector('.fld[data-f="time"] .em'); if (em) em.textContent = noticeMsg || t("err.time");
  }
  function paintNotice(r) { r = r || rule(form.date, form.time); const n = $("#dnotice"); if (n) n.textContent = noticeFor(r); const d = $("#f-date"); if (d) d.min = minDate(); }
  /* tell the customer straight away when the chosen date and time are too soon */
  function liveNotice() {
    paintNotice();
    const fe = document.querySelector('.fld[data-f="time"]'); if (!fe) return;
    if (isSameDay(form.date)) { setNoticeMsg(null); fieldErr.time = false; fe.classList.remove("bad"); fieldErr.date = true; paintSameDay(rule(form.date, form.time)); return; }
    paintSameDay(null); if (fieldErr.date && /^\d{4}-\d{2}-\d{2}$/.test(form.date || "") && form.date >= A.todayAmman()) { fieldErr.date = false; const de = document.querySelector('.fld[data-f="date"]'); if (de) de.classList.remove("bad"); }
    if (!form.date || !form.time) { setNoticeMsg(null); if (!fieldErr.time) fe.classList.remove("bad"); return; }
    const r = rule(form.date, form.time);
    if (r.ok) { setNoticeMsg(null); fieldErr.time = false; fe.classList.remove("bad"); }
    else if (r.field === "notice" || r.field === "hours") { setNoticeMsg(r); fieldErr.time = true; fe.classList.add("bad"); }
  }
  function validate() {
    const f = form, e = {}, np = s => Pricing.normPhone(s || "");
    if ((f.name || "").trim().length < 2) e.name = 1;
    if (np(f.phone).length < 7 || np(f.phone).length > 13) e.phone = 1;
    if ((f.whatsapp || "").trim() && (np(f.whatsapp).length < 7 || np(f.whatsapp).length > 13)) e.whatsapp = 1;
    if (!areas().some(a => a.id === (f.area || area))) e.area = 1;
    if ((f.neighborhood || "").trim().length < 2) e.neighborhood = 1;
    if ((f.address || "").trim().length < 4) e.address = 1;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date || "") || f.date < A.todayAmman()) e.date = 1;
    if (!e.date && isSameDay(f.date)) { e.date = 1; paintSameDay(rule(f.date, f.time)); }
    const nr = rule(f.date, f.time);
    if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(f.time || "")) { e.time = 1; setNoticeMsg(null); }
    else if (!e.date && !nr.ok) { e.time = 1; setNoticeMsg(nr); }
    else setNoticeMsg(null);
    const q = quote(); if (q.gift.eligible && !giftChoice) e.gift = 1;
    return e;
  }
  function markErrors(fields) {
    fieldErr = {}; fields.forEach(k => fieldErr[k] = true);
    document.querySelectorAll(".fld").forEach(el => el.classList.toggle("bad", !!fieldErr[el.dataset.f]));
    const ge = $("#gifterr"); if (ge) ge.style.display = fieldErr.gift ? "block" : "none";
    const first = document.querySelector(".fld.bad input, .fld.bad select, .fld.bad textarea") || (fieldErr.gift && $("#giftwrap"));
    if (first) { first.scrollIntoView({ block: "center", behavior: "smooth" }); first.focus && first.focus({ preventScroll: true }); }
  }
  function setFormErr(msg) { formErr = msg; const el = $("#ferr"); if (el) el.innerHTML = msg ? `<div class="ferr" role="alert">${E(msg)}</div>` : ""; }

  async function submit() {
    if (busy) return;
    const f = $("#cform"); new FormData(f).forEach((v, k) => { if (k !== "website" && k !== "gift") form[k] = v; });
    if (!form.area) form.area = area;
    SS.set("aj.form", form);
    const errs = Object.keys(validate());
    if (errs.length) { markErrors(errs); setFormErr(errs.length === 1 && errs[0] === "gift" ? t("err.gift") : t("err.fix")); return; }
    markErrors([]); setFormErr("");
    if (code) await requote(true);
    const q = quote();
    if (!q.ok) { setFormErr(errText(q).join(" ")); return; }
    busy = true; const btn = $("#send"); btn.disabled = true; btn.innerHTML = `<span class="spin"></span>${E(t("checkout.sending"))}`;
    let r;
    try {
      r = await A.post({ action: "order", token: SS.get("aj.tok", ""), lang: A.lang(), code, gift: giftChoice, items: A.cart(), expectTotal: q.total,
        website: f.website.value, customer: { name: form.name, phone: form.phone, whatsapp: form.whatsapp || "", area: form.area || area, neighborhood: form.neighborhood,
          address: form.address, date: form.date, time: form.time || "", notes: form.notes || "" } }, 60000);
    } catch (e) { r = { ok: false, error: "NETWORK" }; }
    busy = false; btn.disabled = false; btn.textContent = t("checkout.submit");
    if (r && r.ok) {
      SS.set("aj.done", { ref: r.ref, invoiceNo: r.invoiceNo, viewKey: r.viewKey, total: r.quote.total, lines: r.quote.lines.map(l => `${A.num(l.qty)} × ${A.tr(l.name)} – ${A.tr(l.size)}`),
        payment: r.payment || { required: false }, tbc: !!(r.quote.delivery && r.quote.delivery.tbc) });
      A.clearCart(); ["aj.tok", "aj.code", "aj.gift"].forEach(k => SS.del(k)); code = ""; sq = null; promoMsg = null; giftChoice = "";
      view = "done"; history.replaceState({ v: "done" }, "", "#done"); draw(); scrollTo(0, 0); return;
    }
    const err = r && r.error;
    if (err === "FIELDS") { markErrors(r.fields || []); setFormErr(t("err.fix")); }
    else if (err === "GIFT") { markErrors(["gift"]); setFormErr(t("err.gift")); }
    else if (err === "PROMO") { promoMsg = { bad: true, text: promoText(r.promoError, r.discountMin) }; code = ""; SS.del("aj.code"); sq = null; paintSummary(); setFormErr(promoMsg.text); }
    else if (err === "CHANGED" || err === "ITEMS") { A.LS.del("aj.cat"); await A.loadCatalog(); A.pruneCart(); setFormErr(err === "CHANGED" ? t("checkout.changed") : errText(r.quote).join(" ") || t("checkout.changed")); paintSummary(); }
    else if (err === "CLOSED") setFormErr(t("order.closed"));
    else if (err === "NOTICE" && r.sameDay) { markErrors(["date"]); paintSameDay(r); setFormErr(t("sameday.msg")); paintNotice(); }
    else if (err === "NOTICE") { setNoticeMsg(r); markErrors(["time"]); setFormErr(`${noticeFor(r)} ${noticeMsg}`); paintNotice(Object.assign({ earliestDate: String(r.first || r.earliest).slice(0, 10) }, r)); }
    else setFormErr(t("checkout.failed"));
  }

  /* ---------------- done ---------------- */
  function drawDone() {
    const d = SS.get("aj.done", null);
    if (!d) { view = "shop"; return drawShop(); }
    const inv = `invoice.html?ref=${encodeURIComponent(d.ref)}&k=${encodeURIComponent(d.viewKey)}&lang=${A.lang()}`;
    const wa = [t("done.waIntro", { ref: d.ref })].concat(d.lines, [t("order.total") + ": " + A.money(d.total)]).join("\n");
    const pay = d.payment && d.payment.required ? d.payment : null;
    $("#main").innerHTML = `<div class="done ${pay ? "await" : ""}">${JR.crescent()}<h1>${E(t(pay ? "done.awaitTitle" : "done.title"))}</h1>
      <div class="ref"><span>${E(t("done.ref"))}</span><b><bdi>${E(d.ref)}</bdi></b></div>
      <p>${E(pay ? t("done.awaitNext", { pct: A.num(pay.pct) }) : t("done.next"))}</p>
      ${pay ? `<div id="paypanel"></div>` : ""}
      <div class="acts"><a class="go2" href="${E(inv)}" target="_blank" rel="noopener">${E(t("done.invoice"))}</a>
        <a class="go2 alt" href="${E(A.waLink(wa))}" target="_blank" rel="noopener">${E(t("done.whatsapp"))}</a>
        <button type="button" class="go2 alt" id="newOrder">${E(t("done.new"))}</button></div></div>`;
    if (pay) {
      const pc = C().settings.payment || {};
      AJPay.mount($("#paypanel"), { ref: d.ref, k: d.viewKey, payment: pay, tbc: d.tbc, t, money: A.money, cliq: { alias: pc.cliqAlias || "", name: pc.cliqName || "" },
        onChange: p => { d.payment = p; SS.set("aj.done", d); } });
    }
    $("#newOrder").onclick = () => { SS.del("aj.done"); view = "shop"; history.replaceState(null, "", location.pathname); draw(); scrollTo(0, 0); };
  }

  /* ---------------- misc ---------------- */
  function spy() {
    const links = [...document.querySelectorAll(".tabs a")]; if (!links.length) return;
    const y = scrollY + 140; let cur = 0;
    links.forEach((a, i) => { const el = document.getElementById(a.dataset.id); if (el && el.offsetTop <= y) cur = i; });
    links.forEach((a, i) => a.classList.toggle("on", i === cur));
    if (links[cur].dataset.id !== spy.last) { spy.last = links[cur].dataset.id; links[cur].scrollIntoView({ inline: "center", block: "nearest" }); }
  }
  addEventListener("scroll", () => { if (view === "shop") requestAnimationFrame(spy); }, { passive: true });
  addEventListener("popstate", () => { view = location.hash === "#checkout" && A.cart().length ? "checkout" : (location.hash === "#done" ? "done" : "shop"); draw(); });

  A.onCart(() => {
    if (code) requote();
    if (view === "shop") { paintCart(); document.querySelectorAll("[data-dish]").forEach(el => repaintDish(el.dataset.dish)); }
    else if (view === "checkout") paintSummary();
  });
  document.addEventListener("aj:lang", () => { shell(); });
  if (location.hash === "#done" && SS.get("aj.done", null)) view = "done";
  else if (location.hash === "#checkout") view = "checkout";
  A.loadCatalog((c, src) => {
    if (src === "refresh") {                         // a dashboard change while this page is open: new fee / promotion / prices
      A.pruneCart(); if (code) requote(true);          // a promo code is priced again by the server with the new settings
      if (view === "checkout" && $("#sum")) { paintSummary(); return; }      // keep everything the customer typed; only the totals change
      if (view === "done") return;                   // a sent order keeps its own figures
      const y = scrollY; shell(); scrollTo(0, y); return;
    }
    A.pruneCart(); shell();
    const h = location.hash.slice(1); if (view === "shop" && h && document.getElementById(h)) document.getElementById(h).scrollIntoView(); });
})();
