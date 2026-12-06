CREATE TABLE project_download_policies (
 project_id CHAR(36) PRIMARY KEY,
 revision INT NOT NULL,
 rules_json MEDIUMTEXT NOT NULL,
 updated_by VARCHAR(64) NOT NULL,
 updated_at TIMESTAMP(3) NOT NULL
);
