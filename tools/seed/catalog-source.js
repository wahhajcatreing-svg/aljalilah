/* =====================================================================
   AL JALILAH – SEED CATALOG (first load only)
   ---------------------------------------------------------------------
   This file creates data/catalog.json, which the Google backend imports
   ONCE when it is first set up. After that, the live data lives in the
   Google Sheet and is edited from the admin dashboard – not here.
   Prices are exactly the owner's current price list (December 2026).
   Language order in every T(...) below:
     en, ar, tr, es, fr, bg, ru, uk
   ===================================================================== */
const LANGS = ["en", "ar", "tr", "es", "fr", "bg", "ru", "uk"];
const T = (...v) => Object.fromEntries(LANGS.map((l, i) => [l, v[i] ?? v[0]]));

/* ---------- size labels ---------- */
const DEC = { en: ".", ar: ".", tr: ",", es: ",", fr: ",", bg: ",", ru: ",", uk: "," };
const KG = { en: "KG", ar: "كغ", tr: "kg", es: "kg", fr: "kg", bg: "кг", ru: "кг", uk: "кг" };
const GR = { en: "GR", ar: "غ", tr: "g", es: "g", fr: "g", bg: "г", ru: "г", uk: "г" };
const kg = n => Object.fromEntries(LANGS.map(l => [l, String(n).replace(".", DEC[l]) + " " + KG[l]]));
const gr = n => Object.fromEntries(LANGS.map(l => [l, n + " " + GR[l]]));
const S = {
  perKg: T("Per KG", "للكيلو", "Kilogram fiyatı", "Por kg", "Le kilo", "За кг", "За кг", "За кг"),
  imp12: T("Imported, 12 KG", "مستورد، 12 كغ", "İthal, 12 kg", "Importado, 12 kg", "Importé, 12 kg", "Вносно, 12 кг", "Импортный, 12 кг", "Імпортний, 12 кг"),
  locKg: T("Local, 12–14 KG, Price per KG", "بلدي، 12–14 كغ، السعر للكيلو", "Yerli, 12–14 kg, kilogram fiyatı", "Local, 12–14 kg, precio por kg", "Local, 12–14 kg, prix au kilo", "Местно, 12–14 кг, цена за кг", "Местный, 12–14 кг, цена за кг", "Місцевий, 12–14 кг, ціна за кг"),
  loc: T("Local, 12–14 KG", "بلدي، 12–14 كغ", "Yerli, 12–14 kg", "Local, 12–14 kg", "Local, 12–14 kg", "Местно, 12–14 кг", "Местный, 12–14 кг", "Місцевий, 12–14 кг"),
  sh1: T("1 Shoulder", "كتف واحد", "1 kol", "1 paletilla", "1 épaule", "1 плешка", "1 лопатка", "1 лопатка"),
  sh2: T("2 Shoulders", "كتفان", "2 kol", "2 paletillas", "2 épaules", "2 плешки", "2 лопатки", "2 лопатки"),
  leg1: T("1 Leg", "فخذ واحد", "1 but", "1 pierna", "1 gigot", "1 бут", "1 нога", "1 нога"),
  leg2: T("2 Legs", "فخذان", "2 but", "2 piernas", "2 gigots", "2 бута", "2 ноги", "2 ноги"),
  chkMto: T("1 Whole Chicken, Made to Order", "دجاجة كاملة، تُحضَّر حسب الطلب", "1 bütün tavuk, siparişe özel", "1 pollo entero, preparado al momento", "1 poulet entier, préparé à la commande", "1 цяло пиле, приготвя се по поръчка", "1 целая курица, готовится под заказ", "1 ціла курка, готується на замовлення"),
  mto: T("Made to Order", "يُحضَّر حسب الطلب", "Siparişe özel hazırlanır", "Preparado al momento", "Préparé à la commande", "Приготвя се по поръчка", "Готовится под заказ", "Готується на замовлення"),
  chk: T("1 Whole Chicken", "دجاجة كاملة", "1 bütün tavuk", "1 pollo entero", "1 poulet entier", "1 цяло пиле", "1 целая курица", "1 ціла курка"),
  mealChk: T("Rice with Chicken", "أرز مع دجاج", "Tavuklu pilav", "Arroz con pollo", "Riz au poulet", "Ориз с пиле", "Рис с курицей", "Рис з куркою"),
  mealMeat: T("Rice with Imported Meat", "أرز مع لحم مستورد", "İthal etli pilav", "Arroz con carne importada", "Riz à la viande importée", "Ориз с вносно месо", "Рис с импортным мясом", "Рис з імпортним м'ясом")
};

/* ---------- categories ---------- */
const categories = [
  { id: "mansaf", number: "01", layout: "mansaf", image: "",
    name: T("Jordanian Mansaf", "المنسف الأردني", "Ürdün Mansafı", "Mansaf jordano", "Mansaf jordanien", "Йордански мансаф", "Иорданский мансаф", "Йорданський мансаф"),
    short: T("Mansaf", "المنسف", "Mansaf", "Mansaf", "Mansaf", "Мансаф", "Мансаф", "Мансаф"),
    intro: T("The heart of every Jordanian gathering, served generously for the whole table.",
      "قلب كل تجمّع أردني، يُقدَّم بسخاء لكل المائدة.",
      "Her Ürdün buluşmasının kalbi; tüm sofraya cömertçe sunulur.",
      "El corazón de toda reunión jordana, servido con generosidad para toda la mesa.",
      "Le cœur de chaque réunion jordanienne, servi généreusement pour toute la table.",
      "Сърцето на всяко йорданско събиране, поднесено щедро за цялата трапеза.",
      "Сердце любого иорданского застолья, щедро подаётся на весь стол.",
      "Серце кожного йорданського застілля, щедро подається на весь стіл.") },
  { id: "gulf", number: "02", layout: "gulf", image: "mandi-platter",
    name: T("Arabian & Gulf Dishes", "الأطباق الخليجية والعربية", "Arap ve Körfez Yemekleri", "Platos árabes y del Golfo", "Plats arabes et du Golfe", "Арабски ястия и ястия от Залива", "Арабские блюда и блюда Залива", "Арабські страви та страви Затоки"),
    short: T("Arabian & Gulf", "الخليجية والعربية", "Arap ve Körfez", "Árabes y del Golfo", "Arabes et du Golfe", "Арабски и от Залива", "Арабские и Залива", "Арабські та Затоки"),
    intro: T("Slow-cooked meats over fragrant, spiced rice, in the generous tradition of the Arabian table.",
      "لحوم مطهوّة على مهل فوق أرز متبّل عطِر، على تقاليد المائدة العربية الكريمة.",
      "Kokulu, baharatlı pilav üzerinde ağır ateşte pişmiş etler; cömert Arap sofrası geleneğinde.",
      "Carnes cocinadas a fuego lento sobre arroz aromático y especiado, en la generosa tradición de la mesa árabe.",
      "Viandes mijotées sur un riz parfumé et épicé, dans la généreuse tradition de la table arabe.",
      "Бавно готвени меса върху ароматен, подправен ориз – в щедрата традиция на арабската трапеза.",
      "Мясо долгого томления на ароматном пряном рисе — в щедрой традиции арабского стола.",
      "М'ясо довгого томління на ароматному пряному рисі — у щедрій традиції арабського столу.") },
  { id: "royal", number: "03", layout: "royal", image: "lamb-shank-rice",
    name: T("Royal Feasts & Premium Stuffed Specialties", "الولائم الملكية والمحاشي الفاخرة", "Kraliyet Ziyafetleri ve Seçkin Dolmalar", "Banquetes reales y especialidades rellenas", "Festins royaux et spécialités farcies", "Царски пиршества и пълнени специалитети", "Королевские пиры и фаршированные деликатесы", "Королівські бенкети та фаршировані делікатеси"),
    short: T("Royal Feasts", "الولائم الملكية", "Kraliyet Ziyafetleri", "Banquetes reales", "Festins royaux", "Царски пиршества", "Королевские пиры", "Королівські бенкети"),
    intro: T("Centrepieces for the grandest Ramadan tables.",
      "أطباق رئيسية تتصدّر أفخم موائد رمضان.",
      "En görkemli Ramazan sofralarının baş tacı.",
      "Platos estrella para las mesas de Ramadán más espléndidas.",
      "Des pièces maîtresses pour les plus belles tables du Ramadan.",
      "Централни ястия за най-тържествените рамазански трапези.",
      "Главные блюда для самых торжественных столов Рамадана.",
      "Головні страви для найурочистіших столів Рамадану.") },
  { id: "traditional", number: "04", layout: "traditional", image: "freekeh-lamb",
    name: T("Traditional Jordanian & Homestyle Dishes", "الأطباق الأردنية التقليدية والبيتية", "Geleneksel Ürdün ve Ev Yemekleri", "Platos tradicionales jordanos y caseros", "Plats jordaniens traditionnels et faits maison", "Традиционни йордански и домашни ястия", "Традиционные иорданские и домашние блюда", "Традиційні йорданські та домашні страви"),
    short: T("Traditional Dishes", "الأطباق التقليدية", "Geleneksel Yemekler", "Platos tradicionales", "Plats traditionnels", "Традиционни ястия", "Традиционные блюда", "Традиційні страви"),
    intro: T("Homestyle classics, prepared the way they are at home.",
      "أطباق بيتية أصيلة، تُحضَّر كما في البيت.",
      "Evdeki gibi hazırlanan klasik ev yemekleri.",
      "Clásicos caseros, preparados como en casa.",
      "Des classiques maison, préparés comme à la maison.",
      "Домашна класика, приготвена като у дома.",
      "Домашняя классика, приготовленная как дома.",
      "Домашня класика, приготована як удома.") },
  { id: "rice", number: "05", layout: "rice", image: "vermicelli-rice",
    name: T("Rice & Side Dishes", "الأرز والأطباق الجانبية", "Pilav ve Yan Lezzetler", "Arroces y guarniciones", "Riz et accompagnements", "Ориз и гарнитури", "Рис и гарниры", "Рис і гарніри"),
    short: T("Rice & Sides", "الأرز والجانبية", "Pilav ve Yanlar", "Arroces y guarniciones", "Riz et accompagnements", "Ориз и гарнитури", "Рис и гарниры", "Рис і гарніри"),
    intro: T("The perfect companions to complete your table.",
      "الرفيق المثالي لاكتمال مائدتكم.",
      "Sofranızı tamamlayan mükemmel eşlikçiler.",
      "El acompañamiento perfecto para completar su mesa.",
      "Les compagnons parfaits pour compléter votre table.",
      "Идеалното допълнение към вашата трапеза.",
      "Идеальное дополнение к вашему столу.",
      "Ідеальне доповнення до вашого столу.") },
  { id: "appetizers", number: "06", layout: "appetizers", image: "hummus-trio", gallery: ["fattoush", "grape-leaves", "mutabbal-baba"],
    name: T("Appetizers & Salads", "المقبلات والسلطات", "Mezeler ve Salatalar", "Entrantes y ensaladas", "Entrées et salades", "Предястия и салати", "Закуски и салаты", "Закуски та салати"),
    short: T("Appetizers & Salads", "المقبلات والسلطات", "Mezeler ve Salatalar", "Entrantes y ensaladas", "Entrées et salades", "Предястия и салати", "Закуски и салаты", "Закуски та салати"),
    intro: T("Fresh, vibrant mezze to open the iftar table.",
      "مقبلات طازجة ومنعشة لافتتاح مائدة الإفطار.",
      "İftar sofrasını açan taze, canlı mezeler.",
      "Mezze frescos y vibrantes para abrir la mesa del iftar.",
      "Des mezzés frais et éclatants pour ouvrir la table de l'iftar.",
      "Свежи, ярки мезета за откриване на ифтарската трапеза.",
      "Свежие, яркие мезе, чтобы открыть стол ифтара.",
      "Свіжі, яскраві мезе, щоб відкрити стіл іфтару.") },
  { id: "charity", number: "07", layout: "charity", image: "chicken-rice-platter", minQty: 40,
    name: T("Institutional & Charity Meals", "وجبات المؤسسات والخير", "Kurumsal ve Hayır Yemekleri", "Comidas institucionales y benéficas", "Repas institutionnels et caritatifs", "Институционални и благотворителни ястия", "Обеды для организаций и благотворительности", "Обіди для організацій і благодійності"),
    short: T("Charity Meals", "وجبات الخير", "Hayır Yemekleri", "Comidas benéficas", "Repas caritatifs", "Благотворителни ястия", "Благотворительные обеды", "Благодійні обіди"),
    intro: T("Individual meals for institutions, organisations and charitable Ramadan giving.",
      "وجبات فردية للمؤسسات والجهات والعطاء الخيري في رمضان.",
      "Kurumlar, kuruluşlar ve Ramazan hayır işleri için bireysel yemekler.",
      "Comidas individuales para instituciones, organizaciones y donaciones benéficas de Ramadán.",
      "Repas individuels pour les institutions, les organisations et les dons caritatifs du Ramadan.",
      "Индивидуални ястия за институции, организации и рамазанска благотворителност.",
      "Индивидуальные обеды для учреждений, организаций и благотворительности в Рамадан.",
      "Індивідуальні обіди для установ, організацій і благодійності в Рамадан.") }
];

/* ---------- dishes ---------- */
// d(id, category, image, section, name T, desc T, items[])
const SEC = {
  mandi: T("Mandi", "المندي", "Mandi", "Mandi", "Mandi", "Манди", "Манди", "Манді"),
  kabsa: T("Kabsa", "الكبسة", "Kabsa", "Kabsa", "Kabsa", "Кабса", "Кабса", "Кабса"),
  zarb: T("Zarb", "الزرب", "Zarb", "Zarb", "Zarb", "Зарб", "Зарб", "Зарб"),
  ouzi: T("Ouzi", "الأوزي", "Ouzi", "Ouzi", "Ouzi", "Узи", "Узи", "Узі")
};
const sizes6 = (pr, skip = []) => [1.5, 2, 2.5, 3, 4, 5].map((w, i) => ({ w, price: pr[i] })).filter(x => x.price != null && !skip.includes(x.w));
const dishes = [];
let order = 0;
function d(id, category, image, section, name, desc, items, extra = {}) {
  dishes.push({ id, category, image: image || "", section: section || null, order: ++order, name, desc, items, ...extra });
}

/* 01 MANSAF – sold by tray size */
const trays = pr => sizes6(pr).map(x => ({ size: kg(x.w), price: x.price, unit: "tray" }));
d("mansaf-imported", "mansaf", "", null,
  T("Jordanian Mansaf with Imported Meat", "منسف أردني بلحم مستورد", "İthal Etli Ürdün Mansafı", "Mansaf jordano con carne importada", "Mansaf jordanien à la viande importée", "Йордански мансаф с вносно месо", "Иорданский мансаф с импортным мясом", "Йорданський мансаф з імпортним м'ясом"),
  T("Tender lamb cooked in jameed yoghurt, served over rice and shrak bread with toasted nuts.",
    "لحم ضأن طري مطبوخ باللبن الجميد، يُقدَّم على الأرز وخبز الشراك مع المكسرات المحمّصة.",
    "Jameed yoğurdunda pişmiş yumuşak kuzu eti; pilav ve şrak ekmeği üzerinde, kavrulmuş kuruyemişle.",
    "Cordero tierno cocinado en yogur jameed, servido sobre arroz y pan shrak con frutos secos tostados.",
    "Agneau fondant cuit au yaourt jameed, servi sur du riz et du pain shrak, avec des fruits secs grillés.",
    "Крехко агнешко, сготвено в йогурт джамийд, поднесено върху ориз и хляб шрак с печени ядки.",
    "Нежная баранина, томлённая в йогурте джамид, на рисе и лепёшке шрак с обжаренными орехами.",
    "Ніжна баранина, тушкована в йогурті джамід, на рисі та коржі шрак із підсмаженими горіхами."),
  trays([25, 30, 35, 40, 50, 65]), { column: T("Jordanian Mansaf|with Imported Meat", "منسف أردني|بلحم مستورد", "Ürdün Mansafı|İthal Etli", "Mansaf jordano|con carne importada", "Mansaf jordanien|viande importée", "Йордански мансаф|с вносно месо", "Иорданский мансаф|с импортным мясом", "Йорданський мансаф|з імпортним м'ясом") });
d("mansaf-local", "mansaf", "", null,
  T("Jordanian Mansaf with Local Meat", "منسف أردني بلحم بلدي", "Yerli Etli Ürdün Mansafı", "Mansaf jordano con carne local", "Mansaf jordanien à la viande locale", "Йордански мансаф с местно месо", "Иорданский мансаф с местным мясом", "Йорданський мансаф з місцевим м'ясом"),
  T("The classic Mansaf made with prized local lamb, slow-cooked in jameed.",
    "المنسف الأصيل بلحم الضأن البلدي الفاخر، مطهوّ على مهل باللبن الجميد.",
    "Değerli yerli kuzu etiyle hazırlanan, jameedde ağır ağır pişen klasik mansaf.",
    "El mansaf clásico con el apreciado cordero local, cocinado lentamente en jameed.",
    "Le mansaf classique à l'agneau local de choix, mijoté lentement dans le jameed.",
    "Класическият мансаф с ценено местно агнешко, бавно готвено в джамийд.",
    "Классический мансаф из отборной местной баранины, томлённой в джамиде.",
    "Класичний мансаф із добірної місцевої баранини, томленої в джаміді."),
  trays([35, 45, 55, 65, 80, 100]), { column: T("Jordanian Mansaf|with Local Meat", "منسف أردني|بلحم بلدي", "Ürdün Mansafı|Yerli Etli", "Mansaf jordano|con carne local", "Mansaf jordanien|viande locale", "Йордански мансаф|с местно месо", "Иорданский мансаф|с местным мясом", "Йорданський мансаф|з місцевим м'ясом") });
d("mansaf-chicken", "mansaf", "", null,
  T("Chicken Mansaf", "منسف دجاج", "Tavuk Mansafı", "Mansaf de pollo", "Mansaf au poulet", "Мансаф с пиле", "Мансаф с курицей", "Мансаф з куркою"),
  T("A lighter Mansaf with chicken in rich jameed sauce over rice and shrak.",
    "منسف أخفّ بالدجاج في صلصة الجميد الغنية، على الأرز وخبز الشراك.",
    "Zengin jameed sosunda tavukla hazırlanan, pilav ve şrak üzerinde daha hafif bir mansaf.",
    "Un mansaf más ligero con pollo en salsa jameed, sobre arroz y pan shrak.",
    "Un mansaf plus léger au poulet dans une riche sauce jameed, sur riz et pain shrak.",
    "По-лек мансаф с пиле в богат сос джамийд върху ориз и шрак.",
    "Более лёгкий мансаф с курицей в насыщенном соусе джамид на рисе и шраке.",
    "Легший мансаф із куркою в насиченому соусі джамід на рисі та шраку."),
  trays([20, 25, 25, 30, 35, 40]), { column: T("Chicken|Mansaf", "منسف|دجاج", "Tavuk|Mansafı", "Mansaf|de pollo", "Mansaf|au poulet", "Мансаф|с пиле", "Мансаф|с курицей", "Мансаф|з куркою") });

/* 02 ARABIAN & GULF */
const tray5 = pr => [[1.5, pr[0]], [2, pr[1]], [3, pr[2]], [4, pr[3]], [5, pr[4]]].map(([w, p]) => ({ size: kg(w), price: p, unit: "tray" }));
const meatDesc = (en, ar, tr, es, fr, bg, ru, uk) => T(en, ar, tr, es, fr, bg, ru, uk);
d("mandi-meat", "gulf", "mandi-platter", SEC.mandi,
  T("Mandi with Imported Meat", "مندي لحم مستورد", "İthal Etli Mandi", "Mandi con carne importada", "Mandi à la viande importée", "Манди с вносно месо", "Манди с импортным мясом", "Манді з імпортним м'ясом"),
  meatDesc("Smoky, tender lamb slow-roasted over fragrant mandi rice.", "لحم ضأن طري بنكهة مدخّنة، مشوي على مهل فوق أرز المندي العطِر.", "Kokulu mandi pilavı üzerinde ağır ağır kızartılmış, isli ve yumuşak kuzu eti.", "Cordero tierno y ahumado, asado lentamente sobre arroz mandi aromático.", "Agneau fondant et fumé, rôti lentement sur un riz mandi parfumé.", "Опушено, крехко агнешко, бавно печено върху ароматен ориз манди.", "Нежная баранина с дымком, медленно запечённая на ароматном рисе манди.", "Ніжна баранина з димком, повільно запечена на ароматному рисі манді."),
  sizes6([20, 25, 30, 40, 50, 55]).map(x => ({ size: kg(x.w), price: x.price, unit: "tray" })), { column: T("Mandi|with Imported Meat", "مندي|لحم مستورد", "Mandi|İthal Etli", "Mandi|carne importada", "Mandi|viande importée", "Манди|с вносно месо", "Манди|с импортным мясом", "Манді|з імпортним м'ясом") });
d("mandi-chicken", "gulf", "chicken-mandi", SEC.mandi,
  T("Chicken Mandi", "مندي دجاج", "Tavuk Mandi", "Mandi de pollo", "Mandi au poulet", "Манди с пиле", "Манди с курицей", "Манді з куркою"),
  T("Golden roasted chicken over smoky, spiced mandi rice.", "دجاج محمّر ذهبي فوق أرز المندي المتبّل المدخّن.", "İsli, baharatlı mandi pilavı üzerinde altın renkli kızarmış tavuk.", "Pollo dorado al horno sobre arroz mandi ahumado y especiado.", "Poulet doré rôti sur un riz mandi fumé et épicé.", "Златисто печено пиле върху опушен, подправен ориз манди.", "Золотистая запечённая курица на пряном рисе манди с дымком.", "Золотиста запечена курка на пряному рисі манді з димком."),
  tray5([10, 15, 20, 30, 30]), { column: T("Chicken|Mandi", "مندي|دجاج", "Tavuk|Mandi", "Mandi|de pollo", "Mandi|au poulet", "Манди|с пиле", "Манди|с курицей", "Манді|з куркою") });
d("kabsa-meat", "gulf", "kabsa-lamb", SEC.kabsa,
  T("Kabsa with Imported Meat", "كبسة لحم مستورد", "İthal Etli Kabsa", "Kabsa con carne importada", "Kabsa à la viande importée", "Кабса с вносно месо", "Кабса с импортным мясом", "Кабса з імпортним м'ясом"),
  T("Lamb cooked with tomato, warm spices and long-grain rice, finished with nuts.", "لحم ضأن مطبوخ مع الطماطم والبهارات الدافئة والأرز طويل الحبة، مزيّن بالمكسرات.", "Domates, sıcak baharatlar ve uzun taneli pirinçle pişmiş, kuruyemişle tamamlanan kuzu eti.", "Cordero guisado con tomate, especias cálidas y arroz de grano largo, coronado con frutos secos.", "Agneau cuit avec tomate, épices chaudes et riz long grain, parsemé de fruits secs.", "Агнешко, сготвено с домат, топли подправки и дългозърнест ориз, поръсено с ядки.", "Баранина с томатами, тёплыми специями и длиннозёрным рисом, с орехами.", "Баранина з томатами, теплими спеціями та довгозернистим рисом, з горіхами."),
  sizes6([20, 25, 30, 40, 50, 55]).map(x => ({ size: kg(x.w), price: x.price, unit: "tray" })), { column: T("Kabsa|with Imported Meat", "كبسة|لحم مستورد", "Kabsa|İthal Etli", "Kabsa|carne importada", "Kabsa|viande importée", "Кабса|с вносно месо", "Кабса|с импортным мясом", "Кабса|з імпортним м'ясом") });
d("kabsa-chicken", "gulf", "kabsa-chicken", SEC.kabsa,
  T("Chicken Kabsa", "كبسة دجاج", "Tavuk Kabsa", "Kabsa de pollo", "Kabsa au poulet", "Кабса с пиле", "Кабса с курицей", "Кабса з куркою"),
  T("Chicken and aromatic kabsa rice, gently spiced in the Gulf style.", "دجاج مع أرز الكبسة العطِر، متبّل بلطف على الطريقة الخليجية.", "Körfez usulü hafif baharatlı tavuk ve aromatik kabsa pilavı.", "Pollo y arroz kabsa aromático, suavemente especiado al estilo del Golfo.", "Poulet et riz kabsa parfumé, délicatement épicé à la manière du Golfe.", "Пиле и ароматен ориз кабса, леко подправени по маниера на Залива.", "Курица и ароматный рис кабса с мягкими специями в стиле Залива.", "Курка та ароматний рис кабса з м'якими спеціями в стилі Затоки."),
  tray5([10, 15, 20, 30, 30]), { column: T("Chicken|Kabsa", "كبسة|دجاج", "Tavuk|Kabsa", "Kabsa|de pollo", "Kabsa|au poulet", "Кабса|с пиле", "Кабса|с курицей", "Кабса|з куркою") });
d("zarb-meat", "gulf", "", SEC.zarb,
  T("Zarb with Imported Meat", "زرب لحم مستورد", "İthal Etli Zarb", "Zarb con carne importada", "Zarb à la viande importée", "Зарб с вносно месо", "Зарб с импортным мясом", "Зарб з імпортним м'ясом"),
  T("Bedouin-style lamb slow-cooked in an underground oven for deep, smoky flavour.", "لحم ضأن على الطريقة البدوية، مطهوّ على مهل في فرن تحت الأرض بنكهة مدخّنة عميقة.", "Yer altı fırınında ağır ağır pişen, derin isli lezzetiyle Bedevi usulü kuzu eti.", "Cordero al estilo beduino, cocinado lentamente en horno subterráneo, con un profundo sabor ahumado.", "Agneau à la bédouine, cuit lentement dans un four enterré pour une saveur fumée intense.", "Агнешко по бедуински, бавно готвено в подземна пещ, с дълбок опушен вкус.", "Баранина по-бедуински, томлённая в подземной печи, с глубоким дымным вкусом.", "Баранина по-бедуїнськи, томлена в підземній печі, з глибоким димним смаком."),
  sizes6([20, 25, 30, 40, 50, 55]).map(x => ({ size: kg(x.w), price: x.price, unit: "tray" })), { column: T("Zarb|with Imported Meat", "زرب|لحم مستورد", "Zarb|İthal Etli", "Zarb|carne importada", "Zarb|viande importée", "Зарб|с вносно месо", "Зарб|с импортным мясом", "Зарб|з імпортним м'ясом") });
d("zarb-chicken", "gulf", "", SEC.zarb,
  T("Chicken Zarb", "زرب دجاج", "Tavuk Zarb", "Zarb de pollo", "Zarb au poulet", "Зарб с пиле", "Зарб с курицей", "Зарб з куркою"),
  T("Chicken cooked the traditional zarb way, tender and gently smoky.", "دجاج مطهوّ بطريقة الزرب التقليدية، طري وبنكهة مدخّنة خفيفة.", "Geleneksel zarb usulü pişmiş, yumuşak ve hafif isli tavuk.", "Pollo cocinado al modo tradicional zarb, tierno y ligeramente ahumado.", "Poulet cuit à la manière traditionnelle du zarb, tendre et délicatement fumé.", "Пиле, сготвено по традиционния начин зарб – крехко и леко опушено.", "Курица, приготовленная по традиции зарб, — нежная, с лёгким дымком.", "Курка, приготована за традицією зарб, — ніжна, з легким димком."),
  tray5([10, 15, 20, 30, 30]), { column: T("Chicken|Zarb", "زرب|دجاج", "Tavuk|Zarb", "Zarb|de pollo", "Zarb|au poulet", "Зарб|с пиле", "Зарб|с курицей", "Зарб|з куркою") });
d("ouzi", "gulf", "lamb-shank-rice", SEC.ouzi,
  T("Ouzi", "أوزي", "Ouzi", "Ouzi", "Ouzi", "Узи", "Узи", "Узі"),
  T("Spiced rice with peas and tender lamb, wrapped and baked until golden.", "أرز متبّل مع البازيلاء ولحم ضأن طري، ملفوف ومخبوز حتى يصبح ذهبياً.", "Bezelyeli baharatlı pilav ve yumuşak kuzu; sarılıp altın rengini alana dek fırınlanır.", "Arroz especiado con guisantes y cordero tierno, envuelto y horneado hasta dorar.", "Riz épicé aux petits pois et agneau fondant, enveloppé et cuit au four jusqu'à dorure.", "Подправен ориз с грах и крехко агнешко, увит и запечен до златисто.", "Пряный рис с горошком и нежной бараниной, завёрнутый и запечённый до золотистости.", "Пряний рис із горошком і ніжною бараниною, загорнутий і запечений до золотистості."),
  sizes6([15, 20, 20, 25, 30, 35]).map(x => ({ size: kg(x.w), price: x.price, unit: "tray" })), { column: T("Ouzi", "أوزي", "Ouzi", "Ouzi", "Ouzi", "Узи", "Узи", "Узі") });

/* 03 ROYAL FEASTS */
d("lamb-neck", "royal", "", null,
  T("Stuffed Lamb Neck with Imported Meat", "رقبة خروف محشية بلحم مستورد", "İthal Etli Kuzu Boyun Dolması", "Cuello de cordero relleno con carne importada", "Collier d'agneau farci, viande importée", "Пълнен агнешки врат с вносно месо", "Фаршированная баранья шея с импортным мясом", "Фарширована бараняча шия з імпортним м'ясом"),
  T("Lamb neck filled with spiced rice and slow-roasted until meltingly tender.", "رقبة خروف محشوة بالأرز المتبّل ومشوية على مهل حتى تذوب طراوةً.", "Baharatlı pilavla doldurulup lokum gibi olana dek ağır ağır kızartılan kuzu boynu.", "Cuello de cordero relleno de arroz especiado y asado lentamente hasta quedar tiernísimo.", "Collier d'agneau farci de riz épicé, rôti lentement jusqu'à devenir fondant.", "Агнешки врат, пълнен с подправен ориз и бавно печен до пълна крехкост.", "Баранья шея с пряным рисом, медленно запечённая до тающей нежности.", "Бараняча шия з пряним рисом, повільно запечена до тануче ніжного стану."),
  [{ size: S.perKg, price: 30, unit: "kg", minQty: 1, step: 0.5 }]);
d("whole-lamb-rice", "royal", "", null,
  T("Whole Stuffed Lamb with Rice", "خروف كامل محشي بالأرز", "Pilavlı Bütün Kuzu Dolması", "Cordero entero relleno de arroz", "Agneau entier farci au riz", "Цяло агне, пълнено с ориз", "Целый барашек, фаршированный рисом", "Цілий баранчик, фарширований рисом"),
  T("A whole lamb stuffed with spiced rice and nuts — the crown of a royal table.", "خروف كامل محشو بالأرز المتبّل والمكسرات، تاج المائدة الملكية.", "Baharatlı pilav ve kuruyemişle doldurulmuş bütün kuzu; kraliyet sofrasının tacı.", "Un cordero entero relleno de arroz especiado y frutos secos: la joya de una mesa real.", "Un agneau entier farci de riz épicé et de fruits secs — le joyau d'une table royale.", "Цяло агне, пълнено с подправен ориз и ядки — короната на царската трапеза.", "Целый барашек с пряным рисом и орехами — венец королевского стола.", "Цілий баранчик із пряним рисом і горіхами — окраса королівського столу."),
  [{ size: S.imp12, price: 210, unit: "lamb" }, { size: S.locKg, price: 25, unit: "kg", minQty: 12, maxQty: 140, step: 1, weightRange: true }]);
d("whole-lamb-grape", "royal", "", null,
  T("Whole Stuffed Lamb with Grape Leaves", "خروف كامل محشي بورق العنب", "Yaprak Sarmalı Bütün Kuzu Dolması", "Cordero entero relleno con hojas de parra", "Agneau entier farci aux feuilles de vigne", "Цяло агне, пълнено с лозови листа", "Целый барашек, фаршированный виноградными листьями", "Цілий баранчик, фарширований виноградним листям"),
  T("A whole lamb stuffed and served with hand-rolled grape leaves.", "خروف كامل محشي ويُقدَّم مع ورق العنب الملفوف يدوياً.", "Elde sarılmış yaprak sarmayla doldurulup servis edilen bütün kuzu.", "Un cordero entero relleno y servido con hojas de parra enrolladas a mano.", "Un agneau entier farci, servi avec des feuilles de vigne roulées à la main.", "Цяло агне, пълнено и поднесено с ръчно навити лозови сарми.", "Целый барашек, фаршированный и поданный с долмой ручной скрутки.", "Цілий баранчик, фарширований і поданий із долмою ручного згортання."),
  [{ size: S.imp12, price: 250, unit: "lamb" }, { size: S.locKg, price: 28, unit: "kg", minQty: 12, maxQty: 140, step: 1, weightRange: true }]);
d("lamb-shoulder", "royal", "", null,
  T("Stuffed Lamb Shoulder with Imported Meat", "كتف خروف محشي بلحم مستورد", "İthal Etli Kuzu Kol Dolması", "Paletilla de cordero rellena con carne importada", "Épaule d'agneau farcie, viande importée", "Пълнена агнешка плешка с вносно месо", "Фаршированная баранья лопатка с импортным мясом", "Фарширована бараняча лопатка з імпортним м'ясом"),
  T("Slow-roasted lamb shoulder on a bed of spiced rice.", "كتف خروف مشوي على مهل فوق طبقة من الأرز المتبّل.", "Baharatlı pilav yatağında ağır ağır kızartılmış kuzu kol.", "Paletilla de cordero asada lentamente sobre un lecho de arroz especiado.", "Épaule d'agneau rôtie lentement sur un lit de riz épicé.", "Бавно печена агнешка плешка върху подправен ориз.", "Медленно запечённая баранья лопатка на подушке из пряного риса.", "Повільно запечена бараняча лопатка на подушці з пряного рису."),
  [{ size: S.sh1, price: 40, unit: "shoulder" }, { size: S.sh2, price: 75, unit: "pair" }]);
d("lamb-leg", "royal", "", null,
  T("Stuffed Lamb Leg with Imported Meat", "فخذ خروف محشي بلحم مستورد", "İthal Etli Kuzu But Dolması", "Pierna de cordero rellena con carne importada", "Gigot d'agneau farci, viande importée", "Пълнен агнешки бут с вносно месо", "Фаршированная баранья нога с импортным мясом", "Фарширована бараняча нога з імпортним м'ясом"),
  T("Roasted leg of lamb with spiced rice, generous and festive.", "فخذ خروف مشوي مع الأرز المتبّل، سخيّ واحتفالي.", "Baharatlı pilavla kızartılmış kuzu but; cömert ve şölen havasında.", "Pierna de cordero asada con arroz especiado, generosa y festiva.", "Gigot d'agneau rôti au riz épicé, généreux et festif.", "Печен агнешки бут с подправен ориз — щедро и празнично.", "Запечённая баранья нога с пряным рисом — щедро и празднично.", "Запечена бараняча нога з пряним рисом — щедро й святково."),
  [{ size: S.leg1, price: 40, unit: "leg" }, { size: S.leg2, price: 75, unit: "pair" }]);
d("whole-roasted-lamb", "royal", "lamb-feast-hands", null,
  T("Whole Roasted Lamb", "خروف كامل مشوي", "Bütün Kuzu Çevirme", "Cordero entero asado", "Agneau entier rôti", "Цяло печено агне", "Целый запечённый барашек", "Цілий запечений баранчик"),
  T("A whole lamb roasted to perfection for grand gatherings.", "خروف كامل مشوي بإتقان للتجمّعات الكبيرة.", "Kalabalık davetler için kusursuzca kızartılmış bütün kuzu.", "Un cordero entero asado a la perfección para grandes reuniones.", "Un agneau entier rôti à la perfection pour les grandes réceptions.", "Цяло агне, изпечено до съвършенство за големи събирания.", "Целый барашек, запечённый до совершенства, для больших застолий.", "Цілий баранчик, запечений досконало, для великих застіль."),
  [{ size: S.imp12, price: 210, unit: "lamb" },
   { size: S.loc, price: 252, unit: "tbc", flag: "UNIT_TO_CONFIRM", orderable: false,
     note: T("Pricing unit to be confirmed — please contact us to order.", "وحدة التسعير قيد التأكيد — يرجى التواصل معنا للطلب.", "Fiyat birimi teyit edilecek — sipariş için lütfen bize ulaşın.", "Unidad de precio por confirmar: contáctenos para pedir.", "Unité de prix à confirmer — contactez-nous pour commander.", "Мерната единица на цената предстои да бъде потвърдена — свържете се с нас за поръчка.", "Единица цены уточняется — для заказа свяжитесь с нами.", "Одиниця ціни уточнюється — для замовлення зв'яжіться з нами.") }]);

/* 04 TRADITIONAL */
d("musakhan", "traditional", "", null,
  T("Chicken Musakhan", "مسخّن دجاج", "Tavuk Musahan", "Musakhan de pollo", "Musakhan au poulet", "Мусахан с пиле", "Мусахан с курицей", "Мусахан з куркою"),
  T("Roast chicken on taboon bread with sweet onions, sumac and olive oil.", "دجاج محمّر على خبز الطابون مع البصل الحلو والسماق وزيت الزيتون.", "Tatlı soğan, sumak ve zeytinyağıyla tabun ekmeği üzerinde fırın tavuk.", "Pollo asado sobre pan taboon con cebolla dulce, zumaque y aceite de oliva.", "Poulet rôti sur pain taboon, oignons fondants, sumac et huile d'olive.", "Печено пиле върху хляб табун със сладък лук, сумак и зехтин.", "Запечённая курица на хлебе табун со сладким луком, сумахом и оливковым маслом.", "Запечена курка на хлібі табун із солодкою цибулею, сумахом і оливковою олією."),
  [{ size: S.chkMto, price: 10, unit: "chicken" }]);
d("qidreh", "traditional", "", null,
  T("Traditional Meat Qidreh in a Clay Pot", "قدرة لحم تقليدية بالفخّار", "Toprak Kapta Geleneksel Etli Kıdra", "Qidreh tradicional de carne en olla de barro", "Qidreh traditionnelle à la viande en pot de terre", "Традиционна кидра с месо в глинен съд", "Традиционная кидра с мясом в глиняном горшке", "Традиційна кідра з м'ясом у глиняному горщику"),
  T("Lamb, rice and chickpeas with garlic and spices, baked slowly in a clay pot.", "لحم وأرز وحمص مع الثوم والبهارات، مخبوزة على مهل في قدرة فخّار.", "Sarımsak ve baharatlarla kuzu, pirinç ve nohut; toprak kapta ağır ağır pişer.", "Cordero, arroz y garbanzos con ajo y especias, horneados lentamente en olla de barro.", "Agneau, riz et pois chiches à l'ail et aux épices, cuits lentement en pot de terre.", "Агнешко, ориз и нахут с чесън и подправки, бавно печени в глинен съд.", "Баранина, рис и нут с чесноком и специями, медленно томлённые в глиняном горшке.", "Баранина, рис і нут із часником і спеціями, повільно томлені в глиняному горщику."),
  [{ size: S.mto, price: 30, unit: "pot" }]);
d("freekeh-meat", "traditional", "freekeh-lamb", null,
  T("Freekeh with Imported Meat", "فريكة بلحم مستورد", "İthal Etli Firik", "Freekeh con carne importada", "Freekeh à la viande importée", "Фрийке с вносно месо", "Фрике с импортным мясом", "Фріке з імпортним м'ясом"),
  T("Smoky green wheat cooked in rich broth and topped with tender lamb.", "فريكة مدخّنة مطبوخة بمرق غني ومزيّنة بلحم ضأن طري.", "Zengin et suyunda pişmiş, yumuşak kuzu etiyle taçlanan isli firik.", "Trigo verde ahumado cocido en caldo sabroso, coronado con cordero tierno.", "Blé vert fumé cuit dans un riche bouillon, nappé d'agneau fondant.", "Опушено зелено жито, сготвено в богат бульон, с крехко агнешко.", "Копчёная зелёная пшеница в насыщенном бульоне с нежной бараниной.", "Копчена зелена пшениця в насиченому бульйоні з ніжною бараниною."),
  [{ size: kg(2), price: 30, unit: "tray" }]);
d("freekeh-chicken", "traditional", "", null,
  T("Freekeh with Chicken", "فريكة بالدجاج", "Tavuklu Firik", "Freekeh con pollo", "Freekeh au poulet", "Фрийке с пиле", "Фрике с курицей", "Фріке з куркою"),
  T("Smoky green wheat with a whole roasted chicken.", "فريكة مدخّنة مع دجاجة كاملة محمّرة.", "Bütün fırın tavukla isli firik.", "Trigo verde ahumado con un pollo entero asado.", "Blé vert fumé avec un poulet entier rôti.", "Опушено зелено жито с цяло печено пиле.", "Копчёная зелёная пшеница с целой запечённой курицей.", "Копчена зелена пшениця з цілою запеченою куркою."),
  [{ size: S.chk, price: 10, unit: "chicken" }]);

/* 05 RICE & SIDES – priced per KG */
const side = (id, img, name, desc, price) => d(id, "rice", img, null, name, desc, [{ size: kg(1), price, unit: "kg" }]);
side("rice-white", "rice-closeup", T("White Rice", "أرز أبيض", "Beyaz Pilav", "Arroz blanco", "Riz blanc", "Бял ориз", "Белый рис", "Білий рис"),
  T("Light, fluffy long-grain rice.", "أرز طويل الحبة خفيف ومفلفل.", "Hafif, tane tane uzun pirinç pilavı.", "Arroz de grano largo, ligero y suelto.", "Riz long grain, léger et aérien.", "Лек, рохкав дългозърнест ориз.", "Лёгкий рассыпчатый длиннозёрный рис.", "Легкий розсипчастий довгозернистий рис."), 1);
side("rice-vermicelli", "vermicelli-rice", T("Vermicelli Rice", "أرز بالشعيرية", "Şehriyeli Pilav", "Arroz con fideos", "Riz aux vermicelles", "Ориз с фиде", "Рис с вермишелью", "Рис із вермішеллю"),
  T("Rice with golden toasted vermicelli, the Levantine classic.", "أرز مع الشعيرية المحمّصة الذهبية، الكلاسيكي الشامي.", "Altın rengi kavrulmuş şehriyeli pilav; Levant klasiği.", "Arroz con fideos tostados dorados, el clásico levantino.", "Riz aux vermicelles dorés, le classique levantin.", "Ориз със златисто запечено фиде — левантинска класика.", "Рис с золотистой обжаренной вермишелью — левантийская классика.", "Рис із золотистою підсмаженою вермішеллю — левантійська класика."), 1);
side("rice-basmati", "", T("Basmati Rice", "أرز بسمتي", "Basmati Pilavı", "Arroz basmati", "Riz basmati", "Ориз басмати", "Рис басмати", "Рис басматі"),
  T("Fragrant, long-grain basmati rice.", "أرز بسمتي عطِر طويل الحبة.", "Kokulu, uzun taneli basmati pirinci.", "Arroz basmati aromático de grano largo.", "Riz basmati parfumé à grain long.", "Ароматен дългозърнест ориз басмати.", "Ароматный длиннозёрный рис басмати.", "Ароматний довгозернистий рис басматі."), 1);
side("rice-yellow", "", T("Yellow Rice", "أرز أصفر", "Sarı Pilav", "Arroz amarillo", "Riz jaune", "Жълт ориз", "Жёлтый рис", "Жовтий рис"),
  T("Golden spiced rice with turmeric and saffron notes.", "أرز ذهبي متبّل بلمسة من الكركم والزعفران.", "Zerdeçal ve safran notalarıyla baharatlı altın pilav.", "Arroz dorado especiado con toques de cúrcuma y azafrán.", "Riz doré épicé aux notes de curcuma et de safran.", "Златист подправен ориз с нотки на куркума и шафран.", "Золотистый пряный рис с нотами куркумы и шафрана.", "Золотистий пряний рис із нотами куркуми та шафрану."), 1);
side("rice-nuts", "", T("Rice with Nuts", "أرز بالمكسرات", "Kuruyemişli Pilav", "Arroz con frutos secos", "Riz aux fruits secs", "Ориз с ядки", "Рис с орехами", "Рис із горіхами"),
  T("Spiced rice crowned with toasted almonds and pine nuts.", "أرز متبّل مزيّن باللوز والصنوبر المحمّص.", "Kavrulmuş badem ve çam fıstığıyla taçlanan baharatlı pilav.", "Arroz especiado coronado con almendras y piñones tostados.", "Riz épicé couronné d'amandes et de pignons grillés.", "Подправен ориз с печени бадеми и кедрови ядки.", "Пряный рис с обжаренным миндалём и кедровыми орешками.", "Пряний рис із підсмаженим мигдалем і кедровими горішками."), 2);
side("vegetables", "", T("Cooked Vegetables", "خضار مطبوخة", "Sebze Yemeği", "Verduras guisadas", "Légumes cuisinés", "Задушени зеленчуци", "Тушёные овощи", "Тушковані овочі"),
  T("Seasonal vegetables cooked in a light tomato sauce.", "خضار موسمية مطبوخة بصلصة طماطم خفيفة.", "Hafif domates sosunda pişmiş mevsim sebzeleri.", "Verduras de temporada guisadas en una ligera salsa de tomate.", "Légumes de saison mijotés dans une sauce tomate légère.", "Сезонни зеленчуци, задушени в лек доматен сос.", "Сезонные овощи, тушённые в лёгком томатном соусе.", "Сезонні овочі, тушковані в легкому томатному соусі."), 3);
side("potatoes", "", T("Oven-Roasted Potatoes", "بطاطا مشوية بالفرن", "Fırında Patates", "Patatas al horno", "Pommes de terre rôties au four", "Картофи на фурна", "Картофель, запечённый в духовке", "Картопля, запечена в духовці"),
  T("Golden potatoes roasted with herbs and olive oil.", "بطاطا ذهبية مشوية مع الأعشاب وزيت الزيتون.", "Otlar ve zeytinyağıyla fırınlanmış altın rengi patates.", "Patatas doradas asadas con hierbas y aceite de oliva.", "Pommes de terre dorées rôties aux herbes et à l'huile d'olive.", "Златисти картофи, печени с билки и зехтин.", "Золотистый картофель, запечённый с травами и оливковым маслом.", "Золотиста картопля, запечена з травами та оливковою олією."), 3);

/* 06 APPETIZERS & SALADS */
const app = (id, img, name, desc, variants) => d(id, "appetizers", img, null, name, desc, variants);
const box = p => ({ size: gr(500), price: p, unit: "box" });
const kilo = p => ({ size: kg(1), price: p, unit: "kg" });
app("hummus", "hummus-trio", T("Hummus", "حمص", "Humus", "Hummus", "Houmous", "Хумус", "Хумус", "Хумус"),
  T("Silky chickpea purée with tahini, lemon and olive oil.", "حمص ناعم مع الطحينة والليمون وزيت الزيتون.", "Tahin, limon ve zeytinyağıyla ipeksi nohut ezmesi.", "Suave puré de garbanzos con tahini, limón y aceite de oliva.", "Purée de pois chiches soyeuse au tahini, citron et huile d'olive.", "Копринено пюре от нахут с тахан, лимон и зехтин.", "Нежное пюре из нута с тахини, лимоном и оливковым маслом.", "Ніжне пюре з нуту з тахіні, лимоном і оливковою олією."), [box(3), kilo(6)]);
app("mutabbal", "mutabbal-baba", T("Mutabbal", "متبّل", "Mütebbel", "Mutabbal", "Moutabal", "Мутабал", "Мутаббаль", "Мутаббаль"),
  T("Smoky roasted aubergine blended with tahini and garlic.", "باذنجان مشوي بنكهة مدخّنة ممزوج بالطحينة والثوم.", "Tahin ve sarımsakla harmanlanmış közlenmiş patlıcan.", "Berenjena asada y ahumada con tahini y ajo.", "Aubergine grillée et fumée, mêlée au tahini et à l'ail.", "Опушен печен патладжан, смесен с тахан и чесън.", "Копчёный запечённый баклажан с тахини и чесноком.", "Копчений запечений баклажан із тахіні та часником."), [box(3), kilo(6)]);
app("baba-ghanoush", "", T("Baba Ghanoush", "بابا غنوج", "Baba Gannuş", "Baba ganush", "Baba ganoush", "Баба гануш", "Баба гануш", "Баба гануш"),
  T("Roasted aubergine with fresh vegetables, herbs and pomegranate molasses.", "باذنجان مشوي مع الخضار الطازجة والأعشاب ودبس الرمان.", "Taze sebzeler, otlar ve nar ekşisiyle közlenmiş patlıcan.", "Berenjena asada con verduras frescas, hierbas y melaza de granada.", "Aubergine grillée aux légumes frais, herbes et mélasse de grenade.", "Печен патладжан със свежи зеленчуци, билки и нар петмез.", "Запечённый баклажан со свежими овощами, зеленью и гранатовой патокой.", "Запечений баклажан зі свіжими овочами, зеленню та гранатовою патокою."), [box(3)]);
app("tabbouleh", "tabbouleh", T("Tabbouleh", "تبولة", "Tabule", "Tabulé", "Taboulé", "Табуле", "Табуле", "Табуле"),
  T("Finely chopped parsley, tomato, mint and bulgur with lemon.", "بقدونس مفروم ناعماً مع الطماطم والنعناع والبرغل والليمون.", "İnce kıyılmış maydanoz, domates, nane ve bulgur; limonla.", "Perejil finamente picado, tomate, menta y bulgur con limón.", "Persil finement ciselé, tomate, menthe et boulgour au citron.", "Ситно нарязан магданоз, домат, мента и булгур с лимон.", "Мелко рубленная петрушка, томат, мята и булгур с лимоном.", "Дрібно нарізана петрушка, томат, м'ята та булгур із лимоном."), [box(6)]);
app("fattoush", "fattoush", T("Fattoush", "فتوش", "Fattuş", "Fattoush", "Fattouche", "Фатуш", "Фаттуш", "Фаттуш"),
  T("Crisp garden salad with toasted bread and sumac dressing.", "سلطة خضار مقرمشة مع الخبز المحمّص وتتبيلة السماق.", "Kızarmış ekmek ve sumak soslu çıtır bahçe salatası.", "Ensalada fresca y crujiente con pan tostado y aliño de zumaque.", "Salade croquante au pain grillé et vinaigrette au sumac.", "Хрупкава градинска салата с запечен хляб и дресинг от сумак.", "Хрустящий салат со свежими овощами, гренками и заправкой из сумаха.", "Хрусткий салат зі свіжими овочами, грінками та заправкою із сумаху."), [box(6)]);
app("arabic-salad", "", T("Arabic Salad", "سلطة عربية", "Arap Salatası", "Ensalada árabe", "Salade arabe", "Арабска салата", "Арабский салат", "Арабський салат"),
  T("Diced tomato, cucumber and onion with lemon and olive oil.", "طماطم وخيار وبصل مقطّع مع الليمون وزيت الزيتون.", "Limon ve zeytinyağıyla doğranmış domates, salatalık ve soğan.", "Tomate, pepino y cebolla en dados con limón y aceite de oliva.", "Tomate, concombre et oignon en dés, citron et huile d'olive.", "Нарязани домат, краставица и лук с лимон и зехтин.", "Нарезанные томаты, огурцы и лук с лимоном и оливковым маслом.", "Нарізані томати, огірки та цибуля з лимоном і оливковою олією."), [box(3)]);
app("grape-leaves", "grape-leaves", T("Stuffed Grape Leaves", "ورق عنب محشي", "Yaprak Sarma", "Hojas de parra rellenas", "Feuilles de vigne farcies", "Лозови сарми", "Долма в виноградных листьях", "Долма у виноградному листі"),
  T("Vine leaves hand-rolled with rice and herbs, simmered with lemon.", "ورق عنب ملفوف يدوياً بالأرز والأعشاب ومطهوّ مع الليمون.", "Pirinç ve otlarla elde sarılıp limonla pişirilen asma yaprakları.", "Hojas de parra enrolladas a mano con arroz y hierbas, cocidas con limón.", "Feuilles de vigne roulées à la main au riz et aux herbes, mijotées au citron.", "Лозови листа, ръчно навити с ориз и билки, задушени с лимон.", "Виноградные листья ручной скрутки с рисом и зеленью, томлённые с лимоном.", "Виноградне листя ручного згортання з рисом і зеленню, томлене з лимоном."), [kilo(10)]);
app("pickles", "pickles", T("Mixed Pickles", "مخللات مشكّلة", "Karışık Turşu", "Encurtidos variados", "Pickles assortis", "Асорти туршия", "Ассорти солений", "Асорті соління"),
  T("A traditional assortment of house pickles.", "تشكيلة تقليدية من المخللات.", "Geleneksel karışık turşu çeşitleri.", "Una selección tradicional de encurtidos caseros.", "Un assortiment traditionnel de pickles maison.", "Традиционно асорти от домашна туршия.", "Традиционное ассорти домашних солений.", "Традиційне асорті домашніх солінь."), [box(1)]);

/* 07 CHARITY – minimum 40 meals (category minQty) */
d("charity-meal", "charity", "chicken-rice-platter", null,
  T("Individual Meal", "وجبة فردية", "Bireysel Yemek", "Comida individual", "Repas individuel", "Индивидуално ястие", "Индивидуальный обед", "Індивідуальний обід"),
  T("Individually packed hot meals, ideal for institutions and charitable giving.", "وجبات ساخنة مغلّفة بشكل فردي، مثالية للمؤسسات والعطاء الخيري.", "Kurumlar ve hayır işleri için ideal, tek tek paketlenmiş sıcak yemekler.", "Comidas calientes envasadas individualmente, ideales para instituciones y donaciones.", "Repas chauds emballés individuellement, idéals pour les institutions et les dons.", "Индивидуално опаковани топли ястия, идеални за институции и благотворителност.", "Горячие обеды в индивидуальной упаковке — для организаций и благотворительности.", "Гарячі обіди в індивідуальному пакуванні — для організацій і благодійності."),
  [{ size: S.mealChk, price: 3.25, unit: "meal" }, { size: S.mealMeat, price: 4.25, unit: "meal", image: "rice-meat-green" }]);   // own photo: meat meal

/* ---------- flatten to items with stable IDs ---------- */
const items = [];
dishes.forEach(ds => {
  ds.items.forEach((it, i) => {
    const sizeKey = (it.size.en || "").toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/^-|-$/g, "");
    items.push(Object.assign({
      id: `${ds.id}--${sizeKey || i + 1}`, dish: ds.id, order: i + 1, size: it.size, price: it.price, unit: it.unit,
      minQty: it.minQty || 1, step: it.step || 1, maxQty: it.maxQty || 200,
      active: true, available: true, orderable: it.orderable !== false, flag: it.flag || "", note: it.note || null,
      weightRange: !!it.weightRange
    }, it.image ? { image: it.image } : {}));
  });
  delete ds.items;
});

module.exports = { LANGS, T, categories, dishes, items };
