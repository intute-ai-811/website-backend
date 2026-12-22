-- One-time setup in the ERP Postgres database (erp_migrated), run as ERPadmin.
-- Creates a separate schema for the website and a login that can ONLY insert
-- contact messages. Replace :'app_password' (psql variable) with a strong password:
--   psql ... -v app_password='...' -f db/setup.sql

CREATE SCHEMA IF NOT EXISTS website;

CREATE TABLE IF NOT EXISTS website.contact_messages (
  id          BIGSERIAL PRIMARY KEY,
  name        VARCHAR(200)  NOT NULL,
  email       VARCHAR(254)  NOT NULL,
  message     VARCHAR(5000) NOT NULL,
  created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  is_spam     BOOLEAN       NOT NULL DEFAULT false  -- hidden honeypot field was filled
);
CREATE INDEX IF NOT EXISTS contact_messages_created_at_idx
  ON website.contact_messages (created_at DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'website_app') THEN
    CREATE ROLE website_app LOGIN;
  END IF;
END $$;
ALTER ROLE website_app WITH LOGIN PASSWORD :'app_password' CONNECTION LIMIT 10;

-- Least privilege: insert into this one table, nothing else.
REVOKE ALL ON SCHEMA public, compage, innopack FROM website_app;
GRANT  USAGE  ON SCHEMA website TO website_app;
GRANT  INSERT ON website.contact_messages TO website_app;
GRANT  USAGE  ON SEQUENCE website.contact_messages_id_seq TO website_app;

-- Upgrade for tables created before is_spam existed (safe to re-run):
ALTER TABLE website.contact_messages ADD COLUMN IF NOT EXISTS is_spam BOOLEAN NOT NULL DEFAULT false;
