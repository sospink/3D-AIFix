ALTER TABLE projects ADD COLUMN status VARCHAR(16) NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE projects ADD COLUMN revision INT NOT NULL DEFAULT 0;
ALTER TABLE projects ADD COLUMN archived_by VARCHAR(64);
ALTER TABLE projects ADD COLUMN archived_at TIMESTAMP(3);
ALTER TABLE projects ADD COLUMN archive_reason VARCHAR(500);
CREATE INDEX project_status_idx ON projects(status,deleted,created_at);
