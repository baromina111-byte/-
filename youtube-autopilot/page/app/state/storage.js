/**
 * This page's own memory: settings, channels, jobs and remembered titles, kept in the page's
 * private document store. Each document is written by one write at a time, and when several are
 * waiting only the newest goes out.
 */

/**
 * @typedef {object} Saved
 * @property {string} id
 * @property {any} data
 *
 * @typedef {ReturnType<typeof createStorage>} Storage
 */

/** @param {unknown} error */
const codeOf = (error) => /** @type {{ code?: string }} */ (error ?? {}).code ?? "";

/**
 * @param {any} db The `db` capability, or null where a view has none.
 * @param {{ sleep?: (ms: number) => Promise<void>, random?: () => number }} [tools]
 */
export function createStorage(db, { sleep = (ms) => new Promise((done) => setTimeout(done, ms)), random = Math.random } = {}) {
  /** @type {Map<string, object>} */
  const waiting = new Map();
  /** @type {Map<string, Promise<void>>} */
  const lines = new Map();

  /** @param {() => Promise<unknown>} write */
  async function attempt(write) {
    try {
      await write();
    } catch (error) {
      if (codeOf(error) !== "unavailable") throw error;
      await sleep(600 + random() * 900);
      await write();
    }
  }

  return {
    available: Boolean(db),

    /**
     * Hears a whole collection now and at every change.
     * @param {string} path
     * @param {(docs: Saved[], sure: boolean) => void} hear  `sure` is false for a copy from an earlier visit.
     * @param {(code: string) => void} fail
     * @returns {() => void}
     */
    watch(path, hear, fail) {
      if (!db) return () => {};
      return db.collection(path).onSnapshot(
        (/** @type {any} */ snap) =>
          hear(
            snap.docs.map((/** @type {any} */ doc) => ({ id: doc.id, data: structuredClone(doc.data()) })),
            snap.metadata?.fromCache !== true,
          ),
        (/** @type {unknown} */ error) => fail(codeOf(error)),
      );
    },

    /** Resolves once this document's newest content is stored. @param {string} path @param {object} data @returns {Promise<void>} */
    save(path, data) {
      if (!db) return Promise.resolve();
      waiting.set(path, JSON.parse(JSON.stringify(data)));
      const running = lines.get(path);
      if (running) return running;
      const line = (async () => {
        try {
          for (let next = waiting.get(path); next; next = waiting.get(path)) {
            waiting.delete(path);
            const content = next;
            await attempt(() => db.doc(path).set(content));
          }
        } finally {
          waiting.delete(path);
          lines.delete(path);
        }
      })();
      lines.set(path, line);
      return line;
    },

    /** @param {string} path */
    async remove(path) {
      if (db) await attempt(() => db.doc(path).delete());
    },

    /**
     * Takes or renews a short lease, so that two devices do not work at once. Where leases do not
     * work the answer is yes: the job checks the calendar itself before it makes anything.
     * @param {string} path @param {string} holder @param {number} ttlMs
     */
    async claim(path, holder, ttlMs) {
      if (!db) return true;
      try {
        return (await db.doc(path).acquire({ holder, ttlMs })).acquired === true;
      } catch {
        return true;
      }
    },
  };
}
