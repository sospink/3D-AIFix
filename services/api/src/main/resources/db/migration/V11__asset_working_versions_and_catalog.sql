ALTER TABLE assets ADD COLUMN source_type VARCHAR(24) NOT NULL DEFAULT 'LOCAL_IMPORT';
ALTER TABLE upload_sessions ADD COLUMN source_type VARCHAR(24) NOT NULL DEFAULT 'LOCAL_IMPORT';
CREATE INDEX asset_catalog_filter_idx ON assets(project_id, source_type, status, created_at);
CREATE INDEX repair_plan_asset_created_idx ON repair_plans(asset_id, created_at, id);

CREATE TABLE asset_working_actions (
 asset_id CHAR(36) NOT NULL,
 request_id CHAR(36) NOT NULL,
 actor VARCHAR(64) NOT NULL,
 request_json TEXT NOT NULL,
 operation VARCHAR(32) NOT NULL,
 source_version_id CHAR(36) NOT NULL,
 version_id CHAR(36) NOT NULL,
 task_id CHAR(36) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL,
 PRIMARY KEY(asset_id, request_id),
 UNIQUE(task_id)
);
