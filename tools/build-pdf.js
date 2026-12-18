/* Builds the ready-made menu PDFs (one per language) from print.html.
   node tools/build-pdf.js            → pdf/Al-Jalilah-Ramadan-Menu-<LANG>.pdf + pdf/manifest.json
   Uses the live menu when config.js has the backend URL, otherwise data/catalog.json.
   Reports any page where text would run past its area (so a long new dish name is noticed). */
const http = require("http"), fs = require("fs"), path = require("path");
const { chromium } = require("playwright");
const ROOT = path.join(__dirname, ".."), OUT = path.join(ROOT, "pdf");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" };
const srv = http.createServer((q, s) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(q.url, "http://x").pathname));
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(s);
});
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = "http://localhost:" + srv.address().port;
  const b = await chromium.launch();
  const page = await b.newPage();
  await page.goto(base + "/print.html?pdf=1&lang=en", { waitUntil: "networkidle" });
  await page.waitForSelector("body[data-ready]", { timeout: 60000 });
  const langs = await page.evaluate(() => AJ.languages().map(l => l.code));
  fs.mkdirSync(OUT, { recursive: true });
  let version = null, warnings = 0;
  for (const l of langs) {
    await page.goto(`${base}/print.html?pdf=1&lang=${l}`, { waitUntil: "networkidle" });
    await page.waitForSelector("body[data-ready]", { timeout: 60000 });
    const info = await page.evaluate(() => {
      const out = [];
      document.querySelectorAll(".page").forEach((pg, i) => {
        const P = pg.getBoundingClientRect(), fol = pg.querySelector(".folio"), limit = (fol ? fol.getBoundingClientRect().top : P.bottom - 20) - 2;
        pg.querySelectorAll(".txt li, .txt tr, .col tr, .row tr, .lst li, .bot li, .tbl tr, .cards .card, .p-close .contact li, .opts .x, .head p, .txt p")
          .forEach(e => { const r = e.getBoundingClientRect(); if (r.bottom > limit || r.right > P.right + 1) out.push(`page ${i + 1}: "${e.textContent.trim().slice(0, 40)}" runs past the page area`); });
        const top = pg.querySelector(".p-tr .top"), tt = pg.querySelector(".p-tr .top .txt");
        if (top && tt && tt.scrollHeight && tt.getBoundingClientRect().top + tt.scrollHeight > top.getBoundingClientRect().bottom + 1) out.push(`page ${i + 1}: traditional dishes overlap the rice section`);
      });
      return { version: document.body.dataset.ready, lang: AJ.lang(), pages: document.querySelectorAll(".page").length, out };
    });
    if (info.lang !== l) { console.log(`skip ${l}: not available`); continue; }
    version = info.version;
    const file = path.join(OUT, `Al-Jalilah-Ramadan-Menu-${l.toUpperCase()}.pdf`);
    await page.pdf({ path: file, width: "210mm", height: "297mm", printBackground: true, preferCSSPageSize: true });
    console.log(`${l}: ${info.pages} pages, ${(fs.statSync(file).size / 1048576).toFixed(1)} MB`);
    info.out.forEach(w => { warnings++; console.log("   ⚠ " + w); });
  }
  fs.writeFileSync(path.join(OUT, "manifest.json"), JSON.stringify({ version, langs, built: new Date().toISOString() }, null, 1));
  await b.close(); srv.close();
  console.log(warnings ? `done with ${warnings} layout warning(s)` : "done – no layout warnings");
})().catch(e => { console.error(e); process.exit(1); });
