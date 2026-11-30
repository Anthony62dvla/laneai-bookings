#!/usr/bin/env bash
# Runs the database tests against a local Postgres (PGHOST/PGPORT/PGUSER), using a stub of Supabase's auth schema.
set -euo pipefail
cd "$(dirname "$0")/../.."
P="psql -q -v ON_ERROR_STOP=1"
$P -c "drop database if exists lane_test" -c "create database lane_test"
$P -d lane_test -f supabase/test/stub_supabase.sql
for f in supabase/migrations/*.sql; do $P -d lane_test -f "$f" >/dev/null; done
psql -q -d lane_test -f supabase/test/test.sql
psql -q -At -d lane_test -f supabase/test/test_reminders.sql
psql -q -At -d lane_test -f supabase/test/test_self_serve.sql
psql -q -At -d lane_test -f supabase/test/test_mobile.sql
psql -q -At -d lane_test -f supabase/test/test_ai.sql
psql -q -At -d lane_test -f supabase/test/test_followups.sql
