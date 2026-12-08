CREATE TABLE repair_feedback_actions (
 asset_id CHAR(36) NOT NULL,
 request_id CHAR(36) NOT NULL,
 actor VARCHAR(64) NOT NULL,
 request_json TEXT NOT NULL,
 parent_task_id CHAR(36) NOT NULL,
 root_task_id CHAR(36) NOT NULL,
 round_number INT NOT NULL,
 plan_id CHAR(36) NOT NULL,
 task_id CHAR(36) NOT NULL,
 evidence_json MEDIUMTEXT NOT NULL,
 created_at TIMESTAMP(3) NOT NULL,
 PRIMARY KEY(asset_id, request_id),
 UNIQUE(parent_task_id),
 UNIQUE(root_task_id, round_number),
 UNIQUE(plan_id)
);
