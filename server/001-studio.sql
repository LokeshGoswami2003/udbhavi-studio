-- Applied by the direct migrator only. All times are UTC instants.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE TABLE studio.owners (
  id uuid PRIMARY KEY, kind text NOT NULL CHECK (kind IN ('guest','member')),
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
  expires timestamptz, auth_user_id text UNIQUE,
  CHECK ((kind='guest') = (expires IS NOT NULL)),
  CHECK (kind='member' OR auth_user_id IS NULL)
);
CREATE INDEX guest_expiry ON studio.owners(expires) WHERE kind='guest';
-- Temporary local sign-in bridge. Future provider identities are independent of résumé ownership.
CREATE SCHEMA studio_identity;
CREATE TABLE studio_identity.passwords (
  owner uuid PRIMARY KEY REFERENCES studio.owners ON DELETE CASCADE,
  email text NOT NULL UNIQUE, name text NOT NULL, salt text NOT NULL, hash bytea NOT NULL
);
CREATE TABLE studio_identity.sessions (
  token text PRIMARY KEY, owner uuid NOT NULL REFERENCES studio.owners ON DELETE CASCADE,
  expires timestamptz NOT NULL
);
CREATE INDEX session_owner ON studio_identity.sessions(owner);
CREATE INDEX session_expiry ON studio_identity.sessions(expires);
CREATE TABLE studio.projects (
  id uuid PRIMARY KEY, owner uuid NOT NULL REFERENCES studio.owners ON DELETE CASCADE,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0), title text NOT NULL,
  updated timestamptz NOT NULL DEFAULT clock_timestamp(), body jsonb NOT NULL,
  sample boolean NOT NULL DEFAULT false,
  copy_turn uuid GENERATED ALWAYS AS ((body#>>'{copyTurn,id}')::uuid) STORED,
  UNIQUE(owner,copy_turn),
  CHECK(body->>'id'=id::text AND body->>'title'=title AND jsonb_typeof(body->'threads')='array')
);
CREATE INDEX project_owner ON studio.projects(owner,updated DESC,id);
CREATE TABLE studio.versions (
  project uuid REFERENCES studio.projects ON DELETE CASCADE, version integer CHECK(version>0),
  reason text NOT NULL, created timestamptz NOT NULL DEFAULT clock_timestamp(),
  data jsonb NOT NULL, PRIMARY KEY(project,version)
);
CREATE TABLE studio.usage (
  owner uuid REFERENCES studio.owners ON DELETE CASCADE, day date, count integer NOT NULL CHECK(count>=0),
  PRIMARY KEY(owner,day)
);
CREATE TABLE studio.daily_attempts (
  day date PRIMARY KEY, count integer NOT NULL CHECK(count>=0), reserved_micros bigint NOT NULL DEFAULT 0
);
CREATE TABLE studio.reservations (
  id uuid PRIMARY KEY, owner uuid REFERENCES studio.owners ON DELETE SET NULL,
  day date NOT NULL REFERENCES studio.daily_attempts, personal boolean NOT NULL,
  turn_id uuid, reserved_micros bigint NOT NULL CHECK(reserved_micros>=0),
  price_revision text, refunded boolean NOT NULL DEFAULT false
);
CREATE INDEX reservation_owner ON studio.reservations(owner);
CREATE TABLE studio.turns (
  owner uuid REFERENCES studio.owners ON DELETE CASCADE, id uuid, lease uuid NOT NULL, request_hash text NOT NULL,
  project uuid NOT NULL REFERENCES studio.projects ON DELETE CASCADE, thread uuid NOT NULL,
  expires timestamptz NOT NULL, state text NOT NULL CHECK(state IN ('pending','complete','interrupted')),
  PRIMARY KEY(owner,id)
);
CREATE INDEX thread_lease ON studio.turns(owner,thread,expires) WHERE state='pending';
CREATE INDEX project_turns ON studio.turns(project);
CREATE TABLE studio.openings (
  owner uuid REFERENCES studio.owners ON DELETE CASCADE, digest text, expires timestamptz NOT NULL,
  PRIMARY KEY(owner,digest)
);
CREATE INDEX opening_expiry ON studio.openings(expires);
CREATE TABLE studio.limits (
  key text PRIMARY KEY, hits integer NOT NULL, expires timestamptz NOT NULL
);
CREATE INDEX limit_expiry ON studio.limits(expires);
