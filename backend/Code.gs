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
  Orders: { key: "ref", cols: ["ref", "invoiceNo", "createdAt", "status", "lang", "name", "phone", "whatsapp", "area", "neighborhood", "address", "date", "time", "notes", "promo", "subtotal", "discount", "delivery", "total", "gift", "summary", "json", "token", "viewKey", "pdfId", "pdfOwnerId", "emailStatus", "whatsappStatus", "log", "payStatus", "deposit", "balance", "payRef"] }
};
var BOOL = ["active", "available", "orderable", "weightRange"];
var NUM = ["order", "price", "minQty", "step", "maxQty", "value", "minOrder", "maxDiscount", "maxUses", "used", "subtotal", "discount", "delivery", "total", "deposit", "balance"];
var STATUSES = ["new", "awaiting_payment", "payment_review", "deposit_verified", "payment_issue", "review", "confirmed", "preparing", "out", "completed", "cancelled"];
/* an order that needs an advance payment can only move to these statuses after the owner has verified the payment */
var NEEDS_DEPOSIT_ = ["confirmed", "preparing", "out", "completed"];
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
    if (body.action === "payref") return json_(apiPayRef_(body));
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
  Object.keys(flat).forEach(function (k) { if (head.indexOf(k) < 0) { head.push(k); sh.getRange(1, head.length).setValue(k); } });
  var keyCol = head.indexOf(def.key), keyVal = String(rec[def.key]), rowIx = -1;
  var n = sh.getLastRow();
  if (n > 1) {
    var keys = sh.getRange(2, keyCol + 1, n - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) if (String(keys[i][0]) === keyVal) { rowIx = i + 2; break; }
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
  "pay.policy": { en: "Orders above JOD {over} are confirmed with a {pct}% advance payment.", ar: "الطلبات التي تزيد قيمتها على {over} د.أ تُثبَّت بدفعة مقدّمة بنسبة {pct}٪.", tr: "{over} JOD üzerindeki siparişler %{pct} ön ödeme ile onaylanır.", es: "Los pedidos superiores a {over} JOD se confirman con un pago por adelantado del {pct}%.", fr: "Les commandes de plus de {over} JOD sont confirmées par un acompte de {pct} %.", bg: "Поръчките над {over} JOD се потвърждават с авансово плащане от {pct}%.", ru: "Заказы на сумму свыше {over} JOD подтверждаются после предоплаты {pct}%.", uk: "Замовлення на суму понад {over} JOD підтверджуються після передоплати {pct}%." },
  "pay.total": { en: "Order total", ar: "إجمالي الطلب", tr: "Sipariş toplamı", es: "Total del pedido", fr: "Total de la commande", bg: "Обща сума на поръчката", ru: "Сумма заказа", uk: "Сума замовлення" },
  "pay.advance": { en: "Advance payment ({pct}%)", ar: "الدفعة المقدّمة ({pct}٪)", tr: "Ön ödeme (%{pct})", es: "Pago por adelantado ({pct}%)", fr: "Acompte ({pct} %)", bg: "Авансово плащане ({pct}%)", ru: "Предоплата ({pct}%)", uk: "Передоплата ({pct}%)" },
  "pay.balance": { en: "Remaining balance", ar: "المبلغ المتبقي", tr: "Kalan tutar", es: "Saldo pendiente", fr: "Solde restant", bg: "Оставаща сума", ru: "Остаток к оплате", uk: "Залишок до сплати" },
  "pay.method": { en: "Payment method", ar: "طريقة الدفع", tr: "Ödeme yöntemi", es: "Método de pago", fr: "Moyen de paiement", bg: "Начин на плащане", ru: "Способ оплаты", uk: "Спосіб оплати" },
  "pay.cliq": { en: "CliQ – Bank Transfer", ar: "CliQ – تحويل بنكي", tr: "CliQ – Banka havalesi", es: "CliQ – Transferencia bancaria", fr: "CliQ – Virement bancaire", bg: "CliQ – Банков превод", ru: "CliQ – Банковский перевод", uk: "CliQ – Банківський переказ" },
  "pay.afterOrder": { en: "After you send your order, the CliQ details for the advance payment will appear. Your order is confirmed once our team has verified the payment.", ar: "بعد إرسال طلبك ستظهر لك بيانات CliQ لسداد الدفعة المقدّمة، ويُثبَّت طلبك بعد أن يتحقق فريقنا من وصول الدفعة.", tr: "Siparişinizi gönderdikten sonra ön ödeme için CliQ bilgileri görünecektir. Ödeme ekibimiz tarafından doğrulandığında siparişiniz onaylanır.", es: "Después de enviar su pedido verá los datos de CliQ para el pago por adelantado. Su pedido se confirma cuando nuestro equipo haya verificado el pago.", fr: "Après l'envoi de votre commande, les coordonnées CliQ pour l'acompte s'afficheront. Votre commande est confirmée dès que notre équipe a vérifié le paiement.", bg: "След изпращане на поръчката ще видите данните за CliQ за авансовото плащане. Поръчката се потвърждава, след като екипът ни провери плащането.", ru: "После отправки заказа появятся реквизиты CliQ для предоплаты. Заказ подтверждается после того, как наша команда проверит платёж.", uk: "Після надсилання замовлення з'являться реквізити CliQ для передоплати. Замовлення підтверджується після того, як наша команда перевірить платіж." },
  "pay.button": { en: "Pay {pct}% Advance via CliQ", ar: "ادفع {pct}٪ مقدّماً عبر CliQ", tr: "%{pct} ön ödemeyi CliQ ile yapın", es: "Pagar el {pct}% por adelantado con CliQ", fr: "Payer l'acompte de {pct} % via CliQ", bg: "Платете {pct}% аванс чрез CliQ", ru: "Оплатить {pct}% предоплаты через CliQ", uk: "Сплатити {pct}% передоплати через CliQ" },
  "pay.alias": { en: "CliQ alias", ar: "الاسم المستعار (Alias) في CliQ", tr: "CliQ takma adı (alias)", es: "Alias de CliQ", fr: "Alias CliQ", bg: "CliQ псевдоним (alias)", ru: "Псевдоним CliQ (alias)", uk: "Псевдонім CliQ (alias)" },
  "pay.name": { en: "Beneficiary name", ar: "اسم المستفيد", tr: "Alıcı adı", es: "Nombre del beneficiario", fr: "Nom du bénéficiaire", bg: "Име на получателя", ru: "Имя получателя", uk: "Ім'я отримувача" },
  "pay.amount": { en: "Amount to transfer", ar: "المبلغ المطلوب تحويله", tr: "Gönderilecek tutar", es: "Importe a transferir", fr: "Montant à virer", bg: "Сума за превод", ru: "Сумма перевода", uk: "Сума переказу" },
  "pay.copy": { en: "Copy", ar: "نسخ", tr: "Kopyala", es: "Copiar", fr: "Copier", bg: "Копирай", ru: "Копировать", uk: "Копіювати" },
  "pay.copied": { en: "Copied", ar: "تم النسخ", tr: "Kopyalandı", es: "Copiado", fr: "Copié", bg: "Копирано", ru: "Скопировано", uk: "Скопійовано" },
  "pay.steps": { en: "Please open your banking app, choose CliQ and transfer the advance amount to the alias above. Make sure the beneficiary name matches before you confirm the transfer.", ar: "يرجى فتح تطبيق البنك الخاص بك واختيار CliQ، ثم تحويل مبلغ الدفعة المقدّمة إلى الاسم المستعار أعلاه، مع التأكد من تطابق اسم المستفيد قبل تأكيد التحويل.", tr: "Lütfen bankacılık uygulamanızı açın, CliQ'i seçin ve ön ödeme tutarını yukarıdaki takma ada gönderin. Havaleyi onaylamadan önce alıcı adının eşleştiğinden emin olun.", es: "Abra su aplicación bancaria, elija CliQ y transfiera el importe del pago por adelantado al alias indicado. Compruebe que el nombre del beneficiario coincide antes de confirmar la transferencia.", fr: "Ouvrez votre application bancaire, choisissez CliQ et virez le montant de l'acompte à l'alias ci-dessus. Vérifiez que le nom du bénéficiaire correspond avant de confirmer le virement.", bg: "Отворете банковото си приложение, изберете CliQ и преведете сумата на аванса към псевдонима по-горе. Уверете се, че името на получателя съвпада, преди да потвърдите превода.", ru: "Откройте банковское приложение, выберите CliQ и переведите сумму предоплаты на указанный выше псевдоним. Перед подтверждением перевода убедитесь, что имя получателя совпадает.", uk: "Відкрийте банківський застосунок, оберіть CliQ і переведіть суму передоплати на вказаний вище псевдонім. Перед підтвердженням переказу переконайтеся, що ім'я отримувача збігається." },
  "pay.refLabel": { en: "Transfer reference / transaction number", ar: "الرقم المرجعي للتحويل / رقم العملية", tr: "Havale referansı / işlem numarası", es: "Referencia de la transferencia / número de operación", fr: "Référence du virement / numéro de transaction", bg: "Референция на превода / номер на транзакцията", ru: "Номер перевода / номер транзакции", uk: "Номер переказу / номер транзакції" },
  "pay.refHint": { en: "You will find it in your banking app after the transfer.", ar: "تجده في تطبيق البنك بعد إتمام التحويل.", tr: "Havaleden sonra bankacılık uygulamanızda bulabilirsiniz.", es: "Lo encontrará en su aplicación bancaria después de la transferencia.", fr: "Vous le trouverez dans votre application bancaire après le virement.", bg: "Ще го намерите в банковото приложение след превода.", ru: "Его можно найти в банковском приложении после перевода.", uk: "Його можна знайти в банківському застосунку після переказу." },
  "pay.done": { en: "I have completed the transfer", ar: "لقد أتممت التحويل", tr: "Havaleyi tamamladım", es: "He realizado la transferencia", fr: "J'ai effectué le virement", bg: "Направих превода", ru: "Я выполнил(а) перевод", uk: "Я здійснив(ла) переказ" },
  "pay.errRef": { en: "Please enter the transfer reference / transaction number.", ar: "يرجى إدخال الرقم المرجعي للتحويل / رقم العملية.", tr: "Lütfen havale referansını / işlem numarasını girin.", es: "Introduzca la referencia de la transferencia / número de operación.", fr: "Veuillez saisir la référence du virement / numéro de transaction.", bg: "Въведете референцията на превода / номера на транзакцията.", ru: "Введите номер перевода / номер транзакции.", uk: "Введіть номер переказу / номер транзакції." },
  "pay.sending": { en: "Sending…", ar: "جارٍ الإرسال…", tr: "Gönderiliyor…", es: "Enviando…", fr: "Envoi…", bg: "Изпращане…", ru: "Отправка…", uk: "Надсилання…" },
  "pay.sent": { en: "Thank you. We have received your transfer reference. Our team will verify the payment and then confirm your order.", ar: "شكراً لك. وصلنا الرقم المرجعي لتحويلك، وسيتحقق فريقنا من الدفعة ثم يثبّت طلبك.", tr: "Teşekkürler. Havale referansınızı aldık. Ekibimiz ödemeyi doğruladıktan sonra siparişinizi onaylayacak.", es: "Gracias. Hemos recibido la referencia de su transferencia. Nuestro equipo verificará el pago y después confirmará su pedido.", fr: "Merci. Nous avons bien reçu la référence de votre virement. Notre équipe vérifiera le paiement puis confirmera votre commande.", bg: "Благодарим ви. Получихме референцията на превода. Екипът ни ще провери плащането и след това ще потвърди поръчката ви.", ru: "Спасибо. Мы получили номер вашего перевода. Наша команда проверит платёж и затем подтвердит заказ.", uk: "Дякуємо. Ми отримали номер вашого переказу. Наша команда перевірить платіж і потім підтвердить замовлення." },
  "pay.failed": { en: "We could not send the reference. Please try again, or contact us on WhatsApp.", ar: "تعذّر إرسال الرقم المرجعي. يرجى المحاولة مرة أخرى أو التواصل معنا عبر واتساب.", tr: "Referans gönderilemedi. Lütfen tekrar deneyin veya bize WhatsApp'tan ulaşın.", es: "No hemos podido enviar la referencia. Inténtelo de nuevo o contáctenos por WhatsApp.", fr: "Impossible d'envoyer la référence. Réessayez ou contactez-nous sur WhatsApp.", bg: "Референцията не можа да бъде изпратена. Опитайте отново или се свържете с нас в WhatsApp.", ru: "Не удалось отправить номер. Попробуйте ещё раз или напишите нам в WhatsApp.", uk: "Не вдалося надіслати номер. Спробуйте ще раз або напишіть нам у WhatsApp." },
  "pay.verified": { en: "Your advance payment has been received and verified. Thank you.", ar: "وصلت دفعتك المقدّمة وتم التحقق منها. شكراً لك.", tr: "Ön ödemeniz alındı ve doğrulandı. Teşekkürler.", es: "Hemos recibido y verificado su pago por adelantado. Gracias.", fr: "Votre acompte a été reçu et vérifié. Merci.", bg: "Авансовото ви плащане е получено и проверено. Благодарим ви.", ru: "Ваша предоплата получена и подтверждена. Спасибо.", uk: "Вашу передоплату отримано та підтверджено. Дякуємо." },
  "pay.issue": { en: "We could not verify your transfer yet. Please check the details and send the reference again, or contact us.", ar: "لم نتمكن من التحقق من تحويلك بعد. يرجى مراجعة البيانات وإرسال الرقم المرجعي مرة أخرى أو التواصل معنا.", tr: "Havalenizi henüz doğrulayamadık. Lütfen bilgileri kontrol edip referansı yeniden gönderin veya bize ulaşın.", es: "Aún no hemos podido verificar su transferencia. Revise los datos y envíe de nuevo la referencia, o contáctenos.", fr: "Nous n'avons pas encore pu vérifier votre virement. Vérifiez les informations et renvoyez la référence, ou contactez-nous.", bg: "Все още не можем да потвърдим превода ви. Проверете данните и изпратете референцията отново или се свържете с нас.", ru: "Мы пока не смогли подтвердить ваш перевод. Проверьте данные и отправьте номер ещё раз или свяжитесь с нами.", uk: "Ми поки не змогли підтвердити ваш переказ. Перевірте дані та надішліть номер ще раз або зв'яжіться з нами." },
  "pay.received": { en: "Advance payment received", ar: "الدفعة المقدّمة المستلمة", tr: "Alınan ön ödeme", es: "Pago por adelantado recibido", fr: "Acompte reçu", bg: "Получено авансово плащане", ru: "Получена предоплата", uk: "Отримана передоплата" },
  "pay.yourRef": { en: "Your transfer reference", ar: "الرقم المرجعي لتحويلك", tr: "Havale referansınız", es: "Referencia de su transferencia", fr: "Référence de votre virement", bg: "Референция на вашия превод", ru: "Номер вашего перевода", uk: "Номер вашого переказу" },
  "pay.tbcNote": { en: "The delivery fee outside Amman is confirmed by phone and is not included in these amounts.", ar: "رسوم التوصيل خارج عمّان تُحدَّد هاتفياً وهي غير مشمولة في هذه المبالغ.", tr: "Amman dışı teslimat ücreti telefonla teyit edilir ve bu tutarlara dahil değildir.", es: "La tarifa de entrega fuera de Amán se confirma por teléfono y no está incluida en estos importes.", fr: "Les frais de livraison hors d'Amman sont confirmés par téléphone et ne sont pas inclus dans ces montants.", bg: "Таксата за доставка извън Аман се потвърждава по телефона и не е включена в тези суми.", ru: "Стоимость доставки за пределы Аммана уточняется по телефону и не входит в эти суммы.", uk: "Вартість доставки за межі Аммана уточнюється телефоном і не входить у ці суми." },
  "done.awaitTitle": { en: "Thank you — one last step to confirm your order", ar: "شكراً لك — خطوة أخيرة لتثبيت طلبك", tr: "Teşekkürler — siparişinizi onaylamak için son bir adım", es: "Gracias: un último paso para confirmar su pedido", fr: "Merci — une dernière étape pour confirmer votre commande", bg: "Благодарим ви — остава една стъпка до потвърждаване на поръчката", ru: "Спасибо — остался последний шаг для подтверждения заказа", uk: "Дякуємо — залишився останній крок для підтвердження замовлення" },
  "done.awaitNext": { en: "Your order has been received and its number is reserved. To confirm it, please pay the {pct}% advance payment via CliQ.", ar: "تم استلام طلبك وحجز رقمه. لتثبيت الطلب يرجى سداد الدفعة المقدّمة بنسبة {pct}٪ عبر CliQ.", tr: "Siparişiniz alındı ve numarası ayrıldı. Onaylamak için lütfen %{pct} ön ödemeyi CliQ ile yapın.", es: "Hemos recibido su pedido y su número está reservado. Para confirmarlo, realice el pago por adelantado del {pct}% con CliQ.", fr: "Votre commande a bien été reçue et son numéro est réservé. Pour la confirmer, veuillez régler l'acompte de {pct} % via CliQ.", bg: "Поръчката ви е получена и номерът ѝ е запазен. За да я потвърдите, платете {pct}% аванс чрез CliQ.", ru: "Ваш заказ получен, номер зарезервирован. Чтобы подтвердить заказ, внесите предоплату {pct}% через CliQ.", uk: "Ваше замовлення отримано, номер зарезервовано. Щоб підтвердити замовлення, внесіть передоплату {pct}% через CliQ." },
  "status.awaiting_payment": { en: "Awaiting advance payment", ar: "بانتظار الدفعة المقدّمة", tr: "Ön ödeme bekleniyor", es: "Pendiente del pago por adelantado", fr: "En attente de l'acompte", bg: "Очаква се авансово плащане", ru: "Ожидается предоплата", uk: "Очікується передоплата" },
  "status.payment_review": { en: "Advance payment – pending verification", ar: "الدفعة المقدّمة – قيد التحقق", tr: "Ön ödeme – doğrulama bekleniyor", es: "Pago por adelantado: pendiente de verificación", fr: "Acompte – vérification en cours", bg: "Авансово плащане – очаква проверка", ru: "Предоплата – ожидает проверки", uk: "Передоплата – очікує перевірки" },
  "status.deposit_verified": { en: "Advance payment received", ar: "تم استلام الدفعة المقدّمة", tr: "Ön ödeme alındı", es: "Pago por adelantado recibido", fr: "Acompte reçu", bg: "Авансовото плащане е получено", ru: "Предоплата получена", uk: "Передоплату отримано" },
  "status.payment_issue": { en: "Payment needs follow-up", ar: "الدفعة بحاجة إلى متابعة", tr: "Ödeme takip gerektiriyor", es: "El pago requiere seguimiento", fr: "Paiement à vérifier avec vous", bg: "Плащането изисква проверка", ru: "Требуется уточнение по оплате", uk: "Потрібне уточнення щодо оплати" },
  "adm.payment": { en: "Advance payment (CliQ)", ar: "الدفعة المقدّمة (CliQ)", tr: "Ön ödeme (CliQ)", es: "Pago por adelantado (CliQ)", fr: "Acompte (CliQ)", bg: "Авансово плащане (CliQ)", ru: "Предоплата (CliQ)", uk: "Передоплата (CliQ)" },
  "adm.ref": { en: "Customer's transfer reference", ar: "الرقم المرجعي من العميل", tr: "Müşterinin havale referansı", es: "Referencia del cliente", fr: "Référence du client", bg: "Референция от клиента", ru: "Номер перевода от клиента", uk: "Номер переказу від клієнта" },
  "adm.noRef": { en: "No reference sent yet", ar: "لم يُرسَل رقم مرجعي بعد", tr: "Henüz referans gönderilmedi", es: "Aún no se ha enviado ninguna referencia", fr: "Aucune référence envoyée pour l'instant", bg: "Все още няма изпратена референция", ru: "Номер ещё не отправлен", uk: "Номер ще не надіслано" },
  "adm.verify": { en: "Mark advance as verified", ar: "تأكيد استلام الدفعة المقدّمة", tr: "Ön ödemeyi doğrulandı olarak işaretle", es: "Marcar el adelanto como verificado", fr: "Marquer l'acompte comme vérifié", bg: "Отбележи аванса като проверен", ru: "Отметить предоплату как проверенную", uk: "Позначити передоплату як перевірену" },
  "adm.verifyAsk": { en: "Only continue if you have checked your bank account and received {amount} for order {ref}.", ar: "تابع فقط إذا تحققت من حسابك البنكي ووصلك مبلغ {amount} للطلب {ref}.", tr: "Yalnızca banka hesabınızı kontrol ettiyseniz ve {ref} siparişi için {amount} aldıysanız devam edin.", es: "Continúe solo si ha comprobado su cuenta bancaria y ha recibido {amount} por el pedido {ref}.", fr: "Ne continuez que si vous avez vérifié votre compte bancaire et reçu {amount} pour la commande {ref}.", bg: "Продължете само ако сте проверили банковата си сметка и сте получили {amount} за поръчка {ref}.", ru: "Продолжайте, только если вы проверили банковский счёт и получили {amount} по заказу {ref}.", uk: "Продовжуйте, лише якщо ви перевірили банківський рахунок і отримали {amount} за замовлення {ref}." },
  "adm.issue": { en: "Payment needs follow-up", ar: "الدفعة بحاجة إلى متابعة", tr: "Ödeme takip gerektiriyor", es: "El pago requiere seguimiento", fr: "Paiement à vérifier", bg: "Плащането изисква проверка", ru: "Требуется уточнение по оплате", uk: "Потрібне уточнення щодо оплати" },
  "adm.mustVerify": { en: "Verify the advance payment before confirming this order.", ar: "تحقّق من الدفعة المقدّمة قبل تأكيد هذا الطلب.", tr: "Bu siparişi onaylamadan önce ön ödemeyi doğrulayın.", es: "Verifique el pago por adelantado antes de confirmar este pedido.", fr: "Vérifiez l'acompte avant de confirmer cette commande.", bg: "Проверете авансовото плащане, преди да потвърдите поръчката.", ru: "Проверьте предоплату, прежде чем подтверждать заказ.", uk: "Перевірте передоплату, перш ніж підтверджувати замовлення." },
  "adm.toVerify": { en: "Advance payments to verify", ar: "دفعات مقدّمة بانتظار التحقق", tr: "Doğrulanacak ön ödemeler", es: "Pagos por adelantado por verificar", fr: "Acomptes à vérifier", bg: "Авансови плащания за проверка", ru: "Предоплаты для проверки", uk: "Передоплати для перевірки" },
  "adm.history": { en: "Payment history", ar: "سجل الدفع", tr: "Ödeme geçmişi", es: "Historial de pagos", fr: "Historique du paiement", bg: "История на плащането", ru: "История оплаты", uk: "Історія оплати" },
  "adm.note": { en: "Note (optional)", ar: "ملاحظة (اختيارية)", tr: "Not (isteğe bağlı)", es: "Nota (opcional)", fr: "Note (facultative)", bg: "Бележка (по избор)", ru: "Примечание (необязательно)", uk: "Примітка (необов'язково)" }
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
    if (dup) { var r0 = getOrderRow_(dup), o0 = JSON.parse(r0.json); return { ok: true, duplicate: true, ref: o0.ref, invoiceNo: o0.invoiceNo, viewKey: o0.viewKey, quote: o0.quote, status: r0.status || o0.status, payment: publicPayment_(o0.payment) }; }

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
    /* above the threshold: the order waits for the advance payment – it is never "confirmed" until the owner verifies it */
    var status = dep.required ? "awaiting_payment" : "new";
    var payment = dep.required ? { required: true, method: "cliq", pct: dep.pct, over: dep.over, total: dep.total, amount: dep.amount, balance: dep.balance,
      status: "awaiting", received: 0, reference: "", history: [{ at: now, event: "awaiting", by: "system" }] } : { required: false };
    order = {
      ref: ref, invoiceNo: ref, createdAt: now, status: status, lang: lang, payment: payment,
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
      payStatus: dep.required ? "awaiting" : "", deposit: dep.required ? dep.amount : "", balance: dep.required ? dep.balance : "", payRef: ""
    });
    if (q.discount && disc) { disc.used = (Number(disc.used) || 0) + 1; writeRecord_("Discounts", { code: disc.code, used: disc.used }); }
    CacheService.getScriptCache().put("tok:" + token, ref, 21600);
  } finally { try { SpreadsheetApp.flush(); } catch (e) { } lock.releaseLock(); }

  notify_(order);                      // invoice PDF + email + WhatsApp (errors are recorded, never lost)
  return { ok: true, ref: order.ref, invoiceNo: order.invoiceNo, viewKey: order.viewKey, quote: order.quote, status: order.status, payment: publicPayment_(order.payment) };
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

/* customer invoice data (needs the private view key) */
function customerInvoice_(ref, key) {
  if (!ref || !key) return { ok: false, error: "NOT_FOUND" };
  var row = getOrderRow_(ref);
  if (!row || String(row.viewKey) !== String(key)) return { ok: false, error: "NOT_FOUND" };
  var o = JSON.parse(row.json);
  return { ok: true, order: { ref: o.ref, invoiceNo: o.invoiceNo, createdAt: o.createdAt, status: row.status || o.status, lang: o.lang, invoiceLang: invLang_(o),
    customer: o.customer, quote: o.quote, gift: o.gift, payment: publicPayment_(o.payment) }, business: readSettings_().business, cliq: cliq_(), ui: readUI_() };
}

/* ------------------------------------------------------------------ */
/* Advance payment (CliQ): the customer reports the transfer reference, */
/* the owner verifies it in the dashboard. Nothing is ever marked paid  */
/* automatically – a customer's report only puts it up for verification.*/
/* ------------------------------------------------------------------ */
function paymentSetting_(v) {
  v = v || {};
  var over = Number(v.depositOver), pct = Number(v.depositPct);
  if (!(over >= 0)) throw new Error("Enter the order amount above which an advance payment is needed");
  if (!(pct > 0 && pct <= 100)) throw new Error("The advance payment must be between 1 and 100 %");
  var alias = str_(v.cliqAlias, 60), name = str_(v.cliqName, 80);
  if (!alias || !name) throw new Error("Enter the CliQ alias and the beneficiary name");
  return { enabled: v.enabled !== false, depositOver: over, depositPct: pct, cliqAlias: alias, cliqName: name };
}
function publicPayment_(p) {
  if (!p || !p.required) return { required: false };
  return { required: true, method: p.method || "cliq", pct: p.pct, over: p.over, total: p.total, amount: p.amount, balance: p.balance,
    status: p.status, received: p.status === "verified" ? Number(p.received) || 0 : 0, reference: p.reference || "" };
}
function cliq_() { var p = readSettings_().payment || PAYMENT_DEFAULTS_; return { alias: String(p.cliqAlias || ""), name: String(p.cliqName || "") }; }
function payEvent_(o, row, event, by, extra) {
  var now = nowStr_(), h = { at: now, event: event, by: by };
  Object.keys(extra || {}).forEach(function (k) { if (extra[k]) h[k] = extra[k]; });
  o.payment.history = (o.payment.history || []).concat([h]);
  return (row.log ? row.log + "\n" : "") + now + " payment " + event + (extra && extra.reference ? " ref " + extra.reference : "") + (extra && extra.note ? " – " + extra.note : "") + " (" + by + ")";
}
/* public: the customer (with the order's private view key) sends the CliQ transfer reference */
function apiPayRef_(b) {
  throttle_("p", 20);
  var ref = str_(b.ref, 40), key = str_(b.k, 64), reference = String(b.reference == null ? "" : b.reference).trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9 \-_\/.#:]{2,39}$/.test(reference)) return { ok: false, error: "REF" };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var row = getOrderRow_(ref);
    if (!row || !key || String(row.viewKey) !== key) return { ok: false, error: "NOT_FOUND" };
    var o = JSON.parse(row.json);
    if (!o.payment || !o.payment.required) return { ok: false, error: "NO_PAYMENT" };
    if (row.status === "cancelled") return { ok: false, error: "CLOSED" };
    if (o.payment.status === "verified") return { ok: true, status: row.status, payment: publicPayment_(o.payment) };   // already verified: nothing changes
    o.payment.status = "reported"; o.payment.reference = reference; o.payment.reportedAt = nowStr_();
    var log = payEvent_(o, row, "reported", "customer", { reference: reference });
    var status = ["awaiting_payment", "payment_issue", "payment_review", "new"].indexOf(row.status) >= 0 ? "payment_review" : row.status;
    o.status = status;
    writeRecord_("Orders", { ref: o.ref, status: status, json: JSON.stringify(o), payStatus: "reported", payRef: reference, log: log });
    return { ok: true, status: status, payment: publicPayment_(o.payment) };
  } finally { try { SpreadsheetApp.flush(); } catch (e) { } lock.releaseLock(); }
}
/* dashboard: the owner has checked the bank account (verified) or needs to follow up with the customer (issue) */
function adminPayment_(ref, action, note) {
  var row = getOrderRow_(ref); if (!row) throw new Error("Order not found");
  var o = JSON.parse(row.json);
  if (!o.payment || !o.payment.required) throw new Error("This order does not need an advance payment");
  if (o.payment.status === "verified") throw new Error("The advance payment of this order is already verified");
  note = str_(note, 200);
  var upd = { ref: o.ref };
  if (action === "verify") {
    o.payment.status = "verified"; o.payment.received = o.payment.amount; o.payment.verifiedAt = nowStr_();
    upd.status = "deposit_verified"; upd.payStatus = "verified"; upd.pdfId = "";                 // the next invoice PDF shows the payment received
  } else {
    o.payment.status = "issue"; upd.status = "payment_issue"; upd.payStatus = "issue";
  }
  upd.log = payEvent_(o, row, o.payment.status, "owner", { note: note });
  o.status = upd.status; upd.json = JSON.stringify(o);
  writeRecord_("Orders", upd);
  return { ok: true, status: upd.status, payment: o.payment };
}

/* ------------------------------------------------------------------ */
/* Notifications: PDF invoice, owner email, WhatsApp (CallMeBot)       */
/* ------------------------------------------------------------------ */
function notify_(order) {
  var log = [], upd = {};
  try { var f = invoicePdf_(order, invLang_(order)); upd.pdfId = f.getId(); }      // one invoice, in the invoice language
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
  pay: "دفعة مقدّمة عبر CliQ", payNote: "هذا الطلب بانتظار الدفعة المقدّمة. لا تؤكّد الطلب قبل التحقق من وصول الدفعة في حسابك، ثم سجّل التحقق من لوحة التحكم."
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

/* PDF invoice built as a Google Doc (full Arabic RTL support), saved privately in Drive */
function invoicePdf_(o, lang) {
  var ui = readUI_(), q = o.quote, c = o.customer, rtl = lang === "ar";
  var M = function (x) { return (rtl ? "\u200E" : "") + money_(x); }, LRM = rtl ? "\u200E" : "";
  var X = function (v) { v = String(v == null ? "" : v); return rtl && !/[\u0600-\u06FF]/.test(v) ? "\u200E" + v + "\u200E" : v; };   // keep Latin text in order inside Arabic lines
  var t = function (k, vars) { var s = tr_(ui[k], lang) || k; Object.keys(vars || {}).forEach(function (v) { s = s.split("{" + v + "}").join(vars[v]); }); return s; };
  var serif = rtl ? "Amiri" : "Cormorant Garamond", sans = rtl ? "Amiri" : "Jost", gold = "#A57F56", ink = "#2E241B", muted = "#7A6A58";
  var doc = DocumentApp.create("Invoice " + o.invoiceNo + " " + lang), body = doc.getBody();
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
  para(t("inv.title").toUpperCase(), 22, ink, serif, DocumentApp.HorizontalAlignment.CENTER, false, 10);

  var meta = (o.invoiceNo && o.invoiceNo !== o.ref ? [[t("inv.no"), LRM + o.invoiceNo], [t("done.ref"), LRM + o.ref]] : [[t("inv.no"), LRM + o.ref]])
    .concat([[t("inv.date"), LRM + o.createdAt], [t("inv.status"), o.payment && o.payment.required ? t("status." + (o.status || "awaiting_payment")) : t("status.new") + " – " + t("inv.pending")]]);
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
  if (pay && pay.required) {                          // the advance is shown as RECEIVED only after the owner verified it
    tots.push([t("pay.advance", { pct: pay.pct }), M(pay.amount)]);
    if (pay.status === "verified") tots.push([t("pay.received"), M(pay.received)]);
    tots.push([t("pay.balance"), M(pay.balance)]);
  }
  body.appendParagraph("").setSpacingAfter(2);
  kvTable_(body, tots, rtl, sans, muted, ink, true);
  if (o.gift) { para(t("inv.gift"), 9, gold, sans, null, false, 2).setSpacingBefore(10); para(tr_(o.gift.title, lang) + " — " + tr_(o.gift.text, lang), 10, ink, serif); }
  if (c.notes) { para(t("inv.notes"), 9, gold, sans, null, false, 2).setSpacingBefore(10); para(String(c.notes).split("\n").map(X).join("\n"), 10, ink, serif); }
  if (q.lines.some(function (l) { return l.weightRange; })) para(t("order.weightNote"), 8.5, muted, sans).setSpacingBefore(8);
  para(t("checkout.notice"), 8.5, muted, sans).setSpacingBefore(14);
  para(t("inv.terms"), 8.5, muted, sans);
  var b = readSettings_().business || {};
  para([b.phone, b.instagram, b.website].filter(Boolean).map(function (v) { return rtl ? "\u200E" + v + "\u200E" : v; }).join("  ·  "), 8.5, gold, "Jost", DocumentApp.HorizontalAlignment.CENTER).setSpacingBefore(16);
  para(t("inv.thanks"), 12, ink, serif, DocumentApp.HorizontalAlignment.CENTER);
  doc.saveAndClose();
  var pdf = DriveApp.getFileById(doc.getId()).getAs("application/pdf").setName("AlJalilah-Invoice-" + orderNoLabel_(o).replace(/[^\w-]+/g, "-") + "-" + lang.toUpperCase() + ".pdf");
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
    case "data": return { ok: true, catalog: fullCatalog_(), discounts: readTable_("Discounts"), orders: recentOrders_(b.limit || 400), statuses: STATUSES,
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
      var pj = {}; try { pj = JSON.parse(row.json).payment || {}; } catch (e) { }
      if (pj.required && pj.status !== "verified" && (NEEDS_DEPOSIT_.indexOf(b.status) >= 0 || b.status === "deposit_verified"))
        throw new Error("Verify the advance payment before confirming this order (use 'Mark advance as verified').");
      writeRecord_("Orders", { ref: b.ref, status: b.status, log: (row.log ? row.log + "\n" : "") + nowStr_() + " " + b.status });
      return { ok: true };
    case "invoicePdf": return invoiceForAdmin_(b.ref, b.lang);
    case "verifyPayment": return adminPayment_(b.ref, "verify", b.note);
    case "paymentIssue": return adminPayment_(b.ref, "issue", b.note);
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
function recentOrders_(limit) {
  return readTable_("Orders", limit).reverse().map(function (o) {
    var j = {}; try { j = JSON.parse(o.json); } catch (e) { }
    return { ref: o.ref, invoiceNo: o.invoiceNo, createdAt: o.createdAt, status: o.status, lang: o.lang, customer: j.customer, quote: j.quote, gift: j.gift,
      viewKey: o.viewKey, emailStatus: o.emailStatus, whatsappStatus: o.whatsappStatus, log: o.log, hasPdf: !!o.pdfId, payment: j.payment || { required: false } };
  });
}
function invoiceForAdmin_(ref, lang) {
  var row = getOrderRow_(ref); if (!row) throw new Error("Order not found");
  var o = JSON.parse(row.json), id = row.pdfId, file = null;                       // always the order's invoice language
  if (id) { try { file = DriveApp.getFileById(id); } catch (e) { file = null; } }
  if (!file) file = invoicePdf_(o, invLang_(o));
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
