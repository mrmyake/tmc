-- Extra les: een geannuleerde boeking herleeft niet meer na de refund
-- (spec-weekcap-extra-les.md, branch fix/extra-class-cancel-flow).
--
-- Aanleiding. Een lid annuleerde op tijd een betaalde extra les. De
-- terugbetaling ging naar Mollie, en toen Mollie die verwerkte kwam er een
-- webhook op de betaling. Die betaling staat dan nog op 'paid', dus de
-- webhook paste de uitkomst 'paid' opnieuw toe. De cancelled-tak van
-- tmc.confirm_extra_class_booking behandelde elke geannuleerde rij als een
-- te late betaling en zette de boeking terug op booked: nieuwe
-- bevestigingsmail, trainersmelding en later aanwezigheid, terwijl het geld
-- terug was. Gezien op 2026-10-26 en 2026-12-06.
--
-- Wat verandert. Alsnog bevestigen na een annulering mag alleen nog als
--   a. de rij is vrijgegeven door de betaling zelf: cancellation_reason
--      begint met 'payment_' (payment_expired, payment_failed,
--      payment_canceled; de laatste ook als het lid de pending betaling
--      afbrak), en
--   b. er geen rij in tmc.payment_refunds met dit booking_id bestaat.
-- In alle andere gevallen (op tijd of te laat geannuleerd door het lid,
-- verschoven, geannuleerd door de studio, of al een terugbetaling
-- aangevraagd): ok = true, result = 'ignored', status = 'cancelled', zonder
-- mutatie. De rest van de functie is letterlijk de live definitie van
-- 2026-12-09 (pg_get_functiondef).
--
-- Geen datareparatie: bestaande boekingen blijven zoals ze zijn.
--
-- Drop en recreate in een transactie. Na de create trekt de event trigger
-- tmc_new_function_default_privileges het standaardrecht van PUBLIC en anon
-- in; de revoke en grant hieronder herstellen de rechten expliciet zoals ze
-- live stonden (postgres en service_role), en de zelfcheck controleert dat.

begin;

drop function if exists tmc.confirm_extra_class_booking(uuid, text, text);

create function tmc.confirm_extra_class_booking(
  p_booking_id uuid,
  p_mollie_payment_id text,
  p_outcome text
)
returns jsonb
language plpgsql
security definer
set search_path to 'tmc', 'extensions'
as $function$
declare
  v_booking tmc.bookings%rowtype;
  g record;
  v_minutes int;
  v_waitlist_confirmed int := 0;
begin
  if auth.uid() is not null then
    raise exception 'confirm_extra_class_booking is service-role only.' using errcode = '42501';
  end if;
  if p_outcome not in ('paid', 'failed', 'expired', 'canceled') then
    return jsonb_build_object('ok', false, 'reason', 'invalid_outcome');
  end if;

  select * into v_booking from tmc.bookings where id = p_booking_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'booking_not_found');
  end if;
  if v_booking.drop_in_payment_id is distinct from p_mollie_payment_id then
    return jsonb_build_object('ok', false, 'reason', 'payment_mismatch');
  end if;

  if p_outcome <> 'paid' then
    if v_booking.status = 'pending_payment' then
      update tmc.bookings
      set status = 'cancelled', cancelled_at = now(),
          cancellation_reason = 'payment_' || p_outcome,
          hold_expires_at = null
      where id = p_booking_id;
      return jsonb_build_object('ok', true, 'result', 'released',
        'profile_id', v_booking.profile_id, 'session_id', v_booking.session_id);
    end if;
    return jsonb_build_object('ok', true, 'result', 'ignored', 'status', v_booking.status);
  end if;

  -- paid
  if v_booking.status = 'booked' then
    return jsonb_build_object('ok', true, 'result', 'already_confirmed',
      'profile_id', v_booking.profile_id, 'session_id', v_booking.session_id);
  end if;

  if v_booking.status = 'cancelled' then
    -- Alleen een rij die door de betaling zelf is vrijgegeven (verlopen,
    -- mislukt of afgebroken) kan een te late betaling zijn. Een annulering
    -- door het lid of de studio is definitief, en zodra er een terugbetaling
    -- is aangevraagd valt er niets meer te bevestigen: 'paid' is dan een
    -- refund-update van Mollie, geen nieuwe betaling.
    if left(coalesce(v_booking.cancellation_reason, ''), 8) <> 'payment_'
       or exists (select 1 from tmc.payment_refunds r where r.booking_id = p_booking_id) then
      return jsonb_build_object('ok', true, 'result', 'ignored', 'status', 'cancelled');
    end if;

    -- Te late betaling: alleen alsnog bevestigen als de gate het nu nog
    -- toelaat. De eigen geannuleerde rij telt niet als dubbelboeking.
    if v_booking.pillar = 'vrij_trainen' then
      v_minutes := extract(epoch from (v_booking.slot_end_at - v_booking.slot_start_at))::int / 60;
    end if;
    select * into g
    from tmc.booking_gate(v_booking.profile_id, v_booking.session_id,
                          v_booking.slot_start_at, v_minutes, false, false, true);
    if g.o_reason is not null and g.o_reason <> 'extra_class_not_needed' then
      return jsonb_build_object('ok', true, 'result', 'refund_needed', 'reason', g.o_reason,
        'profile_id', v_booking.profile_id, 'session_id', v_booking.session_id);
    end if;
  elsif v_booking.status <> 'pending_payment' then
    return jsonb_build_object('ok', true, 'result', 'ignored', 'status', v_booking.status);
  end if;

  begin
    update tmc.bookings
    set status = 'booked', hold_expires_at = null,
        cancelled_at = null, cancellation_reason = null
    where id = p_booking_id;
  exception
    when unique_violation then
      return jsonb_build_object('ok', true, 'result', 'refund_needed', 'reason', 'already_booked',
        'profile_id', v_booking.profile_id, 'session_id', v_booking.session_id);
    when raise_exception then
      if sqlerrm in ('slot_full', 'slot_blocked', 'session_capacity_exceeded') then
        return jsonb_build_object('ok', true, 'result', 'refund_needed', 'reason', sqlerrm,
          'profile_id', v_booking.profile_id, 'session_id', v_booking.session_id);
      end if;
      raise;
  end;

  update tmc.waitlist_entries
  set confirmed_at = now()
  where session_id = v_booking.session_id
    and profile_id = v_booking.profile_id
    and confirmed_at is null
    and expired_at is null;
  get diagnostics v_waitlist_confirmed = row_count;

  return jsonb_build_object(
    'ok', true,
    'result', case when v_booking.status = 'cancelled' then 'confirmed_late' else 'confirmed' end,
    'profile_id', v_booking.profile_id,
    'session_id', v_booking.session_id,
    'pillar', v_booking.pillar,
    'slot_start_at', v_booking.slot_start_at,
    'slot_end_at', v_booking.slot_end_at,
    'waitlist_confirmed', v_waitlist_confirmed > 0
  );
end;
$function$;

revoke execute on function tmc.confirm_extra_class_booking(uuid, text, text) from public, anon, authenticated;
grant execute on function tmc.confirm_extra_class_booking(uuid, text, text) to service_role;

-- Zelfcheck: definitie en rechten. Hangt niet af van app-data.
do $$
declare
  v_name text := 'tmc.confirm_extra_class_booking(uuid, text, text)';
  v_def text;
begin
  select pg_get_functiondef(v_name::regprocedure) into v_def;

  if v_def not ilike '%security definer%' then
    raise exception 'confirm_extra_class_booking: geen SECURITY DEFINER';
  end if;
  if v_def not ilike '%search_path%' then
    raise exception 'confirm_extra_class_booking: search_path ontbreekt';
  end if;
  if v_def not ilike '%payment_refunds%' or v_def not like '%''payment_''%' then
    raise exception 'confirm_extra_class_booking: de poort op annuleringsreden en terugbetaling ontbreekt';
  end if;

  if not has_function_privilege('service_role', v_name, 'execute') then
    raise exception 'confirm_extra_class_booking: service_role mist EXECUTE';
  end if;
  if has_function_privilege('authenticated', v_name, 'execute') then
    raise exception 'confirm_extra_class_booking: authenticated heeft EXECUTE';
  end if;
  if has_function_privilege('anon', v_name, 'execute') then
    raise exception 'confirm_extra_class_booking: anon heeft EXECUTE';
  end if;
  if exists (
    select 1 from pg_proc p
    where p.oid = v_name::regprocedure
      and exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE')
  ) then
    raise exception 'confirm_extra_class_booking: PUBLIC heeft EXECUTE';
  end if;
end $$;

commit;
