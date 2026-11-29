-- Existing links remain aggregate-only. Separate local consent is required.
ALTER TABLE homebase_care_links ADD COLUMN schedule_enabled INTEGER NOT NULL DEFAULT 0 CHECK(schedule_enabled IN (0,1));
