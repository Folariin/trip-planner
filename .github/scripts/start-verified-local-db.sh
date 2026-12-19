#!/usr/bin/env bash
set -euo pipefail

# The runner starts empty. Apply the original 19 migrations first so a genuine
# pre-W1 trip exercises the migration. Restore every staged migration on exit.
staged=$(mktemp -d)
restore_migrations() {
  local migration
  for migration in "$staged"/*.sql; do
    [[ -f "$migration" ]] || continue
    mv -- "$migration" supabase/migrations/
  done
  rmdir "$staged"
}
trap restore_migrations EXIT
for migration in supabase/migrations/*.sql; do
  filename=${migration##*/}
  if [[ "${filename%%_*}" -ge 20261224000000 ]]; then
    mv -- "$migration" "$staged/"
  fi
done
supabase start -x studio,postgres-meta,mailpit,storage-api,imgproxy,logflare,vector,supavisor,edge-runtime
db=$(docker ps --format '{{.Names}}' | grep '^supabase_db_')
sql() { docker exec -i "$db" psql -U postgres -Atq -v ON_ERROR_STOP=1; }
test "$(sql <<< 'select count(*) from supabase_migrations.schema_migrations')" = 19
sql <<'SQL'
insert into auth.users(id) values ('528e2500-0000-4000-8000-000000000001');
insert into public.profiles(id, display_name) values ('528e2500-0000-4000-8000-000000000001','Upgrade fixture');
insert into public.trips(id, created_by, name)
  values ('528e2500-0000-4000-8000-000000000002', '528e2500-0000-4000-8000-000000000001', 'Existing upgrade fixture');
SQL
restore_migrations
trap - EXIT
supabase migration up --local
test "$(sql <<'SQL'
select concat(t.name, ':', m.role, ':', m.status, ':',
  has_any_column_privilege('authenticated', 'public.trips', 'INSERT')::text)
from public.trips t join public.trip_members m on m.trip_id = t.id and m.user_id = t.created_by
where t.id = '528e2500-0000-4000-8000-000000000002';
SQL
)" = 'Existing upgrade fixture:organizer:active:false'
sql <<'SQL'
delete from public.trips where id = '528e2500-0000-4000-8000-000000000002';
delete from auth.users where id = '528e2500-0000-4000-8000-000000000001';
SQL
echo 'PASS upgrade from 19 migrations preserves the existing trip and organizer and closes direct INSERT'
