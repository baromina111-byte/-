-- Everything the connector keeps. Times are epoch milliseconds.
-- Columns marked (sealed) hold AES-256-GCM text that only the server's VAULT_KEY opens.

-- google_id, google_secret (sealed), paused
CREATE TABLE IF NOT EXISTS settings (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  handle TEXT,
  picture TEXT,
  playlist TEXT NOT NULL,
  refresh TEXT NOT NULL,                   -- (sealed)
  access TEXT,                             -- (sealed)
  access_until INTEGER NOT NULL DEFAULT 0,
  scopes TEXT NOT NULL,
  trouble TEXT,
  added_at INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS uploads (
  id TEXT PRIMARY KEY,                     -- the caller's request_id: asking twice never uploads twice
  channel TEXT NOT NULL,
  state TEXT NOT NULL,                     -- waiting, sending, sent, done, failed
  title TEXT NOT NULL,
  publish_at INTEGER,
  body TEXT NOT NULL,                      -- the video resource sent to YouTube
  notify INTEGER NOT NULL DEFAULT 1,
  source TEXT,                             -- (sealed) where the file is fetched from; empty when it is pushed
  size INTEGER,
  type TEXT,
  sent INTEGER NOT NULL DEFAULT 0,
  session TEXT,                            -- (sealed) YouTube's address for this upload
  video TEXT,
  picture TEXT,                            -- (sealed) thumbnail still to be set
  note TEXT,
  tries INTEGER NOT NULL DEFAULT 0,
  held_until INTEGER NOT NULL DEFAULT 0,   -- one call at a time works on an upload
  added_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS uploads_open ON uploads (state, changed_at);

-- Every secret handed out, as its SHA-256: links into the settings page, browser sessions, sign-ins
-- under way, and Claude's codes and tokens. "family" ties the tokens of one connection together.
CREATE TABLE IF NOT EXISTS keys (
  hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                      -- link, session, google, consent, code, access, refresh, push
  family TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  until INTEGER NOT NULL,
  used_at INTEGER,
  uses INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS keys_until ON keys (until);
CREATE INDEX IF NOT EXISTS keys_family ON keys (family);

-- Programs that asked to be connected (OAuth dynamic client registration).
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  redirects TEXT NOT NULL,
  added_at INTEGER NOT NULL
) WITHOUT ROWID;

-- What was done, newest last. Shown on the settings page.
CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  what TEXT NOT NULL,
  channel TEXT,
  detail TEXT NOT NULL DEFAULT ''
);
