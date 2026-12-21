/* Al Jalilah – CliQ payment instructions (order confirmation screen + customer documents).
   INFORMATION ONLY: the order total, the suggested advance, the CliQ alias (with a copy button) and the
   beneficiary name. The customer cannot report, confirm or declare any payment here – payments are recorded
   only by the company in the dashboard, after the money has arrived. */
(function (root) {
  "use strict";
  const A = root.AJ, E = A.esc;

  /* p: { total, pct, amount (suggested), required } */
  function amountsHtml(p, t, money) {
    const row = (k, v, cls) => `<div class="pr ${cls || ""}"><span>${E(k)}</span><b><bdi>${E(money(v))}</bdi></b></div>`;
    return `<div class="payamts">${row(t("pay.total"), p.total)}${p.required ? row(t("pay.suggested", { pct: A.num(p.pct) }), p.amount, "adv") : ""}
</div>`;
  }

  /* opts: { ref, payment, cliq: {alias, name}, t, money, tbc, remaining }
     remaining given (approved invoice with a balance): order total + remaining balance only – the advance suggestion is past */
  function mount(el, opts) {
    const { t, money } = opts, p = opts.payment || {};
    el.innerHTML = `<div class="paycard" data-pay="info"><div class="pk">${E(t("pay.how"))}</div>
      ${opts.remaining != null ? `<div class="payamts"><div class="pr"><span>${E(t("pay.total"))}</span><b><bdi>${E(money(p.total))}</bdi></b></div>
          <div class="pr adv"><span>${E(t("pay.balance"))}</span><b><bdi>${E(money(opts.remaining))}</bdi></b></div></div>`
        : `${p.required ? `<p class="paypol">${E(t("pay.policy2", { over: A.num(p.over), pct: A.num(p.pct) }))}</p>` : ""}${amountsHtml(p, t, money)}`}
      ${opts.tbc ? `<p class="paynote">${E(t("pay.tbcNote"))}</p>` : ""}
      <div class="cliq" id="cliqPanel">
        <div class="cq-row"><div><span>${E(t("pay.alias"))}</span><b dir="ltr" class="cq-alias">${E(opts.cliq.alias)}</b></div>
          <button type="button" class="cq-copy" data-pay-copy aria-live="polite">${E(t("pay.copy"))}</button></div>
        <div class="cq-row"><div><span>${E(t("pay.name"))}</span><b dir="ltr">${E(opts.cliq.name)}</b></div></div>
        <p class="cq-steps">${E(t("pay.steps2", { ref: opts.ref }))}</p></div>
      <p class="paynote">${E(t("pay.any"))}</p></div>`;
    el.addEventListener("click", async e => {
      const cp = e.target.closest("[data-pay-copy]"); if (!cp) return;
      const v = opts.cliq.alias;
      try { await navigator.clipboard.writeText(v); }
      catch (x) { const ta = document.createElement("textarea"); ta.value = v; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); } catch (y) { } ta.remove(); }
      cp.textContent = t("pay.copied"); cp.classList.add("on"); setTimeout(() => { cp.textContent = t("pay.copy"); cp.classList.remove("on"); }, 2200);
    });
  }
  root.AJPay = { mount, amountsHtml };
})(window);
