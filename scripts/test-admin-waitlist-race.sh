#!/usr/bin/env bash
# Race-tests voor de wachtlijst in de admin (tmc.admin_book_from_waitlist):
# echte psql-verbindingen die tegelijk toevoegen, promoveren en boeken. Alleen
# tegen een LOKALE database (supabase start in de worktree), nooit tegen
# productie.
#
# Gebruik:
#   scripts/test-admin-waitlist-race.sh <supabase_db_container>
#
# De fixtures moeten gecommit zijn (een tweede verbinding ziet geen
# ongecommitte rijen); ze worden vooraf en aan het eind altijd opgeruimd.
# tmc.events is append-only en houdt de events van eerdere runs vast: elke
# telling op events kijkt daarom alleen naar events sinds de start (RUN_START).
set -euo pipefail

C="${1:?geef de naam van de lokale db-container}"
psql_c() { docker exec -i "$C" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

cleanup() {
  psql_c <<'SQL' >/dev/null
delete from tmc.class_sessions where id::text like 'd8000000-%';
delete from tmc.class_types where id::text like 'c8000000-%';
delete from tmc.trainers where id::text like 'b8000000-%';
delete from auth.users where id::text like 'a8000000-%';
SQL
}
trap cleanup EXIT
cleanup
RUN_START=$(psql_c -c "select clock_timestamp()")

psql_c <<'SQL' >/dev/null
insert into tmc.class_pillars (code, name_nl, age_category, display_order)
values ('yoga_mobility', 'Yoga & Mobility', 'adult', 997) on conflict (code) do nothing;
insert into tmc.booking_settings (id) values ('singleton') on conflict (id) do nothing;
update tmc.booking_settings set booking_window_days = 28, waitlist_confirmation_minutes = 30;

-- 1 t/m 6 onbeperkt, 7 rittenkaart, 8 trainer, 9 admin.
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('a8000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'awr-' || n || '@test.invalid', '{"provider":"email","providers":["email"]}',
       json_build_object('first_name', 'AwRace' || n, 'last_name', 'Test')::jsonb, now(), now()
from generate_series(1, 9) as n;
update tmc.profiles set role = 'admin' where id = 'a8000000-0000-4000-8000-000000000009';
update tmc.profiles set role = 'trainer' where id = 'a8000000-0000-4000-8000-000000000008';
insert into tmc.memberships (profile_id, plan_type, price_per_cycle_cents, start_date, commit_end_date, status, age_category)
select ('a8000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       'all_inclusive', 10000, current_date - 30, current_date + 365, 'active', 'adult'
from generate_series(1, 6) as n;
insert into tmc.memberships (profile_id, plan_type, plan_variant, frequency_cap, covered_pillars, price_per_cycle_cents, start_date, commit_end_date, status, age_category, credits_total, credits_remaining)
values ('a8000000-0000-4000-8000-000000000007', 'ten_ride_card', 'ten_ride_card', null, '{}', 15000, current_date - 30, current_date + 365, 'active', 'adult', 10, 10);
insert into tmc.trainers (id, profile_id, display_name, slug, is_active)
values ('b8000000-0000-4000-8000-000000000001', 'a8000000-0000-4000-8000-000000000008', 'AWR Trainer', 'awr-trainer', true);
insert into tmc.class_types (id, slug, name, pillar, age_category, default_capacity)
values ('c8000000-0000-4000-8000-000000000001', 'awr-yoga', 'AWR yoga', 'yoga_mobility', 'adult', 2);
-- Vier lessen op D+4 (18:00 tot 21:00), capaciteit 1, 2, 1, 2; lid 1 staat overal geboekt.
insert into tmc.class_sessions (id, class_type_id, trainer_id, pillar, age_category, start_at, end_at, capacity, status, occurrence_start_at)
select ('d8000000-0000-4000-8000-00000000000' || n)::uuid, 'c8000000-0000-4000-8000-000000000001', 'b8000000-0000-4000-8000-000000000001',
       'yoga_mobility', 'adult', t, t + interval '1 hour', case when n in (1, 3) then 1 else 2 end, 'scheduled', t
from (select n, ((current_date + 4)::text || ' ' || (17 + n) || ':00')::timestamp at time zone 'Europe/Amsterdam' as t
      from generate_series(1, 4) as n) s;
insert into tmc.bookings (profile_id, session_id, session_date, pillar, iso_week, iso_year, membership_id, credits_used, status)
select 'a8000000-0000-4000-8000-000000000001', cs.id, (cs.start_at at time zone 'utc')::date, cs.pillar,
       extract(week from (cs.start_at at time zone 'utc')::date)::int, extract(isoyear from (cs.start_at at time zone 'utc')::date)::int,
       (select id from tmc.memberships where profile_id = 'a8000000-0000-4000-8000-000000000001'), 0, 'booked'
from tmc.class_sessions cs where cs.id::text like 'd8000000-%';
SQL

S1='d8000000-0000-4000-8000-000000000001'
S2='d8000000-0000-4000-8000-000000000002'
S3='d8000000-0000-4000-8000-000000000003'
S4='d8000000-0000-4000-8000-000000000004'
uid() { printf 'a8000000-0000-4000-8000-0000000000%02d' "$1"; }
eid() { printf 'e8000000-0000-4000-8000-0000000000%02d' "$1"; }

# SQL die de volgende statements als gebruiker n (authenticated) uitvoert.
as_user() {
  cat <<SQL
set role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub', '$(uid "$1")', 'role', 'authenticated')::text, false);
SQL
}
# Admin 9 voegt entry e toe; print de reason, of 'ok'.
add_sql() {
  as_user 9
  echo "select 'RESULT ' || coalesce(r ->> 'reason', case when (r ->> 'ok')::boolean then 'ok' else 'nok' end) from (select tmc.admin_book_from_waitlist('$(eid "$1")', true, $2) as r) x;"
}
book_sql() {
  as_user "$1"
  echo "select 'RESULT ' || coalesce(tmc.book_class_session('$2') ->> 'reason', 'ok');"
}
result() { grep '^RESULT ' "$1" | head -1 | sed 's/^RESULT //'; }
entry() { psql_c -c "insert into tmc.waitlist_entries (id, profile_id, session_id, \"position\") values ('$(eid "$1")', '$(uid "$2")', '$3', $4)" >/dev/null; }

fail() { echo "FAIL $*"; exit 1; }
TMP=$(mktemp -d)

# --- Scenario A: twee keer tegelijk toevoegen (S1, cap 1, vol, lid 7 met
# rittenkaart wacht). Beide aanroepen met toestemming voor een extra plek.
# Precies een boeking, een rit, en de capaciteit gaat een keer omhoog.
entry 1 7 "$S1" 1
( { echo "begin;"; add_sql 1 true; echo "select pg_sleep(3); commit;"; } | psql_c > "$TMP/a1.out" 2>&1 ) &
P1=$!
sleep 1
T0=$(date +%s)
{ echo "begin;"; add_sql 1 true; echo "commit;"; } | psql_c > "$TMP/a2.out" 2>&1
T1=$(date +%s)
wait $P1
A1=$(result "$TMP/a1.out"); A2=$(result "$TMP/a2.out")
[ "$A1" = "ok" ] || fail "A: verbinding 1 gaf '$A1': $(cat "$TMP/a1.out")"
[ "$A2" = "entry_not_open" ] || fail "A: verbinding 2 gaf '$A2' in plaats van entry_not_open: $(cat "$TMP/a2.out")"
[ $((T1 - T0)) -ge 1 ] || fail "A: verbinding 2 wachtte niet op de lock"
N=$(psql_c -c "select count(*) from tmc.bookings where session_id = '$S1' and profile_id = '$(uid 7)' and status = 'booked'")
CR=$(psql_c -c "select credits_remaining from tmc.memberships where profile_id = '$(uid 7)'")
CAP=$(psql_c -c "select capacity from tmc.class_sessions where id = '$S1'")
EV=$(psql_c -c "select count(*) from tmc.events where type = 'credits.adjusted' and payload ->> 'profile_id' = '$(uid 7)' and created_at >= '$RUN_START'")
[ "$N" = "1" ] || fail "A: $N boekingen in plaats van 1"
[ "$CR" = "9" ] || fail "A: saldo $CR in plaats van 9"
[ "$CAP" = "2" ] || fail "A: capaciteit $CAP in plaats van 2"
[ "$EV" = "1" ] || fail "A: $EV credits.adjusted-events in plaats van 1"
echo "PASS A: twee keer tegelijk toevoegen geeft een boeking, een rit en capaciteit 2 (tweede wachtte $((T1 - T0))s, entry_not_open)"

# --- Scenario B: toevoegen tegen promote_waitlist_entries (S2, cap 2, een
# plek vrij, leden 2 en 3 wachten). Verbinding 1 promoveert lid 2 en houdt
# de transactie open; de admin voegt lid 3 toe zonder toestemming voor een
# extra plek, wacht op de sessie-lock en ziet daarna de reservering:
# capacity_full. Geen overboeking, geen deadlock.
entry 2 2 "$S2" 1
entry 3 3 "$S2" 2
( { echo "begin; select 'RESULT ' || (tmc.promote_waitlist_entries() ->> 'ok'); select pg_sleep(3); commit;"; } | psql_c > "$TMP/b1.out" 2>&1 ) &
P1=$!
sleep 1
T0=$(date +%s)
add_sql 3 false | psql_c > "$TMP/b2.out" 2>&1
T1=$(date +%s)
wait $P1
[ "$(result "$TMP/b1.out")" = "true" ] || fail "B: promotie faalde: $(cat "$TMP/b1.out")"
B2=$(result "$TMP/b2.out")
[ "$B2" = "capacity_full" ] || fail "B: admin kreeg '$B2' in plaats van capacity_full: $(cat "$TMP/b2.out")"
[ $((T1 - T0)) -ge 1 ] || fail "B: admin wachtte niet op de lock"
OCC=$(psql_c -c "select tmc.session_occupancy('$S2')")
CAP=$(psql_c -c "select capacity from tmc.class_sessions where id = '$S2'")
[ "$OCC" = "2" ] && [ "$CAP" = "2" ] || fail "B: bezetting $OCC, capaciteit $CAP (verwacht 2 en 2)"
grep -qi deadlock "$TMP/b1.out" "$TMP/b2.out" && fail "B: deadlock"
echo "PASS B: toevoegen tegen de promotiecron, admin wachtte $((T1 - T0))s en kreeg capacity_full; bezetting 2/2"

# --- Scenario C: verlopen promotie terwijl de cron draait (S3, cap 1, vol;
# lid 4 heeft een promotie waarvan de deadline voorbij is en die de cron nog
# niet sloot, lid 5 wacht). Dit is het deadlockvenster: de admin houdt de
# sessie-lock en wil de entry, de cron houdt de entry (stap 1: verlopen
# promoties sluiten) en wil de sessie. Verbinding 1 neemt eerst de
# sessie-lock, wacht, en roept dan de RPC aan; verbinding 2 start de cron er
# tussenin. Verwacht: entry_busy voor de admin (NOWAIT), de cron loopt door,
# geen deadlock en geen halve boeking.
entry 4 4 "$S3" 1
entry 5 5 "$S3" 2
psql_c -c "update tmc.waitlist_entries set promoted_at = now() - interval '1 hour', confirmation_deadline = now() - interval '1 minute' where id = '$(eid 4)'" >/dev/null
( { echo "begin; select 1 from tmc.class_sessions where id = '$S3' for update; select pg_sleep(3);"; add_sql 4 true; echo "commit;"; } | psql_c > "$TMP/c1.out" 2>&1 ) &
P1=$!
sleep 1
T0=$(date +%s)
echo "select 'RESULT ' || (tmc.promote_waitlist_entries() ->> 'ok');" | psql_c > "$TMP/c2.out" 2>&1
T1=$(date +%s)
wait $P1
C1=$(result "$TMP/c1.out"); C2=$(result "$TMP/c2.out")
grep -qi deadlock "$TMP/c1.out" "$TMP/c2.out" && fail "C: deadlock: $(cat "$TMP/c1.out" "$TMP/c2.out")"
[ "$C1" = "entry_busy" ] || fail "C: admin kreeg '$C1' in plaats van entry_busy: $(cat "$TMP/c1.out")"
[ "$C2" = "true" ] || fail "C: de cron faalde: $(cat "$TMP/c2.out")"
[ $((T1 - T0)) -ge 1 ] || fail "C: de cron wachtte niet op de sessie-lock (venster niet geraakt)"
N=$(psql_c -c "select count(*) from tmc.bookings where session_id = '$S3' and profile_id = '$(uid 4)'")
EXP=$(psql_c -c "select count(*) from tmc.waitlist_entries where id = '$(eid 4)' and expired_at is not null and confirmed_at is null")
CAP=$(psql_c -c "select capacity from tmc.class_sessions where id = '$S3'")
[ "$N" = "0" ] || fail "C: $N boekingen voor lid 4, verwacht 0"
[ "$EXP" = "1" ] || fail "C: de verlopen promotie is niet gesloten"
[ "$CAP" = "1" ] || fail "C: capaciteit $CAP, verwacht 1"
C3=$(add_sql 4 true | psql_c | grep '^RESULT ' | sed 's/^RESULT //')
[ "$C3" = "entry_not_open" ] || fail "C: opnieuw proberen gaf '$C3' in plaats van entry_not_open"
echo "PASS C: verlopen promotie tegen de cron, admin kreeg entry_busy, cron liep door (wachtte $((T1 - T0))s), geen deadlock, geen boeking"

# --- Scenario D: toevoegen tegen een ledenboeking op de laatste plek (S4,
# cap 2, een plek vrij, lid 6 wacht). Lid 2 boekt en houdt de transactie
# open; de admin voegt lid 6 toe zonder toestemming, wacht, en krijgt
# capacity_full. Daarna met toestemming: capaciteit 3, bezetting 3.
entry 6 6 "$S4" 1
( { echo "begin;"; book_sql 2 "$S4"; echo "select pg_sleep(3); commit;"; } | psql_c > "$TMP/d1.out" 2>&1 ) &
P1=$!
sleep 1
T0=$(date +%s)
add_sql 6 false | psql_c > "$TMP/d2.out" 2>&1
T1=$(date +%s)
wait $P1
[ "$(result "$TMP/d1.out")" = "ok" ] || fail "D: ledenboeking faalde: $(cat "$TMP/d1.out")"
D2=$(result "$TMP/d2.out")
[ "$D2" = "capacity_full" ] || fail "D: admin kreeg '$D2' in plaats van capacity_full: $(cat "$TMP/d2.out")"
[ $((T1 - T0)) -ge 1 ] || fail "D: admin wachtte niet op de lock"
grep -qi deadlock "$TMP/d1.out" "$TMP/d2.out" && fail "D: deadlock"
OCC=$(psql_c -c "select tmc.session_occupancy('$S4')")
[ "$OCC" = "2" ] || fail "D: bezetting $OCC na de race, verwacht 2"
D3=$(add_sql 6 true | psql_c | grep '^RESULT ' | sed 's/^RESULT //')
OCC=$(psql_c -c "select tmc.session_occupancy('$S4')")
CAP=$(psql_c -c "select capacity from tmc.class_sessions where id = '$S4'")
[ "$D3" = "ok" ] && [ "$OCC" = "3" ] && [ "$CAP" = "3" ] || fail "D: met toestemming: '$D3', bezetting $OCC, capaciteit $CAP"
echo "PASS D: toevoegen tegen een ledenboeking, admin wachtte $((T1 - T0))s en kreeg capacity_full; met toestemming daarna 3/3"

OVER=$(psql_c -c "select count(*) from tmc.class_sessions cs where cs.id::text like 'd8000000-%' and tmc.session_occupancy(cs.id) > cs.capacity")
[ "$OVER" = "0" ] || fail "overboeking op $OVER les(sen)"
echo "PASS geen overboeking op de testlessen"

rm -rf "$TMP"
echo "ALLE RACE-TESTS GESLAAGD"
