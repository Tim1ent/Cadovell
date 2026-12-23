CREATE TABLE IF NOT EXISTS netease_h5_attempts (
  state_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS netease_h5_attempts_expiry ON netease_h5_attempts(expires_at);

CREATE TABLE IF NOT EXISTS netease_h5_sessions (
  session_hash TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  access_token TEXT NOT NULL,
  profile TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  library TEXT,
  library_updated_at INTEGER
);

CREATE INDEX IF NOT EXISTS netease_h5_sessions_expiry ON netease_h5_sessions(expires_at);
