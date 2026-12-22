-- Only live telemetry. Previous results and signed archive payloads are untouched.
ALTER TABLE task_runs ADD COLUMN repair_stage VARCHAR(24);
ALTER TABLE task_runs ADD COLUMN repaired_loops INT;
ALTER TABLE task_runs ADD COLUMN repair_loop_total INT;
