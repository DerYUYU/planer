// Kleiner Prüfserver: liefert das Repo aus. /pruef.html ist die Seite mit der
// Kalender-Attrappe (tests/mock-claude.js), /ohne.html die Seite ohne claude,
// /showcase.html die Seite mit den Beispieldaten für die README-Bilder (tests/showcase-daten.js).
// Aufruf: node tests/serve.mjs [port] [seite]
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const hier = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const root = process.env.PRUEF_WURZEL || hier; // anderen Stand ausliefern, die Attrappen unter /tests kommen immer von hier
const port = +(process.argv[2] || 8781);
const page = process.argv[3] || "index.html";
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };

createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (path === "/pruef.html" || path === "/ohne.html" || path === "/showcase.html") {
      let html = await readFile(join(root, page), "utf8");
      if (path === "/pruef.html") html = html.replace("<script type=\"module\"", "<script src=\"tests/mock-claude.js\"></script>\n<script type=\"module\"");
      if (path === "/showcase.html") html = html.replace("<script type=\"module\"", "<script src=\"tests/showcase-daten.js\"></script>\n<script type=\"module\"");
      res.writeHead(200, { "content-type": types[".html"], "cache-control": "no-store" });
      return res.end(html);
    }
    const wo = path.startsWith("/tests/") ? hier : root;
    const file = normalize(join(wo, path === "/" ? page : path));
    if (!file.startsWith(normalize(wo))) { res.writeHead(403); return res.end(); }
    const body = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(404); res.end();
  }
}).listen(port, "127.0.0.1", function () { console.log(`Prüfserver auf http://127.0.0.1:${this.address().port}/`); });
