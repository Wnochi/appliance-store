CREATE TABLE auth_sessions (
  token TEXT PRIMARY KEY,
  account TEXT NOT NULL,
  scope TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE INDEX auth_sessions_expires ON auth_sessions (expires);
