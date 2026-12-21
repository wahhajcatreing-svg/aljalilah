/* Al Jalilah – advance payment via CliQ (order confirmation screen + customer invoice).
   Only shows what the owner provided: the CliQ alias and the beneficiary name. The customer
   transfers in their own banking app, then sends the transfer reference; the order stays
   "pending verification" until the owner checks the bank account in the dashboard.
   Nothing here ever marks a payment as received. */
(function (root) {
  "use strict";
  const A = root.AJ, E = A.esc;

  /* amounts: order total, advance, (received – only once verified by the owner), remaining balance */
  function amountsHtml(p, t, money) {
    const row = (k, v, cls) => `<div class="pr ${cls || ""}"><span>${E(k)}</span><b><bdi>${E(money(v))}</bdi></b></div>`;
    return `<div class="payamts">${row(t("pay.total"), p.total)}${row(t("pay.advance", { pct: A.num(p.pct) }), p.amount, "adv")}
      ${p.status === "verified" ? row(t("pay.received"), p.received, "rec") : ""}${row(t("pay.balance"), p.balance)}</div>`;
  }

  /* opts: { ref, k, payment, cliq: {alias, name}, t, money, tbc, onChange(payment, status) } */
  function mount(el, opts) {
    const { t, money } = opts;
    let p = Object.assign({}, opts.payment), open = false, msg = null, busy = false;
    const draw = () => {
      const st = p.status;
      let h = `<div class="paycard" data-pay-status="${E(st)}"><div class="pk">${E(t("pay.title"))}</div>${amountsHtml(p, t, money)}`;
      if (opts.tbc) h += `<p class="paynote">${E(t("pay.tbcNote"))}</p>`;
      if (st === "verified") h += `<div class="paymsg ok" role="status">${E(t("pay.verified"))}</div>`;
      else if (st === "reported") h += `<div class="paymsg ok" role="status">${E(t("pay.sent"))}</div>
        <div class="payref"><span>${E(t("pay.yourRef"))}</span><b><bdi dir="ltr">${E(p.reference)}</bdi></b></div>`;
      else {
        if (st === "issue") h += `<div class="paymsg bad" role="status">${E(t("pay.issue"))}</div>`;
        h += `<div class="paymeth"><span>${E(t("pay.method"))}</span><b>${E(t("pay.cliq"))}</b></div>`;
        if (!open) h += `<button type="button" class="go2 paygo" data-pay-open>${E(t("pay.button", { pct: A.num(p.pct) }))}</button>`;
        else h += `<div class="cliq" id="cliqPanel">
            <div class="cq-amt"><span>${E(t("pay.amount"))}</span><b><bdi>${E(money(p.amount))}</bdi></b></div>
            <div class="cq-row"><div><span>${E(t("pay.alias"))}</span><b dir="ltr" class="cq-alias">${E(opts.cliq.alias)}</b></div>
              <button type="button" class="cq-copy" data-pay-copy aria-live="polite">${E(t("pay.copy"))}</button></div>
            <div class="cq-row"><div><span>${E(t("pay.name"))}</span><b dir="ltr">${E(opts.cliq.name)}</b></div></div>
            <p class="cq-steps">${E(t("pay.steps"))}</p>
            <label class="cq-lab" for="payRef">${E(t("pay.refLabel"))}</label>
            <input id="payRef" class="cq-in" dir="ltr" maxlength="40" autocomplete="off" inputmode="text" value="${E(p.reference || "")}">
            <div class="cq-hint">${E(t("pay.refHint"))}</div>
            ${msg ? `<div class="paymsg bad" role="alert">${E(msg)}</div>` : ""}
            <button type="button" class="go2" data-pay-done ${busy ? "disabled" : ""}>${busy ? `<span class="spin"></span>${E(t("pay.sending"))}` : E(t("pay.done"))}</button></div>`;
      }
      el.innerHTML = h + `</div>`;
    };
    el.addEventListener("click", async e => {
      if (e.target.closest("[data-pay-open]")) { open = true; draw(); const c = el.querySelector("#cliqPanel"); if (c && c.scrollIntoView) c.scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
      const cp = e.target.closest("[data-pay-copy]");
      if (cp) {
        const v = opts.cliq.alias;
        try { await navigator.clipboard.writeText(v); }
        catch (x) { const ta = document.createElement("textarea"); ta.value = v; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (y) { } ta.remove(); }
        cp.textContent = t("pay.copied"); cp.classList.add("on"); setTimeout(() => { cp.textContent = t("pay.copy"); cp.classList.remove("on"); }, 2200);
        return;
      }
      if (e.target.closest("[data-pay-done]") && !busy) {
        const reference = (el.querySelector("#payRef").value || "").trim();
        if (!/^[A-Za-z0-9][A-Za-z0-9 \-_/.#:]{2,39}$/.test(reference)) { msg = t("pay.errRef"); draw(); const i = el.querySelector("#payRef"); i.value = reference; i.focus(); return; }
        busy = true; msg = null; draw();
        let r;
        try { r = await A.post({ action: "payref", ref: opts.ref, k: opts.k, reference }, 30000); } catch (x) { r = { ok: false }; }
        busy = false;
        if (r && r.ok && r.payment) { p = Object.assign(p, r.payment); open = false; if (opts.onChange) opts.onChange(p, r.status); }
        else { msg = t(r && r.error === "REF" ? "pay.errRef" : "pay.failed"); p.reference = reference; }
        draw();
      }
    });
    draw();
    return { get payment() { return p; } };
  }
  root.AJPay = { mount, amountsHtml };
})(window);
