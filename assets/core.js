/* =====================================================================
   AL JALILAH – shared front-end core
   • loads the live catalog (Google backend) with an instant offline copy
   • 8+ languages, RTL for Arabic, language switcher
   • cart (kept in this browser only), money formatting, API calls
   ===================================================================== */
(function (root) {
  "use strict";
  const CFG = root.AJ_CONFIG || {};
  const API = (CFG.api || "").trim();
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------------- catalog ---------------- */
  let CAT = null; const subs = [];
  function idx() {
    CAT._cat = {}; CAT._dish = {}; CAT._item = {};
    CAT.categories.forEach(c => CAT._cat[c.id] = c);
    CAT.dishes.forEach(d => { CAT._dish[d.id] = d; d._items = []; });
    CAT.items.forEach(i => { CAT._item[i.id] = i; if (CAT._dish[i.dish]) CAT._dish[i.dish]._items.push(i); });
    CAT.dishes.forEach(d => d._items.sort((a, b) => (a.order || 0) - (b.order || 0)));
  }
  function use(c, source) {
    if (!c || !c.items) return false;
    if (CAT && CAT.version === c.version && source !== "static") return false;
    if (CAT && CAT.ui && c.ui) Object.keys(CAT.ui).forEach(k => { if (!c.ui[k]) c.ui[k] = CAT.ui[k]; });   // never lose a text the newer catalog lacks
    CAT = c; CAT._source = source; idx(); applyLang(); subs.forEach(f => f(CAT, source));
    return true;
  }
  async function fetchJSON(url, opt = {}, ms = 15000) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try { const r = await fetch(url, Object.assign({ signal: ctl.signal }, opt)); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
    finally { clearTimeout(t); }
  }
  /* a page that stays open keeps checking for dashboard changes (delivery fee, promotion, prices, texts):
     when the tab comes back into view, and every 3 minutes while it is visible. Pages are told with source "refresh". */
  let watching = false, lastCheck = 0, checking = false;
  async function refreshLive(force) {
    if (!API || checking || document.hidden || (!force && Date.now() - lastCheck < 30000)) return false;
    checking = true; lastCheck = Date.now();
    try {
      const c = await fetchJSON(API + "?action=catalog", { cache: "no-store" }, 20000);
      if (c && c.ok !== false && c.items) { LS.set("aj.cat", c); if (CAT) delete CAT._liveError; return use(c, "refresh") || (CAT._source = "live", false); }
    } catch (e) { } finally { checking = false; }
    return false;
  }
  function watchLive() {
    if (watching) return; watching = true;
    if (!CAT || CAT._source !== "live") setTimeout(() => refreshLive(true), 8000);      // the first request failed: try again soon
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshLive(); });
    root.addEventListener("focus", () => refreshLive());
    root.addEventListener("pageshow", e => { if (e.persisted) refreshLive(true); });     // back/forward cache
    setInterval(() => refreshLive(true), 180000);
  }
  async function loadCatalog(onChange) {
    if (onChange) subs.push(onChange);
    const cached = LS.get("aj.cat", null);
    if (cached && cached.items) use(cached, "cache");
    else { try { use(await fetchJSON("data/catalog.json", { cache: "no-cache" }), "static"); } catch (e) { } }
    if (API) {
      try {
        const live = await fetchJSON(API + "?action=catalog", { cache: "no-store" }, 20000);
        if (live && live.ok !== false && live.items) { LS.set("aj.cat", live); use(live, "live") || (CAT._source = "live"); }
      } catch (e) { if (CAT) CAT._liveError = true; }
      watchLive();
    }
    return CAT;
  }
  const cat = () => CAT;
  const live = () => !!(API && CAT && CAT._source === "live");

  /* ---------------- language ---------------- */
  const qs = new URLSearchParams(location.search);
  let WANT = qs.get("lang") || LS.get("aj.lang", null) || "en", LANG = WANT;
  function languages() { return (CAT && CAT.settings.languages) || [{ code: "en", name: "English", dir: "ltr" }]; }
  function langInfo(c) { return languages().find(l => l.code === (c || LANG)) || { code: "en", dir: "ltr", name: "English" }; }
  /* a language that is not (yet) in the catalog falls back to the default, but the wish is kept
     so it applies as soon as the live catalog (with that language) arrives */
  function applyLang() {
    LANG = (CAT && !languages().some(l => l.code === WANT)) ? (CAT.settings.defaultLang || "en") : WANT;
    const info = langInfo(LANG);
    document.documentElement.lang = LANG; document.documentElement.dir = info.dir || "ltr";
  }
  function setLang(code, silent) {
    WANT = code; applyLang();
    if (!silent) { LS.set("aj.lang", code); document.dispatchEvent(new CustomEvent("aj:lang", { detail: LANG })); }
  }
  const lang = () => LANG;
  function tr(map) { if (map == null) return ""; if (typeof map !== "object") return String(map); return map[LANG] || map.en || Object.values(map)[0] || ""; }
  function t(key, vars) {
    const m = (CAT && CAT.ui && CAT.ui[key]) || (window.AJ_UI_FALLBACK && window.AJ_UI_FALLBACK[key]);   // built-in copy only if the live catalog lacks the text
    let s = m ? tr(m) : key;
    if (vars) Object.keys(vars).forEach(k => { s = s.split("{" + k + "}").join(vars[k]); });
    return s;
  }
  function langSwitcher(el) {
    const cur = langInfo();
    el.innerHTML = `<button type="button" class="lang-btn" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(t("lang.label"))}">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>
      <span>${esc(cur.name)}</span><svg class="car" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.4"/></svg></button>
      <ul class="lang-list" role="listbox" hidden>${languages().map(l => `<li role="option" aria-selected="${l.code === LANG}"><button type="button" data-lang="${esc(l.code)}" lang="${esc(l.code)}" dir="${esc(l.dir)}">${esc(l.name)}</button></li>`).join("")}</ul>`;
    const btn = el.querySelector(".lang-btn"), list = el.querySelector(".lang-list");
    const close = () => { list.hidden = true; btn.setAttribute("aria-expanded", "false"); };
    btn.onclick = e => { e.stopPropagation(); const o = list.hidden; list.hidden = !o; btn.setAttribute("aria-expanded", String(o)); if (o) list.querySelector("[aria-selected=true] button")?.focus(); };
    list.onclick = e => { const b = e.target.closest("[data-lang]"); if (b) { close(); setLang(b.dataset.lang); } };
    list.onkeydown = e => { if (e.key === "Escape") { close(); btn.focus(); } };
    document.addEventListener("click", e => { if (!el.contains(e.target)) close(); });
  }

  /* ---------------- money & units ---------------- */
  function num(n) {
    const v = Math.round(Number(n) * 1000) / 1000;
    return Number.isInteger(v) ? String(v) : (Math.round(v * 100) === v * 100 ? v.toFixed(2) : v.toFixed(3));
  }
  function money(n) { return LANG === "ar" ? `${num(n)} ${t("cur")}` : `${t("cur")} ${num(n)}`; }
  const unitName = u => t("unit." + u);
  const per = u => t("per", { unit: unitName(u) });
  function qtyText(item, q) { return `${num(q)} × ${unitName(item.unit)}`; }

  /* ---------------- images ---------------- */
  function img(name, size) {
    if (!name) return "";
    if (/^https:\/\//.test(name)) return name;
    const dir = size === "t" ? "t" : "w";
    if (/\.(jpe?g|png|webp)$/i.test(name)) return `img/${dir}/${name}`;           // dashboard uploads in JPEG/PNG keep their extension
    return `img/${dir}/${name}.webp`;
  }

  /* ---------------- cart ---------------- */
  let CART = LS.get("aj.cart", []);
  const cartSubs = [];
  function cart() { return CART.slice(); }
  function saveCart() { LS.set("aj.cart", CART); cartSubs.forEach(f => f(CART)); }
  function onCart(f) { cartSubs.push(f); }
  function cartQty(id) { const r = CART.find(x => x.id === id); return r ? r.qty : 0; }
  function setQty(id, q) {
    const it = CAT && CAT._item[id];
    q = Math.round(Number(q) * 1000) / 1000;
    CART = CART.filter(x => x.id !== id);
    if (it && q > 0) CART.push({ id, qty: q });
    saveCart();
  }
  function addQty(id, q) { setQty(id, cartQty(id) + q); }
  function clearCart() { CART = []; saveCart(); }
  function pruneCart() {
    if (!CAT) return;
    const before = CART.length;
    CART = CART.filter(r => { const it = CAT._item[r.id]; return it && it.active !== false && it.orderable !== false && it.unit !== "tbc"; });
    if (CART.length !== before) saveCart();
  }

  /* ---------------- API ---------------- */
  async function post(body, ms) {
    if (!API) throw new Error("NOT_CONNECTED");
    return fetchJSON(API, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) }, ms || 45000);
  }
  async function get(params, ms) {
    if (!API) throw new Error("NOT_CONNECTED");
    return fetchJSON(API + "?" + new URLSearchParams(params), {}, ms || 20000);
  }

  /* ---------------- misc ---------------- */
  function toast(msg) {
    let el = document.getElementById("toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.textContent = msg; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2400);
  }
  function waLink(text) {
    const n = String((CAT && CAT.settings.business.whatsapp) || "").replace(/[^\d]/g, "");
    return "https://wa.me/" + n + (text ? "?text=" + encodeURIComponent(text) : "");
  }
  function pdfUrl() { return `pdf/Al-Jalilah-Ramadan-Menu-${LANG.toUpperCase()}.pdf`; }
  function todayAmman() {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Amman", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  }
  /* current Jordan wall-clock time "YYYY-MM-DD HH:mm" (used for the advance-notice rule) */
  function nowAmman() {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Amman", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map(x => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
  }

  applyLang();
  root.AJ = { CFG, API, LS, esc, loadCatalog, refreshLive, cat, live, lang, setLang, languages, langInfo, tr, t, langSwitcher,
    num, money, unitName, per, qtyText, img, cart, cartQty, setQty, addQty, clearCart, pruneCart, onCart,
    post, get, toast, waLink, pdfUrl, todayAmman, nowAmman };
})(window);
