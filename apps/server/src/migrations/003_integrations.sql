CREATE TABLE profile_integrations (
  profile_id integer NOT NULL REFERENCES demo_profile(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('wb', 'justgenit')),
  encrypted_key bytea NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  issue text,
  PRIMARY KEY (profile_id, provider)
);
