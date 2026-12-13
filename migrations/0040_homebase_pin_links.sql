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
-- Credential and encryption recovery changes are security events. These
-- triggers only revoke persistent Homebase grants; they never alter source
-- sessions, credentials, key material, envelopes or encrypted records.
CREATE TRIGGER homebase_pin_password_change AFTER UPDATE OF password ON account
WHEN OLD.password IS NOT NEW.password
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id IN (OLD.userId,NEW.userId); END;
CREATE TRIGGER homebase_pin_password_delete AFTER DELETE ON account
WHEN OLD.password IS NOT NULL
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=OLD.userId; END;
-- Both committed legacy migration and committed recovery rotation change
-- message_device_keys.public_jwk inside their existing atomic batches.
CREATE TRIGGER homebase_pin_writing_key_change AFTER UPDATE OF public_jwk ON message_device_keys
WHEN OLD.public_jwk IS NOT NEW.public_jwk
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=OLD.user_id; END;
CREATE TRIGGER homebase_pin_recovery_change AFTER UPDATE OF public_jwk,envelope_json ON message_account_recovery
WHEN OLD.public_jwk IS NOT NEW.public_jwk OR OLD.envelope_json IS NOT NEW.envelope_json
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=OLD.user_id; END;
CREATE TRIGGER homebase_pin_recovery_delete AFTER DELETE ON message_account_recovery
BEGIN UPDATE homebase_pin_links SET revoked_at=COALESCE(revoked_at,CAST(strftime('%s','now') AS INTEGER)*1000) WHERE user_id=OLD.user_id; END;
