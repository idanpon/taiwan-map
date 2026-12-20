-- Task and target share the task row. Keep delivery IDs and sent generations.
-- UNIQUE(user_id,item_id) deliberately aborts the transaction if a live
-- deadline subscription would overwrite an existing task preference.
UPDATE planning_reminders AS r
SET item_id=d.task_id, deadline_id=NULL, version=r.version+1
FROM planning_deadlines d JOIN planning_items i ON i.id=d.task_id
WHERE r.deadline_id=d.id AND d.kind='target' AND d.archived_at IS NULL
  AND NOT (i.date_start IS NOT NULL AND i.date_end IS NOT NULL AND i.date_start<>i.date_end)
  AND NOT (i.starts_at IS NOT NULL AND i.ends_at IS NOT NULL)
  AND (r.enabled=1 OR NOT EXISTS (
    SELECT 1 FROM planning_reminders other WHERE other.user_id=r.user_id AND other.item_id=d.task_id
  ));
