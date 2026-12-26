/** What the page may and may not contain: its place inside Claude has strict rules, and this repository is public. */
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { LIBRARIES } from "../../scripts/vendor.mjs";

const root = new URL("../../", import.meta.url);
const text = (/** @type {string} */ path) => readFile(new URL(path, root), "utf8");
const names = (await readdir(fileURLToPath(new URL("page", root)), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => `${entry.parentPath}/${entry.name}`.slice(fileURLToPath(root).length));
const own = names.filter((name) => !name.includes("/vendor/"));

test("the libraries are the published ones, unchanged", async () => {
  for (const { from, to } of LIBRARIES) assert.equal(await text(`page/vendor/${to}`), await text(`node_modules/${from}`), to);
});

test("every import finds its file, and every file of the page is used", async () => {
  const page = await text("page/index.html");
  const map = JSON.parse(page.match(/<script type="importmap">([\s\S]*?)<\/script>/)?.[1] ?? "{}").imports;
  // The file of types is read by the type checker and by people only.
  const used = new Set(["page/index.html", "page/style.css", "page/vendor/LICENSES.txt", "page/app/domain/types.js"]);
  const visit = async (/** @type {string} */ path) => {
    if (used.has(path)) return;
    used.add(path);
    assert.ok(names.includes(path), `${path} is missing`);
    for (const [, name = ""] of (await text(path)).matchAll(/^(?:import|export)\s[^;]*?from\s*["']([^"']+)["']/gm)) {
      const url = name.startsWith(".") ? new URL(name, new URL(path, "file:///")) : new URL(map[name] ?? assert.fail(`${path}: ${name} is not in the import map`), "file:///page/");
      await visit(url.pathname.slice(1));
    }
  };
  await visit("page/app/main.js");
  assert.deepEqual(names.filter((name) => !used.has(name)), []);
});

test("the page keeps to what its frame allows", async () => {
  const page = await text("page/index.html");
  assert.equal(page.match(/<!DOCTYPE html>/gi)?.length, 1);
  assert.match(page, /<title>[^<]+<\/title>\n<meta name="claude:search" content="[^"]{40,600}">/);
  for (const [, host] of page.matchAll(/(?:src|href)="https:\/\/([^/"]+)/g)) assert.ok(["fonts.googleapis.com", "fonts.gstatic.com", "cdnjs.cloudflare.com"].includes(host ?? ""), host);
  for (const name of own.filter((file) => file.endsWith(".js"))) {
    const code = await text(name);
    for (const forbidden of [/\bfetch\(/, /(?<!async )(?<!\w\.)\b(alert|confirm|prompt)\(|window\.(alert|confirm|prompt)\b/, /window\.open/, /\beval\(|new Function/, /innerHTML|insertAdjacentHTML|document\.write/, /serviceWorker/, /XMLHttpRequest|WebSocket/]) assert.doesNotMatch(code, forbidden, `${name}: ${forbidden}`);
  }
});

test("no real account, address or file is named in the source", async () => {
  const secrets = [/\btrig_[A-Za-z0-9]{20,}/, /\bUC[\w-]{22}\b/, /\b[0-9a-f]{24}\b/, /\b1[\w-]{40,}\b/, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i, /\b(sk|pk|ghp|xox[bp])[-_][\w-]{16,}/];
  const server = (await readdir(fileURLToPath(new URL("server", root)), { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile() && !entry.parentPath.includes("/server/tests")).map((entry) => `${entry.parentPath}/${entry.name}`.slice(fileURLToPath(root).length));
  for (const name of [...own, ...server]) {
    const found = await text(name);
    for (const secret of secrets) assert.doesNotMatch(found, secret, `${name}: ${secret}`);
  }
});
