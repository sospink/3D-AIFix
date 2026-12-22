ALTER TABLE exhibit_generation_stages ADD COLUMN quota_released BOOLEAN NOT NULL DEFAULT FALSE;

-- The texture dispatcher writes to COS before recording the provider submission intent.
UPDATE exhibit_generation_stages SET quota_released=TRUE
WHERE kind='TEXTURE' AND status='FAILED' AND error_code='COS_InvalidAccessKeyId'
  AND provider_id IS NULL AND receipt IS NULL;
