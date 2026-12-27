-- Everything the connector keeps. Times are epoch milliseconds.
-- Columns marked (sealed) hold AES-256-GCM text that only the server's VAULT_KEY opens.

-- google_id, google_secret (sealed), paused, known_since, forgotten_at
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
  id TEXT PRIMARY KEY,                     -- the caller's name for it: asking twice never uploads twice
  turn TEXT NOT NULL,                      -- which order under that name: a changed one takes the old one's place
  wish TEXT NOT NULL,                      -- fingerprint of everything that was ordered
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
  unsure INTEGER NOT NULL DEFAULT 0,       -- when the last piece went off without an answer: the film may be there. 0: it is known
  session TEXT,                            -- (sealed) YouTube's address for this upload
  opened INTEGER NOT NULL DEFAULT 0,       -- how many such addresses were asked for: each counts at YouTube
  video TEXT,
  picture TEXT,                            -- (sealed) thumbnail still to be set
  note TEXT,
  tries INTEGER NOT NULL DEFAULT 0,
  held_until INTEGER NOT NULL DEFAULT 0,   -- one call at a time works on an upload,
  held_by TEXT,                            -- and this is the one
  added_at INTEGER NOT NULL,               -- the first order for just this
  ordered_at INTEGER NOT NULL,             -- the latest one: what a day's allowance counts
  changed_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS uploads_open ON uploads (state, changed_at);
CREATE INDEX IF NOT EXISTS uploads_time ON uploads (channel, publish_at);
CREATE INDEX IF NOT EXISTS uploads_video ON uploads (video);

-- Every secret handed out, as its SHA-256: links into the settings page, browser sessions, Claude's
-- codes and tokens, and addresses a film may be sent to. "family" ties the tokens of one connection
-- together. Nothing a stranger can do adds a row here: what has to be remembered about a visitor who
-- is not signed in travels with the browser, sealed (createSlips in src/vault.js).
CREATE TABLE IF NOT EXISTS keys (
  hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                      -- link, session, consent (answered), code, access, refresh, push
  family TEXT,
  parent TEXT,                             -- the key this one was given for
  data TEXT NOT NULL DEFAULT '{}',
  until INTEGER NOT NULL,
  used_at INTEGER,
  followed_at INTEGER                      -- when a key that was given for this one was first used
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS keys_until ON keys (until);
CREATE INDEX IF NOT EXISTS keys_family ON keys (family);
CREATE INDEX IF NOT EXISTS keys_parent ON keys (parent);

-- What was done, newest last. Shown on the settings page.
CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  what TEXT NOT NULL,
  channel TEXT,
  detail TEXT NOT NULL DEFAULT ''
);
