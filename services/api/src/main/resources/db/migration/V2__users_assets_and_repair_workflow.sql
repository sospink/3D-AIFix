ALTER TABLE app_users ADD COLUMN display_name VARCHAR(120) NOT NULL DEFAULT '';
ALTER TABLE app_users ADD COLUMN created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);
ALTER TABLE app_users ADD COLUMN deleted BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE projects ADD COLUMN deleted BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE project_members (
 project_id CHAR(36) NOT NULL, username VARCHAR(64) NOT NULL, member_role VARCHAR(24) NOT NULL,
 PRIMARY KEY(project_id,username)
);
ALTER TABLE task_runs ADD COLUMN project_id CHAR(36);
ALTER TABLE task_runs ADD COLUMN asset_id CHAR(36);
ALTER TABLE task_runs ADD COLUMN input_version_id CHAR(36);
ALTER TABLE task_runs ADD COLUMN plan_id CHAR(36);
ALTER TABLE task_runs MODIFY COLUMN payload MEDIUMTEXT NOT NULL;
ALTER TABLE task_runs MODIFY COLUMN result_json MEDIUMTEXT;
CREATE INDEX task_asset_idx ON task_runs(asset_id,created_at);
CREATE TABLE assets (
 id CHAR(36) PRIMARY KEY, project_id CHAR(36) NOT NULL, name VARCHAR(160) NOT NULL,
 units VARCHAR(8) NOT NULL, up_axis VARCHAR(2) NOT NULL, status VARCHAR(32) NOT NULL,
 current_version_id CHAR(36), adopted_version_id CHAR(36), created_by VARCHAR(64) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL, updated_at TIMESTAMP(3) NOT NULL, deleted BOOLEAN NOT NULL DEFAULT FALSE,
 INDEX asset_project_idx(project_id,created_at)
);
CREATE TABLE asset_versions (
 id CHAR(36) PRIMARY KEY, asset_id CHAR(36) NOT NULL, kind VARCHAR(24) NOT NULL,
 source_version_id CHAR(36), task_id CHAR(36), status VARCHAR(32) NOT NULL,
 source_units VARCHAR(8), source_up_axis VARCHAR(2),
 analysis_json MEDIUMTEXT, quality_json MEDIUMTEXT, created_at TIMESTAMP(3) NOT NULL,
 INDEX version_asset_idx(asset_id,created_at)
);
CREATE TABLE asset_files (
 id CHAR(36) PRIMARY KEY, asset_id CHAR(36) NOT NULL, version_id CHAR(36),
 task_id CHAR(36), lease_token CHAR(36), file_role VARCHAR(24) NOT NULL,
 original_name VARCHAR(240) NOT NULL, format_name VARCHAR(12) NOT NULL,
 byte_size BIGINT NOT NULL, sha256 VARCHAR(64) NOT NULL, object_key VARCHAR(300) NOT NULL,
 published BOOLEAN NOT NULL DEFAULT FALSE, created_at TIMESTAMP(3) NOT NULL,
 INDEX file_version_idx(version_id), INDEX file_task_idx(task_id)
);
CREATE TABLE repair_plans (
 id CHAR(36) PRIMARY KEY, asset_id CHAR(36) NOT NULL, input_version_id CHAR(36) NOT NULL,
 task_id CHAR(36), goal VARCHAR(2000) NOT NULL, status VARCHAR(32) NOT NULL,
 draft_json TEXT, approved_parameters_json TEXT, approved_by VARCHAR(64),
 approved_at TIMESTAMP(3), created_by VARCHAR(64) NOT NULL, created_at TIMESTAMP(3) NOT NULL,
 INDEX plan_asset_idx(asset_id,created_at)
);
CREATE TABLE review_decisions (
 id CHAR(36) PRIMARY KEY, asset_id CHAR(36) NOT NULL, version_id CHAR(36) NOT NULL,
 decision_name VARCHAR(24) NOT NULL, note VARCHAR(2000) NOT NULL,
 decided_by VARCHAR(64) NOT NULL, created_at TIMESTAMP(3) NOT NULL,
 INDEX decision_asset_idx(asset_id,created_at)
);
CREATE TABLE archives (
 id CHAR(36) PRIMARY KEY, asset_id CHAR(36) NOT NULL, project_id CHAR(36) NOT NULL,
 version_id CHAR(36) NOT NULL, decision_id CHAR(36) NOT NULL, manifest_json MEDIUMTEXT NOT NULL,
 created_by VARCHAR(64) NOT NULL, created_at TIMESTAMP(3) NOT NULL,
 INDEX archive_project_idx(project_id,created_at)
);
