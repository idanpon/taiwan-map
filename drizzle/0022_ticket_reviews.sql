ALTER TABLE booking_services ADD COLUMN purchased_for_task_id TEXT REFERENCES planning_items(id);
ALTER TABLE booking_services ADD COLUMN route_disposition TEXT CHECK(route_disposition IN ('unused','follow_up'));
ALTER TABLE planning_reschedule_requests ADD COLUMN ticket_subjects_json TEXT CHECK(ticket_subjects_json IS NULL OR json_valid(ticket_subjects_json));

CREATE TABLE planning_ticket_reviews (
 id TEXT PRIMARY KEY,
 trip_id TEXT NOT NULL REFERENCES trips(id),
 service_id TEXT NOT NULL,
 item_id TEXT NOT NULL,
 route_context TEXT NOT NULL CHECK(json_valid(route_context)),
 service_context TEXT NOT NULL CHECK(json_valid(service_context)),
 fits INTEGER NOT NULL CHECK(fits IN (0,1)),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 created_by TEXT REFERENCES users(id), updated_by TEXT REFERENCES users(id),
 archived_at INTEGER, archived_by TEXT REFERENCES users(id),
 UNIQUE(trip_id,service_id,item_id,route_context,service_context),
 FOREIGN KEY(trip_id,service_id) REFERENCES booking_services(trip_id,id),
 FOREIGN KEY(trip_id,item_id) REFERENCES planning_items(trip_id,id)
);
CREATE INDEX planning_ticket_reviews_trip ON planning_ticket_reviews(trip_id);
CREATE TRIGGER planning_ticket_reviews_revision_insert AFTER INSERT ON planning_ticket_reviews BEGIN
 UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id;
END;
CREATE TRIGGER planning_ticket_reviews_revision_update AFTER UPDATE ON planning_ticket_reviews BEGIN
 UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id;
END;
CREATE TRIGGER planning_ticket_reviews_revision_delete AFTER DELETE ON planning_ticket_reviews BEGIN
 UPDATE trips SET planning_revision=planning_revision+1 WHERE id=OLD.trip_id;
END;
