-- Test-only reservation lease and takeover protocol.
-- This migration runs only in the disposable local Supabase integration stack.
ALTER TABLE private.cover_migration_reservations
  ADD COLUMN reservation_token uuid NOT NULL DEFAULT pg_catalog.gen_random_uuid(),
  ADD COLUMN lease_expires_at timestamptz NOT NULL DEFAULT (pg_catalog.now() + interval '5 minutes'),
  ADD COLUMN attempt integer NOT NULL DEFAULT 1,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT pg_catalog.now();

GRANT UPDATE ON private.cover_migration_reservations TO authenticated;
CREATE POLICY cover_migration_reservations_update_own
ON private.cover_migration_reservations
FOR UPDATE TO authenticated
USING (owner_id = (SELECT auth.uid()))
WITH CHECK (owner_id = (SELECT auth.uid()));

DROP FUNCTION public.reserve_cover_migration(text);
CREATE FUNCTION public.reserve_cover_migration(p_cover_key text)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $reserve$
DECLARE
  v_owner uuid := auth.uid();
  v_pointer_path text;
  v_token uuid;
BEGIN
  IF v_owner IS NULL OR p_cover_key IS NULL OR p_cover_key = '' THEN
    RAISE EXCEPTION 'authenticated owner and cover key are required';
  END IF;

  v_pointer_path := 'cover-state/' || pg_catalog.encode(pg_catalog.convert_to(p_cover_key, 'UTF8'), 'hex');
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_owner::text || ':' || p_cover_key, 0)
  );

  IF EXISTS (
    SELECT 1 FROM private.cover_migration_reservations
    WHERE owner_id = v_owner AND cover_key = p_cover_key
  ) OR EXISTS (
    SELECT 1 FROM public.shelf_docs
    WHERE user_id = v_owner AND path = v_pointer_path
  ) THEN
    RETURN NULL;
  END IF;

  INSERT INTO private.cover_migration_reservations(owner_id, cover_key)
  VALUES (v_owner, p_cover_key)
  RETURNING reservation_token INTO v_token;

  RETURN v_token;
END;
$reserve$;
REVOKE ALL ON FUNCTION public.reserve_cover_migration(text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.reserve_cover_migration(text) TO authenticated;

CREATE FUNCTION public.takeover_cover_migration(p_cover_key text, p_expected_token uuid)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $takeover$
DECLARE
  v_owner uuid := auth.uid();
  v_current_token uuid;
  v_lease_expires_at timestamptz;
  v_new_token uuid;
BEGIN
  IF v_owner IS NULL OR p_cover_key IS NULL OR p_cover_key = '' OR p_expected_token IS NULL THEN
    RAISE EXCEPTION 'authenticated owner, cover key and expected token are required';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_owner::text || ':' || p_cover_key, 0)
  );

  SELECT reservation_token, lease_expires_at
  INTO v_current_token, v_lease_expires_at
  FROM private.cover_migration_reservations
  WHERE owner_id = v_owner AND cover_key = p_cover_key
  FOR UPDATE;

  IF NOT FOUND
     OR v_current_token IS DISTINCT FROM p_expected_token
     OR v_lease_expires_at > pg_catalog.now() THEN
    RETURN NULL;
  END IF;

  UPDATE private.cover_migration_reservations
  SET reservation_token = pg_catalog.gen_random_uuid(),
      lease_expires_at = pg_catalog.now() + interval '5 minutes',
      attempt = attempt + 1,
      updated_at = pg_catalog.now()
  WHERE owner_id = v_owner AND cover_key = p_cover_key
  RETURNING reservation_token INTO v_new_token;

  RETURN v_new_token;
END;
$takeover$;
REVOKE ALL ON FUNCTION public.takeover_cover_migration(text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.takeover_cover_migration(text, uuid) TO authenticated;

-- This RPC exists only to make lease-expiry behaviour deterministic in CI.
-- It never deletes the marker; expiry must not re-enable legacy writes.
CREATE FUNCTION public.expire_cover_migration_for_test(p_owner uuid, p_cover_key text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $expire$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_owner::text || ':' || p_cover_key, 0)
  );

  UPDATE private.cover_migration_reservations
  SET lease_expires_at = pg_catalog.now() - interval '1 second',
      updated_at = pg_catalog.now()
  WHERE owner_id = p_owner AND cover_key = p_cover_key;

  RETURN FOUND;
END;
$expire$;
REVOKE ALL ON FUNCTION public.expire_cover_migration_for_test(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_cover_migration_for_test(uuid, text) TO service_role;

DROP FUNCTION public.publish_cover_pointer(uuid, text);
CREATE FUNCTION public.publish_cover_pointer(p_owner uuid, p_cover_key text, p_reservation_token uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $publish$
DECLARE
  v_hex_key text;
  v_fingerprint text := 'sha256:' || pg_catalog.repeat('a', 64);
  v_object_path text;
  v_deleted integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_owner::text || ':' || p_cover_key, 0)
  );

  IF NOT EXISTS (
    SELECT 1 FROM private.cover_migration_reservations
    WHERE owner_id = p_owner
      AND cover_key = p_cover_key
      AND reservation_token = p_reservation_token
  ) THEN
    RETURN false;
  END IF;

  v_hex_key := pg_catalog.encode(pg_catalog.convert_to(p_cover_key, 'UTF8'), 'hex');
  v_object_path := p_owner::text || '/' || v_hex_key || '/1-' || pg_catalog.substr(v_fingerprint, 8) || '.bin';

  INSERT INTO public.shelf_docs(user_id, path, data, updated_at)
  VALUES (
    p_owner,
    'cover-state/' || v_hex_key,
    pg_catalog.jsonb_build_object(
      'version', 1,
      'key', p_cover_key,
      'revision', 1,
      'fingerprint', v_fingerprint,
      'objectPath', v_object_path
    ),
    pg_catalog.now()
  );

  DELETE FROM private.cover_migration_reservations
  WHERE owner_id = p_owner
    AND cover_key = p_cover_key
    AND reservation_token = p_reservation_token;

  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted <> 1 THEN
    RAISE EXCEPTION 'reservation token changed during pointer publication';
  END IF;

  RETURN true;
END;
$publish$;
REVOKE ALL ON FUNCTION public.publish_cover_pointer(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.publish_cover_pointer(uuid, text, uuid) TO service_role;


-- A live worker may extend its lease only while its token is current and the
-- lease has not already expired. Expired leases must use the takeover path.
CREATE FUNCTION public.renew_cover_migration(p_cover_key text, p_reservation_token uuid)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $renew$
DECLARE
  v_owner uuid := auth.uid();
BEGIN
  IF v_owner IS NULL OR p_cover_key IS NULL OR p_cover_key = '' OR p_reservation_token IS NULL THEN
    RAISE EXCEPTION 'authenticated owner, cover key and reservation token are required';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_owner::text || ':' || p_cover_key, 0)
  );

  UPDATE private.cover_migration_reservations
  SET lease_expires_at = pg_catalog.now() + interval '5 minutes',
      updated_at = pg_catalog.now()
  WHERE owner_id = v_owner
    AND cover_key = p_cover_key
    AND reservation_token = p_reservation_token
    AND lease_expires_at > pg_catalog.now();

  RETURN FOUND;
END;
$renew$;
REVOKE ALL ON FUNCTION public.renew_cover_migration(text, uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.renew_cover_migration(text, uuid) TO authenticated;
