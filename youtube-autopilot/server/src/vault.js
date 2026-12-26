/** Secrets: random keys, their fingerprints, and sealed text that only this server can open. */

const encoder = new TextEncoder();

/** @param {Uint8Array | ArrayBuffer} bytes */
export function toBase64Url(bytes) {
  let text = "";
  for (const byte of new Uint8Array(bytes)) text += String.fromCharCode(byte);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

/** Reads both alphabets. @param {string} text */
export function fromBase64(text) {
  return Uint8Array.from(atob(text.trim().replaceAll("-", "+").replaceAll("_", "/")), (character) => character.charCodeAt(0));
}

/** A key nobody can guess: 256 bits. */
export const randomKey = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/** What is stored in place of a key. @param {string} text */
export async function fingerprint(text) {
  return toBase64Url(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
}

/** @typedef {ReturnType<typeof createVault>} Vault */
/** @typedef {ReturnType<typeof createSlips>} Slips */

/**
 * Sealed slips of paper. What has to be known again later travels with the browser instead of lying
 * in the database, so a stranger who begins something leaves nothing behind.
 * @param {Vault} vault @param {() => number} now
 */
export function createSlips(vault, now) {
  return {
    /** @param {string} kind @param {Record<string, unknown>} value @param {number} life */
    write: (kind, value, life) => vault.seal(JSON.stringify({ ...value, until: now() + life }), `slip:${kind}`),

    /** Null for a slip that is over, was changed, or never came from here. @param {string} kind @param {string} text @returns {Promise<any>} */
    async read(kind, text) {
      let value;
      try {
        value = JSON.parse(await vault.open(text, `slip:${kind}`));
      } catch {
        return null;
      }
      return value.until > now() ? value : null;
    },
  };
}

/**
 * AES-256-GCM. Each text is bound to the place it is stored in, so a sealed value that is copied
 * into another row does not open there.
 * @param {string | undefined} secret 32 bytes in base64.
 */
export function createVault(secret) {
  /** @type {Promise<CryptoKey> | undefined} */
  let ready;
  const key = () => {
    ready ??= (async () => {
      const raw = fromBase64(secret ?? "");
      if (raw.length !== 32) throw new Error("VAULT_KEY must hold 32 bytes in base64");
      return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
    })();
    return ready;
  };

  return {
    /** @param {string} text @param {string} place */
    async seal(text, place) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(place) }, await key(), encoder.encode(text));
      return `v1.${toBase64Url(iv)}.${toBase64Url(sealed)}`;
    },

    /** @param {string} sealed @param {string} place */
    async open(sealed, place) {
      const [version, iv, body] = sealed.split(".");
      if (version !== "v1" || !iv || !body) throw new Error("not a sealed text");
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv), additionalData: encoder.encode(place) }, await key(), fromBase64(body));
      return new TextDecoder().decode(plain);
    },
  };
}
