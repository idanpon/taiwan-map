-- A private day is independent of task dates. Existing reminders keep their original anchor.
ALTER TABLE planning_reminders ADD COLUMN personal_day TEXT
 CHECK (personal_day IS NULL OR (item_id IS NOT NULL AND mode='day' AND length(personal_day)=10));
