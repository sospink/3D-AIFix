CREATE TABLE exhibit_generation_gate (id INT PRIMARY KEY);
INSERT INTO exhibit_generation_gate (id) VALUES (1);
CREATE TABLE exhibit_generation_stages (
 id CHAR(36) PRIMARY KEY, version_id CHAR(36) NOT NULL, project_id CHAR(36) NOT NULL,
 revision INT NOT NULL, actor VARCHAR(64) NOT NULL, request_key VARCHAR(80) NOT NULL,
 kind VARCHAR(16) NOT NULL, prompt VARCHAR(2000) NOT NULL, status VARCHAR(20) NOT NULL,
 provider_id VARCHAR(240), receipt MEDIUMTEXT, scene_json MEDIUMTEXT, result_file_id VARCHAR(160),
 lease_token CHAR(36), due_at TIMESTAMP(3) NOT NULL, attempts INT NOT NULL DEFAULT 0,
 error_code VARCHAR(96), created_at TIMESTAMP(3) NOT NULL, updated_at TIMESTAMP(3) NOT NULL,
 UNIQUE (version_id,request_key), INDEX exhibit_stage_work(status,due_at), INDEX exhibit_stage_version(version_id,created_at)
);
