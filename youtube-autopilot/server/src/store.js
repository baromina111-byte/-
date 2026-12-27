/** The database: one function for each question, and the only place with SQL in it. */

/**
 * @typedef {{ bind: (...values: any[]) => Statement, first: () => Promise<any>, all: () => Promise<{ results: any[] }>, run: () => Promise<{ meta: { changes: number } }> }} Statement
 * @typedef {{ prepare: (sql: string) => Statement }} Database  Cloudflare D1.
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
 * @property {string} turn           Which order under this name.
 * @property {string} wish           Fingerprint of everything that was ordered.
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
 * @property {number} unsure         When the last piece went off, as long as nobody knows whether the film has arrived. 0 otherwise.
 * @property {string | null} session Sealed.
 * @property {number} opened         How many sessions were opened at YouTube for it.
 * @property {string | null} video
 * @property {string | null} picture Sealed.
 * @property {string | null} note
 * @property {number} tries
 * @property {number} held_until
 * @property {string | null} held_by
 * @property {number} added_at       When it was first ordered.
 * @property {number} ordered_at     When it was last ordered.
 * @property {number} changed_at
 *
 * @typedef {Pick<UploadRow, "id" | "turn" | "wish" | "channel" | "title" | "publish_at" | "body" | "notify" | "source" | "picture" | "added_at">} NewUpload
 * @typedef {{ since: number, most: number }} Allowance  At most so many since then.
 *
 * @typedef {"link" | "session" | "consent" | "code" | "access" | "refresh" | "push"} KeyKind
 * @typedef {{ hash: string, kind: KeyKind, family: string | null, parent: string | null, data: any, until: number, used_at: number | null, followed_at: number | null }} KeyRow
 */

const DAY = 86_400_000;
const UPLOAD_COLUMNS = ["state", "size", "type", "sent", "unsure", "session", "video", "picture", "note", "tries", "held_until", "publish_at", "title", "source"];

/**
 * Another order for the same video: same channel, title and time, not given up, or given up while its
 * film may be there. Videos without a time may share a title, so there only the last day counts.
 * Takes channel, title, time, id and "a day ago".
 */
const TWIN = "FROM uploads AS other WHERE other.channel = ? AND other.title = ? AND other.publish_at IS ? AND other.id <> ? AND (other.state <> 'failed' OR other.unsure > 0) AND (other.publish_at IS NOT NULL OR other.ordered_at > ?)";

/** @param {NewUpload} row @param {Allowance} allowance */
const twinValues = (row, { since }) => [row.channel, row.title, row.publish_at, row.id, since];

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
      /** @param {string} id @param {string} title @param {string | null} handle */
      name: (id, title, handle) => run("UPDATE channels SET title = ?, handle = ? WHERE id = ?", title, handle, id),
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

      /**
       * A new upload. False when its name is taken, a twin exists, or the allowance is used up. All of
       * that is looked at in the same statement: two orders at the same moment cannot both slip through.
       * @param {NewUpload} row @param {Allowance} allowance
       */
      async add(row, allowance) {
        return (
          (await run(
            `INSERT INTO uploads (id, turn, wish, channel, state, title, publish_at, body, notify, source, picture, added_at, ordered_at, changed_at)
             SELECT ?, ?, ?, ?, 'waiting', ?, ?, ?, ?, ?, ?, ?, ?, ?
             WHERE NOT EXISTS (SELECT 1 ${TWIN}) AND (SELECT COUNT(*) FROM uploads WHERE ordered_at > ?) < ?
             ON CONFLICT (id) DO NOTHING`,
            row.id, row.turn, row.wish, row.channel, row.title, row.publish_at, row.body, row.notify, row.source, row.picture, row.added_at, row.added_at, row.added_at,
            ...twinValues(row, allowance), allowance.since, allowance.most,
          )) === 1
        );
      },

      /**
       * Puts an order in the place of a failed one with the same name, under the same conditions as a new
       * one. An order for the very same thing goes on where the failed one stopped.
       * @param {UploadRow} before @param {NewUpload} row @param {Allowance} allowance
       */
      async renew(before, row, allowance) {
        const same = before.wish === row.wish;
        const kept = same ? before : { size: null, type: null, sent: 0, session: null };
        return (
          (await run(
            `UPDATE uploads SET turn = ?, wish = ?, channel = ?, state = ?, title = ?, publish_at = ?, body = ?, notify = ?, source = ?, picture = ?,
               size = ?, type = ?, sent = ?, unsure = 0, session = ?, opened = ?, video = NULL, note = NULL, tries = 0, held_until = 0, held_by = NULL, added_at = ?, ordered_at = ?, changed_at = ?
             WHERE id = ? AND turn = ? AND state = 'failed'
               AND NOT EXISTS (SELECT 1 ${TWIN}) AND (SELECT COUNT(*) FROM uploads AS day WHERE day.ordered_at > ? AND day.id <> ?) < ?`,
            row.turn, row.wish, row.channel, kept.session ? "sending" : "waiting", row.title, row.publish_at, row.body, row.notify, row.source, row.picture,
            kept.size, kept.type, kept.sent, kept.session, before.changed_at > allowance.since ? before.opened : 0, same ? before.added_at : row.added_at, row.added_at, row.added_at,
            before.id, before.turn,
            ...twinValues(row, allowance), allowance.since, row.id, allowance.most,
          )) === 1
        );
      },

      /** Takes the upload for one caller. False while another one has it. @param {string} id @param {string} who @param {number} now @param {number} until */
      hold: async (id, who, now, until) => (await run("UPDATE uploads SET held_until = ?, held_by = ? WHERE id = ? AND held_until <= ?", until, who, id, now)) === 1,

      /** Lets go of it, without counting that as a change. @param {string} id @param {string} who */
      release: (id, who) => run("UPDATE uploads SET held_until = 0, held_by = NULL WHERE id = ? AND held_by = ?", id, who),

      /** Writes something down for whoever holds the upload. False once somebody else has it. @param {string} id @param {string | null} who @param {Partial<UploadRow>} change @param {number} now */
      async change(id, who, change, now) {
        const names = Object.keys(change).filter((name) => UPLOAD_COLUMNS.includes(name));
        const values = names.map((name) => /** @type {any} */ (change)[name] ?? null);
        return (await run(`UPDATE uploads SET ${names.map((name) => `${name} = ?, `).join("")}changed_at = ? WHERE id = ? AND held_by IS ?`, ...values, now, id, who)) === 1;
      },

      /** Something changed on YouTube that this server knows about too. @param {string} id @param {Partial<UploadRow>} change */
      async learn(id, change) {
        const names = Object.keys(change).filter((name) => UPLOAD_COLUMNS.includes(name));
        if (names.length) await run(`UPDATE uploads SET ${names.map((name) => `${name} = ?`).join(", ")} WHERE id = ?`, ...names.map((name) => /** @type {any} */ (change)[name] ?? null), id);
      },

      /** Counts a session that is about to be opened. False when there were enough of them, or when somebody else has the upload. @param {string} id @param {string | null} who @param {Allowance} allowance */
      mayOpen: async (id, who, { since, most }) =>
        (await run("UPDATE uploads SET opened = opened + 1 WHERE id = ? AND held_by IS ? AND (SELECT COALESCE(SUM(opened), 0) FROM uploads WHERE changed_at > ?) < ?", id, who, since, most)) === 1,

      /** Work that is not finished, oldest first. @param {number} now @returns {Promise<UploadRow[]>} */
      open: (now) => all("SELECT * FROM uploads WHERE state IN ('waiting', 'sending', 'sent') AND changed_at > ? ORDER BY changed_at LIMIT 20", now - 7 * DAY),

      /** Videos this server put into a channel and that go out later, or went out just now. @param {string} channel @param {number} now @returns {Promise<UploadRow[]>} */
      ahead: (channel, now) => all("SELECT * FROM uploads WHERE channel = ? AND video IS NOT NULL AND (publish_at > ? OR ordered_at > ?) ORDER BY publish_at LIMIT 50", channel, now - DAY, now - DAY),

      /** The same video asked for under another name. @param {NewUpload} row @param {Allowance} allowance @returns {Promise<UploadRow | null>} */
      twin: (row, allowance) => first(`SELECT * ${TWIN} LIMIT 1`, ...twinValues(row, allowance)),

      /** @param {string} id @param {number} since @returns {Promise<number>} */
      countOthers: async (id, since) => (await first("SELECT COUNT(*) AS n FROM uploads WHERE ordered_at > ? AND id <> ?", since, id)).n,

      /** What is known here about videos, as far as they were sent from here. @param {string[]} videos @returns {Promise<UploadRow[]>} */
      ofVideos: (videos) => all("SELECT * FROM uploads WHERE video IN (SELECT value FROM json_each(?))", JSON.stringify(videos)),

      /** @param {number} now */
      sweep: (now) => run("DELETE FROM uploads WHERE changed_at < ? AND (publish_at IS NULL OR publish_at < ?)", now - 90 * DAY, now - 90 * DAY),
    },

    keys: {
      /** @param {string} hash @param {KeyKind} kind @param {number} until @param {any} [data] @param {string | null} [family] */
      add: (hash, kind, until, data = {}, family = null) => run("INSERT INTO keys (hash, kind, family, data, until) VALUES (?, ?, ?, ?, ?)", hash, kind, family, JSON.stringify(data), until),

      /**
       * A key that comes out of another one. False when that one has been taken away in the meantime:
       * whoever ends a connection ends what is being handed out at that moment too.
       * @param {string} parent @param {string} hash @param {KeyKind} kind @param {number} until @param {string} family
       */
      addFrom: async (parent, hash, kind, until, family) =>
        (await run("INSERT INTO keys (hash, kind, family, parent, until) SELECT ?, ?, ?, hash, ? FROM keys WHERE hash = ?", hash, kind, family, until, parent)) === 1,

      /** Remembers that something was answered. False when it had been before. @param {string} hash @param {KeyKind} kind @param {number} until @param {number} now */
      once: async (hash, kind, until, now) => (await run("INSERT INTO keys (hash, kind, until, used_at) VALUES (?, ?, ?, ?) ON CONFLICT (hash) DO NOTHING", hash, kind, until, now)) === 1,

      /** @param {string} hash @param {KeyKind} kind @returns {Promise<KeyRow | null>} */
      async one(hash, kind) {
        const row = await first("SELECT * FROM keys WHERE hash = ? AND kind = ?", hash, kind);
        return row ? { ...row, data: JSON.parse(row.data) } : null;
      },

      /** Marks a key as used. Only one caller gets true. @param {string} hash @param {KeyKind} kind @param {number} now */
      use: async (hash, kind, now) => (await run("UPDATE keys SET used_at = ? WHERE hash = ? AND kind = ? AND used_at IS NULL AND until > ?", now, hash, kind, now)) === 1,

      /**
       * The first use of a key shows that the answer which brought it has arrived, so the key it was
       * given for is done with. False when that one has a twin that is done with too: the same key was
       * answered twice, and both answers were carried on, so two hold the connection.
       * @param {string} hash @param {number} now
       */
      async arrived(hash, now) {
        await run("UPDATE keys SET used_at = ? WHERE hash = ? AND used_at IS NULL", now, hash);
        await run("UPDATE keys SET followed_at = ? WHERE hash = (SELECT parent FROM keys WHERE hash = ?) AND followed_at IS NULL", now, hash);
        const both = "SELECT 1 FROM keys AS done JOIN keys AS twin ON twin.parent = done.parent AND twin.hash <> done.hash WHERE done.hash = (SELECT parent FROM keys WHERE hash = ?) AND twin.followed_at IS NOT NULL LIMIT 1";
        return (await first(both, hash)) === null;
      },

      /** @param {string} hash @param {number} until */
      extend: (hash, until) => run("UPDATE keys SET until = ? WHERE hash = ?", until, hash),

      /** @param {string} hash */
      drop: (hash) => run("DELETE FROM keys WHERE hash = ?", hash),

      /** @param {string} family */
      dropFamily: (family) => run("DELETE FROM keys WHERE family = ?", family),

      /** @param {KeyKind[]} kinds */
      dropKinds: (kinds) => run(`DELETE FROM keys WHERE kind IN (${kinds.map(() => "?").join(", ")})`, ...kinds),

      /** Every other browser is signed out, and links that were not used are over. @param {string} session The one that stays. */
      dropOthers: (session) => run("DELETE FROM keys WHERE kind IN ('session', 'link') AND hash <> ?", session),

      /** How many connections a kind of key belongs to, to show whether Claude is connected. @param {KeyKind} kind @param {number} now @returns {Promise<number>} */
      families: async (kind, now) => (await first("SELECT COUNT(DISTINCT family) AS n FROM keys WHERE kind = ? AND until > ?", kind, now)).n,

      /** @param {number} now */
      sweep: (now) => run("DELETE FROM keys WHERE until < ?", now - DAY),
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
