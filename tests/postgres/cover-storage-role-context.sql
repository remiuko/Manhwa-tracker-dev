-- Disposable PostgreSQL simulation of Supabase Storage's two database identities.
-- This is not a Supabase Storage service integration test.
DO $roles$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='supabase_storage_admin') THEN
    CREATE ROLE supabase_storage_admin NOLOGIN;
  END IF;
END
$roles$;
ALTER ROLE service_role BYPASSRLS;

CREATE TABLE public.cover_role_test_reservations (
  owner_id uuid NOT NULL,
  cover_key text NOT NULL,
  PRIMARY KEY(owner_id,cover_key)
);
CREATE TABLE public.cover_role_test_pointers (
  owner_id uuid NOT NULL,
  cover_key text NOT NULL,
  revision text NOT NULL,
  PRIMARY KEY(owner_id,cover_key)
);
CREATE TABLE public.cover_role_test_trigger_context (
  channel text NOT NULL,
  executed_as text NOT NULL,
  jwt_sub text NOT NULL
);
ALTER TABLE public.cover_role_test_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cover_role_test_pointers ENABLE ROW LEVEL SECURITY;
CREATE POLICY cover_role_test_reservations_select_own ON public.cover_role_test_reservations
  FOR SELECT TO authenticated
  USING (owner_id::text = current_setting('request.jwt.claim.sub',true));
CREATE POLICY cover_role_test_reservations_insert_own ON public.cover_role_test_reservations
  FOR INSERT TO authenticated
  WITH CHECK (owner_id::text = current_setting('request.jwt.claim.sub',true));
CREATE POLICY cover_role_test_pointers_select_own ON public.cover_role_test_pointers
  FOR SELECT TO authenticated
  USING (owner_id::text = current_setting('request.jwt.claim.sub',true));
GRANT SELECT,INSERT ON public.cover_role_test_reservations TO authenticated;
GRANT SELECT ON public.cover_role_test_pointers TO authenticated;
GRANT SELECT ON public.cover_role_test_reservations,public.cover_role_test_pointers TO service_role;
GRANT INSERT ON public.cover_role_test_trigger_context TO service_role,authenticated;

CREATE FUNCTION public.cover_role_test_lock_key(p_owner uuid,p_key text)
RETURNS bigint LANGUAGE sql IMMUTABLE STRICT
AS $lock_key$ SELECT hashtextextended(p_owner::text || ':' || p_key,0) $lock_key$;

CREATE SCHEMA storage_sim AUTHORIZATION supabase_storage_admin;
CREATE TABLE storage_sim.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  name text NOT NULL,
  owner uuid,
  owner_id text
);
ALTER TABLE storage_sim.objects OWNER TO supabase_storage_admin;
GRANT USAGE ON SCHEMA storage_sim TO service_role, authenticated;
GRANT INSERT,UPDATE,DELETE ON storage_sim.objects TO service_role;
GRANT INSERT ON storage_sim.objects TO authenticated;
ALTER TABLE storage_sim.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY cover_role_test_storage_objects_own_insert ON storage_sim.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id='covers'
    AND split_part(name,'/',1)=current_setting('request.jwt.claim.sub',true)
  );
GRANT TRIGGER ON storage_sim.objects TO postgres;

CREATE FUNCTION public.cover_role_test_guard_storage()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog, public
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
  -- Storage metadata finalization is performed using its configured
  -- service role, not the caller's JWT identity.
  IF current_user NOT IN ('service_role','authenticated') THEN
    RAISE EXCEPTION 'unexpected Storage permission/metadata context: %',current_user;
  END IF;

  -- The Storage object path stores hex(UTF-8 logical key), unlike shelf_docs.
  IF TG_OP IN ('UPDATE','DELETE') AND OLD.bucket_id='covers' THEN
    old_owner := split_part(OLD.name,'/',1)::uuid;
    old_path_key := split_part(OLD.name,'/',2);
    IF old_path_key='' OR old_path_key ~ '[^0-9a-f]'
       OR length(old_path_key)%2<>0 OR split_part(OLD.name,'/',3)<>'' THEN
      RAISE EXCEPTION 'unexpected legacy cover object path';
    END IF;
    old_key := convert_from(decode(old_path_key,'hex'),'UTF8');
    IF old_key='' THEN RAISE EXCEPTION 'empty legacy cover key'; END IF;
    old_lock := public.cover_role_test_lock_key(old_owner,old_key);
  END IF;

  IF TG_OP IN ('INSERT','UPDATE') AND NEW.bucket_id='covers' THEN
    new_owner := split_part(NEW.name,'/',1)::uuid;
    new_path_key := split_part(NEW.name,'/',2);
    IF new_path_key='' OR new_path_key ~ '[^0-9a-f]'
       OR length(new_path_key)%2<>0 OR split_part(NEW.name,'/',3)<>'' THEN
      RAISE EXCEPTION 'unexpected legacy cover object path';
    END IF;
    new_key := convert_from(decode(new_path_key,'hex'),'UTF8');
    IF new_key='' THEN RAISE EXCEPTION 'empty legacy cover key'; END IF;
    new_lock := public.cover_role_test_lock_key(new_owner,new_key);
  END IF;

  IF old_lock IS NOT NULL AND new_lock IS NOT NULL AND old_lock<>new_lock THEN
    IF old_lock<new_lock THEN
      PERFORM pg_advisory_xact_lock(old_lock);
      PERFORM pg_advisory_xact_lock(new_lock);
    ELSE
      PERFORM pg_advisory_xact_lock(new_lock);
      PERFORM pg_advisory_xact_lock(old_lock);
    END IF;
  ELSIF old_lock IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(old_lock);
  ELSIF new_lock IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(new_lock);
  END IF;

  IF old_owner IS NOT NULL AND (
    EXISTS(SELECT 1 FROM public.cover_role_test_reservations WHERE owner_id=old_owner AND cover_key=old_key)
    OR EXISTS(SELECT 1 FROM public.cover_role_test_pointers WHERE owner_id=old_owner AND cover_key=old_key)
  ) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;
  IF new_owner IS NOT NULL AND (
    EXISTS(SELECT 1 FROM public.cover_role_test_reservations WHERE owner_id=new_owner AND cover_key=new_key)
    OR EXISTS(SELECT 1 FROM public.cover_role_test_pointers WHERE owner_id=new_owner AND cover_key=new_key)
  ) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;

  INSERT INTO public.cover_role_test_trigger_context(channel,executed_as,jwt_sub)
  VALUES('storage',current_user,coalesce(current_setting('request.jwt.claim.sub',true),''));
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$storage_guard$;
GRANT EXECUTE ON FUNCTION public.cover_role_test_guard_storage() TO service_role, authenticated;
CREATE TRIGGER cover_role_test_storage_role_guard
BEFORE INSERT OR UPDATE OR DELETE ON storage_sim.objects
FOR EACH ROW EXECUTE FUNCTION public.cover_role_test_guard_storage();

CREATE TABLE public.cover_role_test_shelf_docs (
  user_id uuid NOT NULL,
  path text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY(user_id,path)
);
ALTER TABLE public.cover_role_test_shelf_docs ENABLE ROW LEVEL SECURITY;
CREATE POLICY cover_role_test_shelf_docs_own ON public.cover_role_test_shelf_docs
  FOR ALL TO authenticated
  USING (user_id::text=current_setting('request.jwt.claim.sub',true))
  WITH CHECK (user_id::text=current_setting('request.jwt.claim.sub',true));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.cover_role_test_shelf_docs TO authenticated;

CREATE FUNCTION public.cover_role_test_guard_shelf_docs()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog, public
AS $shelf_guard$
DECLARE
  v_owner uuid;
  v_key text;
  v_path text;
BEGIN
  IF current_user<>'authenticated' THEN
    RAISE EXCEPTION 'expected authenticated shelf_docs context, got %',current_user;
  END IF;
  IF TG_OP='DELETE' THEN
    v_owner:=OLD.user_id;
    v_path:=OLD.path;
  ELSE
    v_owner:=NEW.user_id;
    v_path:=NEW.path;
  END IF;
  IF v_path NOT LIKE 'cover/%' THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  v_key:=split_part(v_path,'/',2);
  IF v_key='' OR split_part(v_path,'/',3)<>'' THEN
    RAISE EXCEPTION 'unexpected legacy shelf_docs cover path';
  END IF;
  PERFORM pg_advisory_xact_lock(public.cover_role_test_lock_key(v_owner,v_key));
  IF EXISTS(SELECT 1 FROM public.cover_role_test_reservations WHERE owner_id=v_owner AND cover_key=v_key)
     OR EXISTS(SELECT 1 FROM public.cover_role_test_pointers WHERE owner_id=v_owner AND cover_key=v_key) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;
  INSERT INTO public.cover_role_test_trigger_context(channel,executed_as,jwt_sub)
  VALUES('shelf_docs',current_user,coalesce(current_setting('request.jwt.claim.sub',true),''));
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$shelf_guard$;
GRANT EXECUTE ON FUNCTION public.cover_role_test_guard_shelf_docs() TO authenticated;
CREATE TRIGGER cover_role_test_shelf_docs_role_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.cover_role_test_shelf_docs
FOR EACH ROW EXECUTE FUNCTION public.cover_role_test_guard_shelf_docs();

INSERT INTO public.cover_role_test_reservations(owner_id,cover_key)
VALUES ('00000000-0000-0000-0000-000000000001','reserved-key');

-- A non-reserved Storage object and a same-key other-account object both
-- finalize as service_role, with no caller subject.
SET ROLE service_role;
INSERT INTO storage_sim.objects(bucket_id,name,owner,owner_id)
VALUES ('covers','00000000-0000-0000-0000-000000000002/667265652d6b6579',
        '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002');
INSERT INTO storage_sim.objects(bucket_id,name,owner,owner_id)
VALUES ('covers','00000000-0000-0000-0000-000000000002/72657365727665642d6b6579',
        '00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002');
RESET ROLE;

DO $context_check$
BEGIN
  IF NOT EXISTS(
    SELECT 1 FROM public.cover_role_test_trigger_context
    WHERE channel='storage' AND executed_as='service_role' AND jwt_sub=''
  ) THEN
    RAISE EXCEPTION 'Storage trigger context did not match service_role/no-sub expectation';
  END IF;
END
$context_check$;
