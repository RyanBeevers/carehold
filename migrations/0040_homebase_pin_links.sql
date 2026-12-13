-- Separate persistent read grant: enrollment proof expires, redeemed consent does not.
-- Existing ten-minute links and source sessions remain unchanged.
CREATE TABLE homebase_pin_links (
 id TEXT PRIMARY KEY,
 household_id TEXT NOT NULL REFERENCES households(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
 enrollment_session_id TEXT,
 challenge_hash TEXT NOT NULL,
 code_hash TEXT NOT NULL UNIQUE,
 enrollment_expires_at INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 redeemed_at INTEGER,
 revoked_at INTEGER
);
CREATE INDEX homebase_pin_links_account ON homebase_pin_links(user_id,household_id,revoked_at);
-- Membership loss and classification changes cannot silently restore access.
CREATE TRIGGER homebase_pin_member_delete AFTER DELETE ON household_members
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE household_id=OLD.household_id AND user_id=OLD.user_id; END;
CREATE TRIGGER homebase_pin_member_update AFTER UPDATE ON household_members
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE household_id=OLD.household_id AND user_id=OLD.user_id; END;
CREATE TRIGGER homebase_pin_class_delete AFTER DELETE ON household_member_classes
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=OLD.user_id; END;
CREATE TRIGGER homebase_pin_class_update AFTER UPDATE ON household_member_classes
WHEN OLD.classification IS NOT NEW.classification
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=OLD.user_id; END;
CREATE TRIGGER homebase_pin_class_insert AFTER INSERT ON household_member_classes
WHEN NEW.classification IN ('child','teen')
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=NEW.user_id; END;
CREATE TRIGGER homebase_pin_passkey_delete AFTER DELETE ON passkey
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=OLD.userId; END;
