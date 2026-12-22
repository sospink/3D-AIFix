CREATE TABLE repair_suggestions (
 id CHAR(36) PRIMARY KEY,
 asset_id CHAR(36) NOT NULL,
 version_id CHAR(36) NOT NULL,
 context_revision INT NOT NULL,
 suggestion_json MEDIUMTEXT NOT NULL,
 created_by VARCHAR(64) NOT NULL,
 created_at TIMESTAMP(3) NOT NULL,
 request_json MEDIUMTEXT,
 applied_revision INT,
 plan_id CHAR(36),
 task_id CHAR(36),
 UNIQUE(version_id,context_revision),
 UNIQUE(plan_id)
);
