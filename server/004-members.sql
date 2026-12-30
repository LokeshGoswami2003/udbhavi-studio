-- Leave pre-auth workspaces intact but inaccessible. Only a reviewed migration
-- can assign a legacy owner to a verified identity. Never match them by email.
CREATE TABLE public.studio_user (
  id text PRIMARY KEY, name text NOT NULL, email text UNIQUE NOT NULL,
  "emailVerified" boolean NOT NULL DEFAULT false, image text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.studio_session (
  id text PRIMARY KEY, token text NOT NULL UNIQUE, "expiresAt" timestamptz NOT NULL,
  "userId" text NOT NULL REFERENCES public.studio_user ON DELETE CASCADE,
  "ipAddress" text, "userAgent" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_session_user ON public.studio_session("userId");
CREATE INDEX studio_session_expiry ON public.studio_session("expiresAt");
CREATE TABLE public.studio_account (
  id text PRIMARY KEY, "accountId" text NOT NULL, "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES public.studio_user ON DELETE CASCADE,
  "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz, scope text, password text,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("providerId","accountId")
);
CREATE INDEX studio_account_user ON public.studio_account("userId");
CREATE TABLE public.studio_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL, "expiresAt" timestamptz NOT NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX studio_verification_key ON public.studio_verification(identifier);
CREATE INDEX studio_verification_expiry ON public.studio_verification("expiresAt");

-- Quarantine old metadata without granting the API access to it.
CREATE TABLE studio_identity.retired AS
 SELECT o.id,o.kind,o.status,o.expires,p.email,p.name
 FROM studio.owners o LEFT JOIN studio_identity.passwords p ON p.owner=o.id;
DROP TABLE studio_identity.sessions, studio_identity.passwords;
UPDATE studio.owners SET status='disabled' WHERE auth_user_id IS NULL;
ALTER TABLE studio.owners DROP COLUMN kind, DROP COLUMN expires,
  ADD FOREIGN KEY(auth_user_id) REFERENCES public.studio_user(id) ON DELETE CASCADE,
  ADD CHECK (status='disabled' OR auth_user_id IS NOT NULL);
ALTER POLICY project_owner ON studio.projects
  USING (owner = nullif(current_setting('studio.owner', true), '')::uuid);

CREATE OR REPLACE FUNCTION studio.sweep() RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT pg_try_advisory_xact_lock(372091,2) THEN RETURN false; END IF;
  DELETE FROM public.studio_session WHERE ctid IN (SELECT ctid FROM public.studio_session
    WHERE "expiresAt"<=now() ORDER BY "expiresAt" LIMIT 500 FOR UPDATE SKIP LOCKED);
  DELETE FROM public.studio_verification WHERE ctid IN (SELECT ctid FROM public.studio_verification
    WHERE "expiresAt"<=now() ORDER BY "expiresAt" LIMIT 500 FOR UPDATE SKIP LOCKED);
  DELETE FROM studio.limits WHERE ctid IN (SELECT ctid FROM studio.limits
    WHERE expires<=now() ORDER BY expires LIMIT 500 FOR UPDATE SKIP LOCKED);
  DELETE FROM studio.openings WHERE ctid IN (SELECT ctid FROM studio.openings
    WHERE expires<=now() ORDER BY expires LIMIT 500 FOR UPDATE SKIP LOCKED);
  RETURN true;
END $$;
