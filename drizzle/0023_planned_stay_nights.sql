-- A placement may contain several runs of nights. NULL retains the original continuous range.
ALTER TABLE planning_placements ADD COLUMN stay_nights_json TEXT CHECK(stay_nights_json IS NULL OR json_valid(stay_nights_json));
-- Supplier outcomes belong to the original service and its follow-up, even after the plan changes.
ALTER TABLE booking_services ADD COLUMN cancelled_nights_json TEXT CHECK(cancelled_nights_json IS NULL OR json_valid(cancelled_nights_json));
ALTER TABLE planning_service_tasks ADD COLUMN stay_followup_json TEXT CHECK(stay_followup_json IS NULL OR json_valid(stay_followup_json));
