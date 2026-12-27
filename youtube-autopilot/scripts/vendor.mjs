/**
 * Copies the libraries that the page loads from node_modules into page/vendor, unchanged, with
 * their licences. The page may only load its own files, and nothing here is bundled.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

/** Import name, file in the package, file in page/vendor. */
export const LIBRARIES = [
  { name: "preact", from: "preact/dist/preact.mjs", to: "preact.js" },
  { name: "preact/hooks", from: "preact/hooks/dist/hooks.mjs", to: "preact-hooks.js" },
  { name: "@preact/signals-core", from: "@preact/signals-core/dist/signals-core.mjs", to: "signals-core.js" },
  { name: "@preact/signals", from: "@preact/signals/dist/signals.mjs", to: "signals.js" },
  { name: "htm", from: "htm/dist/htm.mjs", to: "htm.js" },
];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await mkdir(new URL("page/vendor/", root), { recursive: true });
  /** @type {string[]} */
  const notices = [];
  for (const { from, to } of LIBRARIES) await copyFile(new URL(`node_modules/${from}`, root), new URL(`page/vendor/${to}`, root));
  for (const name of ["preact", "@preact/signals-core", "@preact/signals", "htm"]) {
    const { version } = JSON.parse(await readFile(new URL(`node_modules/${name}/package.json`, root), "utf8"));
    const licence = await readFile(new URL(`node_modules/${name}/LICENSE`, root), "utf8").catch(() => "See the package's own page for its licence.\n");
    notices.push(`${name} ${version}\n\n${licence.trim()}\n`);
  }
  await writeFile(new URL("page/vendor/LICENSES.txt", root), notices.join("\n----------------------------------------\n\n"));
}
