/* Local test server: serves the static site and runs the REAL backend (Code.gs)
   in the Apps Script emulator at /api, the same way Google would.
   node tests/server.js [port]          → http://localhost:8080
   Emails are kept in memory and listed at /__outbox (test only). */
const http = require("http"), fs = require("fs"), path = require("path");
const { createGAS } = require("./gas-emulator");
const ROOT = path.join(__dirname, ".."), PORT = Number(process.argv[2] || process.env.PORT || 8080);
const SITE = "http://localhost:" + PORT;
const g = createGAS({ root: ROOT, site: SITE, props: { SITE_URL: SITE, OWNER_EMAIL: "owner@private.test", ADMIN_PASSWORD: "test-password-123", GITHUB_TOKEN: "gh-test-token" } });
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".pdf": "application/pdf", ".svg": "image/svg+xml", ".txt": "text/plain" };
let ready = false;

const srv = http.createServer((req, res) => {
  const u = new URL(req.url, SITE);
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (u.pathname === "/api") {
    if (!ready) { console.log(g.ctx.setup()); ready = true; }
    const send = o => { res.writeHead(200, Object.assign({ "Content-Type": "application/json" }, cors)); res.end(JSON.stringify(o)); };
    if (req.method === "POST") { let b = ""; req.on("data", c => b += c); req.on("end", () => send(g.post(JSON.parse(b || "{}")))); }
    else send(g.get(Object.fromEntries(u.searchParams)));
    return;
  }
  if (u.pathname === "/__outbox") { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(g.outbox.map(m => ({ to: m.to, subject: m.subject, attachments: (m.attachments || []).map(a => a.getName ? a.getName() : a.name) })))); return; }
  /* photos "committed" through the mock GitHub are served like GitHub Pages would after publishing */
  const gh = g.github.files[decodeURIComponent(u.pathname).replace(/^\//, "")];
  if (gh && !process.env.NO_PUBLISH) { res.writeHead(200, { "Content-Type": TYPES[path.extname(u.pathname)] || "image/jpeg" }); return res.end(gh); }
  let f = path.join(ROOT, decodeURIComponent(u.pathname));
  if (!f.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, "index.html");
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end("not found"); }
  if (/config\.js$/.test(f) && !process.env.NO_API) { res.writeHead(200, { "Content-Type": TYPES[".js"] }); return res.end(`window.AJ_CONFIG={api:"${SITE}/api"};`); }
  res.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
srv.listen(PORT, () => console.log("Al Jalilah test server on " + SITE));
module.exports = { srv, g };
