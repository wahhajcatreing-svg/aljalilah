const assert = require("assert"); const P = require("../assets/pricing.js"); const cat = require("../data/catalog.json");
const today = "2027-02-20"; let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const q = (items, opt = {}, area = "amman", gift) => P.quote(cat, { items, area, gift }, Object.assign({ today }, opt));
const id = s => { const it = cat.items.find(i => i.id === s); if (!it) throw new Error("no " + s); return s; };
// basic + delivery fee
let r = q([{ id: id("mansaf-imported--1.5-kg"), qty: 2 }]);
ok(r.ok && r.subtotal === 50 && r.delivery.fee === 5 && r.total === 55, "basic");
// exactly 300 → delivery charged (must EXCEED)
r = q([{ id: "mansaf-local--5-kg", qty: 3 }]); ok(r.subtotal === 300 && !r.delivery.free && r.total === 305, "300 not free");
r = q([{ id: "mansaf-local--5-kg", qty: 3 }, { id: "pickles--500-gr", qty: 1 }]); ok(r.subtotal === 301 && r.delivery.free && r.total === 301, "301 free");
// threshold after discount: 310 with 10% → 279 → fee applies
const d10 = { code: "R10", type: "percent", value: 10, active: true };
r = q([{ id: "mansaf-local--5-kg", qty: 3 }, { id: "rice-nuts--1-kg", qty: 5 }], { code: "R10", discount: d10 });
ok(r.subtotal === 310 && r.discount.amount === 31 && r.afterDiscount === 279 && r.delivery.fee === 5 && r.total === 284, "after-discount threshold");
// max discount cap + min order
r = q([{ id: "mansaf-local--5-kg", qty: 3 }], { code: "X", discount: { code: "X", type: "percent", value: 50, maxDiscount: 40, active: true } });
ok(r.discount.amount === 40 && r.total === 265, "cap");
r = q([{ id: "hummus--500-gr", qty: 1 }], { code: "X", discount: { code: "X", type: "fixed", value: 10, minOrder: 50, active: true } });
ok(r.discountError === "MIN_ORDER" && r.discount === null && r.total === 8, "min order");
// fixed never exceeds eligible
r = q([{ id: "pickles--500-gr", qty: 1 }], { code: "F", discount: { code: "F", type: "fixed", value: 10, active: true } });
ok(r.discount.amount === 1 && r.afterDiscount === 0, "fixed capped");
// expired / not started / used up / inactive / unknown
const base = { code: "D", type: "percent", value: 5, active: true };
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "D", discount: Object.assign({}, base, { end: "2027-02-19" }) }).discountError === "EXPIRED", "expired");
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "D", discount: Object.assign({}, base, { end: "2027-02-20" }) }).discountError === null, "end inclusive");
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "D", discount: Object.assign({}, base, { start: "2027-02-21" }) }).discountError === "NOT_STARTED", "not started");
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "D", discount: Object.assign({}, base, { maxUses: 3, used: 3 }) }).discountError === "USED_UP", "used up");
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "D", discount: Object.assign({}, base, { active: false }) }).discountError === "INVALID", "inactive");
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "D", discount: null }).discountError === "INVALID", "unknown");
// free-delivery code
r = q([{ id: "pickles--500-gr", qty: 1 }], { code: "FD", discount: { code: "FD", type: "free_delivery", active: true } });
ok(r.delivery.free && r.delivery.reason === "code" && r.total === 1, "free delivery code");
// scoped offer
r = q([{ id: "hummus--1-kg", qty: 1 }, { id: "mansaf-chicken--2-kg", qty: 1 }], { code: "APP", discount: { code: "APP", type: "offer", value: 20, scope: "appetizers", active: true } });
ok(r.discount.amount === 1.2, "scoped offer");
ok(q([{ id: "mansaf-chicken--2-kg", qty: 1 }], { code: "APP", discount: { code: "APP", type: "offer", value: 20, scope: "appetizers", active: true } }).discountError === "NOT_ELIGIBLE", "not eligible");
// phone restriction
const rd = { code: "VIP", type: "percent", value: 10, phones: "0797735820", active: true };
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "VIP", discount: rd }).discountError === "NEED_PHONE", "need phone");
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "VIP", discount: rd, phone: "+962 79 773 5820" }).discountError === null, "phone ok");
ok(q([{ id: "pickles--500-gr", qty: 1 }], { code: "VIP", discount: rd, phone: "0790000000", strictPhone: true }).discountError === "RESTRICTED", "restricted");
// charity minimum 40 (combined)
r = q([{ id: "charity-meal--rice-with-chicken", qty: 39 }]); ok(!r.ok && r.errors[0].code === "MIN_QTY" && r.errors[0].have === 39, "39 meals blocked");
r = q([{ id: "charity-meal--rice-with-chicken", qty: 20 }, { id: "charity-meal--rice-with-imported-meat", qty: 20 }]);
ok(r.ok && r.subtotal === 150, "40 mixed meals ok: " + r.subtotal);
// per-kg lamb minimum & step, tbc item not orderable
ok(q([{ id: "whole-lamb-rice--local-12-14-kg-price-per-kg", qty: 11 }]).errors[0].code === "BAD_QTY", "lamb min 12");
r = q([{ id: "whole-lamb-rice--local-12-14-kg-price-per-kg", qty: 13 }]); ok(r.subtotal === 325, "lamb 13kg");
ok(q([{ id: "lamb-neck--per-kg", qty: 1.5 }]).subtotal === 45, "half kg step");
ok(q([{ id: "lamb-neck--per-kg", qty: 1.25 }]).errors[0].code === "BAD_QTY", "bad step");
ok(q([{ id: "whole-roasted-lamb--local-12-14-kg", qty: 1 }]).errors[0].code === "ITEM_NOT_ORDERABLE", "tbc blocked");
// gift: above 200 strictly after discount; choice validated
r = q([{ id: "mansaf-local--5-kg", qty: 2 }], {}, "amman", "kunafa"); ok(r.afterDiscount === 200 && !r.gift.eligible && r.gift.choice === null, "200 no gift");
r = q([{ id: "mansaf-local--5-kg", qty: 2 }, { id: "pickles--500-gr", qty: 1 }], {}, "amman", "kunafa"); ok(r.gift.eligible && r.gift.choice === "kunafa", "gift");
ok(q([{ id: "mansaf-local--5-kg", qty: 3 }], {}, "amman", "both").gift.choice === null, "bad gift id");
// outside Amman: fee to be confirmed, no auto free
r = q([{ id: "mansaf-local--5-kg", qty: 4 }], {}, "outside"); ok(r.delivery.tbc && !r.delivery.free && r.total === 400, "outside tbc");
// tampering: price in request ignored, unknown id, negative qty, duplicates
r = q([{ id: "pickles--500-gr", qty: 1, price: 0.001 }]); ok(r.subtotal === 1, "price ignored");
ok(q([{ id: "nope", qty: 1 }]).errors[0].code === "ITEM_UNKNOWN", "unknown item");
ok(q([{ id: "pickles--500-gr", qty: -3 }]).errors[0].code === "BAD_QTY", "negative");
ok(q([{ id: "charity-meal--rice-with-chicken", qty: 3.25 }]).errors[0].code === "BAD_QTY", "fractional meals");
// rounding: 3 × 3.25 + 10% off
r = q([{ id: "charity-meal--rice-with-chicken", qty: 43 }], { code: "R10", discount: d10 }); ok(r.subtotal === 139.75 && r.discount.amount === 13.975 && r.total === 130.775, "fils rounding " + JSON.stringify([r.subtotal, r.discount.amount, r.total]));
console.log("pricing tests passed:", n);
