DROP TABLE IF EXISTS cover_test_legacy_storage CASCADE;
DROP TABLE IF EXISTS cover_test_legacy_shelf_docs CASCADE;
DROP TABLE IF EXISTS cover_test_reservations CASCADE;
DROP TABLE IF EXISTS cover_test_pointers CASCADE;
DROP FUNCTION IF EXISTS cover_test_guard_legacy_write() CASCADE;
DROP FUNCTION IF EXISTS cover_test_reserve(uuid,text) CASCADE;
DROP FUNCTION IF EXISTS cover_test_publish(uuid,text,text) CASCADE;
DROP FUNCTION IF EXISTS cover_test_lock_key(uuid,text) CASCADE;

CREATE TABLE cover_test_reservations(owner_id uuid NOT NULL,cover_key text NOT NULL,PRIMARY KEY(owner_id,cover_key));
CREATE TABLE cover_test_pointers(owner_id uuid NOT NULL,cover_key text NOT NULL,revision text NOT NULL,PRIMARY KEY(owner_id,cover_key));
CREATE TABLE cover_test_legacy_storage(owner_id uuid NOT NULL,cover_key text NOT NULL,payload text NOT NULL,PRIMARY KEY(owner_id,cover_key));
CREATE TABLE cover_test_legacy_shelf_docs(owner_id uuid NOT NULL,cover_key text NOT NULL,payload text NOT NULL,PRIMARY KEY(owner_id,cover_key));

CREATE FUNCTION cover_test_lock_key(p_owner uuid,p_key text) RETURNS bigint
LANGUAGE sql IMMUTABLE STRICT
AS $$ SELECT hashtextextended(p_owner::text || ':' || p_key,0) $$;

CREATE FUNCTION cover_test_guard_legacy_write() RETURNS trigger
LANGUAGE plpgsql VOLATILE AS $$
DECLARE v_owner uuid; v_key text;
BEGIN
  IF TG_OP='DELETE' THEN v_owner:=OLD.owner_id; v_key:=OLD.cover_key;
  ELSE v_owner:=NEW.owner_id; v_key:=NEW.cover_key; END IF;
  IF TG_OP='UPDATE' AND (NEW.owner_id IS DISTINCT FROM OLD.owner_id OR NEW.cover_key IS DISTINCT FROM OLD.cover_key) THEN
    RAISE EXCEPTION 'legacy cover identity is immutable in this test harness';
  END IF;
  -- Separate statement: do not combine lock acquisition with the state check.
  PERFORM pg_advisory_xact_lock(cover_test_lock_key(v_owner,v_key));
  -- VOLATILE function: this subsequent query obtains a fresh snapshot after a lock wait.
  IF EXISTS(SELECT 1 FROM cover_test_reservations WHERE owner_id=v_owner AND cover_key=v_key)
     OR EXISTS(SELECT 1 FROM cover_test_pointers WHERE owner_id=v_owner AND cover_key=v_key) THEN
    RAISE EXCEPTION 'legacy cover path is reserved or versioned';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER cover_test_storage_guard BEFORE INSERT OR UPDATE OR DELETE ON cover_test_legacy_storage
FOR EACH ROW EXECUTE FUNCTION cover_test_guard_legacy_write();
CREATE TRIGGER cover_test_shelf_docs_guard BEFORE INSERT OR UPDATE OR DELETE ON cover_test_legacy_shelf_docs
FOR EACH ROW EXECUTE FUNCTION cover_test_guard_legacy_write();

CREATE FUNCTION cover_test_reserve(p_owner uuid,p_key text) RETURNS boolean
LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(cover_test_lock_key(p_owner,p_key));
  IF EXISTS(SELECT 1 FROM cover_test_reservations WHERE owner_id=p_owner AND cover_key=p_key)
     OR EXISTS(SELECT 1 FROM cover_test_pointers WHERE owner_id=p_owner AND cover_key=p_key) THEN
    RETURN false;
  END IF;
  INSERT INTO cover_test_reservations(owner_id,cover_key) VALUES(p_owner,p_key);
  RETURN true;
END;
$$;

CREATE FUNCTION cover_test_publish(p_owner uuid,p_key text,p_revision text) RETURNS boolean
LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(cover_test_lock_key(p_owner,p_key));
  IF NOT EXISTS(SELECT 1 FROM cover_test_reservations WHERE owner_id=p_owner AND cover_key=p_key) THEN
    RAISE EXCEPTION 'cover reservation is missing';
  END IF;
  INSERT INTO cover_test_pointers(owner_id,cover_key,revision) VALUES(p_owner,p_key,p_revision);
  DELETE FROM cover_test_reservations WHERE owner_id=p_owner AND cover_key=p_key;
  RETURN true;
END;
$$;
