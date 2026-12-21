/* Al Jalilah – private admin dashboard.
   All data lives in the owner's Google Sheet; every action is checked by the
   server with the admin session (password in Script Properties, never here). */
(function () {
  "use strict";
  const A = AJ, E = A.esc, $ = s => document.querySelector(s);
  /* ORDER status only – payment status and invoice approval are shown separately (see finBlock) */
  const ST = { new: "New", review: "Under Review", confirmed: "Approved", preparing: "Preparing", out: "Out for Delivery", completed: "Completed", cancelled: "Cancelled" };
  const NEEDS_APPROVAL = ["confirmed", "preparing", "out", "completed"];
  const UNITS = ["tray", "kg", "lamb", "shoulder", "leg", "pair", "chicken", "pot", "box", "meal", "tbc"];
  let token = sessionStorage.getItem("aj.admin") || "", D = null, tab = location.hash.slice(1) || "orders", filter = { status: "", pay: "", q: "" }, poll = null, seenNew = 0;

  const toast = m => { let el = $("#toastA"); el.textContent = m; el.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove("on"), 2600); };
  const langs = () => (D ? D.catalog.settings.languages : []).map(l => l.code);
  const money = n => "JOD " + Number(n || 0).toFixed(3);
  const en = m => (m && typeof m === "object") ? (m.en || Object.values(m)[0] || "") : (m || "");
  /* payment labels in the owner's language (Settings ▸ Online ordering ▸ Owner language), from the 8-language texts */
  const ownerLang = () => (D && D.catalog.settings.ordering && D.catalog.settings.ordering.ownerLang) || "en";
  const L = (k, vars) => { const m = (D && D.catalog.ui[k]) || {}; let s = m[ownerLang()] || m.en || k; Object.keys(vars || {}).forEach(v => s = s.split("{" + v + "}").join(vars[v])); return s; };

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
    $("#tabs").innerHTML = [["orders", "Orders" + (nNew ? `<span class="b">${nNew}</span>` : "")], ["menu", "Menu & prices"], ["photos", "Photos"], ["discounts", "Promo codes"], ["texts", "Languages & texts"], ["settings", "Settings"]]
      .map(([k, l]) => `<button data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("");
    $("#tabs").onclick = e => { const b = e.target.closest("[data-tab]"); if (b) { tab = b.dataset.tab; history.replaceState(null, "", "#" + tab); tabs(); body(); } };
  }
  function body() { (({ orders, menu, photos, discounts, texts, settings })[tab] || orders)(); }

  /* ---------------- orders ---------------- */
  /* three separate things per order: ORDER status (select below), PAYMENT status (from the payment ledger only)
     and INVOICE approval (provisional → company approved). They never change each other. */
  const PS = ["awaiting", "partial", "paid", "overpaid"];
  const appr = o => (o.approval && o.approval.status === "approved");
  const fin = o => o.fin || { total: (o.quote || {}).total || 0, received: 0, remaining: (o.quote || {}).total || 0, excess: 0, status: "awaiting", rows: [] };
  const psPill = s => `<span class="pill ps-${E(s)}" dir="auto">${E(L("ps." + s))}</span>`;
  const apPill = o => `<span class="pill ap-${appr(o) ? "approved" : "provisional"}" dir="auto">${E(L(appr(o) ? "ap.approved" : "ap.provisional"))}</span>`;
  const today = () => { const d = new Date(Date.now() + 3 * 3600e3); return d.toISOString().slice(0, 10); };      // Jordan date (UTC+3)
  const newCid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2));
  const ERR = { AMOUNT: "led.errAmount", METHOD: "led.errMethod", DATE: "led.errDate", REASON: "led.errReason", NOT_REVERSIBLE: "led.errNotRev",
    ALREADY_APPROVED: "led.errApproved", CANCELLED: "led.errCancelled", NEED_APPROVAL: "led.needApproval" };
  const forms = {};                                                       // ref → one-time id of the payment form (duplicate protection)
  function orders() {
    const q = filter.q.toLowerCase();
    const list = D.orders.filter(o => (!filter.status || (filter.status === "approval" ? !appr(o) && o.status !== "cancelled" : o.status === filter.status))
      && (!filter.pay || fin(o).status === filter.pay)
      && (!q || [o.ref, o.invoiceNo, o.customer && o.customer.name, o.customer && o.customer.phone].join(" ").toLowerCase().includes(q)));
    const counts = {}, pc = {}; D.orders.forEach(o => { counts[o.status] = (counts[o.status] || 0) + 1; pc[fin(o).status] = (pc[fin(o).status] || 0) + 1; });
    const toApprove = D.orders.filter(o => !appr(o) && o.status !== "cancelled").length;
    $("#body").innerHTML = `<div class="card2"><div class="row2"><select id="fs"><option value="">All order statuses (${D.orders.length})</option>${Object.keys(ST).map(s => `<option value="${s}" ${filter.status === s ? "selected" : ""}>${E(ST[s])} (${counts[s] || 0})</option>`).join("")}
        <option value="approval" ${filter.status === "approval" ? "selected" : ""}>${E(L("led.toApprove"))} (${toApprove})</option></select>
      <select id="fp" dir="auto"><option value="">${E(L("led.allPay"))}</option>${PS.map(s => `<option value="${s}" ${filter.pay === s ? "selected" : ""}>${E(L("ps." + s))} (${pc[s] || 0})</option>`).join("")}</select>
      <input class="in2" id="fq" placeholder="Search reference, name or phone" value="${E(filter.q)}" style="flex:1;min-width:200px"><button class="bt l" id="rf">Refresh</button></div>
      <p class="muted" style="margin-top:8px">New orders also arrive by email. This list refreshes every minute. The full record is in your Google Sheet (tab “Orders”).</p></div>
      ${toApprove && filter.status !== "approval" ? `<button class="card2 paybanner" data-filter="approval" dir="auto">${E(L("led.toApprove"))}: <b>${toApprove}</b></button>` : ""}
      ${list.length ? list.map(orderRow).join("") : `<div class="card2 muted">No orders yet.</div>`}`;
    $("#fs").onchange = e => { filter.status = e.target.value; orders(); };
    $("#fp").onchange = e => { filter.pay = e.target.value; orders(); };
    $("#fq").oninput = e => { filter.q = e.target.value; clearTimeout(orders.t); orders.t = setTimeout(() => { orders(); const f = $("#fq"); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }, 300); };
    $("#rf").onclick = run(async e => { const r = await api("orders", {}, e.target); D.orders = r.orders; tabs(); orders(); });
    $("#body").onclick = run(orderClick);
    $("#body").onsubmit = e => { e.preventDefault(); run(recordPayment)(e); };
    $("#body").onchange = run(async e => {
      const s = e.target.closest("[data-status]"); if (!s) return;
      try { await api("setStatus", { ref: s.dataset.status, status: s.value }, s); } catch (err) { orders(); throw err; }   // refused (e.g. not approved yet): show the real status again
      const o = D.orders.find(x => x.ref === s.dataset.status); o.status = s.value; toast(`${o.ref}: ${ST[s.value]}`); tabs();
    });
  }
  function orderRow(o) {
    const c = o.customer || {}, q = o.quote || { lines: [], delivery: {} }, d = q.delivery || {}, f = fin(o);
    const wa = String(c.whatsapp || c.phone || "").replace(/[^\d]/g, "").replace(/^0/, "962");
    const open = openRefs.has(o.ref) ? "open" : "";
    return `<details class="ord2" data-ref="${E(o.ref)}" ${open}><summary><div><b>${E(o.ref)}</b><div class="muted">${E(o.createdAt)}</div></div>
      <div><b>${E(c.name)}</b><div class="muted">${E(c.phone)} · ${E(en(c.areaName) || c.area)} – ${E(c.neighborhood)}</div></div>
      <div><b>${money(q.total)}</b>${d.tbc ? `<div class="muted">+ delivery TBC</div>` : ""}<div style="margin-top:3px">${psPill(f.status)}</div></div>
      <div><span class="pill ${E(o.status)}">${E(ST[o.status] || o.status)}</span><div style="margin-top:3px">${apPill(o)}</div></div></summary>
      <div class="bd2">${finBlock(o)}<div class="grid2">
        <div class="kv">${o.invoiceNo && o.invoiceNo !== o.ref ? `<div><b>Invoice</b>${E(o.invoiceNo)}</div>` : ""}<div><b>Language</b>${E(o.lang)}</div><div><b>Delivery date</b>${E(c.date)} ${E(c.time || "")}</div>
          <div><b>Address</b>${E(c.address)}</div><div><b>WhatsApp</b>${E(c.whatsapp || "—")}</div>${c.notes ? `<div><b>Notes</b>${E(c.notes)}</div>` : ""}
          ${o.gift ? `<div><b>Gift</b>${E(en(o.gift.title))}</div>` : ""}</div>
        <div><table class="tb">${q.lines.map(l => `<tr><td>${E(l.qty)} × ${E(en(l.name))} – ${E(en(l.size))}</td><td style="text-align:end">${money(l.total)}</td></tr>`).join("")}
          <tr><td>Subtotal</td><td style="text-align:end">${money(q.subtotal)}</td></tr>
          ${q.discount ? `<tr><td>Code ${E(q.discount.code)}</td><td style="text-align:end">−${money(q.discount.amount)}</td></tr>` : ""}
          <tr><td>Delivery</td><td style="text-align:end">${d.free ? (d.reason === "promo" ? "Free (opening promotion)" : "Free") : d.tbc ? "To be confirmed" : money(d.fee)}</td></tr>
          <tr><td><b>Total</b></td><td style="text-align:end"><b>${money(q.total)}</b></td></tr></table></div>
        <div class="kv"><div><b dir="auto">${E(L("led.orderStatus"))}</b><select data-status="${E(o.ref)}">${Object.keys(ST).map(s => `<option value="${s}" ${s === o.status ? "selected" : ""} ${!appr(o) && NEEDS_APPROVAL.includes(s) && s !== o.status ? "disabled" : ""}>${E(ST[s])}</option>`).join("")}</select>
          ${!appr(o) && o.status !== "cancelled" ? `<div class="muted" dir="auto" style="margin-top:4px">${E(L("led.needApproval"))}</div>` : ""}
          ${o.rawStatus && o.rawStatus !== o.status ? `<div class="muted" style="margin-top:4px">Saved earlier as “${E(o.rawStatus)}” (advance-payment flow before the payment ledger)</div>` : ""}</div>
          <div><b>Email</b>${E(o.emailStatus || "—")}</div><div><b>WhatsApp alert</b>${E(o.whatsappStatus || "—")}</div>
          <div class="row2" style="margin-top:8px">${wa ? `<a class="bt l" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent("Al Jalilah – " + o.ref)}">WhatsApp customer</a>` : ""}
            <button class="bt l" data-resend="${E(o.ref)}">Resend email</button></div>
          <details style="margin-top:8px"><summary class="muted">History</summary><pre style="white-space:pre-wrap;font-size:12px">${E(o.log || "")}</pre></details></div></div></div></details>`;
  }
  /* the financial section: figures, approval, payment history, record a payment */
  function finBlock(o) {
    const f = fin(o), p = o.payment || {}, c = o.customer || {}, cancelled = o.status === "cancelled";
    const link = (D.config && D.config.site ? D.config.site.replace(/\/$/, "") : location.href.replace(/admin\.html.*$/, "").replace(/\/$/, "")) + `/invoice.html?ref=${encodeURIComponent(o.ref)}&k=${encodeURIComponent(o.viewKey || "")}`;
    const wa = String(c.whatsapp || c.phone || "").replace(/[^\d]/g, "").replace(/^0/, "962");
    const cl = (o.lang === "ar" ? "ar" : "en"), waTxt = (((D.catalog.ui["led.waMsg"] || {})[o.lang] || (D.catalog.ui["led.waMsg"] || {})[cl] || "Al Jalilah – {ref}: {link}")).split("{ref}").join(o.ref).split("{link}").join(link);
    const fig = (k, v, cls) => `<div class="fig ${cls || ""}"><span dir="auto">${E(k)}</span><b>${v}</b></div>`;
    const cid = forms[o.ref] || (forms[o.ref] = newCid());
    const who = localStorage.getItem("aj.adminName") || "";
    const rows = f.rows.map(r => `<tr class="${r.kind === "reversal" ? "rvl" : r.reversed ? "rev" : ""}"><td><b>${E(r.id)}</b>${r.legacy ? `<div class="muted" dir="auto">${E(L("led.legacy"))}</div>` : ""}</td>
        <td>${E(r.date || "")}</td><td dir="auto">${E(L("pm." + r.method))}${r.kind === "reversal" ? `<div class="muted" dir="auto">${E(L("doc.reversal", { id: r.reverses }))}</div>` : r.reversed ? `<div class="muted" dir="auto">${E(L("doc.reversed"))} (${E(r.reversedBy)})</div>` : ""}</td>
        <td>${r.reference ? `<code class="ref">${E(r.reference)}</code>` : "—"}</td><td style="text-align:end;white-space:nowrap">${r.kind === "reversal" ? "−" : ""}${money(r.amount)}</td>
        <td dir="auto" class="muted" style="font-size:12px">${E(r.at || "")} · ${E(r.by || "")}${r.note ? `<div dir="auto">${E(r.note)}</div>` : ""}</td>
        <td>${r.kind === "payment" && !r.reversed ? `<button class="bt r" data-rev="${E(r.id)}" data-ref="${E(o.ref)}" dir="auto">${E(L("led.reverse"))}</button>` : ""}</td></tr>`).join("");
    return `<section class="fin" dir="${ownerLang() === "ar" ? "rtl" : "ltr"}"><h3>${E(L("led.title"))}</h3>
      <div class="figs">${fig(L("pay.total"), money(f.total))}${fig(L("pay.suggested", { pct: p.pct || 50 }), p.required ? money(p.amount) : E(L("led.notReq")), "sub")}
        ${fig(L("doc.received"), money(f.received), "rec")}${fig(L("pay.balance"), money(f.remaining), f.remaining > 0 ? "due" : "")}
        ${f.excess > 0 ? fig(L("led.credit"), money(f.excess), "cr") : ""}
        ${fig(L("doc.payStatus"), psPill(f.status))}${fig(L("led.approval"), apPill(o) + (appr(o) ? `<div class="muted" style="font-size:11.5px;margin-top:3px" dir="auto">${E(L("led.approvedOn", { at: o.approval.at || "" }))}${o.approval.by ? " · " + E(o.approval.by) : ""}</div>` : ""))}</div>
      ${(o.quote && o.quote.delivery && o.quote.delivery.tbc) ? `<p class="muted" dir="auto" style="margin:8px 0 0">${E(L("pay.tbcNote"))}</p>` : ""}
      ${o.legacyRef ? `<p class="muted" dir="auto" style="margin:8px 0 0">${E(L("led.legacyRef", { ref: o.legacyRef }))}</p>` : ""}
      <div class="row2 acts2">${!appr(o) && !cancelled ? `<button class="bt g" data-approve="${E(o.ref)}" dir="auto">✓ ${E(L("led.approve"))}</button>` : ""}
        <button class="bt l" data-pdf="${E(o.ref)}" data-kind="provisional" dir="auto">${E(L("led.pdfProv"))}</button>
        ${appr(o) ? `<button class="bt" data-pdf="${E(o.ref)}" data-kind="approved" dir="auto">${E(L("led.pdfAppr"))}</button>` : ""}
        <a class="bt l" target="_blank" rel="noopener" href="${E(link)}">Customer document ↗</a>
        ${appr(o) && wa ? `<a class="bt l" target="_blank" rel="noopener" dir="auto" href="https://wa.me/${wa}?text=${encodeURIComponent(waTxt)}">${E(L("led.sendWa"))}</a>` : ""}</div>
      <h4 dir="auto">${E(L("doc.payHist"))}</h4>
      ${rows ? `<div class="scrollx"><table class="tb led"><thead><tr><th>#</th><th>${E(L("doc.date"))}</th><th>${E(L("pay.method"))}</th><th>${E(L("doc.ref"))}</th><th style="text-align:end">${E(L("doc.amount"))}</th><th>${E(L("led.recAt"))} · ${E(L("led.recBy"))}</th><th></th></tr></thead><tbody>${rows}</tbody>
        <tfoot><tr><td colspan="4"><b>${E(L("doc.received"))}</b></td><td style="text-align:end"><b>${money(f.received)}</b></td><td colspan="2"></td></tr></tfoot></table></div>` : `<p class="muted" dir="auto">${E(L("doc.noPay"))}</p>`}
      <form class="recpay" data-recform="${E(o.ref)}" data-cid="${E(cid)}" autocomplete="off"><h4 dir="auto">${E(L("led.record"))}</h4>
        <div class="recgrid"><label dir="auto">${E(L("led.amount"))}<input class="in2" name="amount" inputmode="decimal" required pattern="[0-9]+([.,][0-9]{1,3})?" dir="ltr"></label>
          <label dir="auto">${E(L("pay.method"))}<select name="method" required>${(D.methods || ["cliq", "cash", "bank", "card", "other"]).map(m => `<option value="${m}">${E(L("pm." + m))}</option>`).join("")}</select></label>
          <label dir="auto">${E(L("led.date"))}<input class="in2" name="date" type="date" required max="${today()}" value="${today()}"></label>
          <label dir="auto">${E(L("led.ref"))}<input class="in2" name="reference" maxlength="60" dir="ltr"></label>
          <label dir="auto" class="w2">${E(L("led.note"))}<input class="in2" name="note" maxlength="300"></label>
          <label dir="auto">${E(L("led.by"))}<input class="in2" name="by" maxlength="40" value="${E(who)}"></label></div>
        <button class="bt g" type="submit" dir="auto">${E(L("led.save"))}</button></form></section>`;
  }
  const openRefs = new Set();
  function keepOpen() { openRefs.clear(); document.querySelectorAll("details.ord2[open]").forEach(d => openRefs.add(d.dataset.ref)); }
  function replaceOrder(o) { const i = D.orders.findIndex(x => x.ref === o.ref); if (i >= 0) D.orders[i] = o; keepOpen(); openRefs.add(o.ref); tabs(); orders(); }
  async function api2(op, extra, btn) {                                    // ledger operations: error codes → texts in the owner's language
    try { return await api(op, extra, btn); }
    catch (e) { if (ERR[e.message]) throw new Error(L(ERR[e.message])); throw e; }
  }
  async function recordPayment(e) {
    const fm = e.target.closest("[data-recform]"); if (!fm) return;
    const ref = fm.dataset.recform, v = Object.fromEntries(new FormData(fm).entries()), btn = fm.querySelector("button[type=submit]");
    const amt = String(v.amount || "").trim().replace(",", ".");
    if (!/^\d{1,6}(\.\d{1,3})?$/.test(amt) || !(Number(amt) > 0)) throw new Error(L("led.errAmount"));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date || "") || v.date > today()) throw new Error(L("led.errDate"));
    if (!confirm(L("led.confirm", { amount: money(amt), method: L("pm." + v.method), ref }))) return;
    try { localStorage.setItem("aj.adminName", v.by || ""); } catch (x) { }
    const body = { ref, amount: amt, method: v.method, date: v.date, reference: v.reference, note: v.note, by: v.by, cid: fm.dataset.cid };
    let r;
    try { r = await api2("recordPayment", body, btn); }
    catch (err) {
      if (err.message !== "DUP_REF") throw err;
      if (!confirm(L("led.dup"))) return;
      r = await api2("recordPayment", Object.assign(body, { force: true }), btn);
    }
    delete forms[ref];                                                     // the next payment gets a new one-time id
    replaceOrder(r.order); toast(`${ref}: ${L("led.saved")} – ${L("ps." + r.order.fin.status)}`);
  }
  async function orderClick(e) {
    const fb = e.target.closest("[data-filter]");
    if (fb) { filter.status = fb.dataset.filter; return orders(); }
    const ab = e.target.closest("[data-approve]");
    if (ab) {
      const o = D.orders.find(x => x.ref === ab.dataset.approve);
      if (!confirm(L("led.approveAsk", { ref: o.ref, status: L("ps." + fin(o).status) }))) return;
      const r = await api2("approveOrder", { ref: o.ref, by: localStorage.getItem("aj.adminName") || "" }, ab);
      replaceOrder(r.order); toast(`${o.ref}: ${L("led.apprDone")}`); return;
    }
    const rb = e.target.closest("[data-rev]");
    if (rb) {
      const reason = prompt(L("led.reverseAsk", { id: rb.dataset.rev })); if (reason === null) return;
      if (reason.trim().length < 3) throw new Error(L("led.errReason"));
      const r = await api2("reversePayment", { ref: rb.dataset.ref, id: rb.dataset.rev, reason: reason.trim(), by: localStorage.getItem("aj.adminName") || "", cid: newCid() }, rb);
      replaceOrder(r.order); toast(`${rb.dataset.ref}: ${L("led.revDone")}`); return;
    }
    const p = e.target.closest("[data-pdf]");
    if (p) { const r = await api2("invoicePdf", { ref: p.dataset.pdf, kind: p.dataset.kind }, p); downloadB64(r.base64, r.filename, "application/pdf"); return; }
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
      return `<div class="f2 ${fd.full || fd.type === "i18n" ? "full" : ""} ${fd.cls || ""}"><label for="${id}">${E(fd.label)}</label>${inp}${fd.hint ? `<div class="hint">${E(fd.hint)}</div>` : ""}</div>`;
    };
    w.innerHTML = `<div class="box" role="dialog" aria-modal="true"><h2>${E(title)}</h2><div class="fg">${fields.map(f).join("")}</div><div id="merr"></div>
      <div class="row2" style="margin-top:14px">${extraBtns}<span class="sp"></span><button class="bt l" data-x>Cancel</button><button class="bt g" data-save>Save</button></div></div>`;
    document.body.appendChild(w);
    const close = () => w.remove();
    w.addEventListener("click", e => { if (e.target === w || e.target.closest("[data-x]")) close(); });
    w.addEventListener("change", run(async e => {
      const up = e.target.closest("[data-up]"); if (!up || !up.files[0]) return;
      const k = up.dataset.up; $("#pv-" + k).innerHTML = `<span class="muted">Uploading…</span>`;
      const ph = await prepPhoto(up.files[0]);
      const r = await api("uploadImage", { target: rec.id || "photo", mime: ph.mime, w: ph.w, t: ph.t });
      w.querySelector(`[data-k="${k}"]`).value = r.url; $("#pv-" + k).innerHTML = `<img class="thumb" style="width:120px;height:80px" src="${ph.preview}"> <span class="muted">Saved. It appears on the website in about 3 minutes.</span>`;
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
  /* photo preparation in the browser: two optimised sizes (large 1600 px, card 720 px), WebP where the browser supports it, else JPEG */
  async function prepPhoto(file) {
    if (!file || !/^image\//.test(file.type || "image/")) throw new Error("Please choose a photo (JPEG, PNG, WebP or HEIC).");
    if (file.size > 30 * 1024 * 1024) throw new Error("This file is larger than 30 MB. Please choose a smaller photo.");
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("This photo format cannot be read by your browser. Please use a JPEG or PNG photo.")); i.src = URL.createObjectURL(file); });
    if (img.width < 400 || img.height < 250) throw new Error(`This photo is too small (${img.width}×${img.height}). Please use a photo at least 800 pixels wide.`);
    const enc = (max, q) => { const s = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      let url = c.toDataURL("image/webp", q), mime = "image/webp"; if (!url.startsWith("data:image/webp")) { url = c.toDataURL("image/jpeg", q + 0.02); mime = "image/jpeg"; }
      return { url, mime }; };
    const W = enc(1600, 0.8), T = enc(720, 0.78);
    return { mime: W.mime, w: W.url.split(",")[1], t: T.url.split(",")[1], preview: T.url, size: Math.round(W.url.length * 0.75 / 1024), dims: img.width + "×" + img.height };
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

  /* ---------------- photos ---------------- */
  /* One photo per base product (dish) – shared automatically by all its sizes and weights.
     An option can have its own photo when it is genuinely different (e.g. chicken vs meat). */
  const LIBRARY = ["arabian-feast-table", "chicken-mandi", "chicken-rice-platter", "fattoush", "freekeh-lamb", "grape-leaves", "hummus-trio", "kabsa-chicken", "kabsa-lamb", "kunafa", "kunafa-cheese", "kunafa-pull",
    "lamb-feast-hands", "lamb-shank-rice", "mandi-platter", "mezze-board", "mezze-platter", "mutabbal-baba", "pickles", "rice-closeup", "rice-meat-green", "tabbouleh", "vermicelli-rice"];
  const pending = {};                                                 // key → prepared photo waiting for "Save"
  function photoCard(kind, rec, title, sub) {
    const key = kind + ":" + rec.id, p = pending[key], cur = rec.image || "";
    const pic = p ? `<img src="${p.preview}" alt="">` : cur ? `<img src="${E(A.img(cur, "t"))}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'ph0',textContent:'Publishing… (about 3 min)'}))">` : `<span class="ph0">No photo<br><small>the elegant placeholder is shown</small></span>`;
    return `<div class="pc" data-pk="${E(key)}"><div class="pic">${pic}${p ? `<span class="pill new">Preview – not saved yet</span>` : ""}</div>
      <div class="pt"><b>${E(title)}</b><div class="muted">${E(sub)}</div>${cur && !p ? `<div class="muted" style="font-size:11px;word-break:break-all">${E(cur)}</div>` : ""}</div>
      <div class="row2">${p ? `<button class="bt g" data-psave="${E(key)}">Save photo</button><button class="bt l" data-pcancel="${E(key)}">Cancel</button><span class="muted">${E(p.dims)} → ${E(p.size)} KB</span>`
        : `<label class="bt">${cur ? "Replace photo" : "Upload photo"}<input type="file" accept="image/*" hidden data-pfile="${E(key)}"></label>
           <select class="in2" data-plib="${E(key)}" style="max-width:150px"><option value="">From library…</option>${LIBRARY.map(n => `<option value="${n}" ${n === cur ? "selected" : ""}>${n}</option>`).join("")}</select>
           ${cur ? `<button class="bt r" data-pdel="${E(key)}">Remove</button>` : ""}`}</div></div>`;
  }
  function photos() {
    const C = D.catalog, n = C.dishes.length, withPh = C.dishes.filter(d => d.image).length;
    $("#body").innerHTML = `<div class="card2"><h2>Product photos</h2>
      <p class="muted">Each dish has one photo that is used for <b>all its sizes and weights</b>. If one option is genuinely different (for example chicken or meat), you can give that option its own photo below the dish.
      Choose a photo → check the preview → <b>Save photo</b>. Photos are optimised automatically and appear on the Order Online page about 3 minutes after saving. ${withPh} of ${n} dishes have a photo.</p>
      <div class="row2"><input class="in2" id="pq" placeholder="Find a dish…" style="flex:1"></div></div>
      ${C.categories.map(c => { const ds = C.dishes.filter(d => d.category === c.id); return ds.length ? `<div class="card2"><h2>${E(c.number || "")} ${E(en(c.name))}</h2><div class="pgrid">
        ${ds.map(d => { const its = C.items.filter(i => i.dish === d.id); return `<div class="pdish" data-pname="${E((en(d.name) + " " + (d.name.ar || "")).toLowerCase())}">${photoCard("dish", d, en(d.name), (d.name && d.name.ar ? d.name.ar + " · " : "") + (its.length > 1 ? "used for all " + its.length + " sizes/options" : "1 size"))}
          ${its.length > 1 ? `<details class="pvar" ${its.some(i => i.image || pending["item:" + i.id]) ? "open" : ""}><summary>Different photo for one option?</summary>${its.map(i => photoCard("item", i, en(i.size), i.image ? "own photo (instead of the dish photo)" : "uses the dish photo")).join("")}</details>` : ""}</div>`; }).join("")}</div></div>` : ""; }).join("")}`;
    $("#pq").oninput = e => { const q = e.target.value.toLowerCase(); document.querySelectorAll(".pdish").forEach(el => el.style.display = el.dataset.pname.includes(q) ? "" : "none"); };
    $("#body").onchange = run(async e => {
      const f = e.target.closest("[data-pfile]"), lib = e.target.closest("[data-plib]");
      if (f && f.files[0]) { const key = f.dataset.pfile; f.closest(".pc").querySelector(".pic").innerHTML = `<span class="ph0">Preparing preview…</span>`;
        try { pending[key] = await prepPhoto(f.files[0]); } finally { photos(); } return; }
      if (lib && lib.value) await savePhoto(lib.dataset.plib, { library: lib.value }, lib);
    });
    $("#body").onclick = run(async e => {
      const s = e.target.closest("[data-psave]"), c = e.target.closest("[data-pcancel]"), del = e.target.closest("[data-pdel]");
      if (s) { const p = pending[s.dataset.psave]; await savePhoto(s.dataset.psave, { mime: p.mime, w: p.w, t: p.t }, s); }
      else if (c) { delete pending[c.dataset.pcancel]; photos(); }
      else if (del && confirm("Remove this photo? The website will show the elegant placeholder instead" + (del.dataset.pdel.startsWith("item:") ? " (or the dish photo)." : "."))) await savePhoto(del.dataset.pdel, { remove: true }, del);
    });
  }
  async function savePhoto(key, extra, btn) {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (btn) btn.closest(".pc").querySelector(".row2").insertAdjacentHTML("beforeend", `<span class="muted" data-busy>Saving…</span>`);
    try {
      const r = await api("setImage", Object.assign({ kind, id }, extra), btn);
      const rec = (kind === "item" ? D.catalog.items : D.catalog.dishes).find(x => x.id === id); rec.image = r.image;
      const prev = pending[key] && pending[key].preview; delete pending[key];
      photos();
      if (prev && r.image) { const pic = document.querySelector(`[data-pk="${CSS.escape(key)}"] .pic`); if (pic) pic.innerHTML = `<img src="${prev}" alt="">`; }
      toast(extra.remove ? "Photo removed" : extra.library ? "Photo assigned" : "Photo saved – live on the website in about 3 minutes");
    } finally { document.querySelectorAll("[data-busy]").forEach(x => x.remove()); }
  }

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
    const S = D.catalog.settings, o = S.ordering || {}, del = S.delivery || { areas: [] }, g = S.gift || {}, b = S.business || {}, cfg = D.config || {}, pay = S.payment || {};
    const charity = D.catalog.categories.find(c => Number(c.minQty) > 1) || D.catalog.categories.find(c => c.id === "charity");
    $("#body").innerHTML = `
      <div class="card2"><h2>Online ordering</h2><div class="row2"><label class="sw"><input type="checkbox" id="open" ${o.open !== false ? "checked" : ""}> Accept online orders</label>
        <label>Owner language (email &amp; your PDF copy) <select id="ol">${S.languages.map(l => `<option value="${l.code}" ${l.code === (o.ownerLang || "en") ? "selected" : ""}>${E(l.name)}</option>`).join("")}</select></label>
        <span class="sp"></span><button class="bt" id="saveO">Save</button></div>
        <p class="muted" style="margin-top:6px">When ordering is off, customers see a message and a WhatsApp button instead of checkout.</p>
        <div class="row2" style="margin-top:10px"><label>Ramadan starts <input class="in2" id="rs" type="date" value="${E(o.ramadanStart || "")}"></label>
          <label>Ramadan ends <input class="in2" id="re" type="date" value="${E(o.ramadanEnd || "")}"></label>
          <label>Notice before Ramadan (hours) <input class="in2" id="nh" type="number" min="0" max="720" value="${E(o.noticeHours != null && o.noticeHours !== "" ? o.noticeHours : 24)}" style="width:80px"></label>
          <label>Notice during Ramadan (hours) <input class="in2" id="rnh" type="number" min="0" max="720" value="${E(o.ramadanNoticeHours != null && o.ramadanNoticeHours !== "" ? o.ramadanNoticeHours : 3)}" style="width:80px"></label></div>
        <p class="muted" style="margin-top:6px">Customers must order at least this many hours before their delivery time (Jordan time). The Ramadan notice applies to deliveries dated from the start date to the end date, both included; all other delivery dates need the normal notice. Saved with the Save button above.</p></div>
      <div class="card2" id="payCard"><h2>Advance payment (CliQ)</h2>
        <div class="row2"><label class="sw"><input type="checkbox" id="pen" ${pay.enabled !== false ? "checked" : ""}> Suggest an advance payment for larger orders</label></div>
        <div class="row2" style="margin-top:10px"><label>For orders above JOD <input class="in2" id="pover" type="number" min="0" step="0.001" value="${E(pay.depositOver)}" style="width:100px"></label>
          <label>Advance payment % <input class="in2" id="ppct" type="number" min="1" max="100" step="1" value="${E(pay.depositPct)}" style="width:80px"></label></div>
        <div class="row2" style="margin-top:10px"><label>CliQ alias <input class="in2" id="palias" value="${E(pay.cliqAlias)}" maxlength="60" dir="ltr"></label>
          <label>Beneficiary name <input class="in2" id="pname" value="${E(pay.cliqName)}" maxlength="80" dir="ltr"></label><span class="sp"></span><button class="bt" id="saveP">Save</button></div>
        <p class="muted" style="margin-top:6px">The amount is checked on the order's FINAL total (after discounts, with delivery). Exactly the threshold or less: no advance payment. This is a SUGGESTED advance: customers see it with the CliQ alias and beneficiary name after sending their order and may transfer any amount. Customers cannot report or confirm a payment – you record each amount that has actually arrived in the order's “Payments & invoice” section; the received total, remaining balance and payment status are calculated from those records. Approving an order is a separate action.</p></div>
      <div class="card2"><h2>Delivery areas &amp; fees <span class="sp"></span><button class="bt l" id="addA">+ Area</button></h2>
        ${del.areas.filter(a => a.fee != null && a.fee !== "").map(a => { const i = del.areas.indexOf(a), on = a.promoFree === true; return `<div class="promoA ${on ? "on" : ""}">
          <div><div class="pk">Opening promotion · ${E(en(a.name))}</div><b>${on ? "ON – delivery is FREE (customers see JOD " + E(a.fee) + " crossed out)" : "OFF – customers pay JOD " + E(a.fee)}</b></div>
          <button class="bt ${on ? "l" : "g"}" data-promo="${i}">${on ? "Turn OFF" : "Turn ON"}</button></div>`; }).join("")}
        <div class="scrollx"><table class="tb"><tr><th>Area</th><th>Fee (JOD)</th><th>Free above (JOD)</th><th>Opening promo</th><th>Active</th><th></th></tr>
        ${del.areas.map((a, i) => `<tr><td><b>${E(en(a.name))}</b><div class="muted">${E(a.id)}</div></td><td>${a.fee == null || a.fee === "" ? `<i class="muted">confirmed by phone</i>` : E(a.fee)}</td>
          <td>${a.freeOver == null || a.freeOver === "" ? "—" : "&gt; " + E(a.freeOver)}</td><td>${a.promoFree === true && a.fee != null && a.fee !== "" ? `<b style="color:#2f6b3a">ON – free delivery</b>` : "—"}</td><td>${a.active !== false ? "✓" : "—"}</td><td style="text-align:end"><button class="bt l" data-area="${i}">Edit</button></td></tr>`).join("")}</table></div>
        <p class="muted" style="margin-top:6px">Free delivery applies when the order total after discount is <b>above</b> the amount (e.g. JOD 300.001 or more). Leave the fee empty where it is confirmed by phone.<br><b>Opening promotion:</b> click <b>Edit</b> on an area and tick “Opening promotion”. While it is on, that area's delivery is charged JOD 0 and customers see the saved fee crossed out with FREE; the saved fee stays unchanged and applies again as soon as you untick it. It needs a saved fee, so it cannot be used for areas confirmed by phone.</p></div>
      <div class="card2"><h2>Charity meals</h2><div class="row2">Minimum meals per order (any combination): <input class="in2" id="cmin" type="number" min="0" value="${E(charity ? charity.minQty : "")}" style="width:90px"><button class="bt" id="saveC" ${charity ? "" : "disabled"}>Save</button></div></div>
      <div class="card2"><h2>Ramadan gift</h2><div class="row2"><label class="sw"><input type="checkbox" id="gen" ${g.enabled ? "checked" : ""}> Offer the gift</label>
        <label>For orders above JOD <input class="in2" id="gth" type="number" value="${E(g.threshold)}" style="width:90px"></label><span class="sp"></span><button class="bt l" id="editG">Edit gift texts &amp; options</button><button class="bt" id="saveG">Save</button></div>
        <p class="muted" style="margin-top:6px">Customers choose ONE option at checkout. Currently: ${(g.options || []).map(x => E(en(x.title))).join(" OR ")}.</p></div>
      <div class="card2"><h2>Business details (shown publicly)</h2><div class="fg">${["phone", "whatsapp", "instagram", "website", "email"].map(k => `<div class="f2"><label>${k === "email" ? "Public contact email (shown on the menu)" : k}</label><input class="in2" data-b="${k}" value="${E(b[k] || "")}" dir="ltr"></div>`).join("")}</div>
        <div class="row2" style="margin-top:10px"><span class="muted">Your private order-notification email is NOT here: it is stored in Google Apps Script → Script Properties (OWNER_EMAIL).</span><span class="sp"></span><button class="bt" id="saveB">Save</button></div></div>
      <div class="card2"><h2>Notifications</h2><div class="kv"><div><b>Email</b>${cfg.email ? "✓ owner email is set (private)" : "✗ OWNER_EMAIL is missing in Script Properties"}</div>
        <div><b>WhatsApp</b>${cfg.whatsapp ? "✓ CallMeBot is set up" : "not set up (optional – see the setup guide)"}</div><div><b>Website</b>${E(cfg.site || "—")}</div></div>
        <button class="bt" id="test" style="margin-top:10px">Send a test notification</button><div id="testr"></div></div>`;
    const saveSet = (key, value, btn) => api("saveSetting", { key, value }, btn).then(() => { S[key] = value; toast("Saved – customers see it on their next page load; pages already open update within 3 minutes"); });
    $("#saveO").onclick = run(e => {
      const rs = $("#rs").value, re = $("#re").value, nh = Number($("#nh").value), rnh = Number($("#rnh").value);
      if (!!rs !== !!re) throw new Error("Enter both Ramadan dates, or leave both empty");
      if (rs && re < rs) throw new Error("The Ramadan end date must be on or after the start date");
      if ($("#nh").value === "" || !(nh >= 0 && nh <= 720) || $("#rnh").value === "" || !(rnh >= 0 && rnh <= 720)) throw new Error("Notice hours must be between 0 and 720");
      return saveSet("ordering", Object.assign({}, o, { open: $("#open").checked, ownerLang: $("#ol").value, ramadanStart: rs, ramadanEnd: re, noticeHours: nh, ramadanNoticeHours: rnh }), e.target);
    });
    $("#saveP").onclick = run(e => {
      const over = Number($("#pover").value), pct = Number($("#ppct").value), alias = $("#palias").value.trim(), name = $("#pname").value.trim();
      if ($("#pover").value === "" || !(over >= 0)) throw new Error("Enter the order amount above which an advance payment is needed");
      if (!(pct >= 1 && pct <= 100)) throw new Error("The advance payment must be between 1 and 100 %");
      if (!alias || !name) throw new Error("Enter the CliQ alias and the beneficiary name");
      return saveSet("payment", Object.assign({}, pay, { enabled: $("#pen").checked, depositOver: over, depositPct: pct, cliqAlias: alias, cliqName: name }), e.target);
    });
    $("#saveC").onclick = run(async e => { const v = Number($("#cmin").value) || 0; await api("saveCategory", { record: { id: charity.id, minQty: v } }, e.target); charity.minQty = v; toast("Saved"); });
    $("#saveG").onclick = run(e => { const th = Number($("#gth").value); if (!(th > 0)) throw new Error("Enter the gift threshold"); return saveSet("gift", Object.assign({}, g, { enabled: $("#gen").checked, threshold: th }), e.target); });
    $("#saveB").onclick = run(e => { const nb = Object.assign({}, b); document.querySelectorAll("[data-b]").forEach(i => nb[i.dataset.b] = i.value.trim()); return saveSet("business", nb, e.target); });
    $("#test").onclick = run(async e => { const r = await api("testNotify", {}, e.target); $("#testr").innerHTML = `<div class="${/FAILED/.test(JSON.stringify(r.result)) ? "err2" : "ok2"}">Email: ${E(r.result.email)}<br>WhatsApp: ${E(r.result.whatsapp)}</div>`; });
    const areaF = [{ k: "promoFree", label: "Opening promotion – free delivery", type: "bool", on: "ON: delivery in this area is FREE (the fee below stays saved and applies again when you switch this off)", full: true, cls: "promoF" }, { k: "id", label: "ID" }, { k: "fee", label: "Delivery fee JOD (empty = confirmed by phone)", type: "number", step: "0.001" }, { k: "freeOver", label: "Free delivery above JOD (empty = never)", type: "number", step: "0.001" },
      { k: "active", label: "Active", type: "bool", on: "Offer this area" }, { k: "name", label: "Area name", type: "i18n" }];
    const promoCheck = r => { if (r.promoFree && r.fee == null) throw new Error("The opening promotion needs a saved delivery fee for this area"); };
    const saveAreas = async (areas) => { const v = Object.assign({}, del, { areas }); await saveSet("delivery", v); settings(); };
    $("#body").onclick = run(async e => {
      const pb = e.target.closest("[data-promo]");
      if (pb) {
        const i = Number(pb.dataset.promo), a = del.areas[i], on = a.promoFree !== true;
        if (!confirm(on ? `Turn ON the opening promotion for ${en(a.name)}? Delivery there becomes FREE for new orders (the JOD ${a.fee} fee stays saved).` : `Turn OFF the opening promotion for ${en(a.name)}? New orders pay the JOD ${a.fee} delivery fee again.`)) return;
        const areas = del.areas.slice(); areas[i] = Object.assign({}, a, { promoFree: on }); await saveAreas(areas); return;
      }
      const bt = e.target.closest("[data-area]");
      if (bt) { const i = Number(bt.dataset.area); modal("Delivery area", areaF, del.areas[i], async r => { r.fee = r.fee === "" ? null : r.fee; r.freeOver = r.freeOver === "" ? null : r.freeOver; promoCheck(r); const a = del.areas.slice(); a[i] = r; await saveAreas(a); },
        `<button class="bt r" id="delA">Delete area</button>`); $("#delA").onclick = run(async () => { if (!confirm("Delete this area?")) return; const a = del.areas.slice(); a.splice(i, 1); $(".modal").remove(); await saveAreas(a); }); }
      if (e.target.id === "addA") modal("New delivery area", areaF, { active: true, name: {} }, async r => { r.id = slug(r.id || en(r.name)); if (!r.id) throw new Error("Enter a name"); r.fee = r.fee === "" ? null : r.fee; r.freeOver = r.freeOver === "" ? null : r.freeOver; promoCheck(r); await saveAreas(del.areas.concat([r])); });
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
