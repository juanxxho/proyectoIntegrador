CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Unified users table (eliminates the v1 auth_db vs users_db split-brain)
CREATE TABLE IF NOT EXISTS identity.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email VARCHAR(120) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(32) NOT NULL CHECK (role IN ('ADMIN', 'JEFE_BRIGADA', 'BOTANICO', 'AUXILIAR', 'COINVESTIGADOR')),
  id_ideam INTEGER UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_identity_users_role ON identity.users(role);
CREATE INDEX IF NOT EXISTS idx_identity_users_email_lower ON identity.users(LOWER(email));

-- Hashed rotating refresh tokens with reuse detection
CREATE TABLE IF NOT EXISTS identity.refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token_hash CHAR(64) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  replaced_by_hash CHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_identity_refresh_user ON identity.refresh_tokens(user_id);
