/* Al Jalilah – menu renderer (approved design) driven by the live catalog.
   Used by the online menu (index.html) and the printable menu (print.html). */
(function (root) {
  "use strict";
  const A = root.AJ, E = A.esc;

  function price(p) { return A.num(p); }
  const sizeKey = s => { const m = String(s).match(/[\d.]+/); return m ? parseFloat(m[0]) : 999; };

  function label(l) {
    const parts = String(l).split("|");
    if (parts.length === 1) return `<span class="lb-main">${E(parts[0])}</span>`;
    return `<span class="lb-top">${E(parts[0])}</span><span class="lb-main">${E(parts.slice(1).join(" "))}</span>`;
  }

  /* dishes of a category → sections. Dishes with a "column" label are sold in
     several sizes and are shown as size × dish price tables (grid). */
  function sections(catId) {
    const C = A.cat(), out = [];
    C.dishes.filter(d => d.category === catId && d._items.some(i => i.active !== false))
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .forEach(d => {
        const title = A.tr(d.section) || "", layout = A.tr(d.column) ? "grid" : "list";
        let s = out[out.length - 1];
        if (!s || s.title !== title || s.layout !== layout) { s = { title, layout, dishes: [] }; out.push(s); }
        s.dishes.push(d);
      });
    return out;
  }
  const items = d => d._items.filter(i => i.active !== false);
  const off = i => i.available === false;

  function grid(sec, opts = {}) {
    const sizes = [];
    sec.dishes.forEach(d => items(d).forEach(i => { if (!sizes.some(s => s.en === i.size.en)) sizes.push(i.size); }));
    sizes.sort((a, b) => sizeKey(a.en) - sizeKey(b.en));
    const cur = E(A.t("cur"));
    let h = `<table class="pgrid cols-${sec.dishes.length}"><thead><tr><th class="sz">${E(A.t("size"))}</th>`;
    sec.dishes.forEach(d => h += `<th>${label(A.tr(d.column) || A.tr(d.name))}</th>`);
    h += `</tr></thead><tbody>`;
    sizes.forEach(s => {
      h += `<tr><td class="sz">${E(A.tr(s))}</td>`;
      sec.dishes.forEach(d => {
        const it = items(d).find(i => i.size.en === s.en);
        if (!it) { h += `<td class="pr na">—</td>`; return; }
        h += `<td class="pr${off(it) ? " off" : ""}" data-id="${E(it.id)}"${off(it) ? ` title="${E(A.t("order.unavailable"))}"` : ""}>${price(it.price)}${opts.unit ? `<small>${cur}</small>` : ""}</td>`;
      });
      h += `</tr>`;
    });
    return h + `</tbody></table>`;
  }

  function list(sec, opts = {}) {
    const cur = E(A.t("cur")), rows = [];
    sec.dishes.forEach(d => items(d).forEach(i => rows.push([d, i])));
    return `<ul class="plist">` + rows.map(([d, i]) => `
      <li data-id="${E(i.id)}" class="${off(i) ? "off" : ""}"><div class="nm"><span class="n">${E(A.tr(d.name))}</span>${A.tr(i.size) ? `<span class="d">${E(A.tr(i.size))}</span>` : ""}${off(i) ? `<span class="tag">${E(A.t("order.unavailable"))}</span>` : ""}</div>
      <span class="ld"></span><span class="p">${price(i.price)}${opts.unit !== false ? `<small>${cur}</small>` : ""}</span></li>`).join("") + `</ul>`;
  }

  function section(sec, opts = {}) {
    const head = sec.title ? `<h3 class="sec-t">${E(sec.title)}</h3>` : "";
    return `<div class="sec sec-${sec.layout}">${head}${sec.layout === "grid" ? grid(sec, opts) : list(sec, opts)}</div>`;
  }

  function giftLead() {
    const g = A.cat().settings.gift;
    const one = { en: "ONE", tr: "BİR", es: "UN", fr: "UN", bg: "ЕДИН", ru: "ОДИН", uk: "ОДИН", ar: "واحدة" }[A.lang()];
    let s = E(A.tr(g.lead)).replace("{amount}", `<b>${price(g.threshold)}</b>`);
    if (one) s = s.replace(one, `<b class="one">${one}</b>`);
    return s;
  }

  function contactLines(opts = {}) {
    const c = A.cat().settings.business, out = [];
    const add = k => {
      const v = c[k]; if (!v) return;
      let val = `<bdi>${E(v)}</bdi>`;
      if (opts.links) {
        const digits = v.replace(/[^\d]/g, "");
        const href = { phone: "tel:+" + digits, whatsapp: "https://wa.me/" + digits,
          instagram: "https://www.instagram.com/" + v.replace(/^@/, "") + "/",
          website: /^https?:/.test(v) ? v : "https://" + v, email: "mailto:" + v }[k];
        if (href) val = `<a href="${E(href)}" target="_blank" rel="noopener" dir="ltr">${E(v)}</a>`;
      }
      out.push(`<li><span class="k">${E(A.t("contact." + k))}</span><span class="v">${val}</span></li>`);
    };
    ["phone", "whatsapp", "instagram", "website", "email"].forEach(add);
    return out.length ? `<ul class="contact">${out.join("")}</ul>` : "";
  }

  const promoFree = a => a.promoFree === true || a.promoFree === "TRUE" || a.promoFree === "true";
  function deliveryLines() {
    /* returns escaped HTML lines; during the opening promotion the area's saved fee is shown crossed out, then FREE */
    const areas = (A.cat().settings.delivery.areas || []).filter(a => a.active !== false && a.fee != null && a.fee !== "");
    const X = A.esc, out = [];
    areas.forEach(a => {
      if (promoFree(a)) {
        out.push(X(A.t("delivery.promoLine", { area: A.tr(a.name), was: "\u0001", free: "\u0002" }))
          .replace("\u0001", `<s class="was"><bdi>${X(A.money(a.fee))}</bdi></s>`).replace("\u0002", `<b class="free">${X(upper(A.t("order.free")))}</b>`));
        out.push(X(A.t("delivery.promo")));
        return;
      }
      out.push(X(A.t("delivery.line", { area: A.tr(a.name), fee: price(a.fee) })));
      if (a.freeOver != null && a.freeOver !== "") out.push(X(A.t("delivery.freeLine", { area: A.tr(a.name), amount: price(a.freeOver) })));
    });
    return out;
  }

  const star = (cls = "orn") => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1l2.6 4.7L19.8 4.2l-1.5 5.2L23 12l-4.7 2.6 1.5 5.2-5.2-1.5L12 23l-2.6-4.7-5.2 1.5 1.5-5.2L1 12l4.7-2.6L4.2 4.2l5.2 1.5z"/><circle cx="12" cy="12" r="3.2" fill="var(--orn-hole, #141412)"/></svg>`;
  const rule = () => `<div class="rule"><i></i>${star()}<i></i></div>`;
  const crescent = (cls = "cres") => `<svg class="${cls}" viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M26 4a16 16 0 1 0 10 28.5A14 14 0 1 1 26 4z"/></svg>`;
  const upper = s => String(s).toLocaleUpperCase(A.lang());

  /* schema.org structured data for search engines */
  function jsonLd() {
    const C = A.cat(), b = C.settings.business, url = location.href.split(/[?#]/)[0].replace(/index\.html$/, "");
    const menu = {
      "@type": "Menu", name: A.t("brand.menuTitle"), inLanguage: A.lang(),
      hasMenuSection: C.categories.map(c => ({
        "@type": "MenuSection", name: A.tr(c.name), description: A.tr(c.intro),
        hasMenuItem: C.dishes.filter(d => d.category === c.id).map(d => ({
          "@type": "MenuItem", name: A.tr(d.name), description: A.tr(d.desc) || undefined,
          offers: items(d).map(i => ({ "@type": "Offer", name: A.tr(i.size) || undefined, price: String(i.price), priceCurrency: C.settings.currency || "JOD",
            availability: off(i) ? "https://schema.org/OutOfStock" : "https://schema.org/InStock" }))
        }))
      }))
    };
    return { "@context": "https://schema.org", "@type": "Restaurant", name: "Al Jalilah – " + (b.tagline || "Arabian Hospitality"), url,
      image: new URL("assets/al-jalilah-logo.png", url).href, telephone: b.phone, servesCuisine: ["Jordanian", "Arabic", "Middle Eastern"],
      address: { "@type": "PostalAddress", addressLocality: "Amman", addressCountry: "JO" }, priceRange: "JOD",
      sameAs: b.instagram ? ["https://www.instagram.com/" + b.instagram.replace(/^@/, "") + "/"] : undefined,
      acceptsReservations: false, hasMenu: menu };
  }

  root.JR = { price, label, sections, items, grid, list, section, giftLead, contactLines, deliveryLines, star, rule, crescent, upper, jsonLd };
})(window);
