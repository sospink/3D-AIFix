CREATE TABLE platform_monitor_samples (
 sampled_at_ms BIGINT PRIMARY KEY,
 cpu_percent DOUBLE,
 memory_percent DOUBLE,
 memory_used_bytes BIGINT,
 memory_total_bytes BIGINT,
 storage_bytes BIGINT NOT NULL,
 file_count BIGINT NOT NULL,
 api_requests BIGINT NOT NULL,
 api_errors BIGINT NOT NULL
);
