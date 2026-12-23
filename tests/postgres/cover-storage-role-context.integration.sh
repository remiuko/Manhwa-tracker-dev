#!/usr/bin/env bash
set -euo pipefail
LOG_DIR="$(mktemp -d)"
trap 'rm -rf "$LOG_DIR"' EXIT
psql -X -v ON_ERROR_STOP=1 -f tests/postgres/cover-storage-role-context.sql

expect_rejected(){
  local label="$1" sql="$2"
  if psql -X -v ON_ERROR_STOP=1 -c "$sql" >"$LOG_DIR/rejected.log" 2>&1; then
    echo "Expected rejection: $label" >&2
    exit 1
  fi
  grep -q 'legacy cover path is reserved or versioned' "$LOG_DIR/rejected.log"
}
expect_rejected "Storage write for reserved owner/key" \
  "SET ROLE service_role; INSERT INTO storage_sim.objects(bucket_id,name,owner,owner_id)
   VALUES('covers','00000000-0000-0000-0000-000000000001/72657365727665642d6b6579',
   '00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001')"

psql -X -v ON_ERROR_STOP=1 -Atq -c "SET ROLE service_role; SELECT count(*) FROM public.cover_role_test_reservations WHERE owner_id='00000000-0000-0000-0000-000000000001' AND cover_key='reserved-key';" | grep -qx '1'

# authenticated sees only its own marker; same logical key for another user is not blocked.
psql -X -v ON_ERROR_STOP=1 -c "BEGIN; SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
INSERT INTO public.cover_role_test_shelf_docs(user_id,path,data)
VALUES('00000000-0000-0000-0000-000000000002','cover/reserved-key','{}');
COMMIT;" >/dev/null

expect_rejected "shelf_docs write for own reserved owner/key" \
  "BEGIN; SET LOCAL ROLE authenticated;
   SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
   INSERT INTO public.cover_role_test_shelf_docs(user_id,path,data)
   VALUES('00000000-0000-0000-0000-000000000001','cover/reserved-key','{}');
   COMMIT;"

psql -X -v ON_ERROR_STOP=1 -c "DO \$\$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.cover_role_test_trigger_context
   WHERE channel='shelf_docs' AND executed_as='authenticated'
     AND jwt_sub='00000000-0000-0000-0000-000000000002') THEN
   RAISE EXCEPTION 'shelf_docs trigger context did not preserve authenticated subject';
 END IF;
END \$\$;"

echo "Supabase-style Storage/authenticated trigger-role tests passed."
