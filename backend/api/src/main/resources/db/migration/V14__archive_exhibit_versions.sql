CREATE TABLE exhibit_heads (
 archive_id CHAR(36) PRIMARY KEY, current_id CHAR(36), revision INT NOT NULL DEFAULT 0
);
CREATE TABLE exhibit_versions (
 id CHAR(36) PRIMARY KEY, archive_id CHAR(36) NOT NULL, project_id CHAR(36) NOT NULL,
 source_version_id CHAR(36) NOT NULL, created_by VARCHAR(64) NOT NULL, draft_owner VARCHAR(64),
 title VARCHAR(160) NOT NULL, status VARCHAR(16) NOT NULL, revision INT NOT NULL,
 motion VARCHAR(16) NOT NULL, scene_json MEDIUMTEXT, model_file_id CHAR(36), cover_file_id CHAR(36), reference_file_id CHAR(36),
 created_at TIMESTAMP(3) NOT NULL, UNIQUE(archive_id,draft_owner), INDEX exhibit_history_idx(archive_id,status,created_at)
);
CREATE TABLE exhibit_files (
 id CHAR(36) PRIMARY KEY, archive_id CHAR(36) NOT NULL, original_exhibit_id CHAR(36) NOT NULL, kind VARCHAR(24) NOT NULL,
 content_type VARCHAR(64) NOT NULL, byte_size BIGINT NOT NULL, sha256 CHAR(64) NOT NULL,
 object_key VARCHAR(300) NOT NULL UNIQUE, animated BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMP(3) NOT NULL
);
