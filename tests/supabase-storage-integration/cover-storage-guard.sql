-- Disposable local Supabase Storage/PostgREST integration fixture.
-- Applied only to the local stack created by GitHub Actions; never to a hosted project.
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

CREATE TABLE private.cover_migration_reservations (
  owner_id uuid NOT NULL,
  cover_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, cover_key)
);
ALTER TABLE private.cover_migration_reservations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON private.cover_migration_reservations TO authenticated;
GRANT SELECT ON private.cover_migration_reservations TO service_role;

CREATE POLICY cover_migration_reservations_select_own
ON private.cover_migration_reservations
FOR SELECT TO authenticated
USING (owner_id = (SELECT auth.uid()));

CREATE POLICY cover_migration_reservations_insert_own
ON private.cover_migration_reservations
FOR INSERT TO authenticated
WITH CHECK (owner_id = (SELECT auth.uid()));

-- Local mirror of the live shelf_docs row shape. Both legacy cover/<key>
-- rows and versioned cover-state/<hex-key> pointers live in this table.
CREATE TABLE public.shelf_docs (
  user_id uuid NOT NULL,
  path text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, path)
);
ALTER TABLE public.shelf_docs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shelf_docs TO authenticated;
GRANT SELECT ON public.shelf_docs TO service_role;

CREATE POLICY local_test_shelf_docs_own
ON public.shelf_docs
FOR ALL TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (user_id = (SELECT auth.uid()));

-- Mirror the live project's pre-existing timestamp trigger. The reservation
-- guard name sorts before shelf_touch; both BEFORE UPDATE triggers must coexist.
CREATE OR REPLACE FUNCTION public.shelf_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $touch$
BEGIN
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$touch$;

CREATE TRIGGER shelf_touch
BEFORE UPDATE ON public.shelf_docs
FOR EACH ROW
EXECUTE FUNCTION public.shelf_touch();

CREATE OR REPLACE FUNCTION public.reserve_cover_migration(p_cover_key text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $func$
DECLARE
  v_owner uuid := auth.uid();
  v_pointer_path text;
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
    RETURN false;
  END IF;

  INSERT INTO private.cover_migration_reservations(owner_id, cover_key)
  VALUES (v_owner, p_cover_key);
  RETURN true;
END;
$func$;
GRANT EXECUTE ON FUNCTION public.reserve_cover_migration(text) TO authenticated;

-- Test-only service-role publication RPC. It writes the same
-- cover-state/<hex-key> shelf_docs row used by the application and removes the
-- reservation in one transaction under the same per-cover advisory lock.
CREATE OR REPLACE FUNCTION public.publish_cover_pointer(p_owner uuid, p_cover_key text)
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
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_owner::text || ':' || p_cover_key, 0)
  );

  IF NOT EXISTS (
    SELECT 1 FROM private.cover_migration_reservations
    WHERE owner_id = p_owner AND cover_key = p_cover_key
  ) THEN
    RAISE EXCEPTION 'cover migration reservation is required';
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
  WHERE owner_id = p_owner AND cover_key = p_cover_key;

  RETURN true;
END;
$publish$;
GRANT EXECUTE ON FUNCTION public.publish_cover_pointer(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_legacy_cover_storage_write()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $storage_guard$
DECLARE
  old_owner uuid;
  old_path_key text;
  old_key text;
  new_owner uuid;
  new_path_key text;
  new_key text;
  old_lock bigint;
  new_lock bigint;
BEGIN
  -- Storage object names carry hex(UTF-8 logical key). Decode before taking
  -- the lock or checking the reservation; pointer paths retain the hex form.
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.bucket_id = 'covers' THEN
    old_owner := pg_catalog.split_part(OLD.name, '/', 1)::uuid;
    old_path_key := pg_catalog.split_part(OLD.name, '/', 2);
    IF old_path_key = ''
       OR pg_catalog.split_part(OLD.name, '/', 3) <> ''
       OR old_path_key !~ '^(?:[0-9a-f]{2})+$' THEN
      RAISE EXCEPTION 'unexpected legacy cover object path';
    END IF;
    old_key := pg_catalog.convert_from(pg_catalog.decode(old_path_key, 'hex'), 'UTF8');
    IF old_key = '' THEN
      RAISE EXCEPTION 'empty legacy cover key';
    END IF;
    old_lock := pg_catalog.hashtextextended(old_owner::text || ':' || old_key, 0);
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.bucket_id = 'covers' THEN
    new_owner := pg_catalog.split_part(NEW.name, '/', 1)::uuid;
    new_path_key := pg_catalog.split_part(NEW.name, '/', 2);
    IF new_path_key = ''
       OR pg_catalog.split_part(NEW.name, '/', 3) <> ''
       OR new_path_key !~ '^(?:[0-9a-f]{2})+$' THEN
      RAISE EXCEPTION 'unexpected legacy cover object path';
    END IF;
    new_key := pg_catalog.convert_from(pg_catalog.decode(new_path_key, 'hex'), 'UTF8');
    IF new_key = '' THEN
      RAISE EXCEPTION 'empty legacy cover key';
    END IF;
    new_lock := pg_catalog.hashtextextended(new_owner::text || ':' || new_key, 0);
  END IF;

  IF old_lock IS NOT NULL AND new_lock IS NOT NULL AND old_lock <> new_lock THEN
    IF old_lock < new_lock THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(old_lock);
      PERFORM pg_catalog.pg_advisory_xact_lock(new_lock);
    ELSE
      PERFORM pg_catalog.pg_advisory_xact_lock(new_lock);
      PERFORM pg_catalog.pg_advisory_xact_lock(old_lock);
    END IF;
  ELSIF old_lock IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(old_lock);
  ELSIF new_lock IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(new_lock);
  END IF;

  IF old_owner IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM private.cover_migration_reservations
      WHERE owner_id = old_owner AND cover_key = old_key
    ) OR EXISTS (
      SELECT 1 FROM public.shelf_docs
      WHERE user_id = old_owner AND path = 'cover-state/' || old_path_key
    )
  ) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;

  IF new_owner IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM private.cover_migration_reservations
      WHERE owner_id = new_owner AND cover_key = new_key
    ) OR EXISTS (
      SELECT 1 FROM public.shelf_docs
      WHERE user_id = new_owner AND path = 'cover-state/' || new_path_key
    )
  ) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$storage_guard$;
GRANT EXECUTE ON FUNCTION public.guard_legacy_cover_storage_write() TO service_role;
-- Storage permission probes use a transaction that is deliberately rolled
-- back. A BEFORE trigger would reject the probe itself. Deferring this guard
-- lets probes roll back, while real metadata writes are checked at commit.
DROP TRIGGER IF EXISTS manhwa_shelf_cover_reservation_guard ON storage.objects;
CREATE CONSTRAINT TRIGGER manhwa_shelf_cover_reservation_guard
AFTER INSERT OR UPDATE OR DELETE ON storage.objects
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION public.guard_legacy_cover_storage_write();

CREATE OR REPLACE FUNCTION public.guard_legacy_cover_shelf_doc_write()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $shelf_guard$
DECLARE
  old_owner uuid;
  old_key text;
  new_owner uuid;
  new_key text;
  old_lock bigint;
  new_lock bigint;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.path LIKE 'cover/%' THEN
    old_owner := OLD.user_id;
    old_key := pg_catalog.substr(OLD.path, 7);
    IF old_key = '' OR pg_catalog.strpos(old_key, '/') > 0 THEN
      RAISE EXCEPTION 'unexpected legacy shelf_docs cover path';
    END IF;
    old_lock := pg_catalog.hashtextextended(old_owner::text || ':' || old_key, 0);
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.path LIKE 'cover/%' THEN
    new_owner := NEW.user_id;
    new_key := pg_catalog.substr(NEW.path, 7);
    IF new_key = '' OR pg_catalog.strpos(new_key, '/') > 0 THEN
      RAISE EXCEPTION 'unexpected legacy shelf_docs cover path';
    END IF;
    new_lock := pg_catalog.hashtextextended(new_owner::text || ':' || new_key, 0);
  END IF;

  IF old_lock IS NOT NULL AND new_lock IS NOT NULL AND old_lock <> new_lock THEN
    IF old_lock < new_lock THEN
      PERFORM pg_catalog.pg_advisory_xact_lock(old_lock);
      PERFORM pg_catalog.pg_advisory_xact_lock(new_lock);
    ELSE
      PERFORM pg_catalog.pg_advisory_xact_lock(new_lock);
      PERFORM pg_catalog.pg_advisory_xact_lock(old_lock);
    END IF;
  ELSIF old_lock IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(old_lock);
  ELSIF new_lock IS NOT NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(new_lock);
  END IF;

  IF old_owner IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM private.cover_migration_reservations
      WHERE owner_id = old_owner AND cover_key = old_key
    ) OR EXISTS (
      SELECT 1 FROM public.shelf_docs
      WHERE user_id = old_owner
        AND path = 'cover-state/' || pg_catalog.encode(pg_catalog.convert_to(old_key, 'UTF8'), 'hex')
    )
  ) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;

  IF new_owner IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM private.cover_migration_reservations
      WHERE owner_id = new_owner AND cover_key = new_key
    ) OR EXISTS (
      SELECT 1 FROM public.shelf_docs
      WHERE user_id = new_owner
        AND path = 'cover-state/' || pg_catalog.encode(pg_catalog.convert_to(new_key, 'UTF8'), 'hex')
    )
  ) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$shelf_guard$;
GRANT EXECUTE ON FUNCTION public.guard_legacy_cover_shelf_doc_write() TO authenticated;

CREATE TRIGGER manhwa_shelf_docs_cover_reservation_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.shelf_docs
FOR EACH ROW
EXECUTE FUNCTION public.guard_legacy_cover_shelf_doc_write();

CREATE POLICY local_test_own_covers_read
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'covers'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

CREATE POLICY local_test_own_covers_add
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'covers'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

CREATE POLICY local_test_own_covers_change
ON storage.objects FOR UPDATE TO authenticated
USING (
  bucket_id = 'covers'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
)
WITH CHECK (
  bucket_id = 'covers'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);

CREATE POLICY local_test_own_covers_remove
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'covers'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
);
