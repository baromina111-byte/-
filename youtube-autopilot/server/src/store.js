/** The database: one function for each question, and the only place with SQL in it. */

/**
 * @typedef {{ bind: (...values: any[]) => Statement, first: () => Promise<any>, all: () => Promise<{ results: any[] }>, run: () => Promise<{ meta: { changes: number } }> }} Statement
 * @typedef {{ prepare: (sql: string) => Statement, batch: (statements: Statement[]) => Promise<any[]> }} Database  Cloudflare D1.
 *
 * @typedef {object} ChannelRow
 * @property {string} id
 * @property {string} title
 * @property {string | null} handle
 * @property {string | null} picture
 * @property {string} playlist       The channel's list of uploads.
 * @property {string} refresh        Sealed.
 * @property {string | null} access  Sealed.
 * @property {number} access_until
 * @property {string} scopes
 * @property {string | null} trouble Why the channel cannot be used, in the person's words.
 * @property {number} added_at
 *
 * @typedef {"waiting" | "sending" | "sent" | "done" | "failed"} UploadState
 *
 * @typedef {object} UploadRow
 * @property {string} id
 * @property {string} channel
 * @property {UploadState} state
 * @property {string} title
 * @property {number | null} publish_at
 * @property {string} body
 * @property {number} notify
 * @property {string | null} source  Sealed.
 * @property {number | null} size
 * @property {string | null} type
 * @property {number} sent
 * @property {string | null} session Sealed.
 * @property {string | null} video
 * @property {string | null} picture Sealed.
 * @property {string | null} note
 * @property {number} tries
 * @property {number} held_until
 * @property {number} added_at
 * @property {number} changed_at
 *
 * @typedef {"link" | "session" | "google" | "consent" | "code" | "access" | "refresh" | "push"} KeyKind
 * @typedef {{ hash: string, kind: KeyKind, family: string | null, data: any, until: number, used_at: number | null, uses: number }} KeyRow
 */

const DAY = 86_400_000;
const UPLOAD_COLUMNS = ["state", "size", "type", "sent", "session", "video", "picture", "note", "tries", "held_until", "publish_at", "title", "source"];

/** @typedef {ReturnType<typeof createStore>} Store */

/** @param {Database} db */
export function createStore(db) {
  const first = (/** @type {string} */ sql, /** @type {any[]} */ ...values) => db.prepare(sql).bind(...values).first();
  const all = async (/** @type {string} */ sql, /** @type {any[]} */ ...values) => (await db.prepare(sql).bind(...values).all()).results;
  const run = async (/** @type {string} */ sql, /** @type {any[]} */ ...values) => (await db.prepare(sql).bind(...values).run()).meta.changes;

  return {
    settings: {
      /** @param {string} name @returns {Promise<string | null>} */
      async get(name) {
        return (await first("SELECT value FROM settings WHERE name = ?", name))?.value ?? null;
      },
      /** @param {string} name @param {string} value */
      set: (name, value) => run("INSERT INTO settings (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value", name, value),
      /** @param {string} name */
      remove: (name) => run("DELETE FROM settings WHERE name = ?", name),
    },

    channels: {
      /** @returns {Promise<ChannelRow[]>} */
      list: () => all("SELECT * FROM channels ORDER BY added_at"),
      /** @param {string} id @returns {Promise<ChannelRow | null>} */
      one: (id) => first("SELECT * FROM channels WHERE id = ?", id),
      /** A channel that is connected again keeps its place. @param {ChannelRow} row */
      save: (row) =>
        run(
          `INSERT INTO channels (id, title, handle, picture, playlist, refresh, access, access_until, scopes, trouble, added_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
           ON CONFLICT (id) DO UPDATE SET title = excluded.title, handle = excluded.handle, picture = excluded.picture, playlist = excluded.playlist,
             refresh = excluded.refresh, access = excluded.access, access_until = excluded.access_until, scopes = excluded.scopes, trouble = NULL`,
          row.id, row.title, row.handle, row.picture, row.playlist, row.refresh, row.access, row.access_until, row.scopes, row.added_at,
        ),
      /** @param {string} id @param {string} sealed @param {number} until */
      access: (id, sealed, until) => run("UPDATE channels SET access = ?, access_until = ?, trouble = NULL WHERE id = ?", sealed, until, id),
      /** @param {string} id @param {string} words */
      trouble: (id, words) => run("UPDATE channels SET trouble = ?, access = NULL, access_until = 0 WHERE id = ?", words, id),
      /** @param {string} id */
      drop: (id) => run("DELETE FROM channels WHERE id = ?", id),
    },

    uploads: {
      /** @param {string} id @returns {Promise<UploadRow | null>} */
      one: (id) => first("SELECT * FROM uploads WHERE id = ?", id),

      /** False when the same request was already made. @param {Pick<UploadRow, "id" | "channel" | "title" | "publish_at" | "body" | "notify" | "source" | "size" | "type" | "picture" | "added_at">} row */
      async add(row) {
        return (
          (await run(
            `INSERT INTO uploads (id, channel, state, title, publish_at, body, notify, source, size, type, picture, added_at, changed_at)
             VALUES (?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
            row.id, row.channel, row.title, row.publish_at, row.body, row.notify, row.source, row.size, row.type, row.picture, row.added_at, row.added_at,
          )) === 1
        );
      },

      /** Takes the upload for one caller. False while another one has it. @param {string} id @param {number} now @param {number} until */
      hold: async (id, now, until) => (await run("UPDATE uploads SET held_until = ? WHERE id = ? AND held_until <= ?", until, id, now)) === 1,

      /** Lets go of it, without counting that as a change. @param {string} id */
      release: (id) => run("UPDATE uploads SET held_until = 0 WHERE id = ?", id),

      /** @param {string} id @param {Partial<UploadRow>} change @param {number} now */
      change(id, change, now) {
        const names = Object.keys(change).filter((name) => UPLOAD_COLUMNS.includes(name));
        const values = names.map((name) => /** @type {any} */ (change)[name] ?? null);
        return run(`UPDATE uploads SET ${names.map((name) => `${name} = ?, `).join("")}changed_at = ? WHERE id = ?`, ...values, now, id);
      },

      /** Work that is not finished, oldest first. @param {number} now @returns {Promise<UploadRow[]>} */
      open: (now) => all("SELECT * FROM uploads WHERE state IN ('waiting', 'sending', 'sent') AND changed_at > ? ORDER BY changed_at LIMIT 20", now - 7 * DAY),

      /** Videos this server put into a channel and that go out later, or went out just now. @param {string} channel @param {number} now @returns {Promise<UploadRow[]>} */
      ahead: (channel, now) => all("SELECT * FROM uploads WHERE channel = ? AND video IS NOT NULL AND (publish_at > ? OR added_at > ?) ORDER BY publish_at LIMIT 50", channel, now - DAY, now - DAY),

      /** The same video asked for twice under two names. @param {string} channel @param {string} title @param {number | null} at @param {string} id @returns {Promise<UploadRow | null>} */
      twin: (channel, title, at, id) => first("SELECT * FROM uploads WHERE channel = ? AND title = ? AND publish_at IS ? AND id <> ? AND state <> 'failed' LIMIT 1", channel, title, at, id),

      /** @param {number} since @returns {Promise<number>} */
      countSince: async (since) => (await first("SELECT COUNT(*) AS n FROM uploads WHERE added_at > ?", since)).n,

      /** @param {string} id */
      drop: (id) => run("DELETE FROM uploads WHERE id = ?", id),

      /** What is known here about videos, as far as they were sent from here. @param {string[]} videos @returns {Promise<UploadRow[]>} */
      ofVideos: (videos) => all("SELECT * FROM uploads WHERE video IN (SELECT value FROM json_each(?))", JSON.stringify(videos)),

      /** @param {number} now */
      sweep: (now) => run("DELETE FROM uploads WHERE changed_at < ? AND (publish_at IS NULL OR publish_at < ?)", now - 90 * DAY, now - 90 * DAY),
    },

    keys: {
      /** @param {string} hash @param {KeyKind} kind @param {number} until @param {any} [data] @param {string | null} [family] */
      add: (hash, kind, until, data = {}, family = null) => run("INSERT INTO keys (hash, kind, family, data, until) VALUES (?, ?, ?, ?, ?)", hash, kind, family, JSON.stringify(data), until),

      /** @param {string} hash @param {KeyKind} kind @returns {Promise<KeyRow | null>} */
      async one(hash, kind) {
        const row = await first("SELECT * FROM keys WHERE hash = ? AND kind = ?", hash, kind);
        return row ? { ...row, data: JSON.parse(row.data) } : null;
      },

      /** Marks a key as used. Only one caller gets true. @param {string} hash @param {KeyKind} kind @param {number} now */
      use: async (hash, kind, now) => (await run("UPDATE keys SET used_at = ?, uses = uses + 1 WHERE hash = ? AND kind = ? AND used_at IS NULL AND until > ?", now, hash, kind, now)) === 1,

      /** @param {string} hash @param {number} now */
      count: (hash, now) => run("UPDATE keys SET uses = uses + 1, used_at = ? WHERE hash = ?", now, hash),

      /** @param {string} hash @param {number} until */
      extend: (hash, until) => run("UPDATE keys SET until = ? WHERE hash = ?", until, hash),

      /** @param {string} hash */
      drop: (hash) => run("DELETE FROM keys WHERE hash = ?", hash),

      /** @param {string} family */
      dropFamily: (family) => run("DELETE FROM keys WHERE family = ?", family),

      /** @param {KeyKind[]} kinds */
      dropKinds: (kinds) => run(`DELETE FROM keys WHERE kind IN (${kinds.map(() => "?").join(", ")})`, ...kinds),

      /** The newest use of a kind of key, to show whether Claude is connected. @param {KeyKind} kind @param {number} now @returns {Promise<{ families: number, last: number | null }>} */
      seen: async (kind, now) => (await first("SELECT COUNT(DISTINCT family) AS families, MAX(used_at) AS last FROM keys WHERE kind = ? AND until > ?", kind, now)) ?? { families: 0, last: null },

      /** @param {number} now */
      sweep: (now) => run("DELETE FROM keys WHERE until < ?", now - DAY),
    },

    clients: {
      /** @param {string} id @returns {Promise<{ id: string, name: string, redirects: string[] } | null>} */
      async one(id) {
        const row = await first("SELECT * FROM clients WHERE id = ?", id);
        return row ? { id: row.id, name: row.name, redirects: JSON.parse(row.redirects) } : null;
      },
      /** @param {string} id @param {string} name @param {string[]} redirects @param {number} now */
      add: (id, name, redirects, now) => run("INSERT INTO clients (id, name, redirects, added_at) VALUES (?, ?, ?, ?)", id, name, JSON.stringify(redirects), now),
      /** @returns {Promise<number>} */
      count: async () => (await first("SELECT COUNT(*) AS n FROM clients")).n,
      /** Forgets programs that were never let in. @param {number} now */
      sweep: (now) => run("DELETE FROM clients WHERE added_at < ? AND id NOT IN (SELECT json_extract(data, '$.client') FROM keys WHERE kind IN ('consent', 'code', 'access', 'refresh'))", now - DAY / 24),
    },

    log: {
      /** @param {number} at @param {string} what @param {string | null} channel @param {string} detail */
      add: (at, what, channel, detail) => run("INSERT INTO log (at, what, channel, detail) VALUES (?, ?, ?, ?)", at, what, channel, detail.slice(0, 300)),
      /** @param {number} most @returns {Promise<{ at: number, what: string, channel: string | null, detail: string }[]>} */
      recent: (most) => all("SELECT at, what, channel, detail FROM log ORDER BY id DESC LIMIT ?", most),
      sweep: () => run("DELETE FROM log WHERE id <= (SELECT MAX(id) FROM log) - 500"),
    },
  };
}
