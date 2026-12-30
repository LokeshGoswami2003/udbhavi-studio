-- Defence in depth for non-owner runtime connections. The second identity is
-- transaction-local and used only during an authorized guest transfer.
ALTER TABLE studio.projects ENABLE ROW LEVEL SECURITY;
CREATE POLICY project_owner ON studio.projects
  USING (owner = nullif(current_setting('studio.owner', true), '')::uuid
      OR owner = nullif(current_setting('studio.destination', true), '')::uuid);
ALTER TABLE studio.versions ENABLE ROW LEVEL SECURITY;
CREATE POLICY version_owner ON studio.versions
  USING (EXISTS (SELECT FROM studio.projects p WHERE p.id=project));

-- A worker can run this fixed batch without general read or delete privileges.
CREATE FUNCTION studio.sweep() RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT pg_try_advisory_xact_lock(372091,2) THEN RETURN false; END IF;
  DELETE FROM studio.owners WHERE id IN (SELECT id FROM studio.owners
    WHERE kind='guest' AND expires<=now() ORDER BY expires LIMIT 50 FOR UPDATE SKIP LOCKED)
    AND kind='guest' AND expires<=now();
  DELETE FROM studio_identity.sessions WHERE ctid IN (SELECT ctid FROM studio_identity.sessions
    WHERE expires<=now() ORDER BY expires LIMIT 500 FOR UPDATE SKIP LOCKED);
  DELETE FROM studio.limits WHERE ctid IN (SELECT ctid FROM studio.limits
    WHERE expires<=now() ORDER BY expires LIMIT 500 FOR UPDATE SKIP LOCKED);
  DELETE FROM studio.openings WHERE ctid IN (SELECT ctid FROM studio.openings
    WHERE expires<=now() ORDER BY expires LIMIT 500 FOR UPDATE SKIP LOCKED);
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION studio.sweep() FROM PUBLIC;
