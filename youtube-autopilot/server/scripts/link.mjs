/** A link that opens the settings page once: node scripts/link.mjs [https://address] [hours] */
import { fingerprint, randomKey } from "../src/vault.js";

const [origin = "https://daymov-studio.pages.dev", hours = "72"] = process.argv.slice(2);
const key = randomKey();
const until = Date.now() + Number(hours) * 3_600_000;
console.log(`${origin}/#k=${key}`);
console.log(`INSERT INTO keys (hash, kind, until) VALUES ('${await fingerprint(key)}', 'link', ${until});`);
