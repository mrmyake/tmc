#!/usr/bin/env bash
# DB-tests voor de wachtlijst in de admin (spec-community-growth.md, sectie
# Wachtlijst): tmc.admin_book_from_waitlist. Het verificatieplan van de PR op
# SQL-niveau; de app zelf via de browser. Alleen tegen een LOKALE database
# (supabase start in de worktree, migraties toegepast), nooit tegen productie.
#
# Gebruik: scripts/test-admin-waitlist-db.sh <supabase_db_container>
#
# Alles gebeurt in een transactie die wordt teruggerold; er blijft niets staan.
set -euo pipefail

C="${1:?geef de naam van de lokale db-container}"
OUT=$(docker exec -i "$C" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt <<'SQL'
begin;

insert into tmc.class_pillars (code, name_nl, age_category, display_order) values
  ('yoga_mobility', 'Yoga', 'adult', 1), ('vrij_trainen', 'Vrij Trainen', 'adult', 998)
on conflict (code) do nothing;
insert into tmc.booking_settings (id) values ('singleton') on conflict (id) do nothing;
update tmc.booking_settings
  set booking_window_days = 28, fair_use_daily_max = 2, waitlist_confirmation_minutes = 30;

-- Profielen (de trigger on_auth_user_created maakt tmc.profiles aan):
--  1, 2, 3 onbeperkt (vullen de lessen)   4 rittenkaart (10 ritten)
--  5 Groepslessen 2x (weekcap)            6 onbeperkt (wachtende)
--  7 zonder abonnement                    8 onbeperkt (plek aangeboden)
--  9, 10 onbeperkt (wachtenden)           11 trainer   12 admin
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
select ('a7000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'aw-' || n || '@test.invalid', '{"provider":"email","providers":["email"]}',
       json_build_object('first_name', 'Aw' || n, 'last_name', 'Test')::jsonb, now(), now()
from generate_series(1, 12) as n;
update tmc.profiles set role = 'admin' where id = 'a7000000-0000-4000-8000-000000000012';
update tmc.profiles set role = 'trainer' where id = 'a7000000-0000-4000-8000-000000000011';

insert into tmc.memberships (profile_id, plan_type, plan_variant, frequency_cap, covered_pillars, price_per_cycle_cents, start_date, commit_end_date, status, age_category, credits_total, credits_remaining)
select ('a7000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid, 'groepslessen', 'groepslessen_unl', null,
       array['yoga_mobility', 'kettlebell'], 11900, current_date - 30, current_date + 365, 'active', 'adult', null, null
from unnest(array[1, 2, 3, 6, 8, 9, 10]) as n;
insert into tmc.memberships (profile_id, plan_type, plan_variant, frequency_cap, covered_pillars, price_per_cycle_cents, start_date, commit_end_date, status, age_category, credits_total, credits_remaining) values
  ('a7000000-0000-4000-8000-000000000004', 'ten_ride_card', 'ten_ride_card',   null, '{}',                                   15000, current_date - 30, current_date + 365, 'active', 'adult', 10, 10),
  ('a7000000-0000-4000-8000-000000000005', 'groepslessen',  'groepslessen_2x', 2,    array['yoga_mobility', 'kettlebell'],   7900,  current_date - 30, current_date + 365, 'active', 'adult', null, null);

insert into tmc.trainers (id, profile_id, display_name, slug, is_active)
values ('b7000000-0000-4000-8000-000000000001', 'a7000000-0000-4000-8000-000000000011', 'AW Trainer', 'aw-trainer', true);
insert into tmc.class_types (id, slug, name, pillar, age_category, default_capacity) values
  ('c7000000-0000-4000-8000-000000000001', 'aw-yoga', 'AW yoga', 'yoga_mobility', 'adult', 2),
  ('c7000000-0000-4000-8000-000000000002', 'aw-vrij', 'AW vrij', 'vrij_trainen', 'adult', null);

-- W = de eerstvolgende maandag minstens twee dagen vooruit.
create function pg_temp.w(d int) returns text language sql as
$$ select (((current_date + 2) + ((8 - extract(isodow from (current_date + 2))::int) % 7)) + d)::text $$;
create function pg_temp.slot(d text, t text) returns timestamptz language sql as
$$ select (d || ' ' || t)::timestamp at time zone 'Europe/Amsterdam' $$;
create function pg_temp.sid(n int) returns uuid language sql as
$$ select ('d7000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.uid(n int) returns uuid language sql as
$$ select ('a7000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.eid(n int) returns uuid language sql as
$$ select ('e7000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.sess(n int, d int, t text, cap int, ct int default 1, pillar text default 'yoga_mobility') returns void language sql as
$$ insert into tmc.class_sessions (id, class_type_id, trainer_id, pillar, age_category, start_at, end_at, capacity, status, occurrence_start_at)
   values (pg_temp.sid(n), ('c7000000-0000-4000-8000-00000000000' || ct)::uuid, 'b7000000-0000-4000-8000-000000000001', pillar, 'adult',
           pg_temp.slot(pg_temp.w(d), t), pg_temp.slot(pg_temp.w(d), t) + interval '60 minutes', cap, 'scheduled', pg_temp.slot(pg_temp.w(d), t)) $$;

-- 1 SA ma 18:00 cap 2 (vrije plek)        2 SB di 18:00 cap 2 (vol)
-- 3 SC wo 18:00 cap 2 (promotie)          4 SD do 18:00 cap 2 (weekcap)
-- 5 SE ma 10:00, 6 SF di 10:00 (vullen de weekcap van lid 5)
-- 7 SG vr 18:00 cap 1 (rollback)          8 SH vr 10:00 cap 1 (geannuleerd)
-- 9 SV za vrij trainen                    10 SP begonnen les
select pg_temp.sess(1, 0, '18:00', 2);
select pg_temp.sess(2, 1, '18:00', 2);
select pg_temp.sess(3, 2, '18:00', 2);
select pg_temp.sess(4, 3, '18:00', 2);
select pg_temp.sess(5, 0, '10:00', 10);
select pg_temp.sess(6, 1, '10:00', 10);
select pg_temp.sess(7, 4, '18:00', 1);
select pg_temp.sess(8, 4, '10:00', 1);
select pg_temp.sess(9, 5, '07:00', null, 2, 'vrij_trainen');
insert into tmc.class_sessions (id, class_type_id, trainer_id, pillar, age_category, start_at, end_at, capacity, status, occurrence_start_at)
values (pg_temp.sid(10), 'c7000000-0000-4000-8000-000000000001', 'b7000000-0000-4000-8000-000000000001', 'yoga_mobility', 'adult',
        now() - interval '10 minutes', now() + interval '50 minutes', 1, 'scheduled', now() - interval '10 minutes');

create function pg_temp.check_(label text, ok boolean) returns text language sql as
$$ select case when coalesce(ok, false) then 'PASS ' || label else 'FAIL ' || label end $$;
-- Als lid n: book_class_session; de reason, of 'ok'.
create function pg_temp.book(n int, s int) returns text language plpgsql as
$$ declare v jsonb; begin
   perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(n), 'role', 'authenticated')::text, true);
   execute 'set local role authenticated';
   v := tmc.book_class_session(pg_temp.sid(s));
   reset role;
   return coalesce(v ->> 'reason', 'ok');
   exception when others then reset role; return 'ERR ' || sqlstate || ' ' || sqlerrm; end $$;
-- Als lid n: cancel_class_booking van de eigen boeking op sessie s.
create function pg_temp.cancel(n int, s int) returns jsonb language plpgsql as
$$ declare v jsonb; bid uuid; begin
   select id into bid from tmc.bookings where profile_id = pg_temp.uid(n) and session_id = pg_temp.sid(s) and status = 'booked';
   perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(n), 'role', 'authenticated')::text, true);
   execute 'set local role authenticated';
   v := tmc.cancel_class_booking(bid);
   reset role;
   return v;
   exception when others then reset role; return jsonb_build_object('err', sqlstate || ' ' || sqlerrm); end $$;
-- Als gebruiker n: de RPC. Een exception komt terug als {"err": "<sqlstate> ..."}
-- en draait, net als bij een echte aanroep, alles van die aanroep terug.
create function pg_temp.abw(n int, e int, p_commit boolean default false, p_raise boolean default false) returns jsonb language plpgsql as
$$ declare v jsonb; begin
   perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(n), 'role', 'authenticated')::text, true);
   execute 'set local role authenticated';
   v := tmc.admin_book_from_waitlist(pg_temp.eid(e), p_commit, p_raise);
   reset role;
   return v;
   exception when others then reset role; return jsonb_build_object('err', sqlstate || ' ' || sqlerrm); end $$;
create function pg_temp.entry(e int, n int, s int, pos int) returns void language sql as
$$ insert into tmc.waitlist_entries (id, profile_id, session_id, "position") values (pg_temp.eid(e), pg_temp.uid(n), pg_temp.sid(s), pos) $$;
create function pg_temp.cap(s int) returns int language sql as
$$ select capacity from tmc.class_sessions where id = pg_temp.sid(s) $$;
create function pg_temp.nbook(n int, s int) returns int language sql as
$$ select count(*)::int from tmc.bookings where profile_id = pg_temp.uid(n) and session_id = pg_temp.sid(s) and status = 'booked' $$;
create function pg_temp.credits(n int) returns int language sql as
$$ select credits_remaining from tmc.memberships where profile_id = pg_temp.uid(n) $$;
-- Vingerafdruk van alles wat de RPC kan schrijven.
create function pg_temp.fingerprint() returns text language sql as
$$ select concat_ws('|',
     (select count(*) from tmc.bookings where session_id::text like 'd7000000-%'),
     (select count(*) from tmc.events),
     (select count(*) from tmc.waitlist_entries where session_id::text like 'd7000000-%' and confirmed_at is not null),
     (select string_agg(coalesce(capacity::text, 'null'), ',' order by id) from tmc.class_sessions where id::text like 'd7000000-%'),
     (select string_agg(coalesce(credits_remaining::text, 'null'), ',' order by profile_id) from tmc.memberships where profile_id::text like 'a7000000-%')) $$;

-- Opzet van de lessen.
select pg_temp.check_('opzet: lessen gevuld',
  pg_temp.book(1, 1) = 'ok'
  and pg_temp.book(1, 2) = 'ok' and pg_temp.book(2, 2) = 'ok'
  and pg_temp.book(1, 3) = 'ok'
  and pg_temp.book(1, 4) = 'ok' and pg_temp.book(2, 4) = 'ok'
  and pg_temp.book(5, 5) = 'ok' and pg_temp.book(5, 6) = 'ok'
  and pg_temp.book(1, 7) = 'ok');

-- Wachtlijsten.
--  SA: lid 6 (pos 1), met een vrije plek.
--  SB: lid 6 (1), lid 4 rittenkaart (2), lid 9 (3), lid 7 zonder dekking (5; pos 4 is een gat).
--  SC: lid 8 plek aangeboden (1), lid 6 (2), lid 10 verlopen promotie (3).
--  SD: lid 5 weekcap (1), lid 9 al bevestigd (2).
--  SG: lid 4 rittenkaart (1), voor de rollbacktest.
select pg_temp.entry(1, 6, 1, 1);
select pg_temp.entry(2, 6, 2, 1);
select pg_temp.entry(3, 4, 2, 2);
select pg_temp.entry(4, 9, 2, 3);
select pg_temp.entry(5, 7, 2, 5);
select pg_temp.entry(6, 8, 3, 1);
select pg_temp.entry(7, 6, 3, 2);
select pg_temp.entry(8, 10, 3, 3);
select pg_temp.entry(9, 5, 4, 1);
select pg_temp.entry(10, 9, 4, 2);
select pg_temp.entry(11, 4, 7, 1);
select pg_temp.entry(12, 6, 8, 1);
select pg_temp.entry(13, 6, 9, 1);
select pg_temp.entry(14, 6, 10, 1);
update tmc.waitlist_entries set promoted_at = now(), confirmation_deadline = now() + interval '20 minutes' where id = pg_temp.eid(6);
update tmc.waitlist_entries set promoted_at = now() - interval '1 hour', confirmation_deadline = now() - interval '1 minute' where id = pg_temp.eid(8);
update tmc.waitlist_entries set confirmed_at = now() where id = pg_temp.eid(10);
update tmc.class_sessions set status = 'cancelled' where id = pg_temp.sid(8);

-- 1. Alleen admins.
select pg_temp.check_('1 lid geweigerd met 42501', pg_temp.abw(1, 2) ->> 'err' like '42501%');
select pg_temp.check_('1 trainer geweigerd met 42501', pg_temp.abw(11, 2) ->> 'err' like '42501%');
select pg_temp.check_('1 trainer met commit geweigerd met 42501', pg_temp.abw(11, 2, true, true) ->> 'err' like '42501%');
select pg_temp.check_('1 anon en service_role hebben geen execute',
  not has_function_privilege('anon', 'tmc.admin_book_from_waitlist(uuid, boolean, boolean)', 'execute')
  and not has_function_privilege('service_role', 'tmc.admin_book_from_waitlist(uuid, boolean, boolean)', 'execute')
  and has_function_privilege('authenticated', 'tmc.admin_book_from_waitlist(uuid, boolean, boolean)', 'execute'));

-- 2. De preview schrijft niets.
create temp table fp as select pg_temp.fingerprint() as before;
select pg_temp.check_('2 preview volle les: vol 2/2, wordt 3, niemand eerder',
  r = jsonb_build_object('ok', true, 'capacity', 2, 'occupancy', 2, 'capacity_full', true, 'new_capacity', 3,
        'credits_used', 0, 'ahead_count', 0, 'has_reservation', false,
        'session_id', pg_temp.sid(2), 'profile_id', pg_temp.uid(6)))
from (select pg_temp.abw(12, 2) as r) x;
select pg_temp.check_('2 preview rittenkaart: 1 rit, 1 eerder', (r ->> 'credits_used')::int = 1 and (r ->> 'ahead_count')::int = 1)
from (select pg_temp.abw(12, 3) as r) x;
select pg_temp.check_('2 preview met gat in position: 2 eerder', (r ->> 'ahead_count')::int = 2 and (r ->> 'ok')::boolean)
from (select pg_temp.abw(12, 4) as r) x;
select pg_temp.check_('2 preview vrije plek: niet vol, capaciteit blijft 2',
  (r ->> 'capacity_full')::boolean = false and (r ->> 'new_capacity')::int = 2 and (r ->> 'occupancy')::int = 1)
from (select pg_temp.abw(12, 1) as r) x;
select pg_temp.check_('2 preview schrijft niets', (select before from fp) = pg_temp.fingerprint());

-- 3. Weigeringen: dekking en weekcap blijven hard, entry niet open, les niet boekbaar.
select pg_temp.check_('3 geen dekking', pg_temp.abw(12, 5, true, true) ->> 'reason' = 'no_coverage');
select pg_temp.check_('3 weekcap', pg_temp.abw(12, 9, true, true) ->> 'reason' = 'weekly_cap_reached');
select pg_temp.check_('3 entry al bevestigd', pg_temp.abw(12, 10, true, true) ->> 'reason' = 'entry_not_open');
select pg_temp.check_('3 verlopen promotie die de cron nog niet sloot', pg_temp.abw(12, 8, true, true) ->> 'reason' = 'entry_not_open');
select pg_temp.check_('3 geannuleerde les', pg_temp.abw(12, 12, true, true) ->> 'reason' = 'session_not_scheduled');
select pg_temp.check_('3 vrij trainen', pg_temp.abw(12, 13, true, true) ->> 'reason' = 'not_a_class');
select pg_temp.check_('3 begonnen les', pg_temp.abw(12, 14, true, true) ->> 'reason' = 'session_in_past');
select pg_temp.check_('3 onbekende entry', tmc_r ->> 'reason' = 'entry_not_found')
from (select pg_temp.abw(12, 99, true, true) as tmc_r) x;
select pg_temp.check_('3 weigeringen schrijven niets', (select before from fp) = pg_temp.fingerprint());

-- 4. Volle les zonder toestemming: capacity_full met de nieuwe stand, niets geschreven.
select pg_temp.check_('4 vol zonder toestemming: capacity_full, new_capacity 3',
  r ->> 'reason' = 'capacity_full' and (r ->> 'new_capacity')::int = 3 and (r ->> 'ok')::boolean = false)
from (select pg_temp.abw(12, 2, true, false) as r) x;
select pg_temp.check_('4 vol zonder toestemming schrijft niets', (select before from fp) = pg_temp.fingerprint());

-- 5. Vastlopen na de eerste write draait alles terug (SG, rittenkaart, vol).
create function pg_temp.fail_event() returns trigger language plpgsql as
$$ begin raise exception 'test_fail_after_first_write'; end $$;
create trigger aw_test_fail before insert on tmc.events for each row
  when (new.type = 'booking.created' and new.payload ->> 'source' = 'waitlist_admin')
  execute function pg_temp.fail_event();
select pg_temp.check_('5 fout na de eerste write komt als exception terug',
  pg_temp.abw(12, 11, true, true) ->> 'err' like '%test_fail_after_first_write%');
select pg_temp.check_('5 capaciteit, boeking, rit en entry onaangetast',
  (select before from fp) = pg_temp.fingerprint()
  and pg_temp.cap(7) = 1 and pg_temp.nbook(4, 7) = 0 and pg_temp.credits(4) = 10
  and (select confirmed_at is null from tmc.waitlist_entries where id = pg_temp.eid(11)));
drop trigger aw_test_fail on tmc.events;

-- 6. Vrije plek: geen verhoging, geen session.updated.
select pg_temp.check_('6 vrije plek: geboekt zonder verhoging',
  (r ->> 'ok')::boolean and (r ->> 'capacity_raised')::boolean = false and (r ->> 'capacity')::int = 2)
from (select pg_temp.abw(12, 1, true, false) as r) x;
select pg_temp.check_('6 boeking staat, entry bevestigd, capaciteit 2',
  pg_temp.nbook(6, 1) = 1 and pg_temp.cap(1) = 2
  and (select confirmed_at is not null from tmc.waitlist_entries where id = pg_temp.eid(1)));
select pg_temp.check_('6 geen session.updated zonder verhoging',
  not exists (select 1 from tmc.events where type = 'session.updated' and subject_id = pg_temp.sid(1)));
select pg_temp.check_('6 booking.created: admin, waitlist_admin, waitlist_confirmed, zonder capaciteitsvelden',
  (select actor_type = 'admin' and actor_id = pg_temp.uid(12)
     and payload ->> 'source' = 'waitlist_admin' and (payload ->> 'waitlist_confirmed')::boolean
     and (payload ->> 'capacity_raised')::boolean = false and not (payload ? 'previous_capacity')
     and payload ->> 'profile_id' = pg_temp.uid(6)::text
   from tmc.events where type = 'booking.created' and payload ->> 'session_id' = pg_temp.sid(1)::text
     and payload ->> 'source' = 'waitlist_admin'));

-- 7. Volle les met toestemming: capaciteit 2 naar 3 in dezelfde transactie.
select pg_temp.check_('7 vol met toestemming: geboekt, capaciteit 3',
  (r ->> 'ok')::boolean and (r ->> 'capacity_raised')::boolean and (r ->> 'capacity')::int = 3 and (r ->> 'previous_capacity')::int = 2)
from (select pg_temp.abw(12, 2, true, true) as r) x;
select pg_temp.check_('7 capaciteit 3, bezetting 3, een boeking', pg_temp.cap(2) = 3 and tmc.session_occupancy(pg_temp.sid(2)) = 3 and pg_temp.nbook(6, 2) = 1);
select pg_temp.check_('7 booking.created draagt oude en nieuwe capaciteit',
  (select (payload ->> 'previous_capacity')::int = 2 and (payload ->> 'new_capacity')::int = 3 and (payload ->> 'capacity_raised')::boolean
   from tmc.events where type = 'booking.created' and payload ->> 'session_id' = pg_temp.sid(2)::text and payload ->> 'profile_id' = pg_temp.uid(6)::text));
select pg_temp.check_('7 session.updated in de vorm van de admin, met previous_capacity',
  (select count(*) = 1 and bool_and(
       actor_type = 'admin' and payload -> 'changed' = '["capacity"]'::jsonb
       and (payload ->> 'capacity')::int = 3 and (payload ->> 'previous_capacity')::int = 2
       and payload ->> 'source' = 'waitlist_admin' and payload ? 'booking_id' and payload ? 'blocks_free_training')
   from tmc.events where type = 'session.updated' and subject_id = pg_temp.sid(2)));
-- Dubbele aanroep: geen tweede boeking.
select pg_temp.check_('7 dubbele aanroep: entry_not_open, een boeking, capaciteit blijft 3',
  pg_temp.abw(12, 2, true, true) ->> 'reason' = 'entry_not_open' and pg_temp.nbook(6, 2) = 1 and pg_temp.cap(2) = 3);

-- 8. Rittenkaart: precies 1 rit, en het bestaande annuleerpad geeft er precies 1 terug.
select pg_temp.check_('8 rittenkaart toegevoegd aan volle les: capaciteit 4',
  (r ->> 'ok')::boolean and (r ->> 'credits_used')::int = 1 and (r ->> 'capacity')::int = 4)
from (select pg_temp.abw(12, 3, true, true) as r) x;
select pg_temp.check_('8 precies 1 rit af, credits_used 1 op de boeking',
  pg_temp.credits(4) = 9
  and (select credits_used = 1 from tmc.bookings where profile_id = pg_temp.uid(4) and session_id = pg_temp.sid(2) and status = 'booked'));
select pg_temp.check_('8 een credits.adjusted, delta -1, bron booking, actor admin',
  (select count(*) = 1 and bool_and((payload ->> 'delta')::int = -1 and payload ->> 'source' = 'booking' and actor_type = 'admin')
   from tmc.events where type = 'credits.adjusted' and payload ->> 'profile_id' = pg_temp.uid(4)::text));
select pg_temp.check_('8 dubbele aanroep: geen tweede rit',
  pg_temp.abw(12, 3, true, true) ->> 'reason' = 'entry_not_open' and pg_temp.credits(4) = 9);
select pg_temp.check_('8 annuleren via cancel_class_booking geeft de rit terug',
  (r ->> 'ok')::boolean and (r ->> 'credits_refunded')::boolean and pg_temp.credits(4) = 10)
from (select pg_temp.cancel(4, 2) as r) x;
select pg_temp.check_('8 precies 1 rit terug: een refund-event met delta 1, credits_used 0',
  (select count(*) = 1 and bool_and((payload ->> 'delta')::int = 1)
   from tmc.events where type = 'credits.adjusted' and payload ->> 'profile_id' = pg_temp.uid(4)::text and payload ->> 'source' = 'refund')
  and (select credits_used = 0 from tmc.bookings where profile_id = pg_temp.uid(4) and session_id = pg_temp.sid(2)));

-- 9. Open promotie. SC cap 2: lid 1 geboekt, lid 8 heeft een aangeboden plek.
select pg_temp.check_('9 promotie van een ander telt als bezet: preview vol 2/2',
  (r ->> 'capacity_full')::boolean and (r ->> 'occupancy')::int = 2 and (r ->> 'new_capacity')::int = 3 and (r ->> 'has_reservation')::boolean = false)
from (select pg_temp.abw(12, 7) as r) x;
select pg_temp.check_('9 eigen promotie: niet vol, plek vastgehouden, niemand eerder',
  (r ->> 'capacity_full')::boolean = false and (r ->> 'has_reservation')::boolean and (r ->> 'occupancy')::int = 1 and (r ->> 'ahead_count')::int = 0)
from (select pg_temp.abw(12, 6) as r) x;
select pg_temp.check_('9 eigen promotie gebruikt de gereserveerde plek, geen verhoging',
  (r ->> 'ok')::boolean and (r ->> 'capacity_raised')::boolean = false and pg_temp.cap(3) = 2 and pg_temp.nbook(8, 3) = 1
  and tmc.session_occupancy(pg_temp.sid(3)) = 2)
from (select pg_temp.abw(12, 6, true, false) as r) x;
select pg_temp.check_('9 daarna is de les echt vol voor de volgende: capacity_full zonder toestemming',
  pg_temp.abw(12, 7, true, false) ->> 'reason' = 'capacity_full' and pg_temp.cap(3) = 2 and pg_temp.nbook(6, 3) = 0);

-- 10. Nooit meer bezetting dan capaciteit na een toevoeging.
select pg_temp.check_('10 geen overboeking op de testlessen',
  not exists (select 1 from tmc.class_sessions cs
              where cs.id::text like 'd7000000-%' and cs.capacity is not null and cs.status = 'scheduled'
                and tmc.session_occupancy(cs.id) > cs.capacity));

rollback;
SQL
)
echo "$OUT"
if echo "$OUT" | grep -q '^FAIL\|ERR '; then
  echo "ER ZIJN TESTS GEFAALD"
  exit 1
fi
if [ "$(echo "$OUT" | grep -c '^PASS')" -lt 40 ]; then
  echo "TE WEINIG TESTS GEDRAAID"
  exit 1
fi
echo "ALLE DB-TESTS GESLAAGD"
