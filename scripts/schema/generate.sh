#!/usr/bin/env bash
# Writes e2e/support/schema.json: every column of every table and view the app can read, from a
# database with all migrations applied. The browser tests' stand in for Supabase refuses a column
# that is not in it, as the real database does (a screen once asked for a column that did not
# exist, and only staging said so). CI regenerates it and fails if it is out of date.
#
#   scripts/schema/generate.sh "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
set -euo pipefail
url="${1:?database address}"
psql "$url" -Atq -v ON_ERROR_STOP=1 <<'SQL' > e2e/support/schema.json
select coalesce(jsonb_pretty(jsonb_object_agg(t, cols order by t)), '{}')
from (
  select table_name as t, jsonb_agg(column_name order by column_name) as cols
  from information_schema.columns
  where table_schema = 'public'
  group by table_name
) x;
SQL
echo "Wrote e2e/support/schema.json"
