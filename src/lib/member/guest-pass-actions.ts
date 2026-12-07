"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";
import GuestConfirmation from "@/emails/guest_confirmation";
import { formatTimeRange, formatWeekdayDate } from "@/lib/format-date";
import { notifyTrainerLastMinuteBooking } from "@/lib/alerts/last-minute-trainer";
import { notifyBookingPush } from "@/lib/alerts/booking-push";
import {
  allocationFor,
  currentPeriod,
  DEFAULT_CYCLE_WEEKS,
  GUEST_VISIT_MAX_WITHIN_WINDOW,
  GUEST_VISIT_WINDOW_MONTHS,
} from "./guest-pass-allocation";

export type GuestPassResult =
  | {
      ok: true;
      message: string;
      allocated?: number;
      used?: number;
      remaining?: number;
      periodEnd?: string;
    }
  | { ok: false; message: string };

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.themovementclub.nl";
}

/**
 * Find or lazily create the current-period guest-passes row for a member.
 * Returns null if the member has no membership that qualifies for passes.
 * We write with the admin client because lazy-allocation is a
 * read-path side-effect that would otherwise need a separate policy.
 */
async function ensureCurrentPeriod(profileId: string): Promise<
  | {
      id: string;
      allocated: number;
      used: number;
      periodStart: string;
      periodEnd: string;
      membershipId: string | null;
    }
  | null
> {
  const admin = createAdminClient();

  const { data: memberships } = await admin
    .from("memberships")
    .select(
      "id, plan_type, frequency_cap, status, start_date, billing_cycle_weeks",
    )
    .eq("profile_id", profileId)
    .in("status", ["active", "paused"])
    .order("start_date", { ascending: false });

  const membership = memberships?.[0] ?? null;
  if (!membership) return null;

  const allocation = allocationFor({
    planType: membership.plan_type,
    frequencyCap: membership.frequency_cap,
    status: membership.status,
  });
  if (allocation === 0) return null;

  const cycleWeeks = membership.billing_cycle_weeks ?? DEFAULT_CYCLE_WEEKS;
  const { periodStart, periodEnd } = currentPeriod(
    membership.start_date,
    cycleWeeks,
  );

  const { data: existing } = await admin
    .from("guest_passes")
    .select("id, passes_allocated, passes_used")
    .eq("profile_id", profileId)
    .eq("period_start", periodStart)
    .maybeSingle();

  if (existing) {
    return {
      id: existing.id,
      allocated: existing.passes_allocated,
      used: existing.passes_used,
      periodStart,
      periodEnd,
      membershipId: membership.id,
    };
  }

  const { data: created, error } = await admin
    .from("guest_passes")
    .insert({
      profile_id: profileId,
      membership_id: membership.id,
      period_start: periodStart,
      period_end: periodEnd,
      passes_allocated: allocation,
      passes_used: 0,
    })
    .select("id, passes_allocated, passes_used")
    .single();

  if (error || !created) {
    console.error("[ensureCurrentPeriod] insert failed", error);
    return null;
  }

  return {
    id: created.id,
    allocated: created.passes_allocated,
    used: created.passes_used,
    periodStart,
    periodEnd,
    membershipId: membership.id,
  };
}

// ----------------------------------------------------------------------------
// Status — returns the member's current pass state for UI.
// ----------------------------------------------------------------------------

export interface GuestPassStatus {
  eligible: boolean;
  allocated: number;
  used: number;
  remaining: number;
  periodStart: string | null;
  periodEnd: string | null;
  invitedThisPeriod: GuestVisit[];
}

export interface GuestVisit {
  id: string;
  guestName: string;
  sessionStart: string;
  className: string;
  status: string;
}

export async function getGuestPassStatus(): Promise<GuestPassStatus> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return {
      eligible: false,
      allocated: 0,
      used: 0,
      remaining: 0,
      periodStart: null,
      periodEnd: null,
      invitedThisPeriod: [],
    };
  }

  const period = await ensureCurrentPeriod(user.id);
  if (!period) {
    return {
      eligible: false,
      allocated: 0,
      used: 0,
      remaining: 0,
      periodStart: null,
      periodEnd: null,
      invitedThisPeriod: [],
    };
  }

  const admin = createAdminClient();
  const { data: bookings } = await admin
    .from("guest_bookings")
    .select(
      `id, guest_name, status,
       session:class_sessions(start_at, class_type:class_types(name))`,
    )
    .eq("guest_pass_id", period.id)
    .order("booked_at", { ascending: false });

  type S = {
    start_at: string;
    class_type: { name: string | null } | { name: string | null }[] | null;
  } | null;

  const invited: GuestVisit[] = (bookings ?? []).map((b) => {
    const s = (Array.isArray(b.session) ? b.session[0] : b.session) as S;
    const ct = s
      ? ((Array.isArray(s.class_type) ? s.class_type[0] : s.class_type) as {
          name: string | null;
        } | null)
      : null;
    return {
      id: b.id,
      guestName: b.guest_name,
      sessionStart: s?.start_at ?? "",
      className: ct?.name ?? "Sessie",
      status: b.status,
    };
  });

  return {
    eligible: true,
    allocated: period.allocated,
    used: period.used,
    remaining: Math.max(0, period.allocated - period.used),
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    invitedThisPeriod: invited,
  };
}

// ----------------------------------------------------------------------------
// Book a guest into a session.
// ----------------------------------------------------------------------------

interface BookGuestInput {
  sessionId: string;
  guestName: string;
  guestEmail: string;
}

export async function bookGuest(
  input: BookGuestInput,
): Promise<GuestPassResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Je bent uitgelogd." };

  const name = input.guestName.trim();
  const email = input.guestEmail.trim().toLowerCase();
  if (!name) return { ok: false, message: "Naam van je gast is verplicht." };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, message: "E-mail klopt niet." };
  }

  const period = await ensureCurrentPeriod(user.id);
  if (!period) {
    return {
      ok: false,
      message:
        "Je abonnement geeft geen recht op guest passes. Vraag Marlon over een upgrade.",
    };
  }
  if (period.used >= period.allocated) {
    return {
      ok: false,
      message: "Je guest passes voor deze periode zijn op.",
    };
  }

  const admin = createAdminClient();

  // 1. Guest mag geen actief lid zijn bij TMC.
  const { data: existingMemberProfile } = await admin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  if (existingMemberProfile) {
    const { count: activeMemberships } = await admin
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", existingMemberProfile.id)
      .in("status", ["active", "paused"]);
    if ((activeMemberships ?? 0) > 0) {
      return {
        ok: false,
        message:
          "Dit e-mailadres hoort al bij een actief lid. Ze kunnen gewoon zelf boeken.",
      };
    }
  }

  // 2. Rate-limit — gast mag maximaal 2× per 3 maanden.
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - GUEST_VISIT_WINDOW_MONTHS);
  const { count: recentCount } = await admin
    .from("guest_bookings")
    .select("id", { count: "exact", head: true })
    .eq("guest_email", email)
    .in("status", ["booked", "attended"])
    .gte("booked_at", cutoff.toISOString());

  if ((recentCount ?? 0) >= GUEST_VISIT_MAX_WITHIN_WINDOW) {
    return {
      ok: false,
      message:
        `${name} is al ${GUEST_VISIT_MAX_WITHIN_WINDOW}× te gast geweest dit kwartaal. Een lidmaatschap ligt nu voor de hand — laat 'm even langs Marlon lopen.`,
    };
  }

  // 3. Atomaire boeking via de DB-gate (tmc.book_guest_session, migratie
  //    20260810): lockt de pass-rij en de sessie-rij, telt capaciteit over
  //    leden + trials + gasten via tmc.session_occupancy(), en doet insert,
  //    passes_used-increment en het guest.booked-event in één transactie.
  //    Via de user-client, zodat auth.uid() in de RPC klopt.
  const { data: rpcData, error: rpcError } = await supabase.rpc(
    "book_guest_session",
    {
      p_session_id: input.sessionId,
      p_guest_pass_id: period.id,
      p_guest_name: name,
      p_guest_email: email,
    },
  );

  if (rpcError || !rpcData) {
    console.error("[bookGuest] book_guest_session failed", rpcError);
    return { ok: false, message: "Gast toevoegen lukte niet." };
  }

  const result = rpcData as {
    ok: boolean;
    reason?: string;
    guest_booking_id?: string;
    passes_allocated?: number;
    passes_used?: number;
  };

  if (!result.ok) {
    switch (result.reason) {
      case "capacity_full":
        return { ok: false, message: "Deze sessie is vol." };
      case "already_booked":
        return { ok: false, message: "Deze gast staat al op deze sessie." };
      case "session_not_found":
        return { ok: false, message: "Sessie niet gevonden." };
      case "session_not_scheduled":
        return { ok: false, message: "Deze sessie staat niet open." };
      case "session_in_past":
        return { ok: false, message: "Sessie is al begonnen of voorbij." };
      case "no_passes_left":
        return {
          ok: false,
          message: "Je guest passes voor deze periode zijn op.",
        };
      case "pass_period_invalid":
        return {
          ok: false,
          message: "Deze pass-periode is verlopen. Probeer het opnieuw.",
        };
      default:
        console.error("[bookGuest] geweigerd", result.reason);
        return { ok: false, message: "Gast toevoegen lukte niet." };
    }
  }

  // Last-minute trainersmelding (spec-last-minute-alerts.md): fire-and-forget,
  // de helper throwt nooit; de gast staat al vast in de database.
  if (result.guest_booking_id) {
    void notifyTrainerLastMinuteBooking({
      sessionId: input.sessionId,
      source: "guest",
      participantId: result.guest_booking_id,
    });
    // Boekingspush (spec-last-minute-alerts.md, sectie "Boekingspush"):
    // alleen na `ok: true` van de RPC (een herhaling geeft already_booked).
    // Gepland met after(): de push begint met databasequeries, en een losse
    // promise mag Vercel na de respons bevriezen. after() vertraagt de
    // respons aan het lid niet. De helper throwt nooit.
    const pushGuestBookingId = result.guest_booking_id;
    after(async () => {
      await notifyBookingPush({ source: "guest", participantId: pushGuestBookingId });
    });
  }

  // 4. Sessie-details puur voor de bevestigingsmail; de gate zat in de RPC.
  const { data: session } = await admin
    .from("class_sessions")
    .select(
      `start_at, end_at,
       class_type:class_types(name),
       trainer:trainers(display_name)`,
    )
    .eq("id", input.sessionId)
    .maybeSingle();

  // 5. Fetch member name for the email greeting.
  const { data: memberProfile } = await admin
    .from("profiles")
    .select("first_name")
    .eq("id", user.id)
    .maybeSingle();

  // 6. Fire-and-forget guest email. reminder_sent is de afleverstempel van
  //    deze bevestigingsmail (er is geen aparte herinneringsmail voor
  //    gasten; de send-reminders-cron leest guest_bookings niet) en gaat
  //    alleen op true als MailerSend de mail heeft geaccepteerd. sendEmail
  //    throwt nooit en logt zelf bij een weigering; een false blijft hier
  //    zichtbaar in de database in plaats van gemaskeerd. Mail is
  //    best-effort: de boeking staat al vast in de DB, dus een ontbrekende
  //    sessie-rij slaat alleen de mail over.
  if (session) {
    const classType = (
      Array.isArray(session.class_type)
        ? session.class_type[0]
        : session.class_type
    ) as { name: string | null } | null;
    const trainer = (
      Array.isArray(session.trainer) ? session.trainer[0] : session.trainer
    ) as { display_name: string | null } | null;

    const start = new Date(session.start_at);
    const end = new Date(session.end_at);
    const whenLabel = `${formatWeekdayDate(start)} · ${formatTimeRange(start, end)}`;

    void (async () => {
      try {
        const sent = await sendEmail({
          to: email,
          toName: name,
          subject: `Je staat op de lijst: ${classType?.name ?? "een sessie"} bij The Movement Club`,
          react: GuestConfirmation({
            guestFirstName: name.split(" ")[0] ?? name,
            memberFirstName: memberProfile?.first_name ?? "een lid",
            className: classType?.name ?? "Sessie",
            trainerName: trainer?.display_name ?? "je coach",
            whenLabel,
            siteUrl: siteUrl(),
          }),
        });
        if (!sent) {
          // Geen gast-PII in de log; het adres staat al op de rij zelf.
          console.error("[bookGuest] guest confirmation not sent", {
            guestBookingId: result.guest_booking_id ?? null,
            sessionId: input.sessionId,
          });
          return;
        }
        await admin
          .from("guest_bookings")
          .update({ reminder_sent: true })
          .eq("session_id", input.sessionId)
          .eq("guest_email", email);
      } catch (err) {
        console.error("[bookGuest] guest email failed", err);
      }
    })();
  }

  revalidatePath("/app/rooster");
  revalidatePath("/app/abonnement");

  const allocated = result.passes_allocated ?? period.allocated;
  const used = result.passes_used ?? period.used + 1;
  return {
    ok: true,
    message: `${name} staat op de lijst. Bevestiging gaat per mail.`,
    allocated,
    used,
    remaining: Math.max(0, allocated - used),
    periodEnd: period.periodEnd,
  };
}
