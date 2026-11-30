-- AI provider configuration is managed from the authenticated reader settings
-- panel. The API key is stored as AES-GCM ciphertext; the Worker never returns it
-- to the browser. Empty values keep the legacy Worker env-var fallback working.
ALTER TABLE settings ADD COLUMN ai_base_url TEXT;
ALTER TABLE settings ADD COLUMN ai_model TEXT;
ALTER TABLE settings ADD COLUMN ai_api_key_ciphertext TEXT;
