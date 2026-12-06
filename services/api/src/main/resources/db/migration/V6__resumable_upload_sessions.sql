CREATE TABLE upload_sessions (
 id CHAR(36) PRIMARY KEY,
 project_id CHAR(36) NOT NULL,
 created_by VARCHAR(64) NOT NULL,
 idempotency_key VARCHAR(128) NOT NULL,
 metadata_sha256 CHAR(64) NOT NULL,
 asset_name VARCHAR(160) NOT NULL,
 filename VARCHAR(240) NOT NULL,
 format_name VARCHAR(8) NOT NULL,
 size_bytes BIGINT NOT NULL,
 sha256 CHAR(64) NOT NULL,
 units VARCHAR(8) NOT NULL,
 up_axis VARCHAR(8) NOT NULL,
 chunk_size_bytes INT NOT NULL,
 chunk_count INT NOT NULL,
 status VARCHAR(16) NOT NULL DEFAULT 'OPEN',
 asset_id CHAR(36),
 task_id CHAR(36),
 cleanup_pending BOOLEAN NOT NULL DEFAULT FALSE,
 created_at TIMESTAMP(3) NOT NULL,
 updated_at TIMESTAMP(3) NOT NULL,
 expires_at TIMESTAMP(3) NOT NULL,
 UNIQUE KEY upload_session_idempotency_idx(created_by,project_id,idempotency_key),
 INDEX upload_session_list_idx(project_id,created_by,status,created_at),
 INDEX upload_session_cleanup_idx(status,cleanup_pending,expires_at)
);
CREATE TABLE upload_session_chunks (
 session_id CHAR(36) NOT NULL,
 chunk_index INT NOT NULL,
 size_bytes INT NOT NULL,
 sha256 CHAR(64) NOT NULL,
 object_key VARCHAR(500) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL,
 PRIMARY KEY(session_id,chunk_index)
);
-- Committed before S3 writes in a separate transaction. Covers crash/rollback objects
-- that never became registered chunks; no credential or file content is stored here.
CREATE TABLE upload_staging_objects (
 object_key VARCHAR(500) PRIMARY KEY,
 session_id CHAR(36) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL,
 INDEX upload_staging_session_idx(session_id,created_at)
);
