-- A purchase draft belongs to a particular departure or stay. Existing common tasks remain shared.
ALTER TABLE planning_need_tasks ADD COLUMN purchase_placement_id TEXT REFERENCES planning_placements(id);
