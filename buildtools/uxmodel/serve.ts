import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { READY_PATH } from "./ready.ts";

// A static file server for the specs: node serve.ts <root> <port>. It serves what is under the
// root, never caches, and refuses a path that leaves the root. /__ready always answers 200, which
// is what Playwright's webServer waits for, since the root may have no index page

const MIME: Record<string, string> = {
  ".html": "text/html",
  ".js"  : "application/javascript",
  ".mjs" : "application/javascript",
  ".cjs" : "application/javascript",
  ".json": "application/json",
  ".css" : "text/css",
  ".svg" : "image/svg+xml",
  ".png" : "image/png",
  ".jpg" : "image/jpeg",
  ".map" : "application/json",
};

/** Starts the server; `listen` is the returned server's own. */
export function startServer(root: string, port: number) {
  const base = path.resolve(root);
  const server = http.createServer((req, res) => {
    const reply = (status: number, type: string, body: string | Buffer) => {
      res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
      res.end(body);
    };
    if (req.url === READY_PATH) return reply(200, "text/plain", "ready");
    let file = "";
    try {
      const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
      file = path.resolve(base, `.${url}`);
    } catch {
      return reply(400, "text/plain", "bad request");
    }
    if (file !== base && !file.startsWith(base + path.sep)) {
      return reply(403, "text/plain", "forbidden");
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory())
      file = path.join(file, "index.html");
    fs.readFile(file, (err, data) => {
      if (err) return reply(404, "text/plain", "not found");
      reply(200, MIME[path.extname(file).toLowerCase()] ?? "text/plain", data);
    });
  });
  // localhost only, since the root may hold files that should not be served to the network
  server.listen(port, "localhost");
  return server;
}

// real paths, since an app reaches this file through a link to the path.ux checkout
const isMain = () =>
  process.argv[1] !== undefined &&
  fs.realpathSync(path.resolve(process.argv[1])) ===
    fs.realpathSync(fileURLToPath(import.meta.url));

if (isMain()) {
  const [root, port] = process.argv.slice(2);
  startServer(root, Number(port));
}
