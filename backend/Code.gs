/* =====================================================================
   AL JALILAH – ORDERING BACKEND  (Google Apps Script, free)
   ---------------------------------------------------------------------
   • Stores the menu, translations, promo codes, settings and orders in
     the Google Sheet this script is attached to.
   • Recalculates every order on the server (prices, promo codes,
     delivery, gift) – the website can never set its own prices.
   • Saves each order, creates the PDF invoice, emails it to the owner
     and (optionally) sends a WhatsApp alert through CallMeBot.
   • Serves the private admin dashboard (password protected).

   PRIVATE SETTINGS live in  Project Settings → Script Properties
   (never in this code, never on the website):
     OWNER_EMAIL        where new orders are emailed            (required)
     ADMIN_PASSWORD     dashboard password, 10+ characters      (required)
     SITE_URL           e.g. https://yourname.github.io/aljalilah (required)
     CALLMEBOT_PHONE    optional – your WhatsApp number, e.g. 962797735820
     CALLMEBOT_APIKEY   optional – the key CallMeBot sends you
     GITHUB_TOKEN       for dashboard photo uploads: a fine-grained GitHub token with
                        "Contents: Read and write" on the website repository only
     GITHUB_REPO        optional – owner/name of that repository (default below)
   The pricing engine (Pricing) is in Pricing.gs – a copy of assets/pricing.js.
   ===================================================================== */

var TABLES = {
  Categories: { key: "id", cols: ["id", "order", "active", "number", "layout", "image", "gallery", "minQty"], i18n: ["name", "short", "intro"], json: ["gallery"] },
  Dishes: { key: "id", cols: ["id", "category", "order", "active", "image"], i18n: ["name", "desc", "section", "column"] },
  Items: { key: "id", cols: ["id", "dish", "order", "active", "available", "orderable", "price", "unit", "minQty", "step", "maxQty", "weightRange", "flag", "image"], i18n: ["size", "note"] },
  Discounts: { key: "code", cols: ["code", "active", "type", "value", "minOrder", "maxDiscount", "maxUses", "used", "start", "end", "scope", "phones", "campaign", "label"] },
  Orders: { key: "ref", cols: ["ref", "invoiceNo", "createdAt", "status", "lang", "name", "phone", "whatsapp", "area", "neighborhood", "address", "date", "time", "notes", "promo", "subtotal", "discount", "delivery", "total", "gift", "summary", "json", "token", "viewKey", "pdfId", "pdfOwnerId", "emailStatus", "whatsappStatus", "log", "payStatus", "deposit", "balance", "payRef", "received", "approval", "approvedAt", "provPdfId", "approvedPdfId"] }
};
var BOOL = ["active", "available", "orderable", "weightRange"];
var NUM = ["order", "price", "minQty", "step", "maxQty", "value", "minOrder", "maxDiscount", "maxUses", "used", "subtotal", "discount", "delivery", "total", "deposit", "balance", "received"];
/* ORDER status (the kitchen / delivery side). Payment status and invoice approval are separate – see the payment ledger. */
var STATUSES = ["new", "review", "confirmed", "preparing", "out", "completed", "cancelled"];
/* statuses of the earlier advance-payment flow (v6): stored on older orders, shown as "new" – the Sheet keeps the original value */
var LEGACY_PAY_STATUSES_ = ["awaiting_payment", "payment_review", "deposit_verified", "payment_issue"];
/* only an order approved by the company (dashboard ▸ Approve order) can move to these statuses */
var NEEDS_APPROVAL_ = ["confirmed", "preparing", "out", "completed"];
/* advance payment (CliQ) – used until the owner saves "payment" in the dashboard (Settings ▸ Advance payment) */
var PAYMENT_DEFAULTS_ = { enabled: true, depositOver: 50, depositPct: 50, cliqAlias: "WCATERING", cliqName: "WAHHAJ ABURAYYAN" };
var TZ = "Asia/Amman";

/* ------------------------------------------------------------------ */
/* HTTP entry points                                                   */
/* ------------------------------------------------------------------ */
function doGet(e) {
  var p = (e && e.parameter) || {};
  try {
    if (p.action === "catalog") return json_(publicCatalog_());
    if (p.action === "invoice") return json_(customerInvoice_(p.ref, p.k));
    if (p.action === "ping") return json_({ ok: true, time: new Date().toISOString() });
    return json_({ ok: false, error: "UNKNOWN_ACTION" });
  } catch (err) { return json_({ ok: false, error: "SERVER", message: String(err) }); }
}

function doPost(e) {
  var body;
  try { body = JSON.parse((e && e.postData && e.postData.contents) || "{}"); }
  catch (x) { return json_({ ok: false, error: "BAD_JSON" }); }
  try {
    if (body.action === "quote") return json_(apiQuote_(body));
    if (body.action === "order") return json_(apiOrder_(body));
    if (body.action === "admin") return json_(apiAdmin_(body));
    return json_({ ok: false, error: "UNKNOWN_ACTION" });
  } catch (err) {
    console.error(err && err.stack || err);
    return json_({ ok: false, error: "SERVER", message: String(err && err.message || err) });
  }
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ""; }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }
function today_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd"); }
function nowStr_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm"); }

/* ------------------------------------------------------------------ */
/* Sheet access                                                        */
/* ------------------------------------------------------------------ */
function ss_() {
  var id = prop_("SHEET_ID");
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw new Error("Missing sheet tab: " + name + " – run setup()");
  return sh;
}
function langs_() {
  var s = readSettings_();
  return ((s.languages || []).map(function (l) { return l.code; })).filter(Boolean);
}
/* read a table into objects; i18n columns name_en, name_ar … become {name:{en,ar}} */
function readTable_(name, lastN) {
  var def = TABLES[name], sh = sheet_(name), nR = sh.getLastRow(), nC = sh.getLastColumn();
  if (nR < 2) return [];
  var head = sh.getRange(1, 1, 1, nC).getValues()[0].map(String), out = [];
  var from = lastN ? Math.max(2, nR - lastN + 1) : 2;
  var v = [head].concat(sh.getRange(from, 1, nR - from + 1, nC).getValues());
  for (var r = 1; r < v.length; r++) {
    var row = v[r], o = {}, empty = true;
    for (var c = 0; c < head.length; c++) {
      var h = head[c], val = row[c];
      if (h === "") continue;
      if (val !== "" && val !== null) empty = false;
      var m = h.match(/^([a-zA-Z]+)_([a-z]{2,3})$/);
      if (m && def.i18n && def.i18n.indexOf(m[1]) >= 0) {
        if (val !== "") { o[m[1]] = o[m[1]] || {}; o[m[1]][m[2]] = String(val); }
        continue;
      }
      o[h] = cell_(h, val, def);
    }
    if (!empty) out.push(o);
  }
  return out;
}
function cell_(h, val, def) {
  if (val instanceof Date) return Utilities.formatDate(val, TZ, h === "createdAt" ? "yyyy-MM-dd HH:mm" : "yyyy-MM-dd");
  if (BOOL.indexOf(h) >= 0) return val === true || String(val).toUpperCase() === "TRUE";
  if (NUM.indexOf(h) >= 0) return val === "" || val === null ? null : Number(val);
  if (def.json && def.json.indexOf(h) >= 0) { try { return val ? JSON.parse(val) : null; } catch (e) { return null; } }
  return val === null ? "" : val;
}
/* write one record (insert or update by key); adds missing columns */
function writeRecord_(name, rec) {
  var def = TABLES[name], sh = sheet_(name), last = Math.max(sh.getLastColumn(), 1);
  var head = sh.getRange(1, 1, 1, last).getValues()[0].map(String);
  var flat = {};
  Object.keys(rec).forEach(function (k) {
    var v = rec[k];
    if (def.i18n && def.i18n.indexOf(k) >= 0 && v && typeof v === "object") {
      Object.keys(v).forEach(function (l) { flat[k + "_" + l] = v[l] == null ? "" : String(v[l]); });
    } else if (def.json && def.json.indexOf(k) >= 0) flat[k] = v == null ? "" : JSON.stringify(v);
    else flat[k] = v == null ? "" : v;
  });
  Object.keys(flat).forEach(function (k) {
    if (head.indexOf(k) >= 0) return;
    head.push(k);
    if (sh.getMaxColumns() < head.length) sh.insertColumnsAfter(sh.getMaxColumns(), head.length - sh.getMaxColumns());
    sh.getRange(1, head.length).setValue(k);
    if (name === "Orders") sh.getRange(1, head.length, sh.getMaxRows(), 1).setNumberFormat("@");   // plain text, like the other order columns
  });
  var keyCol = head.indexOf(def.key), keyVal = String(rec[def.key]), rowIx = -1;
  var n = sh.getLastRow();
  if (n > 1) {
    var keys = sh.getRange(2, keyCol + 1, n - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) if (String(keys[i][0]) === keyVal) { rowIx = i + 2; break; }
  }
  /* an existing ORDER is updated cell by cell: only the fields given are written, so two updates at the same moment
     (e.g. a status change and a payment) can never put back an older copy of the other one's data */
  if (rowIx > 0 && name === "Orders") {
    Object.keys(flat).forEach(function (k) { if (k !== def.key) sh.getRange(rowIx, head.indexOf(k) + 1).setValue(flat[k]); });
    return rowIx;
  }
  var row;
  if (rowIx > 0) row = sh.getRange(rowIx, 1, 1, head.length).getValues()[0];
  else { row = head.map(function () { return ""; }); rowIx = n + 1; }
  head.forEach(function (h, i) { if (flat.hasOwnProperty(h)) row[i] = flat[h]; });
  sh.getRange(rowIx, 1, 1, head.length).setValues([row]);
  return rowIx;
}
function deleteRecord_(name, key) {
  var def = TABLES[name], sh = sheet_(name), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var col = head.indexOf(def.key) + 1, n = sh.getLastRow();
  if (n < 2) return false;
  var keys = sh.getRange(2, col, n - 1, 1).getValues();
  for (var i = keys.length - 1; i >= 0; i--) if (String(keys[i][0]) === String(key)) { sh.deleteRow(i + 2); return true; }
  return false;
}
function readSettings_() {
  var key = "settings:" + catVer_(), cache = CacheService.getScriptCache(), hit = cache.get(key);   // read the version FIRST (see bump_)
  if (hit) return JSON.parse(hit);
  var v = sheet_("Settings").getDataRange().getValues(), s = {};
  for (var r = 1; r < v.length; r++) if (v[r][0]) { try { s[v[r][0]] = JSON.parse(v[r][1]); } catch (e) { s[v[r][0]] = v[r][1]; } }
  var pay = s.payment && typeof s.payment === "object" ? s.payment : {};
  Object.keys(PAYMENT_DEFAULTS_).forEach(function (k) { if (pay[k] === undefined || pay[k] === null || pay[k] === "") pay[k] = PAYMENT_DEFAULTS_[k]; });
  s.payment = pay;
  cache.put(key, JSON.stringify(s), 21600);
  return s;
}
function writeSetting_(key, value) {
  var sh = sheet_("Settings"), v = sh.getDataRange().getValues();
  for (var r = 1; r < v.length; r++) if (v[r][0] === key) { sh.getRange(r + 1, 2).setValue(JSON.stringify(value)); bump_(); return; }
  sh.appendRow([key, JSON.stringify(value)]); bump_();
}
/* Built-in texts for newer features, used until the same key is added to the UI sheet
   (editing a text in the dashboard → Languages & texts saves it to the sheet). */
var UI_DEFAULTS_ = {
  "f.timeReq": { en: "Delivery time", ar: "وقت التوصيل", tr: "Teslimat saati", es: "Hora de entrega", fr: "Heure de livraison", bg: "Час на доставка", ru: "Время доставки", uk: "Час доставки" },
  "err.time": { en: "Please choose a delivery time.", ar: "يرجى اختيار وقت التوصيل.", tr: "Lütfen bir teslimat saati seçin.", es: "Elija una hora de entrega.", fr: "Choisissez une heure de livraison.", bg: "Изберете час на доставка.", ru: "Выберите время доставки.", uk: "Оберіть час доставки." },
  "notice.normal": { en: "Please place your order at least {hours} hours before your requested delivery time.", ar: "يرجى تقديم طلبك قبل {hours} ساعة على الأقل من موعد التوصيل المطلوب.", tr: "Lütfen siparişinizi istediğiniz teslimat saatinden en az {hours} saat önce verin.", es: "Haga su pedido con al menos {hours} horas de antelación a la hora de entrega deseada.", fr: "Merci de passer votre commande au moins {hours} heures avant l'heure de livraison souhaitée.", bg: "Моля, направете поръчката си поне {hours} часа преди желания час на доставка.", ru: "Пожалуйста, оформляйте заказ не менее чем за {hours} часа до желаемого времени доставки.", uk: "Будь ласка, оформлюйте замовлення щонайменше за {hours} години до бажаного часу доставки." },
  "notice.ramadan": { en: "During Ramadan, we accept same-day delivery orders, provided the order is placed at least {hours} hours before the delivery time.", ar: "خلال شهر رمضان، نستقبل طلبات التوصيل في نفس اليوم، بشرط تقديم الطلب قبل موعد التوصيل ب{hoursAr} على الأقل.", tr: "Ramazan boyunca aynı gün teslimat siparişlerini kabul ediyoruz; yeter ki sipariş, teslimat saatinden en az {hours} saat önce verilsin.", es: "Durante el Ramadán aceptamos pedidos con entrega el mismo día, siempre que se realicen al menos {hours} horas antes de la hora de entrega.", fr: "Pendant le Ramadan, nous acceptons les commandes livrées le jour même, à condition qu'elles soient passées au moins {hours} heures avant l'heure de livraison.", bg: "По време на Рамазан приемаме поръчки с доставка в същия ден, при условие че са направени поне {hours} часа преди часа на доставка.", ru: "Во время Рамадана мы принимаем заказы с доставкой в тот же день, если заказ оформлен не менее чем за {hours} часа до времени доставки.", uk: "Під час Рамадану ми приймаємо замовлення з доставкою того ж дня, якщо замовлення оформлено щонайменше за {hours} години до часу доставки." },
  "err.notice": { en: "This delivery time is too soon. The earliest time we can accept is {earliest}. Please choose another time.", ar: "موعد التوصيل هذا قريب جداً. أقرب موعد يمكننا قبوله هو {earliest}. يرجى اختيار موعد آخر.", tr: "Bu teslimat saati çok yakın. Kabul edebileceğimiz en erken zaman {earliest}. Lütfen başka bir saat seçin.", es: "Esta hora de entrega es demasiado pronto. Lo más pronto que podemos aceptar es {earliest}. Elija otra hora, por favor.", fr: "Cette heure de livraison est trop proche. Le plus tôt possible est {earliest}. Merci de choisir une autre heure.", bg: "Този час на доставка е твърде скоро. Най-ранният възможен час е {earliest}. Моля, изберете друг час.", ru: "Это время доставки слишком близко. Самое раннее возможное время — {earliest}. Пожалуйста, выберите другое время.", uk: "Цей час доставки занадто близько. Найраніший можливий час — {earliest}. Будь ласка, оберіть інший час." },
  "home.advance": { en: "Advance orders only — allowing us the time to prepare every dish with the care it deserves.", ar: "نستقبل طلباتكم مسبقاً لنمنح كل طبق الوقت والعناية التي يستحقها.", tr: "Yalnızca ön sipariş kabul ediyoruz — her yemeği hak ettiği özenle hazırlayabilmek için.", es: "Solo pedidos por anticipado: así dedicamos a cada plato el tiempo y el cuidado que merece.", fr: "Uniquement sur commande à l'avance — pour offrir à chaque plat le temps et le soin qu'il mérite.", bg: "Приемаме само предварителни поръчки — за да отделим на всяко ястие времето и грижата, които заслужава.", ru: "Мы принимаем только предварительные заказы — чтобы уделить каждому блюду время и заботу, которых оно заслуживает.", uk: "Ми приймаємо лише попередні замовлення — щоб приділити кожній страві час і турботу, на які вона заслуговує." },
  "sameday.msg": { en: "We're sorry — outside Ramadan we can't accept same-day orders, as we need enough time to prepare your order and serve it at its very best.", ar: "نعتذر منك، لا يمكننا تلبية الطلب في نفس اليوم خارج شهر رمضان، لأننا نحتاج إلى وقت كافٍ لتحضير طلبك وتقديمه بأفضل جودة.", tr: "Üzgünüz — Ramazan dışında aynı gün teslimat siparişi alamıyoruz; siparişinizi en iyi kalitede hazırlayıp sunabilmek için yeterli zamana ihtiyacımız var.", es: "Lo sentimos: fuera del Ramadán no podemos aceptar pedidos para el mismo día, ya que necesitamos tiempo suficiente para preparar su pedido y servirlo con la mejor calidad.", fr: "Nous sommes désolés : en dehors du Ramadan, nous ne pouvons pas accepter de commande livrée le jour même, car il nous faut suffisamment de temps pour préparer votre commande et vous la servir dans les meilleures conditions.", bg: "Съжаляваме — извън Рамазан не можем да приемаме поръчки за същия ден, тъй като ни е нужно достатъчно време, за да приготвим поръчката ви и да я поднесем в най-добро качество.", ru: "Приносим извинения — вне Рамадана мы не можем принять заказ на тот же день: нам нужно достаточно времени, чтобы приготовить ваш заказ и подать его в лучшем виде.", uk: "Перепрошуємо — поза Рамаданом ми не можемо прийняти замовлення на той самий день: нам потрібно достатньо часу, щоб приготувати ваше замовлення й подати його в найкращому вигляді." },
  "sameday.options": { en: "We'd be glad to help in one of two ways:", ar: "يسعدنا خدمتك بأحد الخيارين:", tr: "Size iki şekilde memnuniyetle yardımcı olabiliriz:", es: "Con gusto le ayudamos de una de estas dos formas:", fr: "Nous serons ravis de vous aider de l'une de ces deux façons :", bg: "С удоволствие ще ви помогнем по един от двата начина:", ru: "Мы с радостью поможем вам одним из двух способов:", uk: "Ми із задоволенням допоможемо вам одним із двох способів:" },
  "sameday.call": { en: "Call us and we'll help you", ar: "التواصل معنا هاتفياً لمساعدتك", tr: "Bizi arayın, size yardımcı olalım", es: "Llámenos y le ayudaremos", fr: "Appelez-nous, nous vous aiderons", bg: "Обадете ни се и ще ви помогнем", ru: "Позвоните нам — мы поможем", uk: "Зателефонуйте нам — ми допоможемо" },
  "sameday.move": { en: "Move your order to the earliest available time and continue", ar: "تأجيل طلبك إلى أقرب موعد متاح ومتابعة تثبيت طلبك", tr: "Siparişinizi en yakın uygun zamana alın ve devam edin", es: "Pasar su pedido a la primera hora disponible y continuar", fr: "Reporter votre commande au premier créneau disponible et continuer", bg: "Преместете поръчката за най-ранния свободен час и продължете", ru: "Перенести заказ на ближайшее доступное время и продолжить", uk: "Перенести замовлення на найближчий доступний час і продовжити" },
  "sameday.when": { en: "Earliest available: {when}", ar: "أقرب موعد متاح: {when}", tr: "En yakın uygun zaman: {when}", es: "Primera hora disponible: {when}", fr: "Premier créneau disponible : {when}", bg: "Най-ранен свободен час: {when}", ru: "Ближайшее доступное время: {when}", uk: "Найближчий доступний час: {when}" },
  "sameday.thanks": { en: "Thank you for choosing Al Jalilah Arabian Hospitality.", ar: "شكراً لاختيارك الجليلة للضيافة العربية.", tr: "Al Jalilah Arap Misafirperverliği'ni tercih ettiğiniz için teşekkür ederiz.", es: "Gracias por elegir Al Jalilah, hospitalidad árabe.", fr: "Merci d'avoir choisi Al Jalilah, l'hospitalité arabe.", bg: "Благодарим ви, че избрахте Al Jalilah – арабско гостоприемство.", ru: "Спасибо, что выбрали Al Jalilah — арабское гостеприимство.", uk: "Дякуємо, що обрали Al Jalilah — арабську гостинність." },
  "notice.moved": { en: "Your delivery is now set for {when}. Please review your details and confirm your order.", ar: "تم تحديد موعد التوصيل في {when}. يرجى مراجعة بياناتك ومتابعة تثبيت طلبك.", tr: "Teslimatınız {when} olarak ayarlandı. Lütfen bilgilerinizi kontrol edip siparişinizi onaylayın.", es: "Su entrega queda fijada para el {when}. Revise sus datos y confirme su pedido.", fr: "Votre livraison est fixée au {when}. Vérifiez vos informations puis confirmez votre commande.", bg: "Доставката ви е насрочена за {when}. Моля, проверете данните си и потвърдете поръчката.", ru: "Доставка назначена на {when}. Пожалуйста, проверьте данные и подтвердите заказ.", uk: "Доставку призначено на {when}. Будь ласка, перевірте дані та підтвердьте замовлення." },
  "hours.normal": { en: "We deliver daily from 12:00 noon until midnight.", ar: "نوصّل طلباتكم يومياً من الساعة 12 ظهراً حتى منتصف الليل.", tr: "Her gün öğlen 12:00'den gece yarısına kadar teslimat yapıyoruz.", es: "Entregamos todos los días de 12:00 del mediodía a medianoche.", fr: "Nous livrons tous les jours de 12 h (midi) à minuit.", bg: "Доставяме всеки ден от 12:00 на обяд до полунощ.", ru: "Мы доставляем ежедневно с 12:00 до полуночи.", uk: "Ми доставляємо щодня з 12:00 до опівночі." },
  "hours.ramadan": { en: "During Ramadan we deliver from 12:00 noon until 3:00 AM.", ar: "خلال شهر رمضان نوصّل طلباتكم من الساعة 12 ظهراً حتى الساعة 3 فجراً.", tr: "Ramazan boyunca öğlen 12:00'den gece 03:00'e kadar teslimat yapıyoruz.", es: "Durante el Ramadán entregamos de 12:00 del mediodía a 3:00 de la madrugada.", fr: "Pendant le Ramadan, nous livrons de 12 h (midi) à 3 h du matin.", bg: "По време на Рамазан доставяме от 12:00 на обяд до 3:00 през нощта.", ru: "Во время Рамадана мы доставляем с 12:00 до 3:00 ночи.", uk: "Під час Рамадану ми доставляємо з 12:00 до 3:00 ночі." },
  "err.hours": { en: "This time is outside our delivery hours. The earliest time we can accept is {earliest}. Please choose another time.", ar: "هذا الوقت خارج أوقات التوصيل لدينا. أقرب موعد يمكننا قبوله هو {earliest}. يرجى اختيار موعد آخر.", tr: "Bu saat teslimat saatlerimizin dışında. Kabul edebileceğimiz en erken zaman {earliest}. Lütfen başka bir saat seçin.", es: "Esta hora está fuera de nuestro horario de entrega. Lo más pronto que podemos aceptar es {earliest}. Elija otra hora, por favor.", fr: "Cette heure est en dehors de nos horaires de livraison. Le plus tôt possible est {earliest}. Merci de choisir une autre heure.", bg: "Този час е извън работното ни време за доставка. Най-ранният възможен час е {earliest}. Моля, изберете друг час.", ru: "Это время вне наших часов доставки. Самое раннее возможное время — {earliest}. Пожалуйста, выберите другое время.", uk: "Цей час поза нашими годинами доставки. Найраніший можливий час — {earliest}. Будь ласка, оберіть інший час." },
  "delivery.promoLine": { en: "Delivery within {area} – {was} {free}", ar: "التوصيل داخل {area} – {was} {free}", tr: "{area} içi teslimat – {was} {free}", es: "Entrega en {area}: {was} {free}", fr: "Livraison à {area} : {was} {free}", bg: "Доставка в {area} – {was} {free}", ru: "Доставка по {area} — {was} {free}", uk: "Доставка по {area} — {was} {free}" },
  "delivery.promo": { en: "Complimentary Delivery – Our Opening Gift to You! 🎁", ar: "التوصيل هدية منا بمناسبة الافتتاح 🎁", tr: "Ücretsiz Teslimat – Açılışımıza Özel Size Hediyemiz! 🎁", es: "Entrega gratuita: ¡nuestro regalo de inauguración para usted! 🎁", fr: "Livraison offerte – notre cadeau d'ouverture pour vous ! 🎁", bg: "Безплатна доставка – нашият подарък за откриването! 🎁", ru: "Бесплатная доставка — наш подарок в честь открытия! 🎁", uk: "Безкоштовна доставка — наш подарунок з нагоди відкриття! 🎁" },
  "pay.title": { en: "Advance payment", ar: "الدفعة المقدّمة", tr: "Ön ödeme", es: "Pago por adelantado", fr: "Acompte", bg: "Авансово плащане", ru: "Предоплата", uk: "Передоплата" },
  "pay.total": { en: "Order total", ar: "إجمالي الطلب", tr: "Sipariş toplamı", es: "Total del pedido", fr: "Total de la commande", bg: "Обща сума на поръчката", ru: "Сумма заказа", uk: "Сума замовлення" },
  "pay.balance": { en: "Remaining balance", ar: "المبلغ المتبقي", tr: "Kalan tutar", es: "Saldo pendiente", fr: "Solde restant", bg: "Оставаща сума", ru: "Остаток к оплате", uk: "Залишок до сплати" },
  "pay.method": { en: "Payment method", ar: "طريقة الدفع", tr: "Ödeme yöntemi", es: "Método de pago", fr: "Moyen de paiement", bg: "Начин на плащане", ru: "Способ оплаты", uk: "Спосіб оплати" },
  "pay.cliq": { en: "CliQ – Bank Transfer", ar: "CliQ – تحويل بنكي", tr: "CliQ – Banka havalesi", es: "CliQ – Transferencia bancaria", fr: "CliQ – Virement bancaire", bg: "CliQ – Банков превод", ru: "CliQ – Банковский перевод", uk: "CliQ – Банківський переказ" },
  "pay.alias": { en: "CliQ alias", ar: "الاسم المستعار (Alias) في CliQ", tr: "CliQ takma adı (alias)", es: "Alias de CliQ", fr: "Alias CliQ", bg: "CliQ псевдоним (alias)", ru: "Псевдоним CliQ (alias)", uk: "Псевдонім CliQ (alias)" },
  "pay.name": { en: "Beneficiary name", ar: "اسم المستفيد", tr: "Alıcı adı", es: "Nombre del beneficiario", fr: "Nom du bénéficiaire", bg: "Име на получателя", ru: "Имя получателя", uk: "Ім'я отримувача" },
  "pay.copy": { en: "Copy", ar: "نسخ", tr: "Kopyala", es: "Copiar", fr: "Copier", bg: "Копирай", ru: "Копировать", uk: "Копіювати" },
  "pay.copied": { en: "Copied", ar: "تم النسخ", tr: "Kopyalandı", es: "Copiado", fr: "Copié", bg: "Копирано", ru: "Скопировано", uk: "Скопійовано" },
  "pay.tbcNote": { en: "The delivery fee outside Amman is confirmed by phone and is not included in these amounts.", ar: "رسوم التوصيل خارج عمّان تُحدَّد هاتفياً وهي غير مشمولة في هذه المبالغ.", tr: "Amman dışı teslimat ücreti telefonla teyit edilir ve bu tutarlara dahil değildir.", es: "La tarifa de entrega fuera de Amán se confirma por teléfono y no está incluida en estos importes.", fr: "Les frais de livraison hors d'Amman sont confirmés par téléphone et ne sont pas inclus dans ces montants.", bg: "Таксата за доставка извън Аман се потвърждава по телефона и не е включена в тези суми.", ru: "Стоимость доставки за пределы Аммана уточняется по телефону и не входит в эти суммы.", uk: "Вартість доставки за межі Аммана уточнюється телефоном і не входить у ці суми." },
  "pay.suggested": { en: "Suggested advance ({pct}%)", ar: "الدفعة المقدّمة المقترحة ({pct}٪)", tr: "Önerilen ön ödeme (%{pct})", es: "Anticipo sugerido ({pct}%)", fr: "Acompte suggéré ({pct} %)", bg: "Препоръчителен аванс ({pct}%)", ru: "Рекомендуемая предоплата ({pct}%)", uk: "Рекомендована передоплата ({pct}%)" },
  "pay.policy2": { en: "For orders above JOD {over}, we kindly ask for an advance payment of {pct}% of the order total.", ar: "للطلبات التي تزيد قيمتها على {over} د.أ، نرجو سداد دفعة مقدّمة بنسبة {pct}٪ من إجمالي الطلب.", tr: "{over} JOD üzerindeki siparişler için sipariş toplamının %{pct}'i kadar ön ödeme rica ediyoruz.", es: "Para pedidos superiores a {over} JOD, le rogamos un pago por adelantado del {pct}% del total del pedido.", fr: "Pour les commandes de plus de {over} JOD, nous vous prions de régler un acompte de {pct} % du total de la commande.", bg: "За поръчки над {over} JOD молим за авансово плащане в размер на {pct}% от общата сума на поръчката.", ru: "Для заказов на сумму свыше {over} JOD просим внести предоплату в размере {pct}% от суммы заказа.", uk: "Для замовлень на суму понад {over} JOD просимо внести передоплату в розмірі {pct}% від суми замовлення." },
  "pay.any": { en: "You may transfer the suggested advance, a different amount or the full total. Our team records each payment once it has arrived in our account.", ar: "يمكنك تحويل الدفعة المقدّمة المقترحة أو مبلغ آخر أو كامل قيمة الطلب. يسجّل فريقنا كل دفعة بعد وصولها فعلياً إلى حسابنا.", tr: "Önerilen ön ödemeyi, farklı bir tutarı veya toplamın tamamını gönderebilirsiniz. Ekibimiz her ödemeyi hesabımıza ulaştıktan sonra kaydeder.", es: "Puede transferir el anticipo sugerido, otro importe o el total. Nuestro equipo registra cada pago una vez recibido en nuestra cuenta.", fr: "Vous pouvez virer l'acompte suggéré, un autre montant ou la totalité. Notre équipe enregistre chaque paiement dès sa réception sur notre compte.", bg: "Можете да преведете препоръчителния аванс, друга сума или цялата сума. Екипът ни отбелязва всяко плащане, след като постъпи по сметката ни.", ru: "Вы можете перевести рекомендуемую предоплату, другую сумму или всю сумму заказа. Наша команда регистрирует каждый платёж после его поступления на наш счёт.", uk: "Ви можете переказати рекомендовану передоплату, іншу суму або всю суму замовлення. Наша команда реєструє кожен платіж після його надходження на наш рахунок." },
  "pay.after2": { en: "After you send your order, our CliQ details will appear. Your order is confirmed once our team has reviewed and approved it.", ar: "بعد إرسال طلبك ستظهر لك بيانات CliQ الخاصة بنا، ويُثبَّت طلبك بعد مراجعته واعتماده من فريقنا.", tr: "Siparişinizi gönderdikten sonra CliQ bilgilerimiz görünecektir. Siparişiniz, ekibimiz inceleyip onayladığında kesinleşir.", es: "Tras enviar su pedido verá nuestros datos de CliQ. Su pedido queda confirmado cuando nuestro equipo lo revisa y aprueba.", fr: "Après l'envoi de votre commande, nos coordonnées CliQ s'afficheront. Votre commande est confirmée une fois examinée et approuvée par notre équipe.", bg: "След като изпратите поръчката, ще видите нашите данни за CliQ. Поръчката се потвърждава, след като екипът ни я прегледа и одобри.", ru: "После отправки заказа появятся наши реквизиты CliQ. Заказ подтверждается после проверки и одобрения нашей командой.", uk: "Після надсилання замовлення з'являться наші реквізити CliQ. Замовлення підтверджується після перевірки та схвалення нашою командою." },
  "pay.how": { en: "Pay by CliQ", ar: "الدفع عبر CliQ", tr: "CliQ ile ödeme", es: "Pago con CliQ", fr: "Paiement par CliQ", bg: "Плащане чрез CliQ", ru: "Оплата через CliQ", uk: "Оплата через CliQ" },
  "pay.steps2": { en: "Open your banking app, choose CliQ and send your transfer to the alias above. Check that the beneficiary name matches before you confirm, and add your order number {ref} to the transfer note.", ar: "افتح تطبيق البنك واختر CliQ، ثم حوّل المبلغ إلى الاسم المستعار أعلاه. تأكد من تطابق اسم المستفيد قبل تأكيد التحويل، واكتب رقم طلبك {ref} في ملاحظة التحويل.", tr: "Bankacılık uygulamanızı açın, CliQ'yu seçin ve havalenizi yukarıdaki takma ada gönderin. Onaylamadan önce alıcı adının eşleştiğini kontrol edin ve havale açıklamasına sipariş numaranızı ({ref}) yazın.", es: "Abra su aplicación bancaria, elija CliQ y envíe la transferencia al alias indicado arriba. Compruebe que el nombre del beneficiario coincide antes de confirmar y añada su número de pedido {ref} en el concepto.", fr: "Ouvrez votre application bancaire, choisissez CliQ et envoyez votre virement à l'alias ci-dessus. Vérifiez que le nom du bénéficiaire correspond avant de valider, et indiquez votre numéro de commande {ref} dans le motif du virement.", bg: "Отворете банковото си приложение, изберете CliQ и изпратете превода към псевдонима по-горе. Преди да потвърдите, проверете дали името на получателя съвпада, и впишете номера на поръчката {ref} в основанието на превода.", ru: "Откройте банковское приложение, выберите CliQ и отправьте перевод на указанный выше псевдоним. Перед подтверждением проверьте имя получателя и укажите номер заказа {ref} в назначении платежа.", uk: "Відкрийте банківський застосунок, оберіть CliQ і надішліть переказ на вказаний вище псевдонім. Перед підтвердженням перевірте ім'я отримувача та вкажіть номер замовлення {ref} у призначенні платежу." },
  "done.review": { en: "Our team will review your order and contact you to confirm it. Once it is approved, your company-approved invoice will be available through the same link.", ar: "سيراجع فريقنا طلبك ويتواصل معك لتأكيده. بعد اعتماده ستتوفر فاتورتك المعتمدة من الشركة عبر الرابط نفسه.", tr: "Ekibimiz siparişinizi inceleyip onaylamak için sizinle iletişime geçecek. Onaylandıktan sonra şirket onaylı faturanıza aynı bağlantıdan ulaşabilirsiniz.", es: "Nuestro equipo revisará su pedido y se pondrá en contacto con usted para confirmarlo. Una vez aprobado, su factura aprobada por la empresa estará disponible en el mismo enlace.", fr: "Notre équipe examinera votre commande et vous contactera pour la confirmer. Une fois approuvée, votre facture approuvée par l'entreprise sera disponible via le même lien.", bg: "Екипът ни ще прегледа поръчката ви и ще се свърже с вас, за да я потвърди. След одобрение одобрената от компанията фактура ще бъде достъпна на същия линк.", ru: "Наша команда проверит заказ и свяжется с вами для подтверждения. После одобрения счёт, утверждённый компанией, будет доступен по той же ссылке.", uk: "Наша команда перевірить замовлення та зв'яжеться з вами для підтвердження. Після схвалення рахунок, затверджений компанією, буде доступний за тим самим посиланням." },
  "doc.viewProv": { en: "View provisional order summary", ar: "عرض ملخص الطلب المبدئي", tr: "Ön sipariş özetini görüntüle", es: "Ver resumen provisional del pedido", fr: "Voir le récapitulatif provisoire", bg: "Преглед на предварителното обобщение", ru: "Предварительная сводка заказа", uk: "Попередній підсумок замовлення" },
  "doc.provTitle": { en: "Provisional Order Summary", ar: "ملخص طلب مبدئي", tr: "Ön Sipariş Özeti", es: "Resumen provisional del pedido", fr: "Récapitulatif provisoire de commande", bg: "Предварително обобщение на поръчката", ru: "Предварительная сводка заказа", uk: "Попередній підсумок замовлення" },
  "doc.provBanner": { en: "Unapproved – not an official invoice", ar: "فاتورة مبدئية – غير معتمدة من الشركة ولا تعتبر فاتورة نهائية.", tr: "Onaylanmamış – resmî fatura değildir", es: "No aprobado – no es una factura oficial", fr: "Non approuvé – ce n'est pas une facture officielle", bg: "Неодобрено – не е официална фактура", ru: "Не утверждено – не является официальным счётом", uk: "Не затверджено – не є офіційним рахунком" },
  "doc.provNote": { en: "This order and its invoice are awaiting review and approval by Al Jalilah. This summary is for your information only.", ar: "هذا الطلب وفاتورته بانتظار مراجعة الجليلة واعتمادها. هذا الملخص للاطلاع فقط.", tr: "Bu sipariş ve faturası Al Jalilah'ın inceleme ve onayını beklemektedir. Bu özet yalnızca bilgilendirme amaçlıdır.", es: "Este pedido y su factura están pendientes de revisión y aprobación por Al Jalilah. Este resumen es solo informativo.", fr: "Cette commande et sa facture sont en attente d'examen et d'approbation par Al Jalilah. Ce récapitulatif est fourni à titre informatif.", bg: "Тази поръчка и фактурата към нея очакват преглед и одобрение от Al Jalilah. Обобщението е само за информация.", ru: "Этот заказ и счёт к нему ожидают проверки и утверждения Al Jalilah. Сводка носит информационный характер.", uk: "Це замовлення та рахунок до нього очікують перевірки й затвердження Al Jalilah. Підсумок має лише інформаційний характер." },
  "doc.provNo": { en: "Provisional ref.", ar: "المرجع المبدئي", tr: "Ön referans", es: "Ref. provisional", fr: "Réf. provisoire", bg: "Предварителен №", ru: "Предварительный №", uk: "Попередній №" },
  "doc.orderNo": { en: "Order No.", ar: "رقم الطلب", tr: "Sipariş No.", es: "N.º de pedido", fr: "N° de commande", bg: "Поръчка №", ru: "Заказ №", uk: "Замовлення №" },
  "doc.apprTitle": { en: "Company Approved Invoice", ar: "فاتورة معتمدة من الشركة", tr: "Şirket Onaylı Fatura", es: "Factura aprobada por la empresa", fr: "Facture approuvée par l'entreprise", bg: "Фактура, одобрена от компанията", ru: "Счёт, утверждённый компанией", uk: "Рахунок, затверджений компанією" },
  "doc.apprOn": { en: "Approval date", ar: "تاريخ الاعتماد", tr: "Onay tarihi", es: "Fecha de aprobación", fr: "Date d'approbation", bg: "Дата на одобрение", ru: "Дата утверждения", uk: "Дата затвердження" },
  "doc.apprNote": { en: "This order has been reviewed and approved by Al Jalilah. This is a commercial order invoice; it is not a tax invoice.", ar: "تمت مراجعة هذا الطلب واعتماده من الجليلة. هذه فاتورة طلب تجارية وليست فاتورة ضريبية.", tr: "Bu sipariş Al Jalilah tarafından incelenmiş ve onaylanmıştır. Bu bir ticari sipariş faturasıdır; vergi faturası değildir.", es: "Este pedido ha sido revisado y aprobado por Al Jalilah. Es una factura comercial del pedido, no una factura fiscal.", fr: "Cette commande a été examinée et approuvée par Al Jalilah. Il s'agit d'une facture commerciale de commande, et non d'une facture fiscale.", bg: "Тази поръчка е прегледана и одобрена от Al Jalilah. Това е търговска фактура за поръчка, а не данъчна фактура.", ru: "Заказ проверен и утверждён Al Jalilah. Это коммерческий счёт по заказу, а не налоговый счёт-фактура.", uk: "Замовлення перевірено та затверджено Al Jalilah. Це комерційний рахунок за замовленням, а не податкова накладна." },
  "doc.payHist": { en: "Payment history", ar: "سجل الدفعات", tr: "Ödeme geçmişi", es: "Historial de pagos", fr: "Historique des paiements", bg: "История на плащанията", ru: "История платежей", uk: "Історія платежів" },
  "doc.date": { en: "Date", ar: "التاريخ", tr: "Tarih", es: "Fecha", fr: "Date", bg: "Дата", ru: "Дата", uk: "Дата" },
  "doc.ref": { en: "Reference", ar: "المرجع", tr: "Referans", es: "Referencia", fr: "Référence", bg: "Референция", ru: "Номер операции", uk: "Номер операції" },
  "doc.amount": { en: "Amount", ar: "المبلغ", tr: "Tutar", es: "Importe", fr: "Montant", bg: "Сума", ru: "Сумма", uk: "Сума" },
  "doc.received": { en: "Total received", ar: "إجمالي المبالغ المستلمة", tr: "Toplam alınan", es: "Total recibido", fr: "Total reçu", bg: "Общо получено", ru: "Всего получено", uk: "Усього отримано" },
  "doc.credit": { en: "Credit / refund due", ar: "رصيد دائن / مبلغ مستحق الإرجاع", tr: "Alacak / iade edilecek tutar", es: "Saldo a favor / reembolso pendiente", fr: "Avoir / remboursement dû", bg: "Кредит / сума за възстановяване", ru: "Переплата / к возврату", uk: "Переплата / до повернення" },
  "doc.payStatus": { en: "Payment status", ar: "حالة الدفع", tr: "Ödeme durumu", es: "Estado del pago", fr: "Statut du paiement", bg: "Статус на плащането", ru: "Статус оплаты", uk: "Статус оплати" },
  "doc.noPay": { en: "No payments have been recorded yet.", ar: "لم تُسجَّل أي دفعات بعد.", tr: "Henüz kayıtlı ödeme yok.", es: "Aún no se ha registrado ningún pago.", fr: "Aucun paiement n'a encore été enregistré.", bg: "Все още няма отбелязани плащания.", ru: "Платежи пока не зарегистрированы.", uk: "Платежі ще не зареєстровано." },
  "doc.reversed": { en: "Reversed", ar: "ملغاة", tr: "İptal edildi", es: "Anulado", fr: "Annulé", bg: "Сторнирано", ru: "Сторнирован", uk: "Сторновано" },
  "doc.reversal": { en: "Reversal of {id}", ar: "إلغاء القيد {id}", tr: "{id} iptali", es: "Anulación de {id}", fr: "Annulation de {id}", bg: "Сторно на {id}", ru: "Сторно {id}", uk: "Сторно {id}" },
  "pm.cliq": { en: "CliQ", ar: "CliQ", tr: "CliQ", es: "CliQ", fr: "CliQ", bg: "CliQ", ru: "CliQ", uk: "CliQ" },
  "pm.cash": { en: "Cash", ar: "نقداً", tr: "Nakit", es: "Efectivo", fr: "Espèces", bg: "В брой", ru: "Наличные", uk: "Готівка" },
  "pm.bank": { en: "Bank transfer", ar: "تحويل بنكي", tr: "Banka havalesi", es: "Transferencia bancaria", fr: "Virement bancaire", bg: "Банков превод", ru: "Банковский перевод", uk: "Банківський переказ" },
  "pm.card": { en: "Card", ar: "بطاقة", tr: "Kart", es: "Tarjeta", fr: "Carte", bg: "Карта", ru: "Карта", uk: "Картка" },
  "pm.other": { en: "Other", ar: "أخرى", tr: "Diğer", es: "Otro", fr: "Autre", bg: "Друго", ru: "Другое", uk: "Інше" },
  "ps.awaiting": { en: "Awaiting payment", ar: "بانتظار الدفع", tr: "Ödeme bekleniyor", es: "Pendiente de pago", fr: "En attente de paiement", bg: "Очаква се плащане", ru: "Ожидается оплата", uk: "Очікується оплата" },
  "ps.partial": { en: "Partially paid", ar: "مدفوع جزئياً", tr: "Kısmen ödendi", es: "Pagado parcialmente", fr: "Partiellement payé", bg: "Частично платено", ru: "Частично оплачен", uk: "Частково оплачено" },
  "ps.paid": { en: "Paid in full", ar: "مدفوع بالكامل", tr: "Tamamı ödendi", es: "Pagado en su totalidad", fr: "Entièrement payé", bg: "Изцяло платено", ru: "Оплачен полностью", uk: "Оплачено повністю" },
  "ps.overpaid": { en: "Overpaid", ar: "مدفوع بالزيادة", tr: "Fazla ödendi", es: "Pagado en exceso", fr: "Trop-perçu", bg: "Надплатено", ru: "Переплата", uk: "Переплата" },
  "ap.provisional": { en: "Provisional", ar: "مبدئية", tr: "Ön (onaysız)", es: "Provisional", fr: "Provisoire", bg: "Предварителна", ru: "Предварительный", uk: "Попередній" },
  "ap.approved": { en: "Company approved", ar: "معتمدة من الشركة", tr: "Şirket onaylı", es: "Aprobada por la empresa", fr: "Approuvée par l'entreprise", bg: "Одобрена от компанията", ru: "Утверждён компанией", uk: "Затверджено компанією" },
  "led.title": { en: "Payments & invoice", ar: "الدفعات والفاتورة", tr: "Ödemeler ve fatura", es: "Pagos y factura", fr: "Paiements et facture", bg: "Плащания и фактура", ru: "Платежи и счёт", uk: "Платежі та рахунок" },
  "led.notReq": { en: "Not required", ar: "غير مطلوبة", tr: "Gerekli değil", es: "No requerido", fr: "Non requis", bg: "Не се изисква", ru: "Не требуется", uk: "Не потрібна" },
  "led.orderStatus": { en: "Order status", ar: "حالة الطلب", tr: "Sipariş durumu", es: "Estado del pedido", fr: "Statut de la commande", bg: "Статус на поръчката", ru: "Статус заказа", uk: "Статус замовлення" },
  "led.approval": { en: "Invoice approval", ar: "اعتماد الفاتورة", tr: "Fatura onayı", es: "Aprobación de la factura", fr: "Approbation de la facture", bg: "Одобрение на фактурата", ru: "Утверждение счёта", uk: "Затвердження рахунку" },
  "led.record": { en: "Record payment", ar: "تسجيل دفعة", tr: "Ödeme kaydet", es: "Registrar pago", fr: "Enregistrer un paiement", bg: "Отбележи плащане", ru: "Записать платёж", uk: "Записати платіж" },
  "led.amount": { en: "Amount received (JOD)", ar: "المبلغ المستلم (د.أ)", tr: "Alınan tutar (JOD)", es: "Importe recibido (JOD)", fr: "Montant reçu (JOD)", bg: "Получена сума (JOD)", ru: "Полученная сумма (JOD)", uk: "Отримана сума (JOD)" },
  "led.ref": { en: "Transaction / reference no. (optional)", ar: "رقم العملية / المرجع (اختياري)", tr: "İşlem / referans no. (isteğe bağlı)", es: "N.º de operación / referencia (opcional)", fr: "N° de transaction / référence (facultatif)", bg: "№ на транзакция / референция (по избор)", ru: "№ операции (необязательно)", uk: "№ операції (необов'язково)" },
  "led.date": { en: "Date received", ar: "تاريخ الاستلام", tr: "Alınma tarihi", es: "Fecha de recepción", fr: "Date de réception", bg: "Дата на получаване", ru: "Дата получения", uk: "Дата отримання" },
  "led.note": { en: "Internal note (optional)", ar: "ملاحظة داخلية (اختيارية)", tr: "Dahili not (isteğe bağlı)", es: "Nota interna (opcional)", fr: "Note interne (facultative)", bg: "Вътрешна бележка (по избор)", ru: "Внутренняя заметка (необязательно)", uk: "Внутрішня примітка (необов'язково)" },
  "led.by": { en: "Your name (for the audit trail, optional)", ar: "اسمك (لسجل التدقيق، اختياري)", tr: "Adınız (denetim kaydı için, isteğe bağlı)", es: "Su nombre (para el registro de auditoría, opcional)", fr: "Votre nom (pour l'historique, facultatif)", bg: "Вашето име (за одитната следа, по избор)", ru: "Ваше имя (для журнала, необязательно)", uk: "Ваше ім'я (для журналу, необов'язково)" },
  "led.save": { en: "Save payment", ar: "حفظ الدفعة", tr: "Ödemeyi kaydet", es: "Guardar pago", fr: "Enregistrer", bg: "Запази плащането", ru: "Сохранить платёж", uk: "Зберегти платіж" },
  "led.confirm": { en: "Record {amount} received by {method} for order {ref}? Only record money that has actually arrived.", ar: "تسجيل مبلغ {amount} مستلم عبر {method} للطلب {ref}؟ سجّل فقط المبالغ التي وصلت فعلياً.", tr: "{ref} siparişi için {method} ile alınan {amount} kaydedilsin mi? Yalnızca gerçekten ulaşan tutarları kaydedin.", es: "¿Registrar {amount} recibidos por {method} para el pedido {ref}? Registre solo el dinero que haya llegado realmente.", fr: "Enregistrer {amount} reçus par {method} pour la commande {ref} ? N'enregistrez que l'argent réellement reçu.", bg: "Да се отбележат ли {amount}, получени чрез {method}, за поръчка {ref}? Отбелязвайте само реално постъпили суми.", ru: "Записать {amount}, полученные через {method}, по заказу {ref}? Записывайте только фактически поступившие деньги.", uk: "Записати {amount}, отримані через {method}, за замовленням {ref}? Записуйте лише кошти, що фактично надійшли." },
  "led.errAmount": { en: "Enter an amount greater than 0 (at most 3 decimals).", ar: "أدخل مبلغاً أكبر من صفر (بحد أقصى 3 خانات عشرية).", tr: "0'dan büyük bir tutar girin (en fazla 3 ondalık).", es: "Introduzca un importe mayor que 0 (máximo 3 decimales).", fr: "Saisissez un montant supérieur à 0 (3 décimales au plus).", bg: "Въведете сума, по-голяма от 0 (до 3 знака след десетичната запетая).", ru: "Введите сумму больше 0 (не более 3 знаков после запятой).", uk: "Введіть суму, більшу за 0 (не більше 3 знаків після коми)." },
  "led.errDate": { en: "Enter the date the payment was received (not in the future).", ar: "أدخل تاريخ استلام الدفعة (لا يكون في المستقبل).", tr: "Ödemenin alındığı tarihi girin (ileri bir tarih olamaz).", es: "Indique la fecha de recepción del pago (no futura).", fr: "Indiquez la date de réception du paiement (pas dans le futur).", bg: "Въведете датата на получаване (не в бъдещето).", ru: "Укажите дату получения платежа (не в будущем).", uk: "Вкажіть дату отримання платежу (не в майбутньому)." },
  "led.errMethod": { en: "Choose the payment method.", ar: "اختر طريقة الدفع.", tr: "Ödeme yöntemini seçin.", es: "Elija el método de pago.", fr: "Choisissez le moyen de paiement.", bg: "Изберете начин на плащане.", ru: "Выберите способ оплаты.", uk: "Оберіть спосіб оплати." },
  "led.dup": { en: "A payment with the same amount, method and reference is already recorded for this order. Record it again anyway?", ar: "توجد دفعة مسجّلة لهذا الطلب بنفس المبلغ والطريقة والمرجع. هل تريد تسجيلها مرة أخرى رغم ذلك؟", tr: "Bu sipariş için aynı tutar, yöntem ve referansla bir ödeme zaten kayıtlı. Yine de tekrar kaydedilsin mi?", es: "Ya hay un pago registrado para este pedido con el mismo importe, método y referencia. ¿Registrarlo de nuevo de todos modos?", fr: "Un paiement de même montant, moyen et référence est déjà enregistré pour cette commande. L'enregistrer quand même ?", bg: "За тази поръчка вече е отбелязано плащане със същата сума, начин и референция. Да се отбележи ли отново?", ru: "По этому заказу уже записан платёж с той же суммой, способом и номером. Всё равно записать ещё раз?", uk: "За цим замовленням уже записано платіж із тією самою сумою, способом і номером. Все одно записати ще раз?" },
  "led.reverse": { en: "Reverse", ar: "إلغاء القيد", tr: "İptal et", es: "Anular", fr: "Annuler", bg: "Сторнирай", ru: "Сторнировать", uk: "Сторнувати" },
  "led.reverseAsk": { en: "Reason for reversing payment {id} (required). The original record is kept in the history.", ar: "سبب إلغاء قيد الدفعة {id} (إلزامي). يبقى القيد الأصلي محفوظاً في السجل.", tr: "{id} ödemesinin iptal nedeni (zorunlu). Asıl kayıt geçmişte saklanır.", es: "Motivo de la anulación del pago {id} (obligatorio). El registro original se conserva en el historial.", fr: "Motif de l'annulation du paiement {id} (obligatoire). L'enregistrement d'origine est conservé dans l'historique.", bg: "Причина за сторниране на плащане {id} (задължително). Първоначалният запис остава в историята.", ru: "Причина сторнирования платежа {id} (обязательно). Исходная запись сохраняется в истории.", uk: "Причина сторнування платежу {id} (обов'язково). Початковий запис зберігається в історії." },
  "led.errReason": { en: "Please enter a reason (at least 3 characters).", ar: "يرجى إدخال السبب (3 أحرف على الأقل).", tr: "Lütfen bir neden girin (en az 3 karakter).", es: "Indique un motivo (al menos 3 caracteres).", fr: "Indiquez un motif (3 caractères minimum).", bg: "Въведете причина (поне 3 знака).", ru: "Укажите причину (не менее 3 символов).", uk: "Вкажіть причину (щонайменше 3 символи)." },
  "led.errNotRev": { en: "This payment has already been reversed.", ar: "تم إلغاء قيد هذه الدفعة سابقاً.", tr: "Bu ödeme zaten iptal edildi.", es: "Este pago ya se anuló.", fr: "Ce paiement a déjà été annulé.", bg: "Това плащане вече е сторнирано.", ru: "Этот платёж уже сторнирован.", uk: "Цей платіж уже сторновано." },
  "led.errApproved": { en: "This order is already approved.", ar: "هذا الطلب معتمد مسبقاً.", tr: "Bu sipariş zaten onaylandı.", es: "Este pedido ya está aprobado.", fr: "Cette commande est déjà approuvée.", bg: "Тази поръчка вече е одобрена.", ru: "Этот заказ уже утверждён.", uk: "Це замовлення вже затверджено." },
  "led.errCancelled": { en: "A cancelled order cannot be approved.", ar: "لا يمكن اعتماد طلب ملغى.", tr: "İptal edilmiş bir sipariş onaylanamaz.", es: "No se puede aprobar un pedido cancelado.", fr: "Une commande annulée ne peut pas être approuvée.", bg: "Анулирана поръчка не може да бъде одобрена.", ru: "Отменённый заказ нельзя утвердить.", uk: "Скасоване замовлення не можна затвердити." },
  "led.legacy": { en: "Recorded before the payment ledger", ar: "مسجّلة قبل اعتماد سجل الدفعات", tr: "Ödeme defterinden önce kaydedildi", es: "Registrado antes del libro de pagos", fr: "Enregistré avant le registre des paiements", bg: "Отбелязано преди регистъра на плащанията", ru: "Записано до введения журнала платежей", uk: "Записано до запровадження журналу платежів" },
  "led.legacyRef": { en: "Earlier customer-reported reference (not proof of payment): {ref}", ar: "مرجع أبلغ عنه العميل سابقاً (ليس إثباتاً للدفع): {ref}", tr: "Müşterinin daha önce bildirdiği referans (ödeme kanıtı değildir): {ref}", es: "Referencia comunicada antes por el cliente (no es prueba de pago): {ref}", fr: "Référence communiquée auparavant par le client (pas une preuve de paiement) : {ref}", bg: "Референция, подадена по-рано от клиента (не е доказателство за плащане): {ref}", ru: "Номер, ранее сообщённый клиентом (не подтверждает оплату): {ref}", uk: "Номер, раніше повідомлений клієнтом (не підтверджує оплату): {ref}" },
  "led.recBy": { en: "Recorded by", ar: "سجّلها", tr: "Kaydeden", es: "Registrado por", fr: "Enregistré par", bg: "Отбелязано от", ru: "Записал", uk: "Записав" },
  "led.recAt": { en: "Recorded at", ar: "وقت التسجيل", tr: "Kayıt zamanı", es: "Registrado el", fr: "Enregistré le", bg: "Отбелязано на", ru: "Время записи", uk: "Час запису" },
  "led.credit": { en: "Excess – credit / refund due (for review)", ar: "مبلغ زائد – رصيد دائن / مستحق الإرجاع (للمراجعة)", tr: "Fazla tutar – alacak / iade (incelenecek)", es: "Exceso: saldo a favor / reembolso (a revisar)", fr: "Excédent – avoir / remboursement (à examiner)", bg: "Надвнесена сума – кредит / за възстановяване (за преглед)", ru: "Излишек – переплата / к возврату (на проверку)", uk: "Надлишок – переплата / до повернення (на перевірку)" },
  "led.approve": { en: "Approve order & issue approved invoice", ar: "اعتماد الطلب وإصدار الفاتورة المعتمدة", tr: "Siparişi onayla ve onaylı faturayı düzenle", es: "Aprobar el pedido y emitir la factura aprobada", fr: "Approuver la commande et émettre la facture approuvée", bg: "Одобри поръчката и издай одобрена фактура", ru: "Утвердить заказ и выставить утверждённый счёт", uk: "Затвердити замовлення та виставити затверджений рахунок" },
  "led.approveAsk": { en: "Approve order {ref} and issue the company-approved invoice? Payments stay exactly as recorded ({status}).", ar: "اعتماد الطلب {ref} وإصدار الفاتورة المعتمدة من الشركة؟ تبقى الدفعات كما هي مسجّلة ({status}).", tr: "{ref} siparişi onaylansın ve şirket onaylı fatura düzenlensin mi? Ödemeler kaydedildiği gibi kalır ({status}).", es: "¿Aprobar el pedido {ref} y emitir la factura aprobada por la empresa? Los pagos quedan tal como están registrados ({status}).", fr: "Approuver la commande {ref} et émettre la facture approuvée par l'entreprise ? Les paiements restent tels qu'enregistrés ({status}).", bg: "Да се одобри ли поръчка {ref} и да се издаде одобрена от компанията фактура? Плащанията остават, както са отбелязани ({status}).", ru: "Утвердить заказ {ref} и выставить счёт, утверждённый компанией? Платежи останутся как записаны ({status}).", uk: "Затвердити замовлення {ref} і виставити рахунок, затверджений компанією? Платежі залишаться як записано ({status})." },
  "led.approvedOn": { en: "Approved {at}", ar: "اعتُمدت في {at}", tr: "Onaylandı: {at}", es: "Aprobada el {at}", fr: "Approuvée le {at}", bg: "Одобрена на {at}", ru: "Утверждён {at}", uk: "Затверджено {at}" },
  "led.pdfProv": { en: "Provisional PDF", ar: "PDF المبدئية", tr: "Ön PDF", es: "PDF provisional", fr: "PDF provisoire", bg: "Предварителен PDF", ru: "Предварительный PDF", uk: "Попередній PDF" },
  "led.pdfAppr": { en: "Approved invoice PDF", ar: "PDF الفاتورة المعتمدة", tr: "Onaylı fatura PDF", es: "PDF de la factura aprobada", fr: "PDF de la facture approuvée", bg: "PDF на одобрената фактура", ru: "PDF утверждённого счёта", uk: "PDF затвердженого рахунку" },
  "led.sendWa": { en: "Send invoice link by WhatsApp", ar: "إرسال رابط الفاتورة عبر واتساب", tr: "Fatura bağlantısını WhatsApp ile gönder", es: "Enviar enlace de la factura por WhatsApp", fr: "Envoyer le lien de la facture par WhatsApp", bg: "Изпрати линк към фактурата в WhatsApp", ru: "Отправить ссылку на счёт в WhatsApp", uk: "Надіслати посилання на рахунок у WhatsApp" },
  "led.waMsg": { en: "Al Jalilah – your company-approved invoice for order {ref}: {link}", ar: "الجليلة – فاتورتك المعتمدة من الشركة للطلب {ref}: {link}", tr: "Al Jalilah – {ref} siparişiniz için şirket onaylı faturanız: {link}", es: "Al Jalilah – su factura aprobada por la empresa para el pedido {ref}: {link}", fr: "Al Jalilah – votre facture approuvée pour la commande {ref} : {link}", bg: "Al Jalilah – одобрената от компанията фактура за поръчка {ref}: {link}", ru: "Al Jalilah – счёт, утверждённый компанией, по заказу {ref}: {link}", uk: "Al Jalilah – рахунок, затверджений компанією, за замовленням {ref}: {link}" },
  "led.needApproval": { en: "Approve the order first (button above) before moving it to Preparing, Out for delivery or Completed.", ar: "اعتمد الطلب أولاً (الزر أعلاه) قبل نقله إلى قيد التحضير أو في الطريق أو مكتمل.", tr: "Hazırlanıyor, Yolda veya Tamamlandı durumuna geçirmeden önce siparişi onaylayın (yukarıdaki düğme).", es: "Apruebe primero el pedido (botón superior) antes de pasarlo a En preparación, En reparto o Completado.", fr: "Approuvez d'abord la commande (bouton ci-dessus) avant de la passer en préparation, en livraison ou terminée.", bg: "Първо одобрете поръчката (бутона по-горе), преди да я преместите в Приготвя се, В доставка или Завършена.", ru: "Сначала утвердите заказ (кнопка выше), затем переводите его в статусы «Готовится», «В пути» или «Выполнен».", uk: "Спершу затвердьте замовлення (кнопка вище), а потім переводьте його в статуси «Готується», «У дорозі» або «Виконано»." },
  "led.saved": { en: "Payment recorded", ar: "تم تسجيل الدفعة", tr: "Ödeme kaydedildi", es: "Pago registrado", fr: "Paiement enregistré", bg: "Плащането е отбелязано", ru: "Платёж записан", uk: "Платіж записано" },
  "led.revDone": { en: "Payment reversed", ar: "تم إلغاء قيد الدفعة", tr: "Ödeme iptal edildi", es: "Pago anulado", fr: "Paiement annulé", bg: "Плащането е сторнирано", ru: "Платёж сторнирован", uk: "Платіж сторновано" },
  "led.apprDone": { en: "Order approved – approved invoice issued", ar: "تم اعتماد الطلب وإصدار الفاتورة المعتمدة", tr: "Sipariş onaylandı – onaylı fatura düzenlendi", es: "Pedido aprobado: factura aprobada emitida", fr: "Commande approuvée – facture approuvée émise", bg: "Поръчката е одобрена – издадена е одобрена фактура", ru: "Заказ утверждён – утверждённый счёт выставлен", uk: "Замовлення затверджено – затверджений рахунок виставлено" },
  "led.allPay": { en: "All payment statuses", ar: "كل حالات الدفع", tr: "Tüm ödeme durumları", es: "Todos los estados de pago", fr: "Tous les statuts de paiement", bg: "Всички статуси на плащане", ru: "Все статусы оплаты", uk: "Усі статуси оплати" },
  "led.toApprove": { en: "Orders awaiting approval", ar: "طلبات بانتظار الاعتماد", tr: "Onay bekleyen siparişler", es: "Pedidos pendientes de aprobación", fr: "Commandes en attente d'approbation", bg: "Поръчки, очакващи одобрение", ru: "Заказы, ожидающие утверждения", uk: "Замовлення, що очікують затвердження" }
};
function readUI_() {
  var v = sheet_("UI").getDataRange().getValues(), head = v[0].map(String), ui = {};
  for (var r = 1; r < v.length; r++) {
    if (!v[r][0]) continue;
    var m = {};
    for (var c = 1; c < head.length; c++) if (head[c] && v[r][c] !== "") m[head[c]] = String(v[r][c]);
    ui[v[r][0]] = m;
  }
  Object.keys(UI_DEFAULTS_).forEach(function (k) {
    var m = ui[k] || (ui[k] = {});
    Object.keys(UI_DEFAULTS_[k]).forEach(function (l) { if (!m[l]) m[l] = UI_DEFAULTS_[k][l]; });
  });
  return ui;
}

/* ------------------------------------------------------------------ */
/* Catalog (cached)                                                    */
/* ------------------------------------------------------------------ */
/* After any change to prices, settings, texts or delivery: a new catalog version.
   The change is written to the Sheet FIRST (flush), THEN the version moves on. Cached copies are stored under the
   version they were read for, and a reader always reads the version before the data, so a visitor arriving during
   a save can never keep old delivery fees or prices in the cache under the new version. */
function catVer_() { return prop_("CATALOG_VERSION") || "1"; }
function bump_() {
  try { SpreadsheetApp.flush(); } catch (e) { }
  var old = catVer_(), v = new Date().toISOString();
  if (v === old) v += "-1";
  setProp_("CATALOG_VERSION", v);
  try { CacheService.getScriptCache().removeAll(["settings", "cat:n", "settings:" + old, "cat:" + old + ":n"]); } catch (e) { }
}
function fullCatalog_() {
  return {
    version: catVer_(),
    settings: readSettings_(), ui: readUI_(),
    categories: readTable_("Categories").sort(byOrder_),
    dishes: readTable_("Dishes").sort(byOrder_),
    items: readTable_("Items").sort(byOrder_)
  };
}
function byOrder_(a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); }
function publicCatalog_() {
  var ver = catVer_(), pre = "cat:" + ver + ":", cache = CacheService.getScriptCache(), n = cache.get(pre + "n");
  if (n) {
    var parts = cache.getAll(Array.apply(null, Array(Number(n))).map(function (_, i) { return pre + i; }));
    var s = ""; for (var i = 0; i < Number(n); i++) { if (!parts[pre + i]) { s = null; break; } s += parts[pre + i]; }
    if (s) return JSON.parse(s);
  }
  var c = fullCatalog_(); c.version = ver;                                   // the version read before the data
  var cats = c.categories.filter(function (x) { return x.active; });
  var catIds = cats.map(function (x) { return x.id; });
  var dishes = c.dishes.filter(function (x) { return x.active && catIds.indexOf(x.category) >= 0; });
  var dishIds = dishes.map(function (x) { return x.id; });
  var pub = { ok: true, version: c.version, settings: c.settings, ui: c.ui, categories: cats, dishes: dishes,
    items: c.items.filter(function (x) { return x.active && dishIds.indexOf(x.dish) >= 0; }) };
  var str = JSON.stringify(pub), size = 90000, chunks = {}, k = 0;
  for (var p = 0; p < str.length; p += size) chunks[pre + (k++)] = str.slice(p, p + size);
  chunks[pre + "n"] = String(k);
  try { cache.putAll(chunks, 21600); } catch (e) { }
  return pub;
}
function findDiscount_(code) {
  if (!code) return null;
  var c = String(code).trim().toUpperCase(), all = readTable_("Discounts");
  for (var i = 0; i < all.length; i++) if (String(all[i].code).trim().toUpperCase() === c) return all[i];
  return null;
}

/* ------------------------------------------------------------------ */
/* Public API: quote & order                                           */
/* ------------------------------------------------------------------ */
function cleanItems_(items) {
  return (Array.isArray(items) ? items : []).slice(0, 80).map(function (r) { return { id: String(r && r.id || ""), qty: Number(r && r.qty) }; });
}
function apiQuote_(b) {
  throttle_("q", 400);
  var cat = publicCatalog_(), code = String(b.code || "").trim().toUpperCase().slice(0, 40);
  var disc = code ? findDiscount_(code) : null;
  var q = Pricing.quote(cat, { items: cleanItems_(b.items), area: String(b.area || ""), gift: String(b.gift || "") },
    { code: code, discount: disc, today: today_(), phone: String(b.phone || "") });
  if (q.discountError === "MIN_ORDER" && disc) q.discountMin = Number(disc.minOrder) || 0;
  q.version = cat.version;
  return q;
}

function apiOrder_(b) {
  if (b.website) return { ok: false, error: "SPAM" };                         // honeypot field
  throttle_("o", 30);
  var f = b.customer || {}, errs = [];
  var name = str_(f.name, 80), phone = str_(f.phone, 30), wa = str_(f.whatsapp, 30), area = str_(f.area, 30),
      hood = str_(f.neighborhood, 80), addr = str_(f.address, 300), date = str_(f.date, 10), time = str_(f.time, 20),
      notes = str_(f.notes, 800), lang = str_(b.lang, 5) || "en", token = str_(b.token, 64);
  if (name.length < 2) errs.push("name");
  if (Pricing.normPhone(phone).length < 7 || Pricing.normPhone(phone).length > 13) errs.push("phone");
  if (wa && (Pricing.normPhone(wa).length < 7 || Pricing.normPhone(wa).length > 13)) errs.push("whatsapp");
  if (!area) errs.push("area");
  if (hood.length < 2) errs.push("neighborhood");
  if (addr.length < 4) errs.push("address");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today_()) errs.push("date");
  if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(time)) errs.push("time");
  if (!token || token.length < 12) errs.push("token");
  if (errs.length) return { ok: false, error: "FIELDS", fields: errs };
  var settings = readSettings_();
  if (settings.ordering && settings.ordering.open === false) return { ok: false, error: "CLOSED" };
  /* delivery hours + minimum notice (24 h, or 3 h for a Ramadan service day) – Jordan time, no grace */
  var nt = Pricing.notice(settings, date, time, nowStr_());
  if (!nt.ok && !CacheService.getScriptCache().get("tok:" + token)) return nt.field === "notice" || nt.field === "hours"
    ? { ok: false, error: "NOTICE", reason: nt.field, hours: nt.hours, ramadan: nt.ramadan, earliest: nt.earliest, first: nt.first, sameDay: nt.sameDay }
    : { ok: false, error: "FIELDS", fields: [nt.field] };

  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  var order;
  try {
    /* duplicate protection: the same checkout token always returns the first order */
    var dup = CacheService.getScriptCache().get("tok:" + token) || findByToken_(token);
    if (dup) { var r0 = getOrderRow_(dup), o0 = JSON.parse(r0.json); return { ok: true, duplicate: true, ref: o0.ref, invoiceNo: o0.invoiceNo, viewKey: o0.viewKey, quote: o0.quote, status: orderStatus_(r0.status || o0.status), payment: publicPayment_(o0.payment) }; }

    var cat = publicCatalog_(), code = String(b.code || "").trim().toUpperCase().slice(0, 40);
    var disc = code ? findDiscount_(code) : null;
    var q = Pricing.quote(cat, { items: cleanItems_(b.items), area: area, gift: String(b.gift || "") },
      { code: code, discount: disc, today: today_(), phone: phone, strictPhone: true });
    if (!q.ok) return { ok: false, error: "ITEMS", quote: q };
    if (code && q.discountError) return { ok: false, error: "PROMO", promoError: q.discountError, discountMin: disc ? Number(disc.minOrder) || 0 : 0, quote: q };
    if (q.gift.eligible && !q.gift.choice) return { ok: false, error: "GIFT", quote: q };
    if (b.expectTotal != null && Math.abs(Number(b.expectTotal) - q.total) > 0.0005) return { ok: false, error: "CHANGED", quote: q };

    var ref = nextOrderNo_();                                                 // YYMMDDNN – also the invoice number
    var keep = ["en", "ar", lang, (settings.ordering && settings.ordering.ownerLang) || "en"];
    var slim = function (m) { var o = {}; if (!m || typeof m !== "object") return m; keep.forEach(function (l) { if (m[l] != null) o[l] = m[l]; }); return o; };
    q.lines.forEach(function (l) { l.name = slim(l.name); l.size = slim(l.size); });
    var giftOpt = q.gift.choice ? (settings.gift.options || []).filter(function (o) { return o.id === q.gift.choice; })[0] : null;
    var now = nowStr_(), dep = q.deposit || { required: false };
    /* every new order starts as "new" with a PROVISIONAL document and an empty payment ledger. The suggested advance
       is only a reference: nothing is ever recorded as received until the company enters it in the dashboard. */
    var status = "new";
    var payment = dep.required ? { required: true, method: "cliq", pct: dep.pct, over: dep.over, total: dep.total, amount: dep.amount } : { required: false };
    order = {
      ref: ref, invoiceNo: ref, createdAt: now, status: status, lang: lang, payment: payment, payments: [], approval: { status: "provisional" },
      customer: { name: name, phone: phone, whatsapp: wa, area: area, areaName: areaName_(settings, area), neighborhood: hood, address: addr, date: date, time: time, notes: notes },
      quote: q, gift: giftOpt ? { id: giftOpt.id, title: giftOpt.title, text: giftOpt.text } : null,
      token: token, viewKey: rand_(24)
    };
    writeRecord_("Orders", {
      ref: ref, invoiceNo: order.invoiceNo, createdAt: order.createdAt, status: status, lang: lang, name: name, phone: phone,
      whatsapp: wa, area: area, neighborhood: hood, address: addr, date: date, time: time, notes: notes,
      promo: q.discount ? q.discount.code : "", subtotal: q.subtotal, discount: q.discount ? q.discount.amount : 0,
      delivery: q.delivery.tbc ? "TBC" : (q.delivery.free ? 0 : q.delivery.fee), total: q.total,
      gift: giftOpt ? giftOpt.title.en : "", summary: summary_(q, "en"), json: JSON.stringify(order), token: token, viewKey: order.viewKey,
      emailStatus: "pending", whatsappStatus: "", log: order.createdAt + " " + status,
      payStatus: "awaiting", deposit: dep.required ? dep.amount : "", balance: q.total, received: 0, payRef: "", approval: "provisional", approvedAt: ""
    });
    if (q.discount && disc) { disc.used = (Number(disc.used) || 0) + 1; writeRecord_("Discounts", { code: disc.code, used: disc.used }); }
    CacheService.getScriptCache().put("tok:" + token, ref, 21600);
  } finally { try { SpreadsheetApp.flush(); } catch (e) { } lock.releaseLock(); }

  notify_(order);                      // invoice PDF + email + WhatsApp (errors are recorded, never lost)
  return { ok: true, ref: order.ref, invoiceNo: order.invoiceNo, viewKey: order.viewKey, quote: order.quote, status: order.status, payment: publicPayment_(order.payment), doc: "provisional" };
}

/* Order number = invoice number = YYMMDDNN (Amman date + running number of that day, 01, 02 …).
   It is created inside the script lock, so two orders sent at the same moment never share a number.
   The day counter (Script Property ORDER_SEQ) only moves forward: numbers are never reused,
   not even for cancelled orders. After 99 orders in one day it simply continues with 100, 101 … */
function orderNoFor_(day, last) {
  var p = String(last || "").split(":"), n = (p[0] === day ? Number(p[1]) || 0 : 0) + 1;
  return { n: n, no: day + (n < 10 ? "0" : "") + n };
}
function nextOrderNo_() {
  var day = Utilities.formatDate(new Date(), TZ, "yyMMdd"), r = orderNoFor_(day, prop_("ORDER_SEQ"));
  while (getOrderRow_(r.no)) r = orderNoFor_(day, day + ":" + r.n);         // safety net: never reuse a stored number
  setProp_("ORDER_SEQ", day + ":" + r.n);
  return r.no;
}
/* Invoice language rule: Arabic orders → Arabic invoice, every other language → English invoice */
function invLang_(o) { return o && o.lang === "ar" ? "ar" : "en"; }
/* the number shown to people: one number for new orders; older orders keep their original reference + invoice no. */
function orderNoLabel_(o) { return o.invoiceNo && o.invoiceNo !== o.ref ? o.ref + " / " + o.invoiceNo : String(o.ref); }

function str_(v, max) { return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max); }
function rand_(n, abc) {
  abc = abc || "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random() + Date.now()), s = "";
  for (var i = 0; i < n; i++) s += abc.charAt(((bytes[i % bytes.length] + 256) % 256) % abc.length);
  return s;
}
function throttle_(kind, perMinute) {
  var c = CacheService.getScriptCache(), k = "rl:" + kind + ":" + Math.floor(Date.now() / 60000), n = Number(c.get(k) || 0) + 1;
  c.put(k, String(n), 120);
  if (n > perMinute) throw new Error("Too many requests – please try again in a minute.");
}
function findByToken_(token) {
  var sh = sheet_("Orders"), head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  var col = head.indexOf("token") + 1, n = sh.getLastRow();
  if (n < 2 || col < 1) return null;
  var from = Math.max(2, n - 500), vals = sh.getRange(from, col, n - from + 1, 1).getValues();
  var refs = sh.getRange(from, head.indexOf("ref") + 1, n - from + 1, 1).getValues();
  for (var i = vals.length - 1; i >= 0; i--) if (String(vals[i][0]) === token) return String(refs[i][0]);
  return null;
}
function getOrderRow_(ref) {
  var sh = sheet_("Orders"), nR = sh.getLastRow(), nC = sh.getLastColumn();
  if (nR < 2 || !ref) return null;
  var head = sh.getRange(1, 1, 1, nC).getValues()[0].map(String), col = head.indexOf("ref") + 1;
  var keys = sh.getRange(2, col, nR - 1, 1).getValues();
  for (var i = keys.length - 1; i >= 0; i--) if (String(keys[i][0]) === String(ref)) {
    var row = sh.getRange(i + 2, 1, 1, nC).getValues()[0], o = {};
    head.forEach(function (h, c) { if (h) o[h] = cell_(h, row[c], TABLES.Orders); });
    return o;
  }
  return null;
}
function areaName_(s, id) {
  var a = ((s.delivery || {}).areas || []).filter(function (x) { return x.id === id; })[0];
  return a ? a.name : { en: id };
}
function tr_(map, lang) { if (!map) return ""; if (typeof map === "string") return map; return map[lang] || map.en || ""; }
function money_(n) { return "JOD " + Number(n || 0).toFixed(3); }
function unitLabel_(ui, unit, lang) { return tr_(ui["unit." + unit], lang) || unit; }
function summary_(q, lang) {
  return q.lines.map(function (l) { return l.qty + " × " + tr_(l.name, lang) + " – " + tr_(l.size, lang) + " = " + money_(l.total); }).join("\n");
}

/* ------------------------------------------------------------------ */
/* Payment ledger, invoice approval and the customer document           */
/* Three separate things, never mixed:                                  */
/*   order status    new / review / confirmed (approved) / preparing … */
/*   payment status  awaiting / partial / paid / overpaid – calculated */
/*                   ONLY from the payments the company has recorded   */
/*   invoice         provisional → company approved (dashboard action) */
/* Customers can never record, confirm or report a payment.            */
/* ------------------------------------------------------------------ */
/* the order status to work with: older advance-payment statuses (v6) count as "new"; the Sheet keeps the original value */
function orderStatus_(s) { return LEGACY_PAY_STATUSES_.indexOf(s) >= 0 ? "new" : (s || "new"); }
/* Older orders have no ledger. A payment the owner had verified in v6 is carried over exactly (amount, reference, date)
   and marked "legacy"; nothing else is assumed – an unverified advance is never counted as received. */
function payments_(o) {
  if (Array.isArray(o.payments)) return o.payments;
  var p = o.payment || {};
  if (p.required && p.status === "verified" && Number(p.received) > 0)
    return [{ id: "L1", kind: "payment", amount: Number(p.received), method: "cliq", reference: String(p.reference || ""), date: String(p.verifiedAt || "").slice(0, 10),
      at: String(p.verifiedAt || ""), by: "owner", note: "", legacy: true }];
  return [];
}
function approval_(o) { return o.approval && o.approval.status === "approved" ? o.approval : { status: "provisional" }; }
function fin_(o) { return Pricing.ledger(o.quote.total, payments_(o)); }
/* what the customer may see of the advance: the suggested amount only (a reference, not a demand or a receipt) */
function publicPayment_(p) {
  if (!p || !p.required) return { required: false };
  return { required: true, method: "cliq", pct: p.pct, over: p.over, total: p.total, amount: p.amount };
}
function cliq_() { var p = readSettings_().payment || PAYMENT_DEFAULTS_; return { alias: String(p.cliqAlias || ""), name: String(p.cliqName || "") }; }
function paymentSetting_(v) {
  v = v || {};
  var over = Number(v.depositOver), pct = Number(v.depositPct);
  if (!(over >= 0)) throw new Error("Enter the order amount above which an advance payment is needed");
  if (!(pct > 0 && pct <= 100)) throw new Error("The advance payment must be between 1 and 100 %");
  var alias = str_(v.cliqAlias, 60), name = str_(v.cliqName, 80);
  if (!alias || !name) throw new Error("Enter the CliQ alias and the beneficiary name");
  return { enabled: v.enabled !== false, depositOver: over, depositPct: pct, cliqAlias: alias, cliqName: name };
}

/* customer document (needs the order's private view key): PROVISIONAL until the company approves the order,
   then the COMPANY APPROVED invoice with the payment history. Internal notes and who recorded a payment stay private. */
function customerInvoice_(ref, key) {
  if (!ref || !key) return { ok: false, error: "NOT_FOUND" };
  var row = getOrderRow_(ref);
  if (!row || String(row.viewKey) !== String(key)) return { ok: false, error: "NOT_FOUND" };
  var o = JSON.parse(row.json), ap = approval_(o), approved = ap.status === "approved";
  var out = { ok: true, doc: approved ? "approved" : "provisional",
    order: { ref: o.ref, invoiceNo: o.invoiceNo, provNo: "P-" + o.ref, createdAt: o.createdAt, status: orderStatus_(row.status || o.status), lang: o.lang, invoiceLang: invLang_(o),
      customer: o.customer, quote: o.quote, gift: o.gift, payment: publicPayment_(o.payment) },
    business: readSettings_().business, cliq: cliq_(), ui: readUI_() };
  if (approved) {
    var f = fin_(o);
    out.approval = { at: ap.at, invoiceNo: ap.invoiceNo || o.invoiceNo };
    out.fin = { total: f.total, received: f.received, remaining: f.remaining, excess: f.excess, status: f.status,
      rows: f.rows.map(function (r) { return { id: r.id, kind: r.kind, date: r.date, method: r.method, reference: r.reference || "", amount: r.amount, reversed: !!r.reversed, reverses: r.reverses || "" }; }) };
  }
  return out;
}

/* one order as the dashboard sees it */
function adminOrder_(row) {
  var j = {}; try { j = JSON.parse(row.json); } catch (e) { }
  var view = { ref: row.ref, invoiceNo: row.invoiceNo, createdAt: row.createdAt, status: orderStatus_(row.status), rawStatus: row.status, lang: row.lang, customer: j.customer, quote: j.quote, gift: j.gift,
    viewKey: row.viewKey, emailStatus: row.emailStatus, whatsappStatus: row.whatsappStatus, log: row.log, hasPdf: !!row.pdfId, payment: publicPayment_(j.payment) };
  if (j.quote) {
    view.payments = payments_(j); view.fin = fin_(j); view.approval = approval_(j);
    var lp = j.payment || {};
    if (!Array.isArray(j.payments) && lp.reference && lp.status !== "verified") view.legacyRef = String(lp.reference);   // a v6 customer report: shown, never counted
  }
  return view;
}
/* save the ledger / approval of an order: JSON (full record) + readable Sheet columns + history line */
function saveOrder_(row, o, logLine, extra) {
  var f = fin_(o), ap = approval_(o), upd = { ref: o.ref, json: JSON.stringify(o), payStatus: f.status, received: f.received, balance: f.remaining,
    approval: ap.status, approvedAt: ap.at || "", log: (row.log ? row.log + "\n" : "") + nowStr_() + " " + logLine };
  Object.keys(extra || {}).forEach(function (k) { upd[k] = extra[k]; });
  writeRecord_("Orders", upd);
  row.log = upd.log; row.json = upd.json; Object.keys(extra || {}).forEach(function (k) { row[k] = extra[k]; });
  return row;
}
function withLock_(fn) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { return fn(); } finally { try { SpreadsheetApp.flush(); } catch (e) { } lock.releaseLock(); }
}
function fail_(code) { return { ok: false, error: code }; }
function by_(b) { return str_(b.by, 40) || "dashboard"; }

/* dashboard: record an amount the company has ACTUALLY received.
   Duplicate protection: every save carries a one-time id from the dashboard (cid) – sending the same save twice
   (double click, network retry) returns the first record instead of adding a second one; and the same amount +
   method + reference as an existing payment is refused unless the owner confirms it is really a second payment. */
function recordPayment_(b) {
  var amtS = String(b.amount == null ? "" : b.amount).trim().replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,3})?$/.test(amtS) || !(Number(amtS) > 0)) return fail_("AMOUNT");
  var method = String(b.method || ""); if (Pricing.PAY_METHODS.indexOf(method) < 0) return fail_("METHOD");
  var date = str_(b.date, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today_() || date < "2020-01-01") return fail_("DATE");
  var reference = str_(b.reference, 60), note = str_(b.note, 300), cid = str_(b.cid, 64);
  if (cid.length < 8) return fail_("CID");
  return withLock_(function () {
    var row = getOrderRow_(b.ref); if (!row) return fail_("NOT_FOUND");
    var o = JSON.parse(row.json), list = payments_(o).slice();
    var same = list.filter(function (e) { return e.cid === cid; })[0];
    if (same) return { ok: true, duplicate: true, entry: same, order: adminOrder_(row) };
    var f0 = Pricing.ledger(o.quote.total, list);
    if (reference && !b.force && f0.rows.some(function (e) { return e.kind === "payment" && !e.reversed && Pricing.fils(e.amount) === Pricing.fils(amtS) && e.method === method && String(e.reference || "").toLowerCase() === reference.toLowerCase(); }))
      return fail_("DUP_REF");
    var entry = { id: "P" + (list.length + 1), kind: "payment", amount: Number(amtS), method: method, reference: reference, date: date, note: note, at: nowStr_(), by: by_(b), cid: cid };
    list.push(entry); o.payments = list;
    var f = fin_(o);
    saveOrder_(row, o, "payment " + entry.id + " " + money_(entry.amount) + " " + method + (reference ? " ref " + reference : "") + " recorded by " + entry.by + " → " + f.status, { approvedPdfId: "" });
    return { ok: true, entry: entry, order: adminOrder_(row) };
  });
}
/* dashboard: a wrong payment is never deleted – a reversal entry (with the reason) cancels it; both stay in the history */
function reversePayment_(b) {
  var reason = str_(b.reason, 300), cid = str_(b.cid, 64);
  if (reason.length < 3) return fail_("REASON");
  if (cid.length < 8) return fail_("CID");
  return withLock_(function () {
    var row = getOrderRow_(b.ref); if (!row) return fail_("NOT_FOUND");
    var o = JSON.parse(row.json), list = payments_(o).slice();
    var same = list.filter(function (e) { return e.cid === cid; })[0];
    if (same) return { ok: true, duplicate: true, entry: same, order: adminOrder_(row) };
    var f0 = Pricing.ledger(o.quote.total, list), target = f0.rows.filter(function (e) { return e.id === b.id && e.kind === "payment"; })[0];
    if (!target) return fail_("NOT_FOUND");
    if (target.reversed) return fail_("NOT_REVERSIBLE");
    var entry = { id: "R" + (list.length + 1), kind: "reversal", reverses: target.id, amount: target.amount, method: target.method, reference: target.reference || "", date: today_(), note: reason, reason: reason, at: nowStr_(), by: by_(b), cid: cid };
    list.push(entry); o.payments = list;
    var f = fin_(o);
    saveOrder_(row, o, "payment " + target.id + " reversed (" + entry.id + ", " + money_(target.amount) + ") by " + entry.by + ": " + reason + " → " + f.status, { approvedPdfId: "" });
    return { ok: true, entry: entry, order: adminOrder_(row) };
  });
}
/* dashboard: approve the order and issue the company-approved invoice. Independent of payment: a partly paid
   (or unpaid) order can be approved, and approval never marks anything as paid. Approving twice is refused. */
function approveOrder_(b) {
  var res = withLock_(function () {
    var row = getOrderRow_(b.ref); if (!row) return fail_("NOT_FOUND");
    var o = JSON.parse(row.json);
    if (approval_(o).status === "approved") return { ok: false, error: "ALREADY_APPROVED", order: adminOrder_(row) };
    if (row.status === "cancelled") return fail_("CANCELLED");
    o.approval = { status: "approved", at: nowStr_(), by: by_(b), invoiceNo: o.invoiceNo || o.ref, provisionalPdfId: row.provPdfId || row.pdfId || "" };
    if (!Array.isArray(o.payments)) o.payments = payments_(o);              // a v6 verified payment becomes a (legacy) ledger entry
    var st = orderStatus_(row.status), extra = {};
    if (st === "new" || st === "review") { extra.status = "confirmed"; o.status = "confirmed"; }
    saveOrder_(row, o, "approved – company approved invoice " + o.approval.invoiceNo + " issued by " + o.approval.by + " (payment: " + fin_(o).status + ")", extra);
    return { ok: true, row: row, o: o };
  });
  if (!res.ok) return res;
  /* the PDFs are made outside the lock: the provisional one is kept for the audit trail (made now if it never existed) */
  var row = res.row, o = res.o, upd = { ref: o.ref };
  try { if (!row.provPdfId && !row.pdfId) upd.provPdfId = invoicePdf_(o, invLang_(o), "provisional").getId(); } catch (e) { console.error(e); }
  try { upd.approvedPdfId = invoicePdf_(o, invLang_(o), "approved").getId(); } catch (e) { upd.log = row.log + "\n" + nowStr_() + " approved PDF error: " + e; console.error(e); }
  writeRecord_("Orders", upd);
  return { ok: true, order: adminOrder_(getOrderRow_(o.ref)) };
}

/* ------------------------------------------------------------------ */
/* Notifications: PDF invoice, owner email, WhatsApp (CallMeBot)       */
/* ------------------------------------------------------------------ */
function notify_(order) {
  var log = [], upd = {};
  try { var f = invoicePdf_(order, invLang_(order), "provisional"); upd.pdfId = f.getId(); upd.provPdfId = upd.pdfId; }   // the PROVISIONAL document, in the invoice language
  catch (e) { log.push("pdf error: " + e); console.error(e); }
  var to = prop_("OWNER_EMAIL");
  try {
    if (!to) throw new Error("OWNER_EMAIL is not set in Script Properties");
    MailApp.sendEmail({ to: to, subject: "طلب جديد رقم " + orderNoLabel_(order) + " – " + order.customer.name,
      htmlBody: ownerEmailHtml_(order), body: ownerEmailText_(order), name: "Al Jalilah Orders" });
    upd.emailStatus = "sent " + nowStr_() + " (Arabic, no prices)";
  } catch (e) { upd.emailStatus = "FAILED: " + e; console.error(e); }
  upd.whatsappStatus = sendWhatsApp_(order);
  upd.ref = order.ref;
  if (log.length) upd.log = order.createdAt + " new\n" + log.join("\n");
  writeRecord_("Orders", upd);
  return upd;
}

/* ---- Owner notification: ALWAYS Arabic and WITHOUT any prices (prices are only on the customer invoice) ---- */
var OWNER_AR = {
  head: "الجليلة · طلب جديد عبر الموقع", no: "رقم الطلب / الفاتورة", date: "تاريخ الطلب", name: "اسم العميل", phone: "رقم الهاتف",
  wa: "واتساب", area: "المنطقة", hood: "الحي", addr: "العنوان", when: "موعد التوصيل المفضّل", items: "الأصناف المطلوبة",
  item: "الصنف", qty: "الكمية", unit: "وحدة الشراء", gift: "هدية رمضان المختارة", notes: "ملاحظات العميل",
  lang: "لغة الطلب", waBtn: "مراسلة العميل عبر واتساب", dash: "إدارة الطلب والفاتورة من لوحة التحكم:",
  pay: "دفعة مقدّمة مقترحة عبر CliQ", payNote: "يُطلب من العميل دفعة مقدّمة مقترحة لهذا الطلب، وله أن يحوّل مبلغاً أقل أو أكثر. سجّل في لوحة التحكم المبالغ التي تصل فعلياً إلى حسابك فقط، ثم اعتمد الطلب بعد مراجعته."
};
function ownerData_(o) {
  var ui = readUI_(), s = readSettings_(), c = o.customer;
  var langName = ((s.languages || []).filter(function (l) { return l.code === o.lang; })[0] || {}).name || o.lang;
  return {
    no: orderNoLabel_(o), date: o.createdAt, c: c, area: tr_(c.areaName, "ar") || c.area, langName: langName,
    when: c.date + (c.time ? " · " + c.time : ""),
    lines: o.quote.lines.map(function (l) { return { name: tr_(l.name, "ar"), size: tr_(l.size, "ar"), qty: String(l.qty), unit: unitLabel_(ui, l.unit, "ar") }; }),
    gift: o.gift ? tr_(o.gift.title, "ar") + " — " + tr_(o.gift.text, "ar") : "",
    weight: o.quote.lines.some(function (l) { return l.weightRange; }) ? tr_(ui["order.weightNote"], "ar") : ""
  };
}
function ownerEmailText_(o) {
  var d = ownerData_(o), c = d.c, A = OWNER_AR, L = "\u200E";
  return [A.head, "", A.no + ": " + L + d.no, A.date + ": " + L + d.date, "",
    A.name + ": " + c.name, A.phone + ": " + L + c.phone].concat(c.whatsapp ? [A.wa + ": " + L + c.whatsapp] : [])
    .concat([A.area + ": " + d.area, A.hood + ": " + c.neighborhood, A.addr + ": " + c.address, A.when + ": " + L + d.when, "", A.items + ":"])
    .concat(d.lines.map(function (l) { return "• " + l.name + (l.size ? " (" + l.size + ")" : "") + " — " + A.qty + ": " + L + l.qty + " " + l.unit; }))
    .concat(d.weight ? ["", d.weight] : []).concat(d.gift ? ["", A.gift + ": " + d.gift] : []).concat(c.notes ? ["", A.notes + ": " + c.notes] : [])
    .concat(o.payment && o.payment.required ? ["", A.pay + ": " + A.payNote] : [])
    .concat(["", A.lang + ": " + d.langName, A.dash + " " + prop_("SITE_URL").replace(/\/$/, "") + "/admin.html"]).join("\n");
}
function sendWhatsApp_(order) {
  var phone = prop_("CALLMEBOT_PHONE"), key = prop_("CALLMEBOT_APIKEY");
  if (!phone || !key) return "not configured";
  var d = ownerData_(order), c = d.c, A = OWNER_AR, L = "\u200E";
  var msg = ["🛎 " + A.head + " " + L + d.no, c.name + " · " + L + c.phone + (c.whatsapp ? " · " + A.wa + " " + L + c.whatsapp : ""),
    d.area + " – " + c.neighborhood, c.address, A.when + ": " + L + d.when, ""]
    .concat(d.lines.map(function (l) { return "• " + L + l.qty + " " + l.unit + " – " + l.name + (l.size ? " (" + l.size + ")" : ""); }))
    .concat(d.gift ? ["", A.gift + ": " + d.gift] : []).concat(c.notes ? ["", A.notes + ": " + c.notes] : [])
    .concat(order.payment && order.payment.required ? ["", "💳 " + A.pay + ": " + A.payNote] : []).join("\n");
  try {
    var r = UrlFetchApp.fetch("https://api.callmebot.com/whatsapp.php?phone=" + encodeURIComponent(phone) + "&apikey=" + encodeURIComponent(key) +
      "&text=" + encodeURIComponent(msg.slice(0, 1500)), { muteHttpExceptions: true });
    return (r.getResponseCode() === 200 ? "sent " : "FAILED " + r.getResponseCode() + " ") + nowStr_();
  } catch (e) { return "FAILED: " + e; }
}

function esc_(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
function ownerEmailHtml_(o) {
  var d = ownerData_(o), c = d.c, A = OWNER_AR, gold = "#A57F56";
  var ltr = function (v) { return "<span dir='ltr' style='unicode-bidi:isolate'>" + esc_(v) + "</span>"; };
  var auto = function (v) { return "<span dir='auto' style='unicode-bidi:isolate'>" + esc_(v) + "</span>"; };
  var row = function (k, v) { return "<tr><td style='padding:6px 10px;color:#7A6A58;font-size:13px;white-space:nowrap;vertical-align:top'>" + esc_(k) + "</td><td style='padding:6px 10px;font-size:15px'>" + v + "</td></tr>"; };
  var waNum = String(c.whatsapp || c.phone).replace(/[^\d]/g, "").replace(/^00/, "").replace(/^0/, "962");
  var td = "padding:9px 10px;border-bottom:1px solid #eadfcd;vertical-align:top";
  var lines = d.lines.map(function (l) {
    return "<tr><td style='" + td + "'><b>" + esc_(l.name) + "</b>" + (l.size ? "<br><span style='color:#7A6A58;font-size:13px'>" + esc_(l.size) + "</span>" : "") + "</td>" +
      "<td style='" + td + ";text-align:center;font-size:16px'><b>" + ltr(l.qty) + "</b></td><td style='" + td + ";text-align:center'>" + esc_(l.unit) + "</td></tr>";
  }).join("");
  var box = function (k, v) { return "<div style='margin-top:14px;padding:10px 12px;background:#FAF6EF;border-right:3px solid " + gold + "'><div style='color:" + gold + ";font-size:13px;margin-bottom:3px'>" + esc_(k) + "</div><div style='font-size:15px'>" + v + "</div></div>"; };
  return "<div dir='rtl' lang='ar' style='font-family:Tahoma,Arial,sans-serif;background:#FAF6EF;padding:24px;color:#2E241B;text-align:right'><div style='max-width:680px;margin:0 auto;background:#fff;border:1px solid #e3cba6'>" +
    "<div style='background:#141412;color:#E3CBA6;padding:16px 24px;font-size:15px'>" + esc_(A.head) + "</div><div style='padding:22px 24px'>" +
    "<div style='color:#7A6A58;font-size:13px'>" + esc_(A.no) + "</div><div style='font-size:30px;color:" + gold + ";margin-bottom:14px'>" + ltr(d.no) + "</div>" +
    "<table style='border-collapse:collapse;width:100%'>" + row(A.date, ltr(d.date)) + row(A.name, "<b>" + auto(c.name) + "</b>") +
    row(A.phone, "<a href='tel:" + esc_(c.phone) + "'>" + ltr(c.phone) + "</a>") + (c.whatsapp ? row(A.wa, ltr(c.whatsapp)) : "") +
    row(A.area, esc_(d.area)) + row(A.hood, auto(c.neighborhood)) + row(A.addr, auto(c.address)) + row(A.when, "<b>" + ltr(d.when) + "</b>") + "</table>" +
    "<div style='margin-top:20px;color:" + gold + ";font-size:14px'>" + esc_(A.items) + "</div>" +
    "<table style='border-collapse:collapse;width:100%;margin-top:6px;font-size:15px'><tr style='background:#F4EDE2'><th style='padding:8px 10px;text-align:right'>" + esc_(A.item) + "</th><th style='padding:8px 10px'>" + esc_(A.qty) + "</th><th style='padding:8px 10px'>" + esc_(A.unit) + "</th></tr>" + lines + "</table>" +
    (o.payment && o.payment.required ? box(A.pay, "<b>" + esc_(A.payNote) + "</b>") : "") +
    (d.weight ? box("", esc_(d.weight)) : "") + (d.gift ? box(A.gift, "<b>" + esc_(d.gift) + "</b>") : "") +
    (c.notes ? box(A.notes, "<div dir='auto' style='white-space:pre-wrap;text-align:start'>" + esc_(c.notes) + "</div>") : "") +
    "<p style='margin-top:22px'><a style='background:#A57F56;color:#141412;padding:10px 16px;text-decoration:none' href='https://wa.me/" + waNum + "'>" + esc_(A.waBtn) + "</a></p>" +
    "<p style='color:#7A6A58;font-size:12px'>" + esc_(A.lang) + ": " + esc_(d.langName) + "<br>" + esc_(A.dash) + " " + ltr(prop_("SITE_URL").replace(/\/$/, "") + "/admin.html") + "</p></div></div></div>";
}

/* PDF built as a Google Doc (full Arabic RTL support), saved privately in Drive.
   kind "provisional": order summary with the UNAPPROVED warning (before the company approves the order);
   kind "approved": the company approved invoice with the payment history, total received, remaining balance and payment status.
   A commercial order document – it does not claim to be a tax invoice. */
function invoicePdf_(o, lang, kind) {
  kind = kind === "approved" ? "approved" : "provisional";
  var approved = kind === "approved", ap = approval_(o), fin = fin_(o);
  var ui = readUI_(), q = o.quote, c = o.customer, rtl = lang === "ar";
  var M = function (x) { return (rtl ? "\u200E" : "") + money_(x); }, LRM = rtl ? "\u200E" : "";
  var X = function (v) { v = String(v == null ? "" : v); return rtl && !/[\u0600-\u06FF]/.test(v) ? "\u200E" + v + "\u200E" : v; };   // keep Latin text in order inside Arabic lines
  var t = function (k, vars) { var s = tr_(ui[k], lang) || k; Object.keys(vars || {}).forEach(function (v) { s = s.split("{" + v + "}").join(vars[v]); }); return s; };
  var serif = rtl ? "Amiri" : "Cormorant Garamond", sans = rtl ? "Amiri" : "Jost", gold = "#A57F56", ink = "#2E241B", muted = "#7A6A58";
  var doc = DocumentApp.create((approved ? "Invoice " : "Provisional ") + o.invoiceNo + " " + lang), body = doc.getBody();
  body.setPageWidth(595.28).setPageHeight(841.89).setMarginTop(40).setMarginBottom(40).setMarginLeft(46).setMarginRight(46);
  var para = function (text, size, color, font, align, bold, after) {
    var p = body.appendParagraph(text || "");
    p.setLeftToRight(!rtl).setAlignment(align || (rtl ? DocumentApp.HorizontalAlignment.RIGHT : DocumentApp.HorizontalAlignment.LEFT)).setSpacingAfter(after == null ? 4 : after).setSpacingBefore(0);
    var tx = p.editAsText(); if (text) tx.setFontSize(size || 10).setForegroundColor(color || ink).setFontFamily(font || sans).setBold(!!bold);
    return p;
  };
  var first = body.getParagraphs()[0];
  var logo = logoBlob_();
  if (logo) { var img = first.appendInlineImage(logo); var w = 170; img.setHeight(Math.round(w * img.getHeight() / img.getWidth())).setWidth(w); first.setAlignment(DocumentApp.HorizontalAlignment.CENTER); }
  para("AL JALILAH – " + (rtl ? "الضيافة العربية" : "ARABIAN HOSPITALITY"), 9, gold, rtl ? "Amiri" : "Jost", DocumentApp.HorizontalAlignment.CENTER, false, 14);
  var up = function (v) { return rtl ? v : v.toUpperCase(); };
  para(up(t(approved ? "doc.apprTitle" : "doc.provTitle")), 22, ink, serif, DocumentApp.HorizontalAlignment.CENTER, false, 6);
  if (!approved) {                                    // the warning: prominent, directly under the title
    para(up(t("doc.provBanner")), 12, "#9A3B23", sans, DocumentApp.HorizontalAlignment.CENTER, true, 2);
    para(t("doc.provNote"), 9, muted, sans, DocumentApp.HorizontalAlignment.CENTER, false, 12);
  } else para(t("doc.apprNote"), 9, muted, sans, DocumentApp.HorizontalAlignment.CENTER, false, 12);

  var meta = approved
    ? (o.invoiceNo && o.invoiceNo !== o.ref ? [[t("inv.no"), LRM + o.invoiceNo], [t("doc.orderNo"), LRM + o.ref]] : [[t("inv.no"), LRM + o.ref]])
      .concat([[t("inv.date"), LRM + o.createdAt], [t("doc.apprOn"), LRM + (ap.at || "")], [t("doc.payStatus"), up(t("ps." + fin.status))]])
    : [[t("doc.orderNo"), LRM + orderNoLabel_(o)], [t("doc.provNo"), LRM + "P-" + o.ref], [t("inv.date"), LRM + o.createdAt], [t("led.approval"), t("ap.provisional")]];
  var cust = [[t("inv.billTo"), X(c.name)], [t("f.phone"), LRM + c.phone]].concat(c.whatsapp ? [[t("contact.whatsapp"), LRM + c.whatsapp]] : [])
    .concat([[t("f.area"), tr_(c.areaName, lang) + " – " + X(c.neighborhood)], [t("f.address"), X(c.address)], [t("inv.preferred"), LRM + c.date + (c.time ? " · " + c.time : "")]]);
  kvTable_(body, meta.concat(cust), rtl, sans, muted, ink);

  var head = [t("inv.item"), t("inv.qty"), t("inv.unitPrice"), t("inv.lineTotal")];
  var rows = q.lines.map(function (l) { return [tr_(l.name, lang) + "\n" + tr_(l.size, lang), l.qty + " " + unitLabel_(ui, l.unit, lang), M(l.price), M(l.total)]; });
  var data = [head].concat(rows);
  if (rtl) data = data.map(function (r) { return r.slice().reverse(); });
  body.appendParagraph("").setSpacingAfter(2);
  var tb = body.appendTable(data);
  tb.setBorderColor("#E3CBA6").setBorderWidth(0.5);
  for (var r = 0; r < tb.getNumRows(); r++) {
    var tr = tb.getRow(r);
    for (var ci = 0; ci < tr.getNumCells(); ci++) {
      var cell = tr.getCell(ci); cell.setPaddingTop(5).setPaddingBottom(5).setPaddingLeft(6).setPaddingRight(6);
      if (r === 0) cell.setBackgroundColor("#F4EDE2");
      var logical = rtl ? 3 - ci : ci;
      for (var k = 0; k < cell.getNumChildren(); k++) {
        var p = cell.getChild(k).asParagraph(); p.setLeftToRight(!rtl);
        p.setAlignment(logical === 0 ? (rtl ? DocumentApp.HorizontalAlignment.RIGHT : DocumentApp.HorizontalAlignment.LEFT) : logical === 1 ? DocumentApp.HorizontalAlignment.CENTER : (rtl ? DocumentApp.HorizontalAlignment.LEFT : DocumentApp.HorizontalAlignment.RIGHT));
        p.editAsText().setFontFamily(sans).setFontSize(r === 0 ? 8.5 : 9.5).setForegroundColor(r === 0 ? gold : ink).setBold(false);
      }
    }
  }
  var del = q.delivery.tbc ? t("order.tbc") : q.delivery.free ? t("order.free") : M(q.delivery.fee);
  var tots = [[t("order.subtotal"), M(q.subtotal)]];
  if (q.discount) tots.push([t("inv.discountCode", { code: q.discount.code }), LRM + "− " + money_(q.discount.amount)]);
  tots.push([t("order.delivery"), del]);
  if (q.delivery.free) tots.push(["", q.delivery.reason === "promo" ? t("delivery.promo").replace(/\s*\uD83C\uDF81/g, "") /* no emoji in the PDF font */
    : q.delivery.reason === "code" ? t("order.freeByCode") : t("order.freeEarned", { area: tr_(c.areaName, lang), amount: q.delivery.freeOver })]);
  tots.push([t("inv.totalDue"), M(q.total)]);
  var pay = o.payment;
  if (!approved && pay && pay.required) tots.push([t("pay.suggested", { pct: pay.pct }), M(pay.amount)]);   // a reference only – nothing is shown as received
  body.appendParagraph("").setSpacingAfter(2);
  kvTable_(body, tots, rtl, sans, muted, ink, true);
  if (approved) {                                     // received / remaining from the company's own payment records
    var ft = [[t("doc.received"), M(fin.received)], [t("pay.balance"), M(fin.remaining)]];
    if (fin.excess > 0) ft.push([t("doc.credit"), M(fin.excess)]);
    ft.push([t("doc.payStatus"), up(t("ps." + fin.status))]);
    kvTable_(body, ft, rtl, sans, muted, ink, true);
    para(t("doc.payHist"), 9, gold, sans, null, false, 2).setSpacingBefore(10);
    if (!fin.rows.length) para(t("doc.noPay"), 9.5, muted, sans);
    else {
      var ph = [[t("doc.date"), t("pay.method"), t("doc.ref"), t("doc.amount")]].concat(fin.rows.map(function (r) {
        var m = t("pm." + r.method) + (r.kind === "reversal" ? " – " + t("doc.reversal", { id: r.reverses }) : r.reversed ? " – " + t("doc.reversed") : "");
        return [LRM + (r.date || ""), r.id + " · " + m, X(r.reference || "—"), r.kind === "reversal" ? LRM + "− " + money_(r.amount) : M(r.amount)];
      }));
      if (rtl) ph = ph.map(function (r) { return r.slice().reverse(); });
      var pt = body.appendTable(ph); pt.setBorderColor("#E3CBA6").setBorderWidth(0.5);
      for (var pr = 0; pr < pt.getNumRows(); pr++) for (var pc = 0; pc < 4; pc++) {
        var cl = pt.getRow(pr).getCell(pc); cl.setPaddingTop(3).setPaddingBottom(3).setPaddingLeft(5).setPaddingRight(5); if (pr === 0) cl.setBackgroundColor("#F4EDE2");
        for (var pk = 0; pk < cl.getNumChildren(); pk++) { var pp = cl.getChild(pk).asParagraph(); pp.setLeftToRight(!rtl); pp.editAsText().setFontFamily(sans).setFontSize(8.5).setForegroundColor(pr === 0 ? gold : ink); }
      }
    }
  }
  if (o.gift) { para(t("inv.gift"), 9, gold, sans, null, false, 2).setSpacingBefore(10); para(tr_(o.gift.title, lang) + " — " + tr_(o.gift.text, lang), 10, ink, serif); }
  if (c.notes) { para(t("inv.notes"), 9, gold, sans, null, false, 2).setSpacingBefore(10); para(String(c.notes).split("\n").map(X).join("\n"), 10, ink, serif); }
  if (q.lines.some(function (l) { return l.weightRange; })) para(t("order.weightNote"), 8.5, muted, sans).setSpacingBefore(8);
  if (!approved) { para(t("checkout.notice"), 8.5, muted, sans).setSpacingBefore(14); para(t("inv.terms"), 8.5, muted, sans); }
  var b = readSettings_().business || {};
  para([b.phone, b.instagram, b.website].filter(Boolean).map(function (v) { return rtl ? "\u200E" + v + "\u200E" : v; }).join("  ·  "), 8.5, gold, "Jost", DocumentApp.HorizontalAlignment.CENTER).setSpacingBefore(16);
  para(t("inv.thanks"), 12, ink, serif, DocumentApp.HorizontalAlignment.CENTER);
  doc.saveAndClose();
  var pdf = DriveApp.getFileById(doc.getId()).getAs("application/pdf").setName("AlJalilah-" + (approved ? "Approved-Invoice-" : "Provisional-") + orderNoLabel_(o).replace(/[^\w-]+/g, "-") + "-" + lang.toUpperCase() + ".pdf");
  var file = folder_("INVOICE_FOLDER_ID", "Al Jalilah – Invoices").createFile(pdf);
  DriveApp.getFileById(doc.getId()).setTrashed(true);
  return file;
}
function kvTable_(body, rows, rtl, font, muted, ink, totals) {
  var START = rtl ? DocumentApp.HorizontalAlignment.RIGHT : DocumentApp.HorizontalAlignment.LEFT;
  var END = rtl ? DocumentApp.HorizontalAlignment.LEFT : DocumentApp.HorizontalAlignment.RIGHT;
  var data = rows.map(function (r) { return rtl ? [r[1], r[0]] : [r[0], r[1]]; });
  var tb = body.appendTable(data); tb.setBorderWidth(0);
  for (var r = 0; r < tb.getNumRows(); r++) {
    var last = totals && r === tb.getNumRows() - 1;
    for (var ci = 0; ci < 2; ci++) {
      var cell = tb.getRow(r).getCell(ci), isKey = rtl ? ci === 1 : ci === 0;
      cell.setPaddingTop(2).setPaddingBottom(2).setPaddingLeft(4).setPaddingRight(4);
      if (last) cell.setBackgroundColor("#F4EDE2");
      for (var k = 0; k < cell.getNumChildren(); k++) {
        var p = cell.getChild(k).asParagraph(); p.setLeftToRight(!rtl);
        p.setAlignment(totals ? END : START);
        var tx = p.editAsText(); if (tx.getText()) tx.setFontFamily(font).setFontSize(last ? 12 : 9.5).setForegroundColor(isKey && !last ? muted : ink).setBold(!!last);
      }
    }
  }
  if (!totals) tb.setColumnWidth(rtl ? 1 : 0, 150);
  return tb;
}
function logoBlob_() {
  var id = prop_("LOGO_FILE_ID");
  try { if (id) return DriveApp.getFileById(id).getBlob(); } catch (e) { }
  var site = prop_("SITE_URL"); if (!site) return null;
  try {
    var blob = UrlFetchApp.fetch(site.replace(/\/$/, "") + "/assets/al-jalilah-logo-gold.png").getBlob().setName("al-jalilah-logo.png");
    var f = folder_("INVOICE_FOLDER_ID", "Al Jalilah – Invoices").createFile(blob); setProp_("LOGO_FILE_ID", f.getId());
    return f.getBlob();
  } catch (e) { console.error("logo: " + e); return null; }
}
function folder_(prop, name) {
  var id = prop_(prop);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { } }
  var f = DriveApp.createFolder(name); setProp_(prop, f.getId()); return f;
}

/* ------------------------------------------------------------------ */
/* Admin API (password → session token)                                */
/* ------------------------------------------------------------------ */
function apiAdmin_(b) {
  var cache = CacheService.getScriptCache();
  if (b.op === "login") {
    var fails = Number(cache.get("adm:fails") || 0);
    if (fails >= 8) return { ok: false, error: "LOCKED", message: "Too many attempts. Wait 15 minutes." };
    var pw = prop_("ADMIN_PASSWORD");
    if (!pw || pw.length < 10) return { ok: false, error: "NO_PASSWORD", message: "Set ADMIN_PASSWORD (10+ characters) in Script Properties." };
    if (!safeEq_(String(b.password || ""), pw)) { cache.put("adm:fails", String(fails + 1), 900); Utilities.sleep(800); return { ok: false, error: "WRONG_PASSWORD" }; }
    var tok = rand_(40); cache.put("adm:" + tok, "1", 21600);
    return { ok: true, token: tok };
  }
  if (!b.token || !cache.get("adm:" + b.token)) return { ok: false, error: "AUTH" };
  cache.put("adm:" + b.token, "1", 21600);                                     // sliding 6-hour session
  var r = b.record || {};
  switch (b.op) {
    case "logout": cache.remove("adm:" + b.token); return { ok: true };
    case "data": return { ok: true, catalog: fullCatalog_(), discounts: readTable_("Discounts"), orders: recentOrders_(b.limit || 400), statuses: STATUSES, methods: Pricing.PAY_METHODS,
      config: { email: !!prop_("OWNER_EMAIL"), whatsapp: !!(prop_("CALLMEBOT_PHONE") && prop_("CALLMEBOT_APIKEY")), site: prop_("SITE_URL") } };
    case "orders": return { ok: true, orders: recentOrders_(b.limit || 400) };
    case "saveCategory": need_(r.id); writeRecord_("Categories", pick_(r, "Categories")); bump_(); return { ok: true };
    case "saveDish": need_(r.id); need_(r.category); writeRecord_("Dishes", pick_(r, "Dishes")); bump_(); return { ok: true };
    case "saveItem":
      need_(r.id); need_(r.dish);
      var exists = readTable_("Items").some(function (i) { return i.id === r.id; });
      if ((r.hasOwnProperty("price") || !exists) && !(r.price !== "" && r.price !== null && Number(r.price) >= 0)) throw new Error("Price must be a number");
      writeRecord_("Items", pick_(r, "Items")); bump_(); return { ok: true };
    case "deleteItem": deleteRecord_("Items", b.id); bump_(); return { ok: true };
    case "deleteDish": readTable_("Items").filter(function (i) { return i.dish === b.id; }).forEach(function (i) { deleteRecord_("Items", i.id); }); deleteRecord_("Dishes", b.id); bump_(); return { ok: true };
    case "saveDiscount":
      need_(r.code); r.code = String(r.code).trim().toUpperCase();
      if (["percent", "fixed", "free_delivery", "offer"].indexOf(r.type) < 0) throw new Error("Unknown discount type");
      if (r.type === "percent" || r.type === "offer") { if (!(Number(r.value) > 0 && Number(r.value) <= 100)) throw new Error("Percentage must be 1–100"); }
      writeRecord_("Discounts", pick_(r, "Discounts")); return { ok: true };
    case "deleteDiscount": deleteRecord_("Discounts", b.code); return { ok: true };
    case "saveSetting":
      if (["languages", "ordering", "delivery", "gift", "business", "currency", "defaultLang", "payment"].indexOf(b.key) < 0) throw new Error("Unknown setting");
      if (b.key === "payment") b.value = paymentSetting_(b.value);
      writeSetting_(b.key, b.value); return { ok: true };
    case "saveUI": saveUI_(b.key, b.values || {}); bump_(); return { ok: true };
    case "addLanguage": addLanguage_(b.code, b.name, b.dir); bump_(); return { ok: true };
    case "setStatus":
      if (STATUSES.indexOf(b.status) < 0) throw new Error("Unknown status");
      var row = getOrderRow_(b.ref); if (!row) throw new Error("Order not found");
      var oj = {}; try { oj = JSON.parse(row.json); } catch (e) { }
      /* the order status never touches payments; approving is its own action (approveOrder) */
      if (NEEDS_APPROVAL_.indexOf(b.status) >= 0 && approval_(oj).status !== "approved") return { ok: false, error: "NEED_APPROVAL" };
      return withLock_(function () {                                          // the log is appended inside the same lock as payments
        var r2 = getOrderRow_(b.ref);
        writeRecord_("Orders", { ref: b.ref, status: b.status, log: (r2.log ? r2.log + "\n" : "") + nowStr_() + " " + b.status });
        return { ok: true };
      });
    case "invoicePdf": return invoiceForAdmin_(b.ref, b.kind === "approved" ? "approved" : "provisional");
    case "recordPayment": return recordPayment_(b);
    case "reversePayment": return reversePayment_(b);
    case "approveOrder": return approveOrder_(b);
    case "resend": var o = getOrderRow_(b.ref); if (!o) throw new Error("Order not found"); return { ok: true, result: notify_(JSON.parse(o.json)) };
    case "uploadImage": return { ok: true, url: storePhoto_(b.target || "photo", b.mime, b.w || b.data, b.t || b.data) };
    case "setImage": return setImage_(b);
    case "testNotify": return { ok: true, result: testNotify_() };
    default: return { ok: false, error: "UNKNOWN_OP" };
  }
}
function need_(v) { if (v === undefined || v === null || String(v).trim() === "") throw new Error("Missing required field"); }
function pick_(r, table) {
  var def = TABLES[table], o = {};
  def.cols.concat(def.i18n || []).forEach(function (k) { if (r.hasOwnProperty(k)) o[k] = r[k]; });
  return o;
}
function safeEq_(a, b) {
  var ha = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, a), hb = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b), d = 0;
  for (var i = 0; i < ha.length; i++) d |= ha[i] ^ hb[i];
  return d === 0;
}
function recentOrders_(limit) { return readTable_("Orders", limit).reverse().map(adminOrder_); }
/* PDF for the dashboard: the provisional document (kept as made) or the approved invoice (remade after a payment
   change so it always shows the current ledger; earlier copies stay in the Drive folder) */
function invoiceForAdmin_(ref, kind) {
  var row = getOrderRow_(ref); if (!row) throw new Error("Order not found");
  var o = JSON.parse(row.json), col = kind === "approved" ? "approvedPdfId" : "provPdfId", id = row[col], file = null;
  if (kind === "approved" && approval_(o).status !== "approved") return { ok: false, error: "NOT_APPROVED" };
  if (id) { try { file = DriveApp.getFileById(id); } catch (e) { file = null; } }
  if (!file) { file = invoicePdf_(o, invLang_(o), kind); var u = { ref: o.ref }; u[col] = file.getId(); writeRecord_("Orders", u); }
  return { ok: true, filename: file.getName(), base64: Utilities.base64Encode(file.getBlob().getBytes()) };
}
/* ------------------------------------------------------------------ */
/* Product photos                                                      */
/* Photos are saved as files in the website's own GitHub repository   */
/* (img/w = large, img/t = card size) and served by GitHub Pages:      */
/* public, fast, no Google login, and no Google Drive file or owner    */
/* information is ever exposed. The Sheet stores only the file name.  */
/* ------------------------------------------------------------------ */
var GITHUB_REPO_DEFAULT = "wahhajcatreing-svg/aljalilah";
var PHOTO_MAX_BYTES = 1500 * 1024;
function photoKind_(bytes) {                                       // check the real file content, not only the stated type
  var b = function (i) { return (bytes[i] + 256) % 256; };
  if (bytes.length > 12 && b(0) === 0xFF && b(1) === 0xD8 && b(2) === 0xFF) return "jpg";
  if (bytes.length > 12 && b(0) === 0x52 && b(1) === 0x49 && b(2) === 0x46 && b(3) === 0x46 && b(8) === 0x57 && b(9) === 0x45 && b(10) === 0x42 && b(11) === 0x50) return "webp";
  if (bytes.length > 12 && b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4E && b(3) === 0x47) return "png";
  return "";
}
function gh_(method, path, body) {
  var token = prop_("GITHUB_TOKEN"), repo = prop_("GITHUB_REPO") || GITHUB_REPO_DEFAULT;
  if (!token) throw new Error("Photo uploads are not set up yet: add GITHUB_TOKEN in Apps Script → Project Settings → Script Properties.");
  var opt = { method: method, muteHttpExceptions: true, headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" } };
  if (body) { opt.contentType = "application/json"; opt.payload = JSON.stringify(body); }
  var r = UrlFetchApp.fetch("https://api.github.com/repos/" + repo + path, opt);
  var code = r.getResponseCode(), out = {}; try { out = JSON.parse(r.getContentText() || "{}"); } catch (e) { }
  if (code === 401 || code === 403) throw new Error("GitHub refused the photo upload (" + code + "). Check that GITHUB_TOKEN is valid and has Contents: Read and write on the website repository.");
  if (code < 200 || code >= 300) { var err = new Error("GitHub error " + code + ": " + (out.message || "")); err.code = code; throw err; }
  return out;
}
/* saves both sizes in ONE commit; the existing publish workflow then redeploys the site (about 2–4 minutes) */
function storePhoto_(target, mime, wB64, tB64) {
  if (!prop_("GITHUB_TOKEN")) throw new Error("Photo uploads are not set up yet: add GITHUB_TOKEN in Apps Script → Project Settings → Script Properties.");
  var w = Utilities.base64Decode(String(wB64 || "")), t = Utilities.base64Decode(String(tB64 || wB64 || ""));
  var kind = photoKind_(w);
  if (!kind || kind !== photoKind_(t)) throw new Error("Use a JPEG, PNG or WebP photo");
  if (w.length > PHOTO_MAX_BYTES || t.length > PHOTO_MAX_BYTES) throw new Error("The photo is still larger than 1.5 MB after optimising – please choose a smaller photo");
  if (w.length < 200) throw new Error("The photo file is empty or damaged");
  var base = "u-" + String(target || "photo").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) + "-" + Utilities.formatDate(new Date(), TZ, "yyMMddHHmmss") + rand_(3, "abcdefghjkmnpqrstuvwxyz23456789");
  var name = kind === "webp" ? base : base + "." + kind, file = kind === "webp" ? base + ".webp" : name;
  var branch = prop_("GITHUB_BRANCH") || "main";
  for (var attempt = 0; attempt < 3; attempt++) {
    var head = gh_("get", "/git/ref/heads/" + branch).object.sha, baseTree = gh_("get", "/git/commits/" + head).tree.sha;
    var bw = gh_("post", "/git/blobs", { content: Utilities.base64Encode(w), encoding: "base64" }).sha;
    var bt = gh_("post", "/git/blobs", { content: Utilities.base64Encode(t), encoding: "base64" }).sha;
    var tree = gh_("post", "/git/trees", { base_tree: baseTree, tree: [{ path: "img/w/" + file, mode: "100644", type: "blob", sha: bw }, { path: "img/t/" + file, mode: "100644", type: "blob", sha: bt }] }).sha;
    var commit = gh_("post", "/git/commits", { message: "Dashboard photo: " + name, tree: tree, parents: [head],
      author: { name: "Al Jalilah dashboard", email: "al-jalilah-dashboard@users.noreply.github.com" } }).sha;
    try { gh_("patch", "/git/refs/heads/" + branch, { sha: commit, force: false }); return name; }
    catch (e) { if (e.code !== 422 && e.code !== 409) throw e; }            // someone else pushed at the same moment → try again
  }
  throw new Error("The website was busy – please try the upload again");
}
/* one photo per base product (dish); an option (item) can have its own photo, e.g. chicken vs meat */
function setImage_(b) {
  var kind = b.kind === "item" ? "item" : b.kind === "category" ? "category" : "dish", table = { dish: "Dishes", item: "Items", category: "Categories" }[kind];
  var rec = readTable_(table).filter(function (r) { return r.id === b.id; })[0];
  if (!b.id || !rec) throw new Error("Unknown " + kind + ": " + b.id);
  var name;
  if (b.remove) name = "";
  else if (b.library) { name = String(b.library); if (!/^[a-z0-9][a-z0-9-]{1,60}(\.(jpg|png))?$/.test(name)) throw new Error("Unknown library photo"); }
  else name = storePhoto_(kind === "item" ? rec.dish + "-" + rec.id.split("--").pop() : b.id, b.mime, b.w, b.t);   // upload first; the record changes only if it succeeded
  var upd = { id: rec.id, image: name }; if (kind === "item") upd.dish = rec.dish;
  writeRecord_(table, upd); bump_();
  return { ok: true, image: name, previous: rec.image || "" };
}
function saveUI_(key, values) {
  if (!key) throw new Error("Missing key");
  var sh = sheet_("UI"), v = sh.getDataRange().getValues(), head = v[0].map(String), row = -1;
  for (var r = 1; r < v.length; r++) if (v[r][0] === key) { row = r + 1; break; }
  if (row < 0) { row = sh.getLastRow() + 1; sh.getRange(row, 1).setValue(key); }
  Object.keys(values).forEach(function (l) {
    var c = head.indexOf(l);
    if (c < 0) { head.push(l); c = head.length - 1; sh.getRange(1, c + 1).setValue(l); }
    sh.getRange(row, c + 1).setValue(values[l]);
  });
}
function addLanguage_(code, name, dir) {
  code = String(code || "").toLowerCase();
  if (!/^[a-z]{2,3}$/.test(code)) throw new Error("Use a 2-letter language code, e.g. de");
  var s = readSettings_(), list = s.languages || [];
  if (list.some(function (l) { return l.code === code; })) throw new Error("Language already exists");
  list.push({ code: code, name: String(name || code), dir: dir === "rtl" ? "rtl" : "ltr" });
  writeSetting_("languages", list);
  var sh = sheet_("UI"); sh.getRange(1, sh.getLastColumn() + 1).setValue(code);
}
function testNotify_() {
  var to = prop_("OWNER_EMAIL"), out = {};
  try { MailApp.sendEmail(to, "Al Jalilah – test notification", "Your ordering system can send you emails. " + nowStr_()); out.email = "sent to the owner address"; } catch (e) { out.email = "FAILED: " + e; }
  var phone = prop_("CALLMEBOT_PHONE"), key = prop_("CALLMEBOT_APIKEY");
  if (phone && key) {
    try { var r = UrlFetchApp.fetch("https://api.callmebot.com/whatsapp.php?phone=" + encodeURIComponent(phone) + "&apikey=" + encodeURIComponent(key) + "&text=" + encodeURIComponent("Al Jalilah – test WhatsApp notification ✓"), { muteHttpExceptions: true }); out.whatsapp = "HTTP " + r.getResponseCode(); }
    catch (e) { out.whatsapp = "FAILED: " + e; }
  } else out.whatsapp = "not configured";
  return out;
}

/* ------------------------------------------------------------------ */
/* One-time setup – run from the editor:  Run ▸ setup                  */
/* ------------------------------------------------------------------ */
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error("Open this script from the Google Sheet (Extensions ▸ Apps Script).");
  setProp_("SHEET_ID", ss.getId());
  var site = prop_("SITE_URL");
  if (!site) throw new Error("First add SITE_URL in Project Settings ▸ Script Properties.");
  var seed = JSON.parse(UrlFetchApp.fetch(site.replace(/\/$/, "") + "/data/catalog.json").getContentText());
  var langs = seed.settings.languages.map(function (l) { return l.code; });
  var mk = function (name, head) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() > 1) return null;                               // never overwrite existing data
    sh.clear(); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight("bold").setBackground("#F4EDE2"); sh.setFrozenRows(1);
    return sh;
  };
  var heads = function (t) { var d = TABLES[t], h = d.cols.slice(); (d.i18n || []).forEach(function (f) { langs.forEach(function (l) { h.push(f + "_" + l); }); }); return h; };
  var fill = function (t, rows) {
    var sh = mk(t, heads(t)); if (!sh || !rows.length) return;
    var h = heads(t), d = TABLES[t];
    var vals = rows.map(function (r) {
      return h.map(function (k) {
        var m = k.match(/^([a-zA-Z]+)_([a-z]{2,3})$/);
        if (m && d.i18n && d.i18n.indexOf(m[1]) >= 0) return r[m[1]] && r[m[1]][m[2]] != null ? r[m[1]][m[2]] : "";
        if (d.json && d.json.indexOf(k) >= 0) return r[k] == null ? "" : JSON.stringify(r[k]);
        var v = r[k]; return v === undefined || v === null ? "" : v;
      });
    });
    sh.getRange(2, 1, vals.length, h.length).setValues(vals);
  };
  fill("Categories", seed.categories); fill("Dishes", seed.dishes); fill("Items", seed.items);
  mk("Discounts", TABLES.Discounts.cols);
  mk("Orders", TABLES.Orders.cols);
  var st = mk("Settings", ["key", "value"]);
  if (st) Object.keys(seed.settings).forEach(function (k) { st.appendRow([k, JSON.stringify(seed.settings[k])]); });
  var uiSh = mk("UI", ["key"].concat(langs));
  if (uiSh) {
    var rows = Object.keys(seed.ui).map(function (k) { return [k].concat(langs.map(function (l) { return seed.ui[k][l] || ""; })); });
    uiSh.getRange(2, 1, rows.length, langs.length + 1).setValues(rows);
  }
  var first = ss.getSheetByName("Sheet1"); if (first && ss.getSheets().length > 1 && first.getLastRow() === 0) ss.deleteSheet(first);
  bump_();
  folder_("INVOICE_FOLDER_ID", "Al Jalilah – Invoices");
  var chk = DocumentApp.create("Al Jalilah – permission check"); chk.saveAndClose();   // asks for Docs permission once
  DriveApp.getFileById(chk.getId()).setTrashed(true);
  ["Orders", "Discounts"].forEach(function (n) { var sh = ss.getSheetByName(n); if (sh) sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).setNumberFormat("@"); });
  return "Setup complete: " + seed.items.length + " items imported.";
}
/* One-time text update (Dec 2026) – run once from the editor after installing this version.
   Changes the purchasing unit "500 g box" to "box" so invoices read "3 box" instead of "3 500 g box"
   (the size is already shown under the product name). Only texts that still have the original
   wording are changed; anything you edited yourself is left as it is. Safe to run more than once. */
function updateBoxUnitText() {
  var OLD = { en: "500 g box", ar: "علبة 500 غ", tr: "500 g kap", es: "envase de 500 g", fr: "barquette de 500 g", bg: "кутия 500 г", ru: "контейнер 500 г", uk: "контейнер 500 г" };
  var NEW = { en: "box", ar: "علبة", tr: "kap", es: "envase", fr: "barquette", bg: "кутия", ru: "контейнер", uk: "контейнер" };
  var cur = readUI_()["unit.box"] || {}, vals = {};
  Object.keys(OLD).forEach(function (l) { if (cur[l] === OLD[l]) vals[l] = NEW[l]; });
  if (Object.keys(vals).length) { saveUI_("unit.box", vals); bump_(); }
  return "Updated languages: " + (Object.keys(vals).join(", ") || "none (already updated)");
}
/* One-time photo assignment (Dec 2026) – run once from the editor after installing this version.
   Gives the charity "Rice with Imported Meat" meal its own photo (the chicken meal keeps the dish photo).
   Only fills photos that are still empty; photos you chose yourself are never replaced. */
function applyPhotoLibrary() {
  var done = [], plan = [["Items", "charity-meal--rice-with-imported-meat", "rice-meat-green"]];
  plan.forEach(function (p) {
    var rec = readTable_(p[0]).filter(function (r) { return r.id === p[1]; })[0];
    if (rec && !rec.image) { var u = { id: rec.id, image: p[2] }; if (p[0] === "Items") u.dish = rec.dish; writeRecord_(p[0], u); done.push(p[1]); }
  });
  if (done.length) bump_();
  return "Photos assigned: " + (done.join(", ") || "none (already set)");
}
/* Run once after setup to check notifications (email + optional WhatsApp). */
function testNotifications() { return JSON.stringify(testNotify_()); }
