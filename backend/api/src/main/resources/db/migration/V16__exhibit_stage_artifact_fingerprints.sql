ALTER TABLE exhibit_generation_stages ADD COLUMN source_sha256 CHAR(64);
ALTER TABLE exhibit_generation_stages ADD COLUMN reference_sha256 CHAR(64);
ALTER TABLE exhibit_generation_stages ADD COLUMN motion_object_key VARCHAR(300);
ALTER TABLE exhibit_generation_stages ADD COLUMN motion_sha256 CHAR(64);
ALTER TABLE exhibit_generation_stages ADD COLUMN motion_byte_size BIGINT;
