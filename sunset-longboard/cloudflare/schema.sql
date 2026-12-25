-- One number per day (Seoul time), event, country and origin. Nothing about a person is stored.
CREATE TABLE IF NOT EXISTS hits (
  day TEXT NOT NULL,
  what TEXT NOT NULL,
  land TEXT NOT NULL,
  src TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, what, land, src)
) WITHOUT ROWID;

-- SHA-256 of every key that may read the numbers.
CREATE TABLE IF NOT EXISTS keys (hash TEXT PRIMARY KEY) WITHOUT ROWID;
