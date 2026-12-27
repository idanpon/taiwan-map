ALTER TABLE planning_needs ADD COLUMN purchase_task_id TEXT REFERENCES planning_items(id);
CREATE INDEX planning_needs_purchase_task ON planning_needs(purchase_task_id);

CREATE TABLE planning_task_documents (
 id TEXT PRIMARY KEY,
 trip_id TEXT NOT NULL REFERENCES trips(id),
 task_id TEXT NOT NULL,
 document_id TEXT NOT NULL,
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
 created_by TEXT REFERENCES users(id), updated_by TEXT REFERENCES users(id),
 archived_at INTEGER, archived_by TEXT REFERENCES users(id),
 UNIQUE(trip_id,id),
 FOREIGN KEY(trip_id,task_id) REFERENCES planning_items(trip_id,id),
 FOREIGN KEY(trip_id,document_id) REFERENCES documents(trip_id,id)
);
CREATE UNIQUE INDEX planning_task_document_live ON planning_task_documents(task_id,document_id) WHERE archived_at IS NULL;
CREATE INDEX planning_task_documents_trip ON planning_task_documents(trip_id);
CREATE INDEX planning_task_documents_document ON planning_task_documents(document_id);
CREATE TRIGGER planning_task_documents_revision_insert AFTER INSERT ON planning_task_documents BEGIN
 UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id;
END;
CREATE TRIGGER planning_task_documents_revision_update AFTER UPDATE ON planning_task_documents BEGIN
 UPDATE trips SET planning_revision=planning_revision+1 WHERE id=NEW.trip_id;
END;
CREATE TRIGGER planning_task_documents_revision_delete AFTER DELETE ON planning_task_documents BEGIN
 UPDATE trips SET planning_revision=planning_revision+1 WHERE id=OLD.trip_id;
END;
