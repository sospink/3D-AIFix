CREATE TABLE asset_version_contexts (
 asset_version_id CHAR(36) PRIMARY KEY, asset_id CHAR(36) NOT NULL,
 revision INT NOT NULL DEFAULT 0, selection_json MEDIUMTEXT NOT NULL,
 updated_by VARCHAR(64) NOT NULL, updated_at TIMESTAMP(3) NOT NULL,
 INDEX context_asset_idx(asset_id)
);
INSERT INTO asset_version_contexts(asset_version_id,asset_id,revision,selection_json,updated_by,updated_at)
 SELECT id,asset_id,0,'{}','system',created_at FROM asset_versions;
CREATE TABLE asset_references (
 id CHAR(36) PRIMARY KEY, asset_id CHAR(36) NOT NULL, asset_version_id CHAR(36) NOT NULL,
 reference_kind VARCHAR(24) NOT NULL, title VARCHAR(120) NOT NULL, description VARCHAR(2000) NOT NULL,
 dimensions_json TEXT NOT NULL, object_key VARCHAR(300), original_name VARCHAR(240),
 format_name VARCHAR(12), mime_type VARCHAR(40), byte_size BIGINT, sha256 VARCHAR(64),
 pixel_width INT, pixel_height INT, deleted BOOLEAN NOT NULL DEFAULT FALSE,
 created_by VARCHAR(64) NOT NULL, updated_by VARCHAR(64) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL, updated_at TIMESTAMP(3) NOT NULL,
 INDEX reference_version_idx(asset_version_id,deleted,created_at),
 INDEX reference_asset_idx(asset_id)
);
ALTER TABLE repair_plans ADD COLUMN context_revision INT NOT NULL DEFAULT 0;
ALTER TABLE repair_plans ADD COLUMN selection_context_json MEDIUMTEXT;
ALTER TABLE repair_plans ADD COLUMN references_snapshot_json MEDIUMTEXT;
