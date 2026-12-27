/** Shows the page on this computer with the invented account: npm run preview */
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
/** @type {Record<string, string>} */
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".txt": "text/plain; charset=utf-8" };

/** The page as published, with a stand-in for Claude put in front of it. */
async function page() {
  const html = await readFile(join(root, "page/index.html"), "utf8");
  return html.replace('<script type="importmap">', '<script type="module" src="/fake/claude.js"></script>\n<script type="importmap">');
}

/** @param {number} [port] @returns {Promise<{ url: string, close: () => void }>} */
export function serve(port = 0) {
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname));
    try {
      if (path === "/" || path === "/index.html") {
        response.writeHead(200, { "content-type": TYPES[".html"] ?? "" });
        response.end(await page());
        return;
      }
      const file = path.startsWith("/fake/") ? join(root, "tests", path) : join(root, "page", path);
      if (!(await stat(file)).isFile()) throw new Error("not a file");
      response.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
      createReadStream(file).pipe(response);
    } catch {
      response.writeHead(404).end("not found");
    }
  });
  return new Promise((ready) => {
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const at = typeof address === "object" && address ? address.port : port;
      ready({ url: `http://127.0.0.1:${at}/`, close: () => server.close() });
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`Open ${(await serve(4173)).url}`);
