#!/usr/bin/env node
// 로컬 미리보기. 화면과 /api 를 함께 띄우고, 저장은 내 컴퓨터의 파일에만 한다(실서버 저장소를 쓰지 않는다).
//   node scripts/serve-site.mjs [포트=4300] [저장 폴더]
import http from "node:http";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(process.env.SB_SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "site"));
const port = Number(process.argv[2] || 4300);
process.env.SB_LOCAL_DB = process.argv[3] || process.env.SB_LOCAL_DB || path.join(os.tmpdir(), "scent-bridge-db-" + port);
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.VERCEL;
const { default: api } = await import(pathToFileURL(path.join(root, "api/index.js")));
const TYPE = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", json: "application/json", css: "text/css; charset=utf-8", jpg: "image/jpeg", png: "image/png", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon", txt: "text/plain; charset=utf-8", xml: "application/xml", mp4: "video/mp4", woff2: "font/woff2" };

http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/api/")) {
    res.status = c => { res.statusCode = c; return res; };
    res.json = o => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(o)); };
    res.send = s => res.end(s);
    return api(req, res);
  }
  let p = u.pathname; try { p = decodeURIComponent(p); } catch {} // "%E0%A4%A" 처럼 깨진 주소는 그대로 찾다가 404가 된다
  p = p.replace(/\/+$/, "") || "/index";
  for (const c of [p, p + ".html", p + "/index.html"]) {
    const f = path.join(root, c);
    if (!f.startsWith(root + path.sep) || f.startsWith(path.join(root, "api"))) continue;
    try { const b = await fs.readFile(f); res.setHeader("Content-Type", TYPE[path.extname(f).slice(1)] || "application/octet-stream"); return res.end(b); } catch {}
  }
  res.statusCode = 404;
  res.setHeader("Content-Type", TYPE.html);
  res.end(await fs.readFile(path.join(root, "404.html")).catch(() => "not found"));
}).listen(port, () => console.log(`http://localhost:${port}`));
