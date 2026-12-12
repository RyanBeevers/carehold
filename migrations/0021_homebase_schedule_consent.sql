-- Existing links remain aggregate-only. Separate local consent is required.
ALTER TABLE homebase_care_links ADD COLUMN schedule_enabled INTEGER NOT NULL DEFAULT 0 CHECK(schedule_enabled IN (0,1));
CREATE TRIGGER homebase_schedule_grant_delete AFTER DELETE ON profile_grants 
BEGIN
 UPDATE homebase_care_links SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE schedule_enabled=1 AND revoked_at IS NULL AND (household_id=OLD.household_id AND user_id=OLD.user_id);
END;
CREATE TRIGGER homebase_schedule_grant_update AFTER UPDATE ON profile_grants 
BEGIN
 UPDATE homebase_care_links SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE schedule_enabled=1 AND revoked_at IS NULL AND ((household_id=OLD.household_id AND user_id=OLD.user_id) OR (household_id=NEW.household_id AND user_id=NEW.user_id));
END;
CREATE TRIGGER homebase_schedule_member_scope AFTER UPDATE OF role,access_scope ON household_members WHEN NEW.role IS NOT OLD.role OR NEW.access_scope IS NOT OLD.access_scope
BEGIN
 UPDATE homebase_care_links SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE schedule_enabled=1 AND revoked_at IS NULL AND (household_id=OLD.household_id AND user_id=OLD.user_id);
END;
CREATE TRIGGER homebase_schedule_member_class AFTER UPDATE OF classification ON household_member_classes WHEN NEW.classification IS NOT OLD.classification
BEGIN
 UPDATE homebase_care_links SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE schedule_enabled=1 AND revoked_at IS NULL AND (user_id=OLD.user_id);
END;
CREATE TRIGGER homebase_schedule_class_delete AFTER DELETE ON household_member_classes 
BEGIN
 UPDATE homebase_care_links SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE schedule_enabled=1 AND revoked_at IS NULL AND (user_id=OLD.user_id);
END;
CREATE TRIGGER homebase_schedule_profile_scope AFTER UPDATE OF kind,linked_user_id,archived_at,household_id ON profiles WHEN NEW.kind IS NOT OLD.kind OR NEW.linked_user_id IS NOT OLD.linked_user_id OR NEW.archived_at IS NOT OLD.archived_at OR NEW.household_id IS NOT OLD.household_id
BEGIN
 UPDATE homebase_care_links SET revoked_at=CAST(strftime('%s','now') AS INTEGER)*1000 WHERE schedule_enabled=1 AND revoked_at IS NULL AND (household_id IN (OLD.household_id,NEW.household_id));
END;
