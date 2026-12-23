#!/usr/bin/env bash
set -euo pipefail
OWNER='00000000-0000-0000-0000-000000000001'
OTHER='00000000-0000-0000-0000-000000000002'
LOG_DIR="$(mktemp -d)"
trap 'rm -rf "$LOG_DIR"' EXIT
psql -X -v ON_ERROR_STOP=1 -f tests/postgres/cover-reservation-schema.sql

wait_for_advisory_wait(){
  local app="$1"
  for _ in $(seq 1 80); do
    local count
    count="$(psql -X -Atq -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='${app}' AND wait_event='advisory'")"
    if [[ "$count" == "1" ]]; then return 0; fi
    sleep 0.1
  done
  echo "Timed out waiting for ${app} to block on the advisory lock." >&2
  return 1
}
reservation_first(){
  local table="$1" app="$2" key="$3"
  PGAPPNAME="reservation-first-${app}" psql -X -v ON_ERROR_STOP=1 -c \
    "BEGIN; SELECT cover_test_reserve('${OWNER}','${key}'); SELECT pg_sleep(3); COMMIT;" >"$LOG_DIR/reserver-${app}.log" 2>&1 &
  local reserver_pid=$!
  sleep 0.35
  PGAPPNAME="legacy-blocked-${app}" psql -X -v ON_ERROR_STOP=1 -c \
    "INSERT INTO ${table}(owner_id,cover_key,payload) VALUES('${OWNER}','${key}','stale-client');" >"$LOG_DIR/legacy-${app}.log" 2>&1 &
  local legacy_pid=$!
  wait_for_advisory_wait "legacy-blocked-${app}"
  wait "$reserver_pid"
  if wait "$legacy_pid"; then echo "Expected stale write to be rejected." >&2; return 1; fi
  grep -q 'legacy cover path is reserved or versioned' "$LOG_DIR/legacy-${app}.log"
}
legacy_first(){
  local table="$1" app="$2" key="$3"
  PGAPPNAME="legacy-first-${app}" psql -X -v ON_ERROR_STOP=1 -c \
    "BEGIN; INSERT INTO ${table}(owner_id,cover_key,payload) VALUES('${OWNER}','${key}','first-writer'); SELECT pg_sleep(3); COMMIT;" >"$LOG_DIR/legacy-first-${app}.log" 2>&1 &
  local legacy_pid=$!
  sleep 0.35
  PGAPPNAME="reservation-blocked-${app}" psql -X -v ON_ERROR_STOP=1 -c \
    "BEGIN; SELECT cover_test_reserve('${OWNER}','${key}'); COMMIT;" >"$LOG_DIR/reserver-after-${app}.log" 2>&1 &
  local reserver_pid=$!
  wait_for_advisory_wait "reservation-blocked-${app}"
  wait "$legacy_pid"
  wait "$reserver_pid"
  psql -X -v ON_ERROR_STOP=1 -c "DO \$\$ BEGIN
    IF NOT EXISTS(SELECT 1 FROM ${table} WHERE owner_id='${OWNER}' AND cover_key='${key}' AND payload='first-writer') THEN
      RAISE EXCEPTION 'first legacy write was not preserved';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM cover_test_reservations WHERE owner_id='${OWNER}' AND cover_key='${key}') THEN
      RAISE EXCEPTION 'reservation was not created after legacy commit';
    END IF;
  END \$\$;"
}
reservation_first cover_test_legacy_storage storage reservation-first-storage
reservation_first cover_test_legacy_shelf_docs shelf reservation-first-shelf
legacy_first cover_test_legacy_storage storage legacy-first-storage
legacy_first cover_test_legacy_shelf_docs shelf legacy-first-shelf

# Same logical key under a different owner remains independent.
psql -X -v ON_ERROR_STOP=1 -c "INSERT INTO cover_test_legacy_storage(owner_id,cover_key,payload)
VALUES('${OTHER}','reservation-first-storage','other-account');"

# UPDATE and DELETE are guarded as well as INSERT.
psql -X -v ON_ERROR_STOP=1 -c "INSERT INTO cover_test_legacy_storage VALUES('${OWNER}','guard-update-delete','before');
INSERT INTO cover_test_legacy_shelf_docs VALUES('${OWNER}','guard-update-delete','before');
SELECT cover_test_reserve('${OWNER}','guard-update-delete');"
for operation in \
  "UPDATE cover_test_legacy_storage SET payload='after' WHERE owner_id='${OWNER}' AND cover_key='guard-update-delete'" \
  "DELETE FROM cover_test_legacy_storage WHERE owner_id='${OWNER}' AND cover_key='guard-update-delete'" \
  "UPDATE cover_test_legacy_shelf_docs SET payload='after' WHERE owner_id='${OWNER}' AND cover_key='guard-update-delete'" \
  "DELETE FROM cover_test_legacy_shelf_docs WHERE owner_id='${OWNER}' AND cover_key='guard-update-delete'"; do
  if psql -X -v ON_ERROR_STOP=1 -c "$operation" >"$LOG_DIR/mutation.log" 2>&1; then
    echo "Expected guarded legacy mutation to fail: $operation" >&2; exit 1
  fi
  grep -q 'legacy cover path is reserved or versioned' "$LOG_DIR/mutation.log"
done

# An interrupted migration leaves its committed reservation marker fail-closed.
if psql -X -v ON_ERROR_STOP=1 -c "INSERT INTO cover_test_legacy_storage VALUES('${OWNER}','guard-update-delete','late-client');" >"$LOG_DIR/interrupted.log" 2>&1; then
  echo "Expected committed reservation marker to reject late legacy write." >&2; exit 1
fi

# Pointer publication and marker release are atomic within the same transaction.
psql -X -v ON_ERROR_STOP=1 -c "BEGIN; SELECT cover_test_publish('${OWNER}','legacy-first-storage','revision-1'); ROLLBACK;"
psql -X -v ON_ERROR_STOP=1 -c "DO \$\$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM cover_test_reservations WHERE owner_id='${OWNER}' AND cover_key='legacy-first-storage') THEN
    RAISE EXCEPTION 'rollback did not preserve marker';
  END IF;
  IF EXISTS(SELECT 1 FROM cover_test_pointers WHERE owner_id='${OWNER}' AND cover_key='legacy-first-storage') THEN
    RAISE EXCEPTION 'rollback left a pointer';
  END IF;
END \$\$;"
psql -X -v ON_ERROR_STOP=1 -c "SELECT cover_test_publish('${OWNER}','legacy-first-storage','revision-1');"
psql -X -v ON_ERROR_STOP=1 -c "DO \$\$ BEGIN
  IF EXISTS(SELECT 1 FROM cover_test_reservations WHERE owner_id='${OWNER}' AND cover_key='legacy-first-storage') THEN
    RAISE EXCEPTION 'successful publish did not clear marker';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM cover_test_pointers WHERE owner_id='${OWNER}' AND cover_key='legacy-first-storage' AND revision='revision-1') THEN
    RAISE EXCEPTION 'successful publish did not retain pointer';
  END IF;
END \$\$;"
echo "PostgreSQL cover reservation integration tests passed."
