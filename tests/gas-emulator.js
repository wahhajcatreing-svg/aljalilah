/* Minimal in-memory emulation of the Google Apps Script services used by
   backend/Code.gs, so the REAL backend code can be tested end to end
   locally (orders, promo codes, admin, notifications, invoice layout).
   It is a test double – the live Google services are verified separately. */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");

function createGAS(opts = {}) {
  const outbox = [], fetches = [], files = {}, props = Object.assign({}, opts.props || {});
  let idn = 0; const nid = p => p + "_" + (++idn);

  /* ---------- Spreadsheet ---------- */
  class Range {
    constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
    getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = (this.sh.data[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? "" : v); } o.push(row); } return o; }
    setValues(v) { v.forEach((row, i) => row.forEach((x, j) => this.sh.set(this.r + i, this.c + j, x))); return this; }
    setValue(x) { this.sh.set(this.r, this.c, x); return this; }
    setFontWeight() { return this; } setBackground() { return this; } setNumberFormat() { return this; }
  }
  class Sheet {
    constructor(name) { this.name = name; this.data = []; }
    set(r, c, v) { while (this.data.length < r) this.data.push([]); const row = this.data[r - 1]; while (row.length < c) row.push(""); row[c - 1] = v; }
    getLastRow() { for (let i = this.data.length; i > 0; i--) if (this.data[i - 1].some(v => v !== "" && v !== undefined)) return i; return 0; }
    getLastColumn() { return this.data.reduce((m, r) => { let k = 0; r.forEach((v, i) => { if (v !== "" && v !== undefined) k = i + 1; }); return Math.max(m, k); }, 0); }
    getMaxRows() { return Math.max(1000, this.data.length); } getMaxColumns() { return Math.max(26, this.getLastColumn()); } insertColumnsAfter() { return this; }
    getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    getRange(r, c, nr, nc) { if (typeof r === "string") return new Range(this, 1, 1, 1, 1); return new Range(this, r, c, nr || 1, nc || 1); }
    appendRow(v) { const r = this.getLastRow() + 1; v.forEach((x, j) => this.set(r, j + 1, x)); }
    deleteRow(r) { this.data.splice(r - 1, 1); }
    clear() { this.data = []; } setFrozenRows() { }
  }
  const ss = { id: "SHEET1", sheets: [new Sheet("Sheet1")],
    getId() { return this.id; }, getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; },
    insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }, getSheets() { return this.sheets; },
    deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); } };
  const SpreadsheetApp = { getActiveSpreadsheet: () => ss, openById: () => ss };

  /* ---------- Properties / Cache / Lock ---------- */
  const PropertiesService = { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); } }) };
  const cache = new Map();
  const C = { get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => { if (String(v).length > 100000) throw new Error("cache value too large"); cache.set(k, String(v)); },
    putAll: o => Object.keys(o).forEach(k => C.put(k, o[k])), getAll: ks => Object.fromEntries(ks.filter(k => cache.has(k)).map(k => [k, cache.get(k)])),
    remove: k => cache.delete(k), removeAll: ks => ks.forEach(k => cache.delete(k)) };
  const CacheService = { getScriptCache: () => C };
  let locked = false;
  const LockService = { getScriptLock: () => ({ waitLock() { if (locked) throw new Error("lock busy"); locked = true; }, releaseLock() { locked = false; } }) };

  /* ---------- Utilities ---------- */
  const fmtDate = (d, tz, f) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).map(x => [x.type, x.value]));
    return f.replace("yyyy", p.year).replace("yy", p.year.slice(2)).replace("MM", p.month).replace("dd", p.day).replace("HH", p.hour).replace("mm", p.minute).replace("ss", p.second);
  };
  const blob = (bytes, mime, name) => ({ bytes: Buffer.from(bytes), mime, name, getBytes() { return [...this.bytes].map(b => b > 127 ? b - 256 : b); },
    getContentType() { return this.mime; }, getName() { return this.name; }, setName(n) { this.name = n; return this; }, getDataAsString() { return this.bytes.toString("utf8"); } });
  const Utilities = {
    formatDate: (d, tz, f) => fmtDate(d, tz, f), getUuid: () => crypto.randomUUID(), sleep() { },
    DigestAlgorithm: { SHA_256: "sha256" },
    computeDigest: (alg, s) => [...crypto.createHash("sha256").update(String(s)).digest()].map(b => b > 127 ? b - 256 : b),
    base64Encode: b => Buffer.from(b.map(x => (x + 256) % 256)).toString("base64"),
    base64Decode: s => [...Buffer.from(s, "base64")].map(b => b > 127 ? b - 256 : b),
    newBlob: (bytes, mime, name) => blob(Array.isArray(bytes) ? bytes.map(x => (x + 256) % 256) : bytes, mime, name)
  };
  const ContentService = { MimeType: { JSON: "json" }, createTextOutput: s => ({ content: s, setMimeType() { return this; }, getContent() { return this.content; } }) };
  const MailApp = { sendEmail(a, b, c) { if (opts.failEmail) throw new Error("Service invoked too many times"); outbox.push(typeof a === "object" ? a : { to: a, subject: b, body: c }); } };
  /* a small in-memory GitHub (git data API) for dashboard photo uploads */
  const github = { head: "c0", commits: { c0: { tree: "t0", files: {} } }, blobs: {}, trees: {}, calls: [], files: {}, fail: 0, race: 0, seq: 1 };
  const ghFetch = (url, o) => {
    const m = (o.method || "get").toLowerCase(), p = url.replace(/^https:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+/, ""), body = o.payload ? JSON.parse(o.payload) : null;
    github.calls.push({ m, p, auth: (o.headers || {}).Authorization, body });
    const R = (code, j) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(j) });
    if ((o.headers || {}).Authorization !== "Bearer " + (opts.githubToken || "gh-test-token")) return R(401, { message: "Bad credentials" });
    if (github.fail && m !== "get") { github.fail--; return R(500, { message: "Server Error" }); }
    const id = k => k + (github.seq++);
    if (m === "get" && /^\/git\/ref\/heads\//.test(p)) return R(200, { object: { sha: github.head } });
    if (m === "get" && /^\/git\/commits\//.test(p)) { const c = github.commits[p.split("/").pop()]; return c ? R(200, { tree: { sha: c.tree } }) : R(404, {}); }
    if (m === "post" && p === "/git/blobs") { const s = id("b"); github.blobs[s] = Buffer.from(body.content, "base64"); return R(201, { sha: s }); }
    if (m === "post" && p === "/git/trees") { const base = Object.values(github.commits).find(c => c.tree === body.base_tree); const files = Object.assign({}, base ? base.files : {});
      body.tree.forEach(t => files[t.path] = github.blobs[t.sha]); const s = id("t"); github.trees[s] = files; return R(201, { sha: s }); }
    if (m === "post" && p === "/git/commits") { const s = id("c"); github.commits[s] = { tree: body.tree, files: github.trees[body.tree], parent: body.parents[0], message: body.message, author: body.author }; return R(201, { sha: s }); }
    if (m === "patch" && /^\/git\/refs\/heads\//.test(p)) {
      if (github.race) { github.race--; const s = id("c"); github.commits[s] = { tree: github.commits[github.head].tree, files: github.commits[github.head].files, parent: github.head }; github.head = s; return R(422, { message: "Update is not a fast forward" }); }
      if (github.commits[body.sha].parent !== github.head) return R(422, { message: "Update is not a fast forward" });
      github.head = body.sha; github.files = github.commits[body.sha].files; return R(200, { object: { sha: body.sha } }); }
    return R(404, { message: "Not Found" });
  };
  const UrlFetchApp = { fetch(url, o) {
    fetches.push(url);
    if (/^https:\/\/api\.github\.com\//.test(url)) return ghFetch(url, o || {});
    if (opts.site && url.startsWith(opts.site)) { const f = path.join(opts.root, url.slice(opts.site.length).split("?")[0]); const b = fs.readFileSync(f);
      return { getContentText: () => b.toString("utf8"), getBlob: () => blob(b, "image/png", path.basename(f)), getResponseCode: () => 200 }; }
    return { getResponseCode: () => 200, getContentText: () => "ok" };
  } };

  /* ---------- Drive + a DocumentApp that renders to HTML ---------- */
  const mkFile = (name, b) => { const id = nid("file"); const f = { id, name, blob: b, trashed: false, sharing: null,
    getId: () => id, getName: () => f.name, getBlob: () => f.blob, setTrashed(t) { f.trashed = t; }, setSharing(a, p) { f.sharing = [a, p]; },
    getAs: () => blob(Buffer.from(f.html ? f.html() : "", "utf8"), "application/pdf", f.name) }; files[id] = f; return f; };
  const folder = name => ({ id: nid("folder"), name, getId() { return this.id; }, createFile(b) { const f = mkFile(b.name, b); f.html = b.html; return f; } });
  const folders = {};
  const DriveApp = { Access: { ANYONE_WITH_LINK: "ANYONE_WITH_LINK" }, Permission: { VIEW: "VIEW" },
    createFolder: n => { const f = folder(n); folders[f.id] = f; return f; }, getFolderById: id => { if (!folders[id]) throw new Error("no folder"); return folders[id]; },
    getFileById: id => { if (!files[id]) throw new Error("no file " + id); return files[id]; } };
  const H = { LEFT: "left", RIGHT: "right", CENTER: "center" };
  const esc = s => String(s).replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
  function Text(p) { return { setFontSize(v) { p.st.fontSize = v + "pt"; return this; }, setForegroundColor(v) { p.st.color = v; return this; }, setFontFamily(v) { p.st.fontFamily = `"${v}"`; return this; },
    setBold(v) { p.st.fontWeight = v ? "700" : "400"; return this; }, getText() { return p.text; } }; }
  function Para(text) { const p = { text: text || "", st: {}, imgs: [], ltr: true, align: "left",
    setLeftToRight(v) { p.ltr = v; return p; }, setAlignment(v) { p.align = v; return p; }, setSpacingAfter(v) { p.st.marginBottom = v + "pt"; return p; }, setSpacingBefore(v) { p.st.marginTop = v + "pt"; return p; },
    editAsText() { return Text(p); }, appendInlineImage(b) { const im = { b, w: 0, h: 0, getWidth: () => 601, getHeight: () => 343, setWidth(v) { im.w = v; return im; }, setHeight(v) { im.h = v; return im; } }; p.imgs.push(im); return im; },
    asParagraph() { return p; },
    html() { const css = Object.entries(p.st).map(([k, v]) => k.replace(/[A-Z]/g, m => "-" + m.toLowerCase()) + ":" + v).join(";");
      return `<p dir="${p.ltr ? "ltr" : "rtl"}" style="text-align:${p.align};margin:0;${css}">${p.imgs.map(im => `<img src="data:image/png;base64,${im.b.bytes.toString("base64")}" style="width:${im.w}pt">`).join("")}${esc(p.text).replace(/\n/g, "<br>")}</p>`; } }; return p; }
  function Table(data) { const t = { bw: 1, bc: "#ccc", widths: {}, rows: data.map(r => ({ cells: r.map(v => { const c = { bg: "", kids: [Para(String(v))], pad: "",
      setPaddingTop() { return c; }, setPaddingBottom() { return c; }, setPaddingLeft() { return c; }, setPaddingRight() { return c; }, setBackgroundColor(v) { c.bg = v; return c; },
      getNumChildren: () => c.kids.length, getChild: i => c.kids[i] }; return c; }) })),
    setBorderColor(v) { t.bc = v; return t; }, setBorderWidth(v) { t.bw = v; return t; }, setColumnWidth(i, w) { t.widths[i] = w; return t; },
    getNumRows: () => t.rows.length, getRow: i => ({ getNumCells: () => t.rows[i].cells.length, getCell: j => t.rows[i].cells[j] }),
    html() { return `<table style="width:100%;border-collapse:collapse;margin:4pt 0">${t.rows.map(r => `<tr>${r.cells.map((c, j) => `<td style="border:${t.bw}pt solid ${t.bc};padding:3pt 5pt;background:${c.bg};${t.widths[j] ? "width:" + t.widths[j] + "pt" : ""}">${c.kids.map(k => k.html()).join("")}</td>`).join("")}</tr>`).join("")}</table>`; } }; return t; }
  const DocumentApp = { HorizontalAlignment: H, create(name) {
    const parts = [Para("")], body = { setPageWidth() { return body; }, setPageHeight() { return body; }, setMarginTop() { return body; }, setMarginBottom() { return body; }, setMarginLeft() { return body; }, setMarginRight() { return body; },
      getParagraphs: () => parts.filter(x => x.text !== undefined), appendParagraph: t => { const p = Para(t); parts.push(p); return p; }, appendTable: d => { const t = Table(d); parts.push(t); return t; } };
    const f = mkFile(name, null);
    f.html = () => `<!DOCTYPE html><meta charset=utf-8><style>@page{size:A4;margin:14mm 16mm}body{margin:0}</style><body>${parts.map(p => p.html()).join("")}</body>`;
    const doc = { getId: () => f.id, getBody: () => body, saveAndClose() { } };
    return doc;
  } };
  const g = { SpreadsheetApp, PropertiesService, CacheService, LockService, Utilities, ContentService, MailApp, UrlFetchApp, DriveApp, DocumentApp,
    console: { log() { }, error: (...a) => opts.verbose && console.error(...a) }, JSON, Math, Date, String, Number, Array, Object, Error, isFinite, encodeURIComponent };
  const ctx = vm.createContext(g);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "backend", "Pricing.gs"), "utf8"), ctx, { filename: "Pricing.gs" });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "backend", "Code.gs"), "utf8"), ctx, { filename: "Code.gs" });
  return { ctx, outbox, fetches, files, props, ss, cache, github,
    get: p => JSON.parse(ctx.doGet({ parameter: p }).getContent()),
    post: b => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(b) } }).getContent()) };
}
module.exports = { createGAS };
