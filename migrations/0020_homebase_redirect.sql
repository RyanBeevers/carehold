CREATE TABLE homebase_redirect_requests(id TEXT PRIMARY KEY,verifier_hash TEXT NOT NULL,browser_hash TEXT,home_account TEXT NOT NULL,home_household TEXT NOT NULL,expires_at INTEGER NOT NULL,approved_link_id TEXT UNIQUE REFERENCES homebase_care_links(id) ON DELETE CASCADE);
CREATE INDEX homebase_redirect_expiry ON homebase_redirect_requests(expires_at);
