-- Proefles altijd gratis (besluit 2026-12-20, spec-community-growth.md):
-- tmc.book_opening_trial krijgt een optionele parameter p_campaign_slug, zodat
-- een gratis boeking die via een actiepagina (/actie/[slug]) binnenkomt de
-- slug in trial_bookings.action_page krijgt. Tot nu toe kon alleen
-- tmc.redeem_trial_code (de codeflow) die kolom vullen.
--
-- Uitgangspunt is de live definitie (pg_get_functiondef op 2026-12-20; prosrc
-- byte-gelijk aan 20261011120000_gratis_proefles_opening.sql, md5
-- 3154d4c220a5da6da58c6479347e55e0). Gewijzigd zijn alleen:
--   1. de parameter p_campaign_slug text default null;
--   2. twee variabelen (v_slug, v_action_page);
--   3. de opzoeking van de slug vlak voor de insert (alleen lezen, geen lock);
--   4. action_page in de insert, in het event trial_booking.created en in de
--      return (zelfde vorm als tmc.redeem_trial_code).
-- Reason-codes, locks, volgorde, periode, een-per-persoon, quotum, capaciteit
-- en het slot-pad zijn ongewijzigd. Een onbekende, inactieve of verlopen slug
-- weigert de boeking niet: action_page blijft dan null. Anders dan bij de
-- codeflow hoeft de slug niet bij een code te horen: dit pad kent geen code.
--
-- Drop en create staan in een transactie; de rechten worden expliciet
-- hersteld zoals live (EXECUTE alleen voor service_role; ingetrokken voor
-- PUBLIC, anon en authenticated) en de zelfcontrole onderaan dwingt dat af.
--
-- Uitrolvolgorde: eerst de app live, dan pas db push (alleen schema tmc). De
-- app roept de functie aan met p_campaign_slug zodra er een slug is en valt
-- terug op de oude signatuur zolang deze migratie nog niet gepusht is. Zonder
-- slug gebruikt de app de aanroep zonder de parameter; die werkt voor en na
-- de push.

begin;

revoke all on function tmc.book_opening_trial(uuid, text, text, text, boolean, timestamptz) from public, anon, authenticated, service_role;
drop function tmc.book_opening_trial(uuid, text, text, text, boolean, timestamptz);

create function tmc.book_opening_trial(
  p_session_id uuid,
  p_name text,
  p_email text,
  p_phone_e164 text,
  p_is_test boolean default false,
  p_slot_start_at timestamptz default null,
  p_campaign_slug text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'tmc', 'extensions'
as $$
declare
  -- Vaste besluiten (spec-community-growth.md, gratis openingsperiode).
  c_max_per_session constant int := 4;
  c_max_concurrent_vrij constant int := 4;
  v_name text := trim(coalesce(p_name, ''));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_phone text := trim(coalesce(p_phone_e164, ''));
  v_is_test boolean := coalesce(p_is_test, false);
  v_period_start timestamptz;
  v_period_end timestamptz;
  v_session tmc.class_sessions%rowtype;
  v_slot_end timestamptz;
  v_max int;
  v_peak int;
  v_blocked boolean;
  v_opening_count int;
  v_trial_id uuid;
  v_cancel_token uuid;
  -- Actiepagina (spec-proefles-funnel.md): de slug zoals de app hem
  -- meegeeft, en de gevalideerde waarde die in action_page komt (of null).
  v_slug text := nullif(trim(coalesce(p_campaign_slug, '')), '');
  v_action_page text;
begin
  if v_name = '' or v_email = '' or v_phone = '' then
    return jsonb_build_object('ok', false, 'reason', 'missing_fields');
  end if;
  -- Zelfde vorm als profiles_phone_e164; de app normaliseert met
  -- libphonenumber, dit is de server-side grens.
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_phone');
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    return jsonb_build_object('ok', false, 'reason', 'invalid_email');
  end if;

  -- 1. Periode uit de instellingen (inclusief einde).
  select bs.free_trial_start_at, bs.free_trial_end_at
  into v_period_start, v_period_end
  from tmc.booking_settings bs
  where bs.id = 'singleton';
  if v_period_start is null or v_period_end is null
     or now() < v_period_start or now() > v_period_end then
    return jsonb_build_object('ok', false, 'reason', 'period_closed');
  end if;

  -- 2. Serialiseer per persoon: eerst e-mail, dan telefoon.
  perform pg_advisory_xact_lock(hashtext('opening_trial_email'), hashtext(v_email));
  perform pg_advisory_xact_lock(hashtext('opening_trial_phone'), hashtext(v_phone));

  -- 3. Bestaande klant: een profiel (zelfde is_test-modus) met dit
  --    e-mailadres of dit nummer dat een abonnement (status ongelijk aan
  --    pending) of een eerdere aankoop (order paid of activated) heeft.
  --    profiles.phone is al E.164 (CHECK profiles_phone_e164), dus een
  --    directe vergelijking.
  if exists (
    select 1
    from tmc.profiles p
    where coalesce(p.is_test, false) = v_is_test
      and (lower(trim(coalesce(p.email, ''))) = v_email or p.phone = v_phone)
      and (
        exists (
          select 1 from tmc.memberships m
          where m.profile_id = p.id and m.status <> 'pending'
        )
        or exists (
          select 1 from tmc.orders o
          where o.profile_id = p.id and o.status in ('paid', 'activated')
        )
      )
  ) then
    return jsonb_build_object('ok', false, 'reason', 'already_customer');
  end if;

  -- 4. Al gebruikt: een actieve gratis openingsboeking (paid, attended,
  --    no_show), of een proefles van welke bron ook die attended of no_show
  --    is. Op tijd geannuleerd (status cancelled) telt niet. Zelfde
  --    is_test-modus.
  if exists (
    select 1
    from tmc.trial_bookings tb
    where tb.is_test = v_is_test
      and (
        lower(trim(tb.email)) = v_email
        or tb.phone_e164 = v_phone
        or trim(tb.phone) = v_phone
      )
      and (
        (tb.source = 'opening' and tb.status in ('paid', 'attended', 'no_show'))
        or tb.status in ('attended', 'no_show')
      )
  ) then
    return jsonb_build_object('ok', false, 'reason', 'already_used');
  end if;

  -- 5. Sessie-lock: pint status en capaciteit vast en serialiseert met elke
  --    andere boeking op deze sessie.
  select * into v_session
  from tmc.class_sessions
  where id = p_session_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'session_not_found');
  end if;
  if v_session.status <> 'scheduled' then
    return jsonb_build_object('ok', false, 'reason', 'session_not_scheduled');
  end if;
  if v_session.pillar not in ('yoga_mobility', 'kettlebell', 'kids', 'senior', 'vrij_trainen') then
    return jsonb_build_object('ok', false, 'reason', 'session_not_trial_eligible');
  end if;

  -- 6. Een adres per les (bij vrij trainen per dagsessie), welke bron ook.
  if exists (
    select 1 from tmc.trial_bookings tb
    where tb.session_id = p_session_id
      and lower(trim(tb.email)) = v_email
      and tb.status in ('pending', 'paid', 'attended')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'email_already_booked');
  end if;

  if v_session.pillar = 'vrij_trainen' then
    -- 7a. Vrij trainen: vast uur op een kwartier, in de toekomst, binnen de
    --     dagsessie en binnen de aanwezigheid van Marlon.
    if p_slot_start_at is null then
      return jsonb_build_object('ok', false, 'reason', 'slot_required');
    end if;
    if extract(epoch from p_slot_start_at)::bigint % 900 <> 0 then
      return jsonb_build_object('ok', false, 'reason', 'slot_invalid');
    end if;
    v_slot_end := p_slot_start_at + interval '60 minutes';
    if p_slot_start_at <= now() then
      return jsonb_build_object('ok', false, 'reason', 'slot_in_past');
    end if;
    if p_slot_start_at < v_session.start_at or v_slot_end > v_session.end_at then
      return jsonb_build_object('ok', false, 'reason', 'slot_outside_session');
    end if;
    if not tmc.vrij_trainen_trainer_present(p_slot_start_at, v_slot_end) then
      return jsonb_build_object('ok', false, 'reason', 'outside_presence');
    end if;

    -- Het gewone maximum tegelijk (leden plus alle proefbezoekers) via de
    -- enige telling; een testboeking telt niet mee en wordt er niet op
    -- geweigerd.
    select coalesce(bs.vrij_trainen_max_concurrent, 5) into v_max
    from tmc.booking_settings bs limit 1;
    v_max := coalesce(v_max, 5);

    select p.peak, p.blocked into v_peak, v_blocked
    from tmc.vrij_trainen_slot_peak(p_session_id, p_slot_start_at, v_slot_end) p;

    if v_blocked then
      return jsonb_build_object('ok', false, 'reason', 'slot_blocked');
    end if;
    if not v_is_test and v_peak >= v_max then
      return jsonb_build_object('ok', false, 'reason', 'slot_full');
    end if;

    -- Het openingsquotum: in geen kwartier van het uur al 4 gratis
    -- proefgasten (zelfde is_test-modus).
    select coalesce(max(c.n), 0) into v_opening_count
    from generate_series(p_slot_start_at, v_slot_end - interval '15 minutes', interval '15 minutes') as q(qs)
    cross join lateral (
      select count(*)::int as n
      from tmc.trial_bookings t
      where t.session_id = p_session_id
        and t.source = 'opening'
        and t.status in ('pending', 'paid', 'attended')
        and t.is_test = v_is_test
        and t.slot_start_at <= q.qs
        and t.slot_end_at > q.qs
    ) c;
    if v_opening_count >= c_max_concurrent_vrij then
      return jsonb_build_object('ok', false, 'reason', 'trial_quota_full');
    end if;
  else
    -- 7b. Groepsles: geen slot, in de toekomst, hoogstens 4 gratis
    --     proefplekken per les, en de gewone capaciteit.
    if p_slot_start_at is not null then
      return jsonb_build_object('ok', false, 'reason', 'slot_not_allowed');
    end if;
    if v_session.start_at <= now() then
      return jsonb_build_object('ok', false, 'reason', 'session_in_past');
    end if;

    select count(*) into v_opening_count
    from tmc.trial_bookings t
    where t.session_id = p_session_id
      and t.source = 'opening'
      and t.status in ('pending', 'paid', 'attended')
      and t.is_test = v_is_test;
    if v_opening_count >= c_max_per_session then
      return jsonb_build_object('ok', false, 'reason', 'trial_quota_full');
    end if;

    -- Capaciteit onder de sessie-lock via tmc.session_occupancy(): dezelfde
    -- som als v_session_availability; de trigger enforce_session_capacity
    -- blijft de harde grens.
    if v_session.capacity is not null
       and tmc.session_occupancy(p_session_id) >= v_session.capacity then
      return jsonb_build_object('ok', false, 'reason', 'capacity_full');
    end if;
  end if;

  -- Actiepagina: de slug telt alleen als hij bestaat, actief is en niet
  -- verlopen is (Amsterdamse kalenderdag, inclusief). Anders blijft
  -- action_page null; de boeking gaat gewoon door. De slug bepaalt hier nooit
  -- of de les gratis is en weigert nooit een boeking. Geen lock: alleen lezen.
  if v_slug is not null then
    select cl.slug into v_action_page
    from tmc.campaign_landings cl
    where cl.slug = v_slug
      and cl.active
      and (cl.valid_through is null
           or (now() at time zone 'Europe/Amsterdam')::date <= cl.valid_through);
  end if;

  -- 8. Gratis en direct definitief: status 'paid', prijs 0, geen Mollie,
  --    geen code. phone en phone_e164 beide genormaliseerd.
  insert into tmc.trial_bookings (
    session_id, name, email, phone, phone_e164,
    price_paid_cents, mollie_payment_id, status, trial_code_id, is_test,
    slot_start_at, slot_end_at, source, action_page
  ) values (
    p_session_id, v_name, v_email, v_phone, v_phone,
    0, null, 'paid', null, v_is_test,
    p_slot_start_at, v_slot_end, 'opening', v_action_page
  )
  returning id, cancel_token into v_trial_id, v_cancel_token;

  insert into tmc.events (type, actor_type, actor_id, subject_type, subject_id, payload)
  values (
    'trial_booking.created', 'visitor', null, 'trial_booking', v_trial_id,
    jsonb_build_object(
      'session_id', p_session_id,
      'pillar', v_session.pillar,
      'source', 'opening',
      'price_paid_cents', 0,
      'is_test', v_is_test,
      'slot_start_at', p_slot_start_at,
      'slot_end_at', v_slot_end,
      'action_page', v_action_page
    )
  );

  return jsonb_build_object(
    'ok', true,
    'trial_booking_id', v_trial_id,
    'cancel_token', v_cancel_token,
    'session_id', p_session_id,
    'pillar', v_session.pillar,
    'session_start_at', v_session.start_at,
    'session_end_at', v_session.end_at,
    'slot_start_at', p_slot_start_at,
    'slot_end_at', v_slot_end,
    'action_page', v_action_page
  );
end;
$$;

-- Publiek betekent: via de service-role client in de TS-laag, achter
-- register_opening_trial_attempt. Nooit rechtstreeks door anon of
-- authenticated.
revoke all on function tmc.book_opening_trial(uuid, text, text, text, boolean, timestamptz, text) from public, anon, authenticated;
grant execute on function tmc.book_opening_trial(uuid, text, text, text, boolean, timestamptz, text) to service_role;

comment on function tmc.book_opening_trial(uuid, text, text, text, boolean, timestamptz, text) is
  'Boekt een gratis proefles (groepsles of proefuur vrij trainen) binnen de periode uit tmc.booking_settings. p_campaign_slug: optionele slug van een actiepagina; alleen een actieve, niet verlopen slug komt in trial_bookings.action_page, een andere waarde weigert de boeking niet. Alleen service_role.';

-- ---------------------------------------------------------------------------
-- Zelfcontrole: precies een overload, SECURITY DEFINER, search_path, en
-- EXECUTE alleen voor service_role
-- ---------------------------------------------------------------------------

do $$
declare
  v_count int;
  v_oid oid;
begin
  select count(*) into v_count
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'tmc' and p.proname = 'book_opening_trial';
  if v_count <> 1 then
    raise exception 'book_opening_trial: verwacht 1 overload, gevonden %', v_count;
  end if;

  v_oid := 'tmc.book_opening_trial(uuid, text, text, text, boolean, timestamptz, text)'::regprocedure;

  if not (select prosecdef from pg_proc where oid = v_oid) then
    raise exception 'book_opening_trial is niet SECURITY DEFINER';
  end if;
  if not exists (
    select 1 from pg_proc
    where oid = v_oid and proconfig @> array['search_path=tmc, extensions']
  ) then
    raise exception 'book_opening_trial heeft niet de verwachte search_path';
  end if;
  -- PUBLIC is geen rol: grantee 0 in de ACL. Een lege ACL (null) betekent de
  -- standaardrechten, en die bevatten EXECUTE voor PUBLIC.
  if (select proacl is null from pg_proc where oid = v_oid)
     or exists (
       select 1
       from pg_proc p, aclexplode(p.proacl) a
       where p.oid = v_oid and a.grantee = 0 and a.privilege_type = 'EXECUTE'
     )
     or has_function_privilege('anon', v_oid, 'execute')
     or has_function_privilege('authenticated', v_oid, 'execute') then
    raise exception 'book_opening_trial is uitvoerbaar voor public, anon of authenticated';
  end if;
  if not has_function_privilege('service_role', v_oid, 'execute') then
    raise exception 'book_opening_trial is niet uitvoerbaar voor service_role';
  end if;
  -- De laatste parameter is de optionele slug.
  if (select pronargs <> 7 or pronargdefaults <> 3 from pg_proc where oid = v_oid) then
    raise exception 'book_opening_trial heeft niet de verwachte signatuur';
  end if;
end;
$$;

commit;
