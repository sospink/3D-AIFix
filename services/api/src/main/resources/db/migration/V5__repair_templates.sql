CREATE TABLE repair_templates (
 id CHAR(36) PRIMARY KEY, project_id CHAR(36) NOT NULL,
 name VARCHAR(80) NOT NULL, name_key CHAR(64) NOT NULL,
 description VARCHAR(500) NOT NULL, goal VARCHAR(1600) NOT NULL,
 constraints_text VARCHAR(300) NOT NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE,
 revision INT NOT NULL DEFAULT 1, deleted BOOLEAN NOT NULL DEFAULT FALSE,
 created_by VARCHAR(64) NOT NULL, updated_by VARCHAR(64) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL, updated_at TIMESTAMP(3) NOT NULL,
 INDEX repair_template_project_idx(project_id,deleted,updated_at),
 INDEX repair_template_name_idx(project_id,name_key,deleted)
);
CREATE TABLE repair_template_revisions (
 template_id CHAR(36) NOT NULL, project_id CHAR(36) NOT NULL,
 revision INT NOT NULL, snapshot_json MEDIUMTEXT NOT NULL,
 recorded_at TIMESTAMP(3) NOT NULL,
 PRIMARY KEY(template_id,revision),
 INDEX repair_template_history_idx(project_id,template_id,revision)
);
ALTER TABLE repair_plans ADD COLUMN template_snapshot_json MEDIUMTEXT;
