"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { emitEvent } from "@/lib/events/emit";
import { sendEmail } from "@/lib/email";
import BookingConfirmation from "@/emails/booking_confirmation";
import BookingCancelled from "@/emails/booking_cancelled";
import {
  formatRelativeWhen,
  formatTimeRange,
  formatWeekdayDate,
} from "@/lib/format-date";
import { bookingTimes } from "./booking-times";
import { NO_COVERAGE_COPY, WEEKLY_CAP_REACHED_COPY, type ExtraClassOffer } from "./can-book";
import { processPaymentRefund } from "@/lib/refunds/process";
import { sendNotification } from "@/lib/ntfy";
import { isTestEmail } from "@/lib/test-email";
import { cancelCopy, creditReturnFailedAlert, type CancelOutcome } from "./cancel-copy";
import { loadCancelTermLabel } from "./cancel-term";
import { notifyTrainerLastMinuteBooking } from "@/lib/alerts/last-minute-trainer";
import { notifyBookingPush } from "@/lib/alerts/booking-push";
import { memberBookingPushSource } from "@/lib/alerts/booking-push-core";

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.themovementclub.nl";
}

/**
 * bookings.credits_used van een zojuist geannuleerde boeking. Null als de
 * waarde niet te lezen is; de aanroeper behandelt dat als "geen probleem
 * vastgesteld" en nooit als een mislukte teruggave.
 */
async function readCreditsUsed(bookingId: string): Promise<number | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("bookings")
      .select("credits_used")
      .eq("id", bookingId)
      .maybeSingle();
    if (error || !data) {
      console.warn("[cancelBooking] credits_used niet gelezen", bookingId, error?.message ?? "geen rij");
      return null;
    }
    const value = (data as { credits_used: number | null }).credits_used;
    return typeof value === "number" ? value : null;
  } catch (err) {
    console.warn("[cancelBooking] credits_used niet gelezen", bookingId, err);
    return null;
  }
}

/**
 * Stafmelding dat een rit niet is teruggezet. Throwt nooit; faalt de lookup
 * van het lid, dan gaat de melding met alleen het profiel-id de deur uit.
 */
async function notifyCreditReturnFailed(args: {
  bookingId: string;
  profileId: string;
  credits: number;
}): Promise<void> {
  let memberName: string | null = null;
  let test = false;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("profiles")
      .select("first_name, last_name, email, is_test")
      .eq("id", args.profileId)
      .maybeSingle();
    const profile = data as
      | { first_name: string | null; last_name: string | null; email: string | null; is_test: boolean | null }
      | null;
    if (profile) {
      memberName = `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() || null;
      test = profile.is_test === true || isTestEmail(profile.email);
    }
  } catch (err) {
    console.warn("[cancelBooking] lid niet gelezen voor de stafmelding", args.profileId, err);
  }
  const alert = creditReturnFailedAlert({ ...args, memberName });
  await sendNotification(alert.title, alert.message, "warning", { test });
}

/** Fire-and-forget booking-confirmation email. Never blocks the action. */
async function sendBookingConfirmationEmail(args: {
  profileId: string;
  sessionId: string;
  /** Vrij trainen: het geboekte slot is de tijd in de mail. */
  slotStartAt?: string | null;
  slotEndAt?: string | null;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const [profileRes, sessionRes] = await Promise.all([
      admin
        .from("profiles")
        .select("first_name, email")
        .eq("id", args.profileId)
        .maybeSingle(),
      admin
        .from("class_sessions")
        .select(
          `start_at, end_at, pillar,
           class_type:class_types(name),
           trainer:trainers(display_name)`,
        )
        .eq("id", args.sessionId)
        .maybeSingle(),
    ]);
    const profile = profileRes.data;
    const sessionRow = sessionRes.data;
    if (!profile?.email || !sessionRow) return;
    // Termijnzin uit booking_settings (groepsles in uren, vrij trainen in
    // minuten); null bij een fout, dan valt de zin weg.
    const cancelTermLabel = await loadCancelTermLabel(admin, sessionRow.pillar);

    type Ref<T> = T | T[] | null;
    const ct = (Array.isArray(sessionRow.class_type)
      ? sessionRow.class_type[0]
      : sessionRow.class_type) as { name: string | null } | null;
    const tr = (Array.isArray(sessionRow.trainer)
      ? sessionRow.trainer[0]
      : sessionRow.trainer) as { display_name: string | null } | null;
    void (0 as unknown as Ref<never>);

    const times = bookingTimes(
      { slot_start_at: args.slotStartAt, slot_end_at: args.slotEndAt },
      sessionRow,
    );
    const start = new Date(times.startAt);
    const end = new Date(times.endAt);
    const whenLabel = `${formatRelativeWhen(start).replace(/\s·\s.*/, "")} · ${formatTimeRange(start, end)}`;

    await sendEmail({
      to: profile.email,
      toName: profile.first_name ?? undefined,
      subject: `Bevestigd: ${ct?.name ?? "Sessie"} ${whenLabel}`,
      react: BookingConfirmation({
        firstName: profile.first_name ?? "",
        className: ct?.name ?? "Sessie",
        trainerName: tr?.display_name ?? "je coach",
        whenLabel,
        siteUrl: siteUrl(),
        cancelTermLabel,
      }),
    });
  } catch (err) {
    console.error("[booking-confirmation email] skipped", err);
  }
}

/** Fire-and-forget cancellation-by-member email. Never blocks the action. */
async function sendBookingCancelledEmail(args: {
  profileId: string;
  bookingId: string;
  sessionId: string;
  /** Variant, verschuiving en bedrag uit cancelOutcome: dezelfde tekst als de app. */
  outcome: CancelOutcome;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const [profileRes, sessionRes, bookingRes] = await Promise.all([
      admin
        .from("profiles")
        .select("first_name, email")
        .eq("id", args.profileId)
        .maybeSingle(),
      admin
        .from("class_sessions")
        .select(
          `start_at, end_at, class_type:class_types(name)`,
        )
        .eq("id", args.sessionId)
        .maybeSingle(),
      admin
        .from("bookings")
        .select("slot_start_at, slot_end_at")
        .eq("id", args.bookingId)
        .maybeSingle(),
    ]);
    const profile = profileRes.data;
    const sessionRow = sessionRes.data;
    if (!profile?.email || !sessionRow) return;

    const ct = (Array.isArray(sessionRow.class_type)
      ? sessionRow.class_type[0]
      : sessionRow.class_type) as { name: string | null } | null;
    const times = bookingTimes(bookingRes.data ?? {}, sessionRow);
    const start = new Date(times.startAt);
    const end = new Date(times.endAt);
    const whenLabel = `${formatWeekdayDate(start)} · ${formatTimeRange(start, end)}`;

    await sendEmail({
      to: profile.email,
      toName: profile.first_name ?? undefined,
      subject: `Geannuleerd: ${ct?.name ?? "Sessie"}`,
      react: BookingCancelled({
        firstName: profile.first_name ?? "",
        className: ct?.name ?? "Sessie",
        whenLabel,
        variant: args.outcome.variant,
        rescheduled: args.outcome.rescheduled,
        amountCents: args.outcome.amountCents,
        siteUrl: siteUrl(),
      }),
    });
  } catch (err) {
    console.error("[booking-cancelled email] skipped", err);
  }
}

export type BookingActionResult =
  | {
      ok: true;
      action: "booked" | "waitlisted" | "cancelled" | "left_waitlist";
      message: string;
    }
  | {
      ok: false;
      message: string;
      /**
       * Weigerreden uit tmc.book_class_session (bv. slot_full, slot_blocked).
       * De slotkiezer laadt bij slot_full en slot_blocked het raster opnieuw.
       */
      reason?: string;
      /**
       * Bij weekly_cap_reached en no_coverage: of het lid een extra les kan
       * bijkopen en voor hoeveel, uit tmc.book_class_session
       * (spec-weekcap-extra-les.md). De prijs komt nooit van de client.
       */
      extraClass?: ExtraClassOffer;
    };

export interface CreateBookingOptions {
  /**
   * Alleen vrij trainen: het gekozen slot (spec-vrij-trainen-slots.md).
   * Zonder slot geeft de RPC op vrij trainen slot_required.
   */
  slot?: { startAt: string; minutes: number };
}

/**
 * Copy voor de weiger-redenen die tmc.book_class_session teruggeeft. De
 * harde regels zelf leven sinds audit-fix #3 in de SECURITY DEFINER RPC;
 * dit is alleen de vertaling naar user-facing tekst.
 */
const BOOK_REASON_COPY: Record<string, string> = {
  session_not_found: "Sessie niet gevonden.",
  profile_not_found: "Profiel niet gevonden.",
  age_mismatch: "Deze sessie valt buiten jouw leeftijdscategorie.",
  booking_window_closed: "Nog niet open voor boeking.",
  session_not_scheduled: "Deze sessie is niet meer beschikbaar.",
  session_in_past: "Deze sessie is al voorbij.",
  capacity_full: "Vol. Je kunt je op de wachtlijst zetten.",
  strike_blocked:
    "Door meerdere no-shows is boeken tijdelijk geblokkeerd. Neem contact op als je vragen hebt.",
  // Harde weekcap per abonnement (spec-weekcap-extra-les.md); dezelfde
  // tekst als REASON_COPY in can-book.ts.
  weekly_cap_reached: WEEKLY_CAP_REACHED_COPY,
  daily_cap_reached: "Maximaal twee sessies per dag.",
  no_coverage: NO_COVERAGE_COPY,
  already_booked: "Je hebt deze sessie al geboekt.",
  // Vrij trainen met slots (spec-vrij-trainen-slots.md).
  // COPY: confirm met Marlon
  slot_required: "Kies een tijdslot om vrij trainen te boeken.",
  // COPY: confirm met Marlon
  slot_invalid: "Kies een starttijd op het kwartier en een duur van 30 tot 90 minuten.",
  // COPY: confirm met Marlon
  slot_outside_session: "Dit tijdslot valt buiten de openingstijden van vrij trainen.",
  // COPY: confirm met Marlon
  slot_not_allowed: "Voor deze les kies je geen tijdslot.",
  // COPY: confirm met Marlon
  slot_full: "Dit tijdslot zit vol. Kies een ander moment.",
  // COPY: confirm met Marlon
  slot_blocked: "Op dit moment is de studio bezet door een les. Kies een ander moment.",
  // Wachtlijst (tmc.join_waitlist geeft dezelfde redenen als book_class_session,
  // plus deze twee).
  // COPY: confirm met Marlon
  already_on_waitlist: "Je staat al op de wachtlijst voor deze les.",
  // COPY: confirm met Marlon
  spots_available: "Er is weer plek. Je kunt gewoon boeken.",
};

// Vol zonder wachtlijstoptie: het lid heeft al een open wachtlijstplek of
// -promotie voor deze les en de gereserveerde plekken van anderen vullen de
// rest.
// COPY: confirm met Marlon
const CAPACITY_FULL_NO_WAITLIST = "Deze les is vol.";

type BookClassSessionResult = {
  ok: boolean;
  reason?: string;
  can_join_waitlist?: boolean;
  booking_id?: string;
  membership_id?: string | null;
  credits_used?: number;
  pillar?: string;
  session_date?: string;
  slot_start_at?: string | null;
  slot_end_at?: string | null;
  /** True als deze boeking een open wachtlijstpromotie bevestigde. */
  waitlist_confirmed?: boolean;
  extra_class_available?: boolean;
  extra_class_price_cents?: number | null;
};

type CancelClassBookingResult = {
  ok: boolean;
  reason?: string;
  session_id?: string;
  pillar?: string;
  within_window?: boolean;
  /** Kosteloos door een verschuiving van de les (spec-session-overrides.md). */
  free_after_reschedule?: boolean;
  credits_refunded?: boolean;
  /** Een pending extra les is afgebroken voordat er betaald was. */
  aborted_pending?: boolean;
  /** Bijgekochte extra les (spec-weekcap-extra-les.md). */
  paid_extra_class?: boolean;
  refund_id?: string | null;
  refund_amount_cents?: number | null;
  refund_skipped?: string | null;
};

export async function createBooking(
  sessionId: string,
  options: CreateBookingOptions = {},
): Promise<BookingActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Je bent uitgelogd." };

  // Alle harde regels (capaciteit, weekcap per abonnement, dekking, credits)
  // plus de insert en credit-aftrek zitten atomair in de SECURITY DEFINER
  // RPC (audit-fix #3; weekcap hard sinds spec-weekcap-extra-les.md PR A,
  // de zachte TS-nudge van voorheen is weg).
  // Slotparameters alleen meesturen als er een slot is gekozen, zodat de
  // aanroep voor gewone lessen gelijk blijft.
  const rpcResult = await supabase.rpc("book_class_session", {
    p_session_id: sessionId,
    ...(options.slot
      ? { p_slot_start_at: options.slot.startAt, p_slot_minutes: options.slot.minutes }
      : {}),
  });

  if (rpcResult.error) {
    console.error("[createBooking] rpc failed", rpcResult.error);
    return { ok: false, message: "Boeken lukte niet. Probeer het opnieuw." };
  }

  const result = rpcResult.data as BookClassSessionResult;

  if (!result.ok) {
    if (result.reason === "capacity_full") {
      // Vol geworden tussen het laden van het rooster en de klik: meteen op
      // de wachtlijst, zoals de sheet bij "Vol" ook zou doen. Zonder
      // wachtlijstoptie (eigen open entry) alleen de melding.
      if (result.can_join_waitlist) {
        return await joinWaitlistCore(supabase, sessionId);
      }
      return { ok: false, reason: result.reason, message: CAPACITY_FULL_NO_WAITLIST };
    }
    return {
      ok: false,
      reason: result.reason,
      message:
        BOOK_REASON_COPY[result.reason ?? ""] ??
        "Boeken lukte niet. Probeer het opnieuw.",
      ...(result.reason === "weekly_cap_reached" || result.reason === "no_coverage"
        ? {
            extraClass: {
              available: result.extra_class_available === true,
              priceCents: result.extra_class_price_cents ?? null,
            },
          }
        : {}),
    };
  }

  await emitEvent({
    type: "booking.created",
    actorType: "member",
    actorId: user.id,
    subjectType: "booking",
    subjectId: result.booking_id ?? null,
    payload: {
      profile_id: user.id,
      session_id: sessionId,
      membership_id: result.membership_id ?? null,
      credits_used: result.credits_used ?? 0,
      pillar: result.pillar ?? null,
      session_date: result.session_date ?? null,
    },
  });

  revalidatePath("/app/rooster");
  revalidatePath("/app");
  revalidatePath("/app/boekingen");

  // Fire-and-forget confirmation email. Catch inside helper so this can
  // never crash the action.
  void sendBookingConfirmationEmail({
    profileId: user.id,
    sessionId,
    slotStartAt: result.slot_start_at ?? null,
    slotEndAt: result.slot_end_at ?? null,
  });

  // Last-minute trainersmelding (spec-last-minute-alerts.md): fire-and-forget,
  // de helper throwt nooit en slaat vrij trainen zelf over. Een bevestigde
  // wachtlijstpromotie is in de mail een eigen soort.
  if (result.booking_id) {
    void notifyTrainerLastMinuteBooking({
      sessionId,
      source: result.waitlist_confirmed ? "waitlist" : "member",
      participantId: result.booking_id,
    });
  }

  // Boekingspush (spec-last-minute-alerts.md, sectie "Boekingspush"), voor
  // groepsles en vrij trainen. Alleen hier, na `ok: true` van de RPC; een
  // herhaling geeft already_booked en komt hier niet. Gepland met after():
  // de push begint met databasequeries, en een losse promise mag Vercel na
  // de respons bevriezen. after() houdt de functie in leven tot de callback
  // klaar is en vertraagt de respons aan het lid niet. De helper throwt
  // nooit en doet niets zonder NTFY_BOOKINGS_TOPIC.
  const pushSource = memberBookingPushSource(result);
  if (pushSource && result.booking_id) {
    const pushBookingId = result.booking_id;
    after(async () => {
      await notifyBookingPush({ source: pushSource, participantId: pushBookingId });
    });
  }

  return {
    ok: true,
    action: "booked",
    message: "Je sessie staat. Tot dan.",
  };
}

type JoinWaitlistResult = {
  ok: boolean;
  reason?: string;
  entry_id?: string;
  position?: number;
  /** Plek onder de wachtenden; dit is wat het lid te zien krijgt. */
  rank?: number;
};

type LeaveWaitlistResult = {
  ok: boolean;
  reason?: string;
  session_id?: string;
  was_promoted?: boolean;
};

/**
 * Inschrijven op de wachtlijst via tmc.join_waitlist (SECURITY DEFINER,
 * spec-community-growth.md). De RPC doet dezelfde checks als
 * book_class_session (booking_gate), bepaalt de positie onder de
 * sessie-lock, schrijft het event en decrementeert niets: credits gaan pas
 * af bij bevestigen via book_class_session. authenticated heeft geen
 * schrijfrechten op waitlist_entries; de positie is nooit clientinvoer.
 */
async function joinWaitlistCore(
  supabase: Awaited<ReturnType<typeof createClient>>,
  sessionId: string,
): Promise<BookingActionResult> {
  const rpcResult = await supabase.rpc("join_waitlist", {
    p_session_id: sessionId,
  });

  if (rpcResult.error) {
    console.error("[joinWaitlist] rpc failed", rpcResult.error);
    return {
      ok: false,
      message: "Wachtlijst-inschrijving lukte niet. Probeer het opnieuw.",
    };
  }

  const result = rpcResult.data as JoinWaitlistResult;

  if (!result.ok) {
    return {
      ok: false,
      reason: result.reason,
      message:
        BOOK_REASON_COPY[result.reason ?? ""] ??
        "Wachtlijst-inschrijving lukte niet. Probeer het opnieuw.",
    };
  }

  revalidatePath("/app/rooster");
  revalidatePath("/app/boekingen");

  return {
    ok: true,
    action: "waitlisted",
    // COPY: confirm met Marlon
    message: `Je staat op de wachtlijst, plek ${result.rank ?? result.position ?? 1}.`,
  };
}

export async function joinWaitlist(
  sessionId: string,
): Promise<BookingActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Je bent uitgelogd." };
  return joinWaitlistCore(supabase, sessionId);
}

/**
 * Wachtlijstplek of open promotie opgeven via tmc.leave_waitlist. Een open
 * promotie valt daarmee direct vrij; de cron promoveert de volgende binnen
 * vijf minuten. Geen automatische vrijgave vanuit de app.
 */
export async function leaveWaitlist(
  entryId: string,
): Promise<BookingActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Je bent uitgelogd." };

  const rpcResult = await supabase.rpc("leave_waitlist", {
    p_entry_id: entryId,
  });

  if (rpcResult.error) {
    console.error("[leaveWaitlist] rpc failed", rpcResult.error);
    return { ok: false, message: "Opgeven lukte niet. Probeer het opnieuw." };
  }

  const result = rpcResult.data as LeaveWaitlistResult;

  if (!result.ok) {
    // COPY: confirm met Marlon
    const copy: Record<string, string> = {
      not_found: "Wachtlijstplek niet gevonden.",
      already_confirmed: "Je hebt deze plek al bevestigd.",
      not_open: "Deze wachtlijstplek is al vervallen.",
    };
    return {
      ok: false,
      reason: result.reason,
      message:
        copy[result.reason ?? ""] ?? "Opgeven lukte niet. Probeer het opnieuw.",
    };
  }

  revalidatePath("/app/rooster");
  revalidatePath("/app/boekingen");

  return {
    ok: true,
    action: "left_waitlist",
    // COPY: confirm met Marlon
    message: result.was_promoted
      ? "Je hebt de plek opgegeven. De volgende op de wachtlijst krijgt bericht."
      : "Je staat niet meer op de wachtlijst.",
  };
}

export async function cancelBooking(
  bookingId: string,
): Promise<BookingActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Je bent uitgelogd." };

  // Status-check, annuleringstermijn, status-flip én credit-refund zitten
  // atomair in de SECURITY DEFINER RPC (audit-fix #3 + #1 deel 2).
  const rpcResult = await supabase.rpc("cancel_class_booking", {
    p_booking_id: bookingId,
  });

  if (rpcResult.error) {
    console.error("[cancelBooking] rpc failed", rpcResult.error);
    return {
      ok: false,
      message: "Annuleren lukte niet. Probeer het opnieuw.",
    };
  }

  const result = rpcResult.data as CancelClassBookingResult;

  if (!result.ok) {
    if (result.reason === "not_found") {
      return { ok: false, message: "Boeking niet gevonden." };
    }
    if (result.reason === "not_booked") {
      return { ok: false, message: "Deze boeking staat al open." };
    }
    if (result.reason === "session_not_found") {
      return { ok: false, message: "Sessie niet gevonden." };
    }
    return {
      ok: false,
      message: "Annuleren lukte niet. Probeer het opnieuw.",
    };
  }

  const withinWindow = Boolean(result.within_window);
  const sessionId = result.session_id as string;

  // Pending extra les afgebroken: geen geld onderweg, geen mail.
  if (result.aborted_pending) {
    revalidatePath("/app/rooster");
    revalidatePath("/app");
    revalidatePath("/app/boekingen");
    // COPY: confirm met Marlon
    return { ok: true, action: "cancelled", message: "De betaling is afgebroken en de plek is weer vrij." };
  }

  // Betaalde extra les, op tijd geannuleerd: de RPC maakte een refund-intentie,
  // hier wordt die bij Mollie ingediend (zelfde pad als de proefles). Een
  // mislukte indiening draait de annulering niet terug; de intentie blijft
  // staan voor een nieuwe poging.
  let refundAmountCents: number | null = null;
  if (result.paid_extra_class && result.refund_id) {
    const refund = await processPaymentRefund(result.refund_id);
    refundAmountCents = refund.ok ? refund.amountCents : (result.refund_amount_cents ?? null);
  }

  // De RPC geeft credits_used niet terug. Zonder dat getal is "abonnement"
  // niet te onderscheiden van "rittenkaart waarvan het terugzetten mislukte"
  // (beide geven credits_refunded false). De RPC zet credits_used op 0 als de
  // rit terug is; staat hij hier nog boven nul bij een annulering op tijd, dan
  // is het terugzetten mislukt. Alleen lezen, in een eigen try/catch.
  let creditsUsedAfter: number | null = null;
  if (withinWindow && !result.paid_extra_class && !result.credits_refunded) {
    creditsUsedAfter = await readCreditsUsed(bookingId);
  }

  // Een bron voor de app-melding en de mail (src/lib/member/cancel-copy.ts).
  const { outcome, message } = cancelCopy({
    pillar: result.pillar,
    within_window: withinWindow,
    free_after_reschedule: result.free_after_reschedule,
    credits_refunded: result.credits_refunded,
    paid_extra_class: result.paid_extra_class,
    refund_skipped: result.refund_skipped,
    refundAmountCents,
    creditsUsedAfter,
  });

  if (outcome.creditReturnFailed) {
    // Het lid annuleerde op tijd maar de rit staat niet terug op de
    // rittenkaart. Loggen en staf melden, zodat iemand hem handmatig terugzet.
    // Gepland met after(): de melding begint met een query en een losse
    // promise mag Vercel na de respons bevriezen.
    const credits = creditsUsedAfter ?? 0;
    console.error("[cancelBooking] rit niet teruggezet na annulering op tijd", {
      bookingId,
      profileId: user.id,
      credits,
    });
    after(async () => {
      await notifyCreditReturnFailed({ bookingId, profileId: user.id, credits });
    });
  }

  await emitEvent({
    type: "booking.cancelled",
    actorType: "member",
    actorId: user.id,
    subjectType: "booking",
    subjectId: bookingId,
    payload: {
      profile_id: user.id,
      session_id: sessionId,
      reason: result.free_after_reschedule
        ? "rescheduled"
        : withinWindow
          ? "within_window"
          : "late",
      credits_refunded: Boolean(result.credits_refunded),
    },
  });

  revalidatePath("/app/rooster");
  revalidatePath("/app");
  revalidatePath("/app/boekingen");

  // Fire-and-forget confirmation mail. Catch inside helper. Zelfde variant
  // als de melding hieronder, dus mail en app zeggen hetzelfde.
  void sendBookingCancelledEmail({
    profileId: user.id,
    bookingId,
    sessionId,
    outcome,
  });

  return { ok: true, action: "cancelled", message };
}
