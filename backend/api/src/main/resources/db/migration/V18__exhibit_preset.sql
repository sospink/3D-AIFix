-- Keep queued local work separate from paid supplier submissions across restarts.
ALTER TABLE exhibit_generation_stages ADD COLUMN preset BOOLEAN NOT NULL DEFAULT FALSE;
