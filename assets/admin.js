/* Al Jalilah – private admin dashboard.
   All data lives in the owner's Google Sheet; every action is checked by the
   server with the admin session (password in Script Properties, never here). */
(function () {
  "use strict";
  const A = AJ, E = A.esc, $ = s => document.querySelector(s);
  const ST = { new: "New", review: "Under Review", confirmed: "Confirmed", preparing: "Preparing", out: "Out for Delivery", completed: "Completed", cancelled: "Cancelled" };
  const UNITS = ["tray", "kg", "lamb", "shoulder", "leg", "pair", "chicken", "pot", "box", "meal", "tbc"];
  let token = sessionStorage.getItem("aj.admin") || "", D = null, tab = location.hash.slice(1) || "orders", filter = { status: "", q: "" }, poll = null, seenNew = 0;

  const toast = m => { let el = $("#toastA"); el.textContent = m; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2600); };
  const langs = () => (D ? D.catalog.settings.languages : []).map(l => l.code);
  const money = n => "JOD " + Number(n || 0).toFixed(3);
  const en = m => (m && typeof m === "object") ? (m.en || Object.values(m)[0] || "") : (m || "");

  async function api(op, extra = {}, btn) {
    if (!A.API) throw new Error("The backend URL is not set in config.js yet.");
    if (btn) btn.disabled = true;
    try {
      const r = await A.post(Object.assign({ action: "admin", op, token }, extra), 90000);
      if (r.error === "AUTH") { logout(true); throw new Error("Your session has ended. Please sign in again."); }
      if (!r.ok) throw new Error(r.message || r.error || "Something went wrong");
      return r;
    } finally { if (btn) btn.disabled = false; }
  }
  const run = (fn) => async (...a) => { try { await fn(...a); } catch (e) { alert(e.message || String(e)); } };

  /* ---------------- login ---------------- */
  function loginView(msg) {
    $("#app").innerHTML = `<form class="login" id="lf"><img src="assets/al-jalilah-logo-gold.png" alt="Al Jalilah"><h1 style="font-family:var(--serif);font-weight:500">Owner dashboard</h1>
      ${A.API ? "" : `<div class="err2">The backend is not connected yet: add the Apps Script URL to config.js.</div>`}
      <input class="in2" type="password" id="pw" placeholder="Password" autocomplete="current-password" required>
      <button class="bt g" style="width:100%;padding:12px">Sign in</button>${msg ? `<div class="err2">${E(msg)}</div>` : ""}
      <p class="muted" style="margin-top:12px">This page is private. Orders, prices and codes are only visible after signing in.</p></form>`;
    $("#lf").onsubmit = async e => {
      e.preventDefault(); const b = e.target.querySelector("button"); b.disabled = true;
      try { const r = await A.post({ action: "admin", op: "login", password: $("#pw").value }, 30000);
        if (!r.ok) return loginView(r.error === "WRONG_PASSWORD" ? "Wrong password." : (r.message || r.error));
        token = r.token; sessionStorage.setItem("aj.admin", token); await load(); }
      catch (err) { loginView(err.message === "NOT_CONNECTED" ? "Backend not connected." : "Could not reach the server. Try again."); }
    };
    $("#pw") && $("#pw").focus();
  }
  function logout(silent) { if (!silent && token) A.post({ action: "admin", op: "logout", token }).catch(() => { }); token = ""; sessionStorage.removeItem("aj.admin"); clearInterval(poll); loginView(silent ? "Please sign in again." : ""); }

  async function load() {
    D = await api("data");
    seenNew = D.orders.filter(o => o.status === "new").length;
    render();
    clearInterval(poll);
    poll = setInterval(run(async () => { const r = await api("orders"); const nn = r.orders.filter(o => o.status === "new").length; if (nn > seenNew) toast("New order received"); seenNew = nn; D.orders = r.orders; if (tab === "orders" && !document.querySelector(".ord2[open]") && !$(".modal")) body(); else tabs(); }), 60000);
  }

  /* ---------------- frame ---------------- */
  function render() {
    $("#app").innerHTML = `<header class="top"><img src="assets/al-jalilah-logo-gold.png" alt=""><div class="t">Al Jalilah · Dashboard</div>
      <a href="index.html" target="_blank" style="color:var(--gold2);font-size:12px">Open menu ↗</a><button id="lo">Sign out</button></header>
      <nav class="tabsA" id="tabs"></nav><main class="wrapA" id="body"></main>`;
    $("#lo").onclick = () => logout(false);
    tabs(); body();
  }
  function tabs() {
    const nNew = D.orders.filter(o => o.status === "new").length;
    $("#tabs").innerHTML = [["orders", "Orders" + (nNew ? `<span class="b">${nNew}</span>` : "")], ["menu", "Menu & prices"], ["discounts", "Promo codes"], ["texts", "Languages & texts"], ["settings", "Settings"]]
      .map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("");
    $("#tabs").onclick = e => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; history.replaceState(null, "", "#" + tab); tabs(); body(); } };
  }
  function body() { ({ orders, menu, discounts, texts, settings })[tab](); }

  /* ---------------- orders ---------------- */
  function orders() {
    const q = filter.q.toLowerCase();
    const list = D.orders.filter(o => (!filter.status || o.status === filter.status) && (!q || [o.ref, o.invoiceNo, o.customer && o.customer.name, o.customer && o.customer.phone].join(" ").toLowerCase().includes(q)));
    const counts = {}; D.orders.forEach(o => counts[o.status] = (counts[o.status] || 0) + 1);
    $("#body").innerHTML = `<div class="card2"><div class="row2"><select id="fs"><option value="">All statuses (${D.orders.length})</option>${Object.keys(ST).map(s => `<option value="${s}" ${filter.status === s ? "selected" : ""}>${ST[s]} (${counts[s] || 0})</option>`).join("")}</select>
      <input class="in2" id="fq" placeholder="Search reference, name or phone" value="${E(filter.q)}" style="flex:1;min-width:200px"><button class="bt l" id="rf">Refresh</button></div>
      <p class="muted" style="margin-top:8px">New orders also arrive by email with the PDF invoice. This list refreshes every minute. The full record is in your Google Sheet (tab “Orders”).</p></div>
      ${list.length ? list.map(orderRow).join("") : `<div class="card2 muted">No orders yet.</div>`}`;
    $("#fs").onchange = e => { filter.status = e.target.value; orders(); };
    $("#fq").oninput = e => { filter.q = e.target.value; clearTimeout(orders.t); orders.t = setTimeout(() => { orders(); const f = $("#fq"); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }, 300); };
    $("#rf").onclick = run(async e => { const r = await api("orders", {}, e.target); D.orders = r.orders; tabs(); orders(); });
    $("#body").onclick = run(orderClick);
    $("#body").onchange = run(async e => {
      const s = e.target.closest("[data-status]"); if (!s) return;
      await api("setStatus", { ref: s.dataset.status, status: s.value }, s);
      const o = D.orders.find(x => x.ref === s.dataset.status); o.status = s.value; toast(`${o.ref}: ${ST[s.value]}`); tabs();
    });
  }
  function orderRow(o) {
    const c = o.customer || {}, q = o.quote || { lines: [], delivery: {} }, d = q.delivery || {};
    const wa = String(c.whatsapp || c.phone || "").replace(/[^\d]/g, "").replace(/^0/, "962");
    return `<details class="ord2"><summary><div><b>${E(o.ref)}</b><div class="muted">${E(o.createdAt)}</div></div>
      <div><b>${E(c.name)}</b><div class="muted">${E(c.phone)} · ${E(en(c.areaName) || c.area)} – ${E(c.neighborhood)}</div></div>
      <div><b>${money(q.total)}</b>${d.tbc ? `<div class="muted">+ delivery TBC</div>` : ""}</div><div><span class="pill ${E(o.status)}">${E(ST[o.status] || o.status)}</span></div></summary>
      <div class="bd2"><div class="grid2">
        <div class="kv">${o.invoiceNo && o.invoiceNo !== o.ref ? `<div><b>Invoice</b>${E(o.invoiceNo)}</div>` : ""}<div><b>Language</b>${E(o.lang)}</div><div><b>Delivery date</b>${E(c.date)} ${E(c.time || "")}</div>
          <div><b>Address</b>${E(c.address)}</div><div><b>WhatsApp</b>${E(c.whatsapp || "—")}</div>${c.notes ? `<div><b>Notes</b>${E(c.notes)}</div>` : ""}
          ${o.gift ? `<div><b>Gift</b>${E(en(o.gift.title))}</div>` : ""}</div>
        <div><table class="tb">${q.lines.map(l => `<tr><td>${E(l.qty)} × ${E(en(l.name))} – ${E(en(l.size))}</td><td style="text-align:end">${money(l.total)}</td></tr>`).join("")}
          <tr><td>Subtotal</td><td style="text-align:end">${money(q.subtotal)}</td></tr>
          ${q.discount ? `<tr><td>Code ${E(q.discount.code)}</td><td style="text-align:end">−${money(q.discount.amount)}</td></tr>` : ""}
          <tr><td>Delivery</td><td style="text-align:end">${d.free ? "Free" : d.tbc ? "To be confirmed" : money(d.fee)}</td></tr>
          <tr><td><b>Total</b></td><td style="text-align:end"><b>${money(q.total)}</b></td></tr></table></div>
        <div class="kv"><div><b>Status</b><select data-status="${E(o.ref)}">${Object.keys(ST).map(s => `<option value="${s}" ${s === o.status ? "selected" : ""}>${ST[s]}</option>`).join("")}</select></div>
          <div><b>Email</b>${E(o.emailStatus || "—")}</div><div><b>WhatsApp alert</b>${E(o.whatsappStatus || "—")}</div>
          <div class="row2" style="margin-top:8px"><button class="bt" data-pdf="${E(o.ref)}">Invoice PDF</button>
            <a class="bt l" target="_blank" rel="noopener" href="invoice.html?ref=${encodeURIComponent(o.ref)}&k=${encodeURIComponent(o.viewKey || "")}">Customer invoice ↗</a>
            ${wa ? `<a class="bt l" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent("Al Jalilah – " + o.ref)}">WhatsApp customer</a>` : ""}
            <button class="bt l" data-resend="${E(o.ref)}">Resend email</button></div>
          <details style="margin-top:8px"><summary class="muted">History</summary><pre style="white-space:pre-wrap;font-size:12px">${E(o.log || "")}</pre></details></div></div></div></details>`;
  }
  async function orderClick(e) {
    const p = e.target.closest("[data-pdf]");
    if (p) { const r = await api("invoicePdf", { ref: p.dataset.pdf }, p); downloadB64(r.base64, r.filename, "application/pdf"); return; }
    const rs = e.target.closest("[data-resend]");
    if (rs && confirm("Send the order email (and WhatsApp alert, if set up) again?")) { const r = await api("resend", { ref: rs.dataset.resend }, rs); toast("Done: " + JSON.stringify(r.result)); }
  }
  function downloadB64(b64, name, type) {
    const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([u], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  /* ---------------- generic editor ---------------- */
  function modal(title, fields, rec, onSave, extraBtns = "") {
    const w = document.createElement("div"); w.className = "modal";
    const f = (fd) => {
      const v = rec[fd.k], id = "m-" + fd.k;
      let inp;
      if (fd.type === "i18n") inp = `<div class="i18n">${langs().map(l => `<div><span>${l}</span>${fd.long ? `<textarea data-k="${fd.k}" data-l="${l}" dir="${l === "ar" ? "rtl" : "auto"}">${E((v || {})[l] || "")}</textarea>` : `<input class="in2" data-k="${fd.k}" data-l="${l}" dir="${l === "ar" ? "rtl" : "auto"}" value="${E((v || {})[l] || "")}">`}</div>`).join("")}</div>`;
      else if (fd.type === "bool") inp = `<label class="sw"><input type="checkbox" data-k="${fd.k}" ${v !== false && v !== "" && v != null ? "checked" : ""}> ${E(fd.on || "Yes")}</label>`;
      else if (fd.type === "select") inp = `<select data-k="${fd.k}" id="${id}">${fd.opts.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${E(val)}" ${String(v) === String(val) ? "selected" : ""}>${E(lab)}</option>`; }).join("")}</select>`;
      else if (fd.type === "image") inp = `<div class="row2"><input class="in2" data-k="${fd.k}" id="${id}" value="${E(v || "")}" style="flex:1" placeholder="image name or https://… (empty = elegant text placeholder)"><label class="bt l">Upload photo<input type="file" accept="image/*" hidden data-up="${fd.k}"></label></div>
        <div id="pv-${fd.k}" style="margin-top:6px">${v ? `<img class="thumb" style="width:120px;height:80px" src="${E(A.img(v, "t"))}">` : ""}</div>`;
      else if (fd.type === "textarea") inp = `<textarea data-k="${fd.k}" id="${id}">${E(v == null ? "" : v)}</textarea>`;
      else inp = `<input class="in2" data-k="${fd.k}" id="${id}" type="${fd.type || "text"}" ${fd.step ? `step="${fd.step}"` : ""} value="${E(v == null ? "" : v)}" ${fd.ro ? "readonly" : ""}>`;
      return `<div class="f2 ${fd.full || fd.type === "i18n" ? "full" : ""}"><label for="${id}">${E(fd.label)}</label>${inp}${fd.hint ? `<div class="hint">${E(fd.hint)}</div>` : ""}</div>`;
    };
    w.innerHTML = `<div class="box" role="dialog" aria-modal="true"><h2>${E(title)}</h2><div class="fg">${fields.map(f).join("")}</div><div id="merr"></div>
      <div class="row2" style="margin-top:14px">${extraBtns}<span class="sp"></span><button class="bt l" data-x>Cancel</button><button class="bt g" data-save>Save</button></div></div>`;
    document.body.appendChild(w);
    const close = () => w.remove();
    w.addEventListener("click", e => { if (e.target === w || e.target.closest("[data-x]")) close(); });
    w.addEventListener("change", run(async e => {
      const up = e.target.closest("[data-up]"); if (!up || !up.files[0]) return;
      const k = up.dataset.up; $("#pv-" + k).innerHTML = `<span class="muted">Uploading…</span>`;
      const { data, mime } = await compress(up.files[0]);
      const r = await api("uploadImage", { name: up.files[0].name, mime, data });
      w.querySelector(`[data-k="${k}"]`).value = r.url; $("#pv-" + k).innerHTML = `<img class="thumb" style="width:120px;height:80px" src="${E(r.url)}">`;
    }));
    w.querySelector("[data-save]").onclick = async e => {
      const out = Object.assign({}, rec);
      fields.forEach(fd => {
        if (fd.ro) return;
        if (fd.type === "i18n") { out[fd.k] = {}; w.querySelectorAll(`[data-k="${fd.k}"][data-l]`).forEach(i => { if (i.value.trim()) out[fd.k][i.dataset.l] = i.value.trim(); }); return; }
        const el = w.querySelector(`[data-k="${fd.k}"]`); if (!el) return;
        if (fd.type === "bool") out[fd.k] = el.checked;
        else if (fd.type === "number") out[fd.k] = el.value === "" ? "" : Number(el.value);
        else out[fd.k] = el.value.trim();
      });
      try { e.target.disabled = true; await onSave(out); close(); } catch (err) { $("#merr").innerHTML = `<div class="err2">${E(err.message)}</div>`; } finally { e.target.disabled = false; }
    };
    return w;
  }
  async function compress(file) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("This file is not an image")); i.src = URL.createObjectURL(file); });
    const s = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement("canvas");
    c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    let url = c.toDataURL("image/webp", 0.8), mime = "image/webp";
    if (!url.startsWith("data:image/webp")) { url = c.toDataURL("image/jpeg", 0.82); mime = "image/jpeg"; }
    return { data: url.split(",")[1], mime };
  }
  async function refreshCatalog() { const r = await api("data"); D = r; }

  /* ---------------- menu ---------------- */
  const catFields = [{ k: "id", label: "ID", ro: true }, { k: "number", label: "Number" }, { k: "order", label: "Sort order", type: "number" },
    { k: "minQty", label: "Minimum quantity for this category (0 = none)", type: "number", hint: "e.g. 40 for charity meals (any combination)" },
    { k: "active", label: "Shown", type: "bool", on: "Show this category" }, { k: "image", label: "Photo", type: "image" },
    { k: "name", label: "Name", type: "i18n" }, { k: "short", label: "Short name (navigation)", type: "i18n" }, { k: "intro", label: "Introduction", type: "i18n", long: true }];
  const dishFields = (isNew) => [{ k: "id", label: "ID (letters, numbers, dashes)", ro: !isNew }, { k: "category", label: "Category", type: "select", opts: D.catalog.categories.map(c => [c.id, en(c.name)]) },
    { k: "order", label: "Sort order", type: "number" }, { k: "active", label: "Shown", type: "bool", on: "Show this dish" }, { k: "image", label: "Photo", type: "image", full: true },
    { k: "name", label: "Dish name", type: "i18n" }, { k: "desc", label: "Description (order page)", type: "i18n", long: true },
    { k: "section", label: "Menu section heading (optional, e.g. Mandi)", type: "i18n" }, { k: "column", label: "Price-table column (optional, “top|main”) – leave empty for a simple list", type: "i18n" }];
  const itemFields = (isNew) => [{ k: "id", label: "ID", ro: !isNew }, { k: "price", label: "Price (JOD)", type: "number", step: "0.001" },
    { k: "unit", label: "Price unit", type: "select", opts: UNITS.map(u => [u, u === "tbc" ? "tbc – unit to be confirmed (not orderable)" : u]) },
    { k: "order", label: "Sort order", type: "number" }, { k: "minQty", label: "Minimum quantity", type: "number", step: "any" }, { k: "step", label: "Quantity step", type: "number", step: "any", hint: "e.g. 0.5 for half kilos" },
    { k: "maxQty", label: "Maximum quantity", type: "number", step: "any" }, { k: "active", label: "Shown", type: "bool", on: "Show on menu" },
    { k: "available", label: "Available", type: "bool", on: "Available today (untick = sold out)" }, { k: "orderable", label: "Online ordering", type: "bool", on: "Can be ordered online" },
    { k: "weightRange", label: "Weighed item", type: "bool", on: "Final weight confirmed after weighing" }, { k: "flag", label: "Internal flag", hint: "UNIT_TO_CONFIRM = waiting for your confirmation" },
    { k: "size", label: "Size / option", type: "i18n" }, { k: "note", label: "Customer note (optional)", type: "i18n" }];

  function menu() {
    const C = D.catalog, flagged = C.items.filter(i => i.flag);
    $("#body").innerHTML = `${flagged.length ? `<div class="card2" style="border-color:#e0b25e;background:#fff8ea"><h2>Needs your confirmation</h2>${flagged.map(i => { const d = C.dishes.find(x => x.id === i.dish);
      return `<div class="row2" style="padding:4px 0"><span class="pill flag">${E(i.flag)}</span><b>${E(en(d && d.name))} – ${E(en(i.size))}</b><span>JOD ${E(i.price)} · unit: ${E(i.unit)}</span><button class="bt l" data-item="${E(i.id)}">Edit</button></div>`; }).join("")}
      <p class="muted">Customers cannot order these online yet (they are asked to contact you). Set the correct unit, tick “Can be ordered online” and clear the flag when confirmed.</p></div>` : ""}
      <div class="card2"><div class="row2"><input class="in2" id="mq" placeholder="Find a dish…" style="flex:1"><button class="bt" id="addDish">+ Add dish</button></div>
      <p class="muted" style="margin-top:6px">Change a price and press Enter (or click away) to save it. Prices on past orders never change.</p></div>
      ${C.categories.map(c => `<div class="card2" data-cat="${E(c.id)}"><h2>${E(c.number || "")} ${E(en(c.name))} ${c.active === false ? `<span class="pill">hidden</span>` : ""}${c.minQty ? `<span class="pill">min ${E(c.minQty)}</span>` : ""}<span class="sp"></span><button class="bt l" data-cate="${E(c.id)}">Edit category</button></h2>
        ${C.dishes.filter(d => d.category === c.id).map(d => dishBlock(d)).join("") || `<p class="muted">No dishes.</p>`}</div>`).join("")}`;
    $("#mq").oninput = e => { const q = e.target.value.toLowerCase(); document.querySelectorAll(".dish2").forEach(el => el.style.display = el.textContent.toLowerCase().includes(q) ? "" : "none"); };
    $("#body").onclick = run(menuClick);
    $("#body").onchange = run(async e => {
      const p = e.target.closest("[data-price]");
      if (p) { const v = Number(p.value); if (!(v >= 0) || p.value === "") { alert("Enter a valid price"); return; }
        const it = D.catalog.items.find(i => i.id === p.dataset.price); if (Number(it.price) === v) return;
        if (!confirm(`Change the price of “${en(D.catalog.dishes.find(d => d.id === it.dish).name)} – ${en(it.size)}” from JOD ${it.price} to JOD ${v}?`)) { p.value = it.price; return; }
        await api("saveItem", { record: { id: it.id, dish: it.dish, price: v } }, p); it.price = v; toast("Price saved – the menu updates within a minute"); return; }
      const av = e.target.closest("[data-avail]");
      if (av) { const it = D.catalog.items.find(i => i.id === av.dataset.avail); await api("saveItem", { record: { id: it.id, dish: it.dish, available: av.checked } }, av); it.available = av.checked; toast(av.checked ? "Available" : "Marked sold out"); }
    });
  }
  function dishBlock(d) {
    const its = D.catalog.items.filter(i => i.dish === d.id);
    return `<div class="dish2"><div class="hd">${d.image ? `<img class="thumb" src="${E(A.img(d.image, "t"))}" alt="">` : `<div class="thumb"></div>`}<span class="nm">${E(en(d.name))}</span>
      ${d.active === false ? `<span class="pill">hidden</span>` : ""}<span class="sp"></span><button class="bt l" data-dish="${E(d.id)}">Edit dish</button><button class="bt l" data-additem="${E(d.id)}">+ Size/option</button></div>
      <div class="scrollx"><table class="tb" style="margin-top:6px"><tr><th>Size / option</th><th>Price JOD</th><th>Unit</th><th>Available</th><th></th></tr>
      ${its.map(i => `<tr class="${i.active === false ? "off" : ""}"><td>${E(en(i.size))} ${i.flag ? `<span class="pill flag">${E(i.flag)}</span>` : ""}${i.active === false ? ` <span class="pill">hidden</span>` : ""}</td>
        <td><input class="in2 price-in" type="number" step="0.001" min="0" data-price="${E(i.id)}" value="${E(i.price)}"></td><td>${E(i.unit)}</td>
        <td><label class="sw"><input type="checkbox" data-avail="${E(i.id)}" ${i.available !== false ? "checked" : ""}></label></td>
        <td style="text-align:end;white-space:nowrap"><button class="bt l" data-item="${E(i.id)}">Edit</button> <button class="bt r" data-delitem="${E(i.id)}">Delete</button></td></tr>`).join("")}</table></div></div>`;
  }
  const slug = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[^\w\s.-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 50);
  async function menuClick(e) {
    const C = D.catalog, b = e.target.closest("button"); if (!b) return;
    if (b.dataset.cate) { const c = C.categories.find(x => x.id === b.dataset.cate);
      modal("Edit category", catFields, c, async r => { await api("saveCategory", { record: r }); Object.assign(c, r); menu(); toast("Saved"); }); }
    else if (b.dataset.dish) { const d = C.dishes.find(x => x.id === b.dataset.dish);
      modal("Edit dish", dishFields(false), d, async r => { await api("saveDish", { record: r }); Object.assign(d, r); menu(); toast("Saved"); },
        `<button class="bt r" id="deld">Delete dish</button>`);
      $("#deld").onclick = run(async () => { if (!confirm("Delete this dish and all its sizes? Past orders are not affected.")) return; await api("deleteDish", { id: d.id }); C.dishes = C.dishes.filter(x => x.id !== d.id); C.items = C.items.filter(i => i.dish !== d.id); $(".modal").remove(); menu(); toast("Dish deleted"); }); }
    else if (b.id === "addDish") {
      modal("Add dish", dishFields(true), { category: C.categories[0].id, active: true, order: C.dishes.length + 1, name: {} }, async r => {
        r.id = slug(r.id || en(r.name)); if (!r.id) throw new Error("Enter at least the English name"); if (C.dishes.some(x => x.id === r.id)) throw new Error("This ID already exists");
        await api("saveDish", { record: r }); C.dishes.push(r); menu(); toast("Dish added – now add its sizes and prices"); }); }
    else if (b.dataset.item) { const it = C.items.find(x => x.id === b.dataset.item);
      modal("Edit size / price", itemFields(false), it, async r => { if (!(Number(r.price) >= 0)) throw new Error("Enter a price"); await api("saveItem", { record: r }); Object.assign(it, r); menu(); toast("Saved"); }); }
    else if (b.dataset.additem) { const d = C.dishes.find(x => x.id === b.dataset.additem);
      modal("Add size / option to " + en(d.name), itemFields(true), { dish: d.id, unit: "tray", minQty: 1, step: 1, maxQty: 200, active: true, available: true, orderable: true, weightRange: false, order: C.items.filter(i => i.dish === d.id).length + 1, size: {} }, async r => {
        if (!(Number(r.price) >= 0) || r.price === "") throw new Error("Enter a price");
        r.id = r.id ? slug(r.id) : d.id + "--" + (slug(en(r.size)) || "item-" + Date.now()); if (C.items.some(x => x.id === r.id)) throw new Error("This size already exists for the dish");
        await api("saveItem", { record: r }); C.items.push(r); menu(); toast("Added"); }); }
    else if (b.dataset.delitem) { const it = C.items.find(x => x.id === b.dataset.delitem);
      if (!confirm(`Delete “${en(it.size)}”? Tip: to hide it temporarily, untick “Available” instead.`)) return;
      await api("deleteItem", { id: it.id }, b); C.items = C.items.filter(x => x.id !== it.id); menu(); toast("Deleted"); }
  }

  /* ---------------- discounts ---------------- */
  const TYPES = [["percent", "Percentage off"], ["fixed", "Fixed amount off (JOD)"], ["free_delivery", "Free delivery"], ["offer", "Special offer (percentage on selected items)"]];
  const discFields = (isNew) => [{ k: "code", label: "Code", ro: !isNew, hint: "Customers type this, e.g. RAMADAN10" }, { k: "type", label: "Type", type: "select", opts: TYPES },
    { k: "value", label: "Value (% or JOD)", type: "number", step: "0.001" }, { k: "active", label: "Active", type: "bool", on: "Code can be used" },
    { k: "start", label: "Start date", type: "date" }, { k: "end", label: "End date (inclusive)", type: "date" },
    { k: "minOrder", label: "Minimum order (JOD)", type: "number", step: "0.001" }, { k: "maxDiscount", label: "Maximum discount (JOD)", type: "number", step: "0.001" },
    { k: "maxUses", label: "Usage limit (0 = unlimited)", type: "number" }, { k: "used", label: "Times used", ro: true },
    { k: "scope", label: "Only for (optional)", full: true, hint: "Comma-separated category, dish or item IDs, e.g. mansaf, charity. Empty = whole order." },
    { k: "phones", label: "Only for these customers (optional)", full: true, hint: "Comma-separated phone numbers. Empty = everyone." },
    { k: "campaign", label: "Campaign name (internal)" }, { k: "label", label: "Note (internal)" }];
  function discounts() {
    const today = A.todayAmman();
    const state = d => !d.active ? "Inactive" : (d.end && String(d.end).slice(0, 10) < today) ? "Expired" : (d.start && String(d.start).slice(0, 10) > today) ? "Scheduled" : (Number(d.maxUses) > 0 && Number(d.used) >= Number(d.maxUses)) ? "Used up" : "Live";
    $("#body").innerHTML = `<div class="card2"><h2>Promo codes <span class="sp"></span><button class="bt" id="addD">+ New code</button></h2>
      <p class="muted">Codes are checked on the server: dates, minimum order, usage limit and customer restrictions. Free delivery above JOD 300 in Amman is automatic and needs no code.</p>
      <div class="scrollx"><table class="tb" style="margin-top:10px"><tr><th>Code</th><th>Type</th><th>Value</th><th>Dates</th><th>Min / Max</th><th>Used</th><th>Status</th><th></th></tr>
      ${D.discounts.map(d => `<tr class="${state(d) === "Live" ? "" : "off"}"><td><b>${E(d.code)}</b>${d.campaign ? `<div class="muted">${E(d.campaign)}</div>` : ""}</td><td>${E((TYPES.find(t => t[0] === d.type) || [, d.type])[1])}</td>
        <td>${d.type === "fixed" ? "JOD " + E(d.value) : d.type === "free_delivery" ? "—" : E(d.value) + "%"}</td><td>${E(String(d.start || "").slice(0, 10) || "…")} → ${E(String(d.end || "").slice(0, 10) || "…")}</td>
        <td>${d.minOrder ? "≥ " + E(d.minOrder) : "—"} / ${d.maxDiscount ? "≤ " + E(d.maxDiscount) : "—"}</td><td>${E(d.used || 0)}${Number(d.maxUses) ? " / " + E(d.maxUses) : ""}</td>
        <td><span class="pill">${state(d)}</span></td><td style="white-space:nowrap;text-align:end"><button class="bt l" data-ed="${E(d.code)}">Edit</button> <button class="bt l" data-tg="${E(d.code)}">${d.active ? "Deactivate" : "Activate"}</button> <button class="bt r" data-dl="${E(d.code)}">Delete</button></td></tr>`).join("") || `<tr><td colspan="8" class="muted">No codes yet.</td></tr>`}</table></div></div>`;
    const save = async (r, isNew) => {
      r.code = String(r.code || "").trim().toUpperCase().replace(/\s+/g, ""); if (!/^[A-Z0-9_-]{3,30}$/.test(r.code)) throw new Error("Use 3–30 letters/numbers for the code");
      if (isNew && D.discounts.some(x => x.code === r.code)) throw new Error("This code already exists");
      if (r.type !== "free_delivery" && !(Number(r.value) > 0)) throw new Error("Enter a value");
      if (r.start && r.end && r.end < r.start) throw new Error("The end date is before the start date");
      await api("saveDiscount", { record: r }); const r2 = await api("data"); D = r2; discounts(); tabs(); toast("Code saved");
    };
    $("#addD").onclick = () => modal("New promo code", discFields(true), { type: "percent", active: true, used: 0, maxUses: 0 }, r => save(r, true));
    $("#body").onclick = run(async e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.ed) { const d = D.discounts.find(x => x.code === b.dataset.ed); const rec = Object.assign({}, d, { start: String(d.start || "").slice(0, 10), end: String(d.end || "").slice(0, 10) }); modal("Edit " + d.code, discFields(false), rec, r => save(r, false)); }
      if (b.dataset.tg) { const d = D.discounts.find(x => x.code === b.dataset.tg); await api("saveDiscount", { record: { code: d.code, type: d.type, value: d.value, active: !d.active } }, b); d.active = !d.active; discounts(); toast(d.active ? "Activated" : "Deactivated"); }
      if (b.dataset.dl && confirm("Delete code " + b.dataset.dl + "?")) { await api("deleteDiscount", { code: b.dataset.dl }, b); D.discounts = D.discounts.filter(x => x.code !== b.dataset.dl); discounts(); toast("Deleted"); }
    });
  }

  /* ---------------- languages & texts ---------------- */
  let tl = "ar", tq = "", onlyMissing = false;
  function texts() {
    const ui = D.catalog.ui, L = D.catalog.settings.languages, keys = Object.keys(ui).sort();
    const missing = l => keys.filter(k => !(ui[k] || {})[l]).length;
    const rows = keys.filter(k => (!tq || (k + " " + Object.values(ui[k] || {}).join(" ")).toLowerCase().includes(tq.toLowerCase())) && (!onlyMissing || !(ui[k] || {})[tl]));
    $("#body").innerHTML = `<div class="card2"><h2>Languages</h2><table class="tb"><tr><th>Code</th><th>Name</th><th>Direction</th><th>Missing website texts</th></tr>
      ${L.map(l => `<tr><td>${E(l.code)}</td><td>${E(l.name)}</td><td>${E(l.dir)}</td><td>${missing(l.code) ? `<span class="pill flag">${missing(l.code)}</span>` : "✓"}</td></tr>`).join("")}</table>
      <h3>Add a language</h3><div class="row2"><input class="in2" id="lc" placeholder="Code, e.g. de" style="width:120px" maxlength="3"><input class="in2" id="ln" placeholder="Name, e.g. Deutsch"><select id="ld"><option value="ltr">Left to right</option><option value="rtl">Right to left</option></select><button class="bt" id="addL">Add language</button></div>
      <p class="muted" style="margin-top:6px">The new language appears in the language menu straight away. Missing texts show in English until you translate them below, and dish names in “Menu & prices”.</p></div>
      <div class="card2"><h2>Website texts</h2><div class="row2"><label>Translate into <select id="tl">${L.filter(l => l.code !== "en").map(l => `<option value="${l.code}" ${l.code === tl ? "selected" : ""}>${E(l.name)}</option>`).join("")}</select></label>
        <input class="in2" id="tq" placeholder="Search texts" value="${E(tq)}" style="flex:1;min-width:180px"><label class="sw"><input type="checkbox" id="om" ${onlyMissing ? "checked" : ""}> Only missing</label></div>
      <p class="muted" style="margin:6px 0">Edit a box and click away to save. Words in {braces} are filled in automatically – keep them.</p>
      <div class="scrollx"><table class="tb"><tr><th style="width:22%">Key</th><th style="width:36%">English</th><th>${E((L.find(l => l.code === tl) || {}).name || tl)}</th></tr>
      ${rows.map(k => `<tr><td class="muted" style="font-size:12px">${E(k)}</td><td><textarea data-en="${E(k)}" style="min-height:44px">${E((ui[k] || {}).en || "")}</textarea></td>
        <td><textarea data-tr="${E(k)}" dir="${(L.find(l => l.code === tl) || {}).dir || "ltr"}" style="min-height:44px">${E((ui[k] || {})[tl] || "")}</textarea></td></tr>`).join("")}</table></div></div>`;
    $("#tl").onchange = e => { tl = e.target.value; texts(); };
    $("#om").onchange = e => { onlyMissing = e.target.checked; texts(); };
    $("#tq").oninput = e => { tq = e.target.value; clearTimeout(texts.t); texts.t = setTimeout(() => { texts(); const f = $("#tq"); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }, 350); };
    $("#addL").onclick = run(async e => {
      const code = $("#lc").value.trim().toLowerCase(), name = $("#ln").value.trim();
      if (!/^[a-z]{2,3}$/.test(code) || !name) throw new Error("Enter a 2-letter code and a name");
      await api("addLanguage", { code, name, dir: $("#ld").value }, e.target); await refreshCatalog(); tl = code; texts(); toast("Language added");
    });
    $("#body").onchange = run(async e => {
      const ta = e.target.closest("[data-tr],[data-en]"); if (!ta) return;
      const k = ta.dataset.tr || ta.dataset.en, l = ta.dataset.tr ? tl : "en";
      await api("saveUI", { key: k, values: { [l]: ta.value } }, ta); (ui[k] = ui[k] || {})[l] = ta.value; toast("Saved");
    });
  }

  /* ---------------- settings ---------------- */
  function settings() {
    const S = D.catalog.settings, o = S.ordering || {}, del = S.delivery || { areas: [] }, g = S.gift || {}, b = S.business || {}, cfg = D.config || {};
    const charity = D.catalog.categories.find(c => Number(c.minQty) > 1) || D.catalog.categories.find(c => c.id === "charity");
    $("#body").innerHTML = `
      <div class="card2"><h2>Online ordering</h2><div class="row2"><label class="sw"><input type="checkbox" id="open" ${o.open !== false ? "checked" : ""}> Accept online orders</label>
        <label>Owner language (email &amp; your PDF copy) <select id="ol">${S.languages.map(l => `<option value="${l.code}" ${l.code === (o.ownerLang || "en") ? "selected" : ""}>${E(l.name)}</option>`).join("")}</select></label>
        <span class="sp"></span><button class="bt" id="saveO">Save</button></div>
        <p class="muted" style="margin-top:6px">When ordering is off, customers see a message and a WhatsApp button instead of checkout.</p></div>
      <div class="card2"><h2>Delivery areas &amp; fees <span class="sp"></span><button class="bt l" id="addA">+ Area</button></h2>
        <div class="scrollx"><table class="tb"><tr><th>Area</th><th>Fee (JOD)</th><th>Free above (JOD)</th><th>Active</th><th></th></tr>
        ${del.areas.map((a, i) => `<tr><td><b>${E(en(a.name))}</b><div class="muted">${E(a.id)}</div></td><td>${a.fee == null || a.fee === "" ? `<i class="muted">confirmed by phone</i>` : E(a.fee)}</td>
          <td>${a.freeOver == null || a.freeOver === "" ? "—" : "&gt; " + E(a.freeOver)}</td><td>${a.active !== false ? "✓" : "—"}</td><td style="text-align:end"><button class="bt l" data-area="${i}">Edit</button></td></tr>`).join("")}</table></div>
        <p class="muted" style="margin-top:6px">Free delivery applies when the order total after discount is <b>above</b> the amount (e.g. JOD 300.001 or more). Leave the fee empty where it is confirmed by phone.</p></div>
      <div class="card2"><h2>Charity meals</h2><div class="row2">Minimum meals per order (any combination): <input class="in2" id="cmin" type="number" min="0" value="${E(charity ? charity.minQty : "")}" style="width:90px"><button class="bt" id="saveC" ${charity ? "" : "disabled"}>Save</button></div></div>
      <div class="card2"><h2>Ramadan gift</h2><div class="row2"><label class="sw"><input type="checkbox" id="gen" ${g.enabled ? "checked" : ""}> Offer the gift</label>
        <label>For orders above JOD <input class="in2" id="gth" type="number" value="${E(g.threshold)}" style="width:90px"></label><span class="sp"></span><button class="bt l" id="editG">Edit gift texts &amp; options</button><button class="bt" id="saveG">Save</button></div>
        <p class="muted" style="margin-top:6px">Customers choose ONE option at checkout. Currently: ${(g.options || []).map(x => E(en(x.title))).join(" OR ")}.</p></div>
      <div class="card2"><h2>Business details (shown publicly)</h2><div class="fg">${["phone", "whatsapp", "instagram", "website", "email"].map(k => `<div class="f2"><label>${k === "email" ? "Public contact email (shown on the menu)" : k}</label><input class="in2" data-b="${k}" value="${E(b[k] || "")}" dir="ltr"></div>`).join("")}</div>
        <div class="row2" style="margin-top:10px"><span class="muted">Your private order-notification email is NOT here: it is stored in Google Apps Script → Script Properties (OWNER_EMAIL).</span><span class="sp"></span><button class="bt" id="saveB">Save</button></div></div>
      <div class="card2"><h2>Notifications</h2><div class="kv"><div><b>Email</b>${cfg.email ? "✓ owner email is set (private)" : "✗ OWNER_EMAIL is missing in Script Properties"}</div>
        <div><b>WhatsApp</b>${cfg.whatsapp ? "✓ CallMeBot is set up" : "not set up (optional – see the setup guide)"}</div><div><b>Website</b>${E(cfg.site || "—")}</div></div>
        <button class="bt" id="test" style="margin-top:10px">Send a test notification</button><div id="testr"></div></div>`;
    const saveSet = (key, value, btn) => api("saveSetting", { key, value }, btn).then(() => { S[key] = value; toast("Saved – the website updates within a minute"); });
    $("#saveO").onclick = run(e => saveSet("ordering", Object.assign({}, o, { open: $("#open").checked, ownerLang: $("#ol").value }), e.target));
    $("#saveC").onclick = run(async e => { const v = Number($("#cmin").value) || 0; await api("saveCategory", { record: { id: charity.id, minQty: v } }, e.target); charity.minQty = v; toast("Saved"); });
    $("#saveG").onclick = run(e => { const th = Number($("#gth").value); if (!(th > 0)) throw new Error("Enter the gift threshold"); return saveSet("gift", Object.assign({}, g, { enabled: $("#gen").checked, threshold: th }), e.target); });
    $("#saveB").onclick = run(e => { const nb = Object.assign({}, b); document.querySelectorAll("[data-b]").forEach(i => nb[i.dataset.b] = i.value.trim()); return saveSet("business", nb, e.target); });
    $("#test").onclick = run(async e => { const r = await api("testNotify", {}, e.target); $("#testr").innerHTML = `<div class="${/FAILED/.test(JSON.stringify(r.result)) ? "err2" : "ok2"}">Email: ${E(r.result.email)}<br>WhatsApp: ${E(r.result.whatsapp)}</div>`; });
    const areaF = [{ k: "id", label: "ID" }, { k: "fee", label: "Delivery fee JOD (empty = confirmed by phone)", type: "number", step: "0.001" }, { k: "freeOver", label: "Free delivery above JOD (empty = never)", type: "number", step: "0.001" },
      { k: "active", label: "Active", type: "bool", on: "Offer this area" }, { k: "name", label: "Area name", type: "i18n" }];
    const saveAreas = async (areas) => { const v = Object.assign({}, del, { areas }); await saveSet("delivery", v); settings(); };
    $("#body").onclick = run(async e => {
      const bt = e.target.closest("[data-area]");
      if (bt) { const i = Number(bt.dataset.area); modal("Delivery area", areaF, del.areas[i], async r => { r.fee = r.fee === "" ? null : r.fee; r.freeOver = r.freeOver === "" ? null : r.freeOver; const a = del.areas.slice(); a[i] = r; await saveAreas(a); },
        `<button class="bt r" id="delA">Delete area</button>`); $("#delA").onclick = run(async () => { if (!confirm("Delete this area?")) return; const a = del.areas.slice(); a.splice(i, 1); $(".modal").remove(); await saveAreas(a); }); }
      if (e.target.id === "addA") modal("New delivery area", areaF, { active: true, name: {} }, async r => { r.id = slug(r.id || en(r.name)); if (!r.id) throw new Error("Enter a name"); r.fee = r.fee === "" ? null : r.fee; r.freeOver = r.freeOver === "" ? null : r.freeOver; await saveAreas(del.areas.concat([r])); });
      if (e.target.id === "editG") {
        const flds = [{ k: "title", label: "Title", type: "i18n" }, { k: "lead", label: "Lead – {amount} is replaced by the threshold", type: "i18n", long: true }, { k: "closing", label: "Closing line", type: "i18n" }];
        (g.options || []).forEach((op, i) => flds.push({ k: "o" + i + "label", label: `Option ${i + 1} – label`, type: "i18n" }, { k: "o" + i + "title", label: `Option ${i + 1} – title`, type: "i18n" }, { k: "o" + i + "text", label: `Option ${i + 1} – text`, type: "i18n", long: true }, { k: "o" + i + "image", label: `Option ${i + 1} – photo`, type: "image" }));
        const rec = { title: g.title, lead: g.lead, closing: g.closing }; (g.options || []).forEach((op, i) => { rec["o" + i + "label"] = op.label; rec["o" + i + "title"] = op.title; rec["o" + i + "text"] = op.text; rec["o" + i + "image"] = op.image; });
        modal("Ramadan gift", flds, rec, async r => { const ng = Object.assign({}, g, { title: r.title, lead: r.lead, closing: r.closing, options: (g.options || []).map((op, i) => Object.assign({}, op, { label: r["o" + i + "label"], title: r["o" + i + "title"], text: r["o" + i + "text"], image: r["o" + i + "image"] })) });
          await saveSet("gift", ng); settings(); });
      }
    });
  }

  /* ---------------- start ---------------- */
  document.body.insertAdjacentHTML("beforeend", `<div class="toastA" id="toastA" role="status"></div>`);
  document.documentElement.lang = "en"; document.documentElement.dir = "ltr";
  A.loadCatalog().catch(() => { });
  if (token) load().catch(e => loginView(e.message)); else loginView();
})();
