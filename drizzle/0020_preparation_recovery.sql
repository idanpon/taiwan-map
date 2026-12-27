-- Preparation recovery: preserve old ordering, audit explicit exceptions.
ALTER TABLE planning_items ADD COLUMN preparation_state_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE planning_items ADD COLUMN task_completion_key TEXT;
CREATE TABLE planning_preparation_links (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id),
 previous_item_id TEXT NOT NULL, next_item_id TEXT NOT NULL,
 relation TEXT NOT NULL CHECK(relation IN ('order','required')),
 required_option_id TEXT REFERENCES planning_options(id), origin TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 created_by TEXT REFERENCES users(id), updated_by TEXT REFERENCES users(id), archived_at INTEGER, archived_by TEXT REFERENCES users(id),
 FOREIGN KEY(trip_id,previous_item_id) REFERENCES planning_items(trip_id,id),
 FOREIGN KEY(trip_id,next_item_id) REFERENCES planning_items(trip_id,id), CHECK(previous_item_id<>next_item_id));
CREATE UNIQUE INDEX preparation_pair ON planning_preparation_links(previous_item_id,next_item_id) WHERE archived_at IS NULL;
CREATE TABLE planning_task_completion_exceptions (
 id TEXT PRIMARY KEY, trip_id TEXT NOT NULL REFERENCES trips(id), task_id TEXT NOT NULL,
 completion_key TEXT NOT NULL, edge_collection TEXT NOT NULL, edge_id TEXT NOT NULL,
 source_item_id TEXT NOT NULL, context_json TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 created_by TEXT REFERENCES users(id), updated_by TEXT REFERENCES users(id), archived_at INTEGER, archived_by TEXT REFERENCES users(id),
 FOREIGN KEY(trip_id,task_id) REFERENCES planning_items(trip_id,id),
 FOREIGN KEY(trip_id,source_item_id) REFERENCES planning_items(trip_id,id),
 UNIQUE(completion_key,edge_collection,edge_id));
INSERT INTO planning_preparation_links
 (id,trip_id,previous_item_id,next_item_id,relation,origin,created_at,updated_at)
 SELECT 'legacy-'||lower(hex(randomblob(16))), i.trip_id,d.depends_on_id,d.item_id,'order','legacy',i.created_at,i.updated_at
 FROM planning_dependencies d JOIN planning_items i ON i.id=d.item_id
 WHERE (SELECT planning_model FROM trips WHERE id=i.trip_id)=3;
CREATE INDEX planning_preparation_links_trip ON planning_preparation_links(trip_id);
CREATE TRIGGER planning_preparation_links_revision_insert AFTER INSERT ON planning_preparation_links BEGIN UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id; END;
CREATE TRIGGER planning_preparation_links_revision_update AFTER UPDATE ON planning_preparation_links BEGIN UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id; END;
CREATE TRIGGER planning_preparation_links_revision_delete AFTER DELETE ON planning_preparation_links BEGIN UPDATE trips SET planning_revision=planning_revision+1 WHERE id=OLD.trip_id; END;
CREATE INDEX planning_task_completion_exceptions_trip ON planning_task_completion_exceptions(trip_id);
CREATE TRIGGER planning_task_completion_exceptions_revision_insert AFTER INSERT ON planning_task_completion_exceptions BEGIN UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id; END;
CREATE TRIGGER planning_task_completion_exceptions_revision_update AFTER UPDATE ON planning_task_completion_exceptions BEGIN UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id; END;
CREATE TRIGGER planning_task_completion_exceptions_revision_delete AFTER DELETE ON planning_task_completion_exceptions BEGIN UPDATE trips SET planning_revision=planning_revision+1 WHERE id=OLD.trip_id; END;
