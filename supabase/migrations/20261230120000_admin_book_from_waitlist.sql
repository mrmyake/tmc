-- Wachtlijst in de admin (spec-community-growth.md, sectie Wachtlijst):
-- een admin schrijft een wachtend lid in op de les.
--
-- tmc.admin_book_from_waitlist(p_entry_id, p_commit, p_allow_capacity_raise)
--   * Alleen admins (auth.uid() plus rol admin); anders exception 42501.
--   * p_commit = false is de preview voor het bevestigvenster: schrijft niets
--     en lockt de entry niet. De sessie- en membership-lock van booking_gate
--     vallen aan het eind van de aanroep vanzelf vrij.
--   * p_commit = true boekt. Is de les vol, dan alleen met
--     p_allow_capacity_raise = true: de capaciteit van precies deze sessie
--     gaat naar bezetting zonder dit lid plus 1, in dezelfde transactie als
--     de boeking. Zonder die vlag komt capacity_full met new_capacity terug en
--     wordt er niets geschreven, zodat een les die tussen preview en
--     bevestigen volloopt nooit stil groeit.
--   * Dekking, weekcap, strikes, dagmaximum, boekingsvenster en dubbele
--     boeking blijven hard: alles via tmc.booking_gate (p_for_waitlist = true,
--     geen walk-in, geen betaald pad). booking_gate zelf wijzigt niet.
--   * Een open promotie van dit lid is een gereserveerde plek: die telt niet
--     als bezet (session_occupancy met p_exclude_profile), dus geen verhoging.
--   * De boeking volgt book_walk_in: rit af via apply_credit_adjustment
--     (schrijft credits.adjusted), entry op confirmed_at, event
--     booking.created in de RPC. Bij een verhoging ook session.updated in de
--     vorm van adminUpdateSession, aangevuld met previous_capacity.
--   * Lockvolgorde: eerst de sessierij, dan de entry, zoals booking_gate en
--     de promotielus van promote_waitlist_entries. De eerste stap van die
--     cron (verlopen promoties sluiten) lockt entries zonder sessie-lock;
--     daarom wordt de entry hier met NOWAIT gelockt. Een bezette rij geeft
--     reason entry_busy in plaats van een deadlock.
--   * Alle writes staan in een blok: een fout na de eerste write draait alles
--     terug. Een tweede aanroep wacht op de sessie-lock en ziet daarna een
--     bevestigde entry (entry_not_open); de partiele unique index op bookings
--     is het vangnet.
--
-- Bewust niet aangeraakt: booking_gate, book_class_session, book_walk_in,
-- enforce_session_capacity en de override daarin, session_occupancy, de
-- views, RLS, promote_waitlist_entries en de cron.

create or replace function tmc.admin_book_from_waitlist(
  p_entry_id uuid,
  p_commit boolean default false,
  p_allow_capacity_raise boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = tmc, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_entry tmc.waitlist_entries%rowtype;
  v_session tmc.class_sessions%rowtype;
  g record;
  v_occupancy integer;
  v_new_capacity integer;
  v_has_reservation boolean;
  v_ahead integer := 0;
  v_booking_id uuid;
  v_debit jsonb;
  v_raised boolean := false;
  v_preview jsonb;
begin
  if v_uid is null or tmc.current_user_role() <> 'admin' then
    raise exception 'Geen toegang.' using errcode = '42501';
  end if;

  if p_entry_id is null then
    return jsonb_build_object('ok', false, 'reason', 'entry_not_found');
  end if;

  -- Zonder lock: alleen om de sessie te vinden. De beslissing valt hieronder,
  -- op de rij zoals die er onder de sessie-lock uitziet.
  select * into v_entry from tmc.waitlist_entries where id = p_entry_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'entry_not_found');
  end if;

  select * into v_session
  from tmc.class_sessions
  where id = v_entry.session_id
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'session_not_found');
  end if;

  if coalesce(p_commit, false) then
    begin
      select * into v_entry
      from tmc.waitlist_entries
      where id = p_entry_id
      for update nowait;
    exception
      when lock_not_available then
        return jsonb_build_object('ok', false, 'reason', 'entry_busy');
    end;
  else
    select * into v_entry from tmc.waitlist_entries where id = p_entry_id;
  end if;

  -- Open: niet bevestigd, niet vervallen, en een promotie alleen zolang de
  -- deadline loopt (zelfde definitie als tmc.my_waitlist_entries).
  if v_entry.confirmed_at is not null
     or v_entry.expired_at is not null
     or (v_entry.promoted_at is not null
         and (v_entry.confirmation_deadline is null
              or v_entry.confirmation_deadline <= now())) then
    return jsonb_build_object('ok', false, 'reason', 'entry_not_open');
  end if;

  if v_session.pillar = 'vrij_trainen' then
    return jsonb_build_object('ok', false, 'reason', 'not_a_class');
  end if;
  if v_session.status <> 'scheduled' then
    return jsonb_build_object('ok', false, 'reason', 'session_not_scheduled');
  end if;
  if v_session.start_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'session_in_past');
  end if;

  v_has_reservation := v_entry.promoted_at is not null;

  select * into g
  from tmc.booking_gate(v_entry.profile_id, v_session.id, null, null, true);
  if g.o_reason is not null then
    return jsonb_build_object('ok', false, 'reason', g.o_reason);
  end if;

  -- Zelfde telling als booking_gate: de eigen open promotie telt niet mee.
  v_occupancy := tmc.session_occupancy(v_session.id, v_entry.profile_id);
  v_new_capacity := case
    when g.o_capacity_full then v_occupancy + 1
    else v_session.capacity
  end;

  -- Wachtenden die eerder staan. Wie al een plek aangeboden kreeg staat
  -- niet meer in de rij en heeft dus niemand voor zich.
  if not v_has_reservation then
    select count(*)::int into v_ahead
    from tmc.waitlist_entries w
    where w.session_id = v_session.id
      and w.promoted_at is null
      and w.confirmed_at is null
      and w.expired_at is null
      and w."position" < v_entry."position";
  end if;

  v_preview := jsonb_build_object(
    'capacity', v_session.capacity,
    'occupancy', v_occupancy,
    'capacity_full', g.o_capacity_full,
    'new_capacity', v_new_capacity,
    'credits_used', g.o_credits_used,
    'ahead_count', v_ahead,
    'has_reservation', v_has_reservation,
    'session_id', v_session.id,
    'profile_id', v_entry.profile_id
  );

  if not coalesce(p_commit, false) then
    return jsonb_build_object('ok', true) || v_preview;
  end if;

  if g.o_capacity_full and not coalesce(p_allow_capacity_raise, false) then
    return jsonb_build_object('ok', false, 'reason', 'capacity_full') || v_preview;
  end if;

  -- Alle writes in een blok: een fout hierbinnen draait het hele blok terug,
  -- ook de capaciteitsverhoging.
  begin
    if g.o_capacity_full then
      update tmc.class_sessions
      set capacity = v_new_capacity
      where id = v_session.id;
      v_raised := true;
    end if;

    insert into tmc.bookings (
      profile_id, session_id, session_date, pillar, iso_week, iso_year,
      membership_id, credits_used, status,
      slot_start_at, slot_end_at
    ) values (
      v_entry.profile_id, v_session.id, g.o_session_date, v_session.pillar,
      g.o_iso_week, g.o_iso_year,
      (g.o_covering).id, g.o_credits_used, 'booked',
      g.o_slot_start, g.o_slot_end
    )
    returning id into v_booking_id;

    -- Rittenkaart: via de gedeelde kern. De rij is door booking_gate gelockt
    -- en had credits > 0; een weigering hier draait alles terug.
    if g.o_credits_used > 0 then
      v_debit := tmc.apply_credit_adjustment(
        (g.o_covering).id,
        -g.o_credits_used,
        'Wachtlijst door admin, boeking ' || v_booking_id::text,
        'booking',
        'admin',
        v_uid);
      if not coalesce((v_debit ->> 'ok')::boolean, false) then
        raise exception 'admin_waitlist_credit_failed:%', coalesce(v_debit ->> 'reason', 'unknown')
          using errcode = 'P0001';
      end if;
    end if;

    update tmc.waitlist_entries
    set confirmed_at = now()
    where id = v_entry.id;

    insert into tmc.events (type, actor_type, actor_id, subject_type, subject_id, payload)
    values (
      'booking.created', 'admin', v_uid, 'booking', v_booking_id,
      jsonb_build_object(
        'profile_id', v_entry.profile_id,
        'session_id', v_session.id,
        'membership_id', (g.o_covering).id,
        'credits_used', g.o_credits_used,
        'pillar', v_session.pillar,
        'session_date', g.o_session_date,
        'source', 'waitlist_admin',
        'waitlist_confirmed', true,
        'waitlist_entry_id', v_entry.id,
        'had_reservation', v_has_reservation,
        'capacity_raised', v_raised
      ) || case when v_raised then jsonb_build_object(
        'previous_capacity', v_session.capacity,
        'new_capacity', v_new_capacity
      ) else '{}'::jsonb end
    );

    -- Zelfde vorm als adminUpdateSession (session.updated), aangevuld met de
    -- oude waarde. Alleen als de capaciteit echt is verhoogd.
    if v_raised then
      insert into tmc.events (type, actor_type, actor_id, subject_type, subject_id, payload)
      values (
        'session.updated', 'admin', v_uid, 'session', v_session.id,
        jsonb_build_object(
          'session_id', v_session.id,
          'changed', jsonb_build_array('capacity'),
          'capacity', v_new_capacity,
          'blocks_free_training', null,
          'previous_capacity', v_session.capacity,
          'source', 'waitlist_admin',
          'booking_id', v_booking_id
        )
      );
    end if;
  exception
    when unique_violation then
      -- Onder de sessie-lock niet bereikbaar (booking_gate weigert al met
      -- already_booked); nette reason als vangnet, zonder halve staat.
      return jsonb_build_object('ok', false, 'reason', 'already_booked');
  end;

  return jsonb_build_object(
    'ok', true,
    'booking_id', v_booking_id,
    'session_id', v_session.id,
    'profile_id', v_entry.profile_id,
    'membership_id', (g.o_covering).id,
    'credits_used', g.o_credits_used,
    'capacity_raised', v_raised,
    'previous_capacity', v_session.capacity,
    'capacity', v_new_capacity,
    'had_reservation', v_has_reservation
  );
end;
$$;

comment on function tmc.admin_book_from_waitlist(uuid, boolean, boolean) is
  'Admin schrijft een wachtend lid in op de les (spec-community-growth.md, sectie Wachtlijst). p_commit false is de preview; een volle les groeit alleen met p_allow_capacity_raise.';

revoke all on function tmc.admin_book_from_waitlist(uuid, boolean, boolean) from public;
revoke all on function tmc.admin_book_from_waitlist(uuid, boolean, boolean) from anon;
revoke all on function tmc.admin_book_from_waitlist(uuid, boolean, boolean) from service_role;
grant execute on function tmc.admin_book_from_waitlist(uuid, boolean, boolean) to authenticated;

-- Zelfcontrole: alleen authenticated mag de RPC aanroepen, en de functies
-- waarop hij leunt zijn niet verruimd.
do $$
declare
  v_name text := 'tmc.admin_book_from_waitlist(uuid, boolean, boolean)';
  v_inner text;
begin
  if to_regprocedure(v_name) is null then
    raise exception '% bestaat niet', v_name;
  end if;
  if has_function_privilege('anon', v_name, 'execute') then
    raise exception '% is uitvoerbaar voor anon', v_name;
  end if;
  if has_function_privilege('service_role', v_name, 'execute') then
    raise exception '% is uitvoerbaar voor service_role', v_name;
  end if;
  if not has_function_privilege('authenticated', v_name, 'execute') then
    raise exception '% is niet uitvoerbaar voor authenticated', v_name;
  end if;
  if exists (
    select 1
    from pg_proc p, aclexplode(p.proacl) a
    where p.oid = to_regprocedure(v_name)
      and a.grantee = 0
      and a.privilege_type = 'EXECUTE'
  ) then
    raise exception '% is uitvoerbaar voor PUBLIC', v_name;
  end if;
  if not (select p.prosecdef from pg_proc p where p.oid = to_regprocedure(v_name)) then
    raise exception '% is geen SECURITY DEFINER', v_name;
  end if;

  -- De interne bouwstenen blijven dicht voor app-rollen.
  foreach v_inner in array array[
    'tmc.booking_gate(uuid, uuid, timestamptz, integer, boolean, boolean, boolean)',
    'tmc.apply_credit_adjustment(uuid, integer, text, text, text, uuid, uuid, text)'
  ] loop
    if to_regprocedure(v_inner) is null then
      raise exception '% bestaat niet (signatuur gewijzigd?)', v_inner;
    end if;
    if has_function_privilege('anon', v_inner, 'execute')
       or has_function_privilege('authenticated', v_inner, 'execute') then
      raise exception '% is uitvoerbaar voor een app-rol', v_inner;
    end if;
  end loop;
end;
$$;
