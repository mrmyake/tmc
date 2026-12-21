"use server";

import { after } from "next/server";
import { PaymentMethod } from "@mollie/api-client";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMollieClient } from "@/lib/mollie";
import { trialBookingMode } from "@/lib/mollie-mode";
import { trialWebhookUrl } from "@/lib/site-url";
import { emitEvent } from "@/lib/events/emit";
import { getCatalogue } from "@/lib/catalogue";
import { sendNotification } from "@/lib/ntfy";
import { isTrialNotificationTest } from "@/lib/test-email";
import { VRIJ_TRAINEN_LABEL, buildSignupNotification, trialSource } from "@/lib/ntfy-signup";
import { loadSessionSignupContext } from "@/lib/ntfy-signup-context";
import { formatWeekdayDate, formatTimeRange } from "@/lib/format-date";
import { bookingTimes } from "@/lib/member/booking-times";
import { sendTrialBookingConfirmationEmail } from "@/lib/trial-booking-email";
import { sendTrialCodeAbuseAlert } from "@/lib/trial-codes/abuse-alert";
import { notifyTrainerLastMinuteBooking } from "@/lib/alerts/last-minute-trainer";
import { clearTrialCodeCookie, clientIp } from "@/lib/trial-codes/server";
import { clearActieCookie } from "@/lib/actie/cookie";
import { resolveBookingCode } from "@/lib/actie/resolve";
import {
  CODE_ALREADY_CUSTOMER_MESSAGE,
  CODE_ALREADY_USED_MESSAGE,
  CODE_INVALID_EMAIL_MESSAGE,
  CODE_INVALID_MESSAGE,
  CODE_INVALID_PHONE_MESSAGE,
  CODE_NOT_AVAILABLE_MESSAGE,
  CODE_RATE_LIMITED_MESSAGE,
} from "@/lib/trial-codes/messages";
import { registerTrialCodeFailure } from "@/lib/actions/trial-code";
import { parsePhone } from "@/lib/phone-parse";
import { processPaymentRefund } from "@/lib/refunds/process";
import {
  isCancelTokenFormat,
  isFreeAfterReschedule,
  isWithinCancelWindow,
  selfCancelMessage,
} from "@/lib/trial-self-cancel";
import { buildReturnUrl, isReturnTarget, type ReturnTarget } from "@/lib/native/return-url";
import { recordLeadAttribution } from "@/lib/attribution/record";
import type { LeadAttributionInput } from "@/lib/attribution/params";
import { dropInSlugForPillar } from "@/lib/trial-pricing";
import { storeTrialBookingGaMeta, type GaSubmitMeta } from "@/lib/ga-mp/store";
import { sendTrialBookedToGa4 } from "@/lib/trial-bookings/ga-trial-booked";
import { trialRefusalForReason, type TrialRefusal } from "@/lib/opening-trial/rules";

export type StartTrialBookingResult =
  | { ok: true; free: false; checkoutUrl: string }
  /** Gratis via een geldige proefcode: geen Mollie, direct bevestigd. */
  | { ok: true; free: true; redirectUrl: string }
  /**
   * step: waar de code-modus naartoe terug moet. "code" = de code is niet
   * (meer) geldig, terug naar de codestap; "session" = de sessie is vol of
   * niet meer boekbaar, terug naar de sessiekiezer (code blijft geldig).
   */
  | {
      ok: false;
      error: string;
      step?: "code" | "session";
      /**
       * Code-modus: deze persoon krijgt geen gratis proefles (al lid of klant,
       * of de code al gebruikt). De pagina toont dan het weigerscherm met de
       * weg naar de losse les in plaats van een foutregel.
       */
      refusal?: TrialRefusal;
    };

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.themovementclub.nl";
}

interface StartTrialBookingInput {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  /** Terugkeerdoel na Mollie (workstream A): "app" of "web"; alleen een enum. */
  returnTarget?: ReturnTarget;
  /**
   * Alleen code-modus met een vrij-trainen-code: de starttijd van het proefuur
   * (ISO). De duur is altijd 60 minuten en wordt, net als de scope, het
   * kwartier en de aanwezigheid van Marlon, server-side afgedwongen door
   * tmc.redeem_trial_code. Nooit een eindtijd uit de client.
   */
  slotStartAt?: string;
  /**
   * "paid" (standaard): de betaalde flow, negeert een aanwezig codecookie
   * volledig. "code": de gratis flow van /proefles/code; de code komt
   * uitsluitend uit het ondertekende httpOnly-cookie (nooit uit de input) en
   * tmc.redeem_trial_code beslist bij het boeken of de les gratis is. De
   * prijs en het overslaan van Mollie worden nooit client-side bepaald.
   */
  mode?: "paid" | "code";
  /**
   * Advertentie- en campagneparameters uit de URL plus de bannerkeuze
   * (spec-marketing-attribution.md). Wordt na de geslaagde boeking (code: na
   * de RPC; betaald: na een geslaagde payments.create) opnieuw gevalideerd en
   * weggeschreven; laat de boeking nooit falen.
   */
  attribution?: LeadAttributionInput;
  /**
   * GA4-id's van de sessie en de advertentiekeuze uit de cookiebanner
   * (spec-conversiemeting.md), voor het server-side event trial_booked. Gaat
   * met losse updates op de rij, na de insert of RPC; laat de boeking nooit
   * falen.
   */
  ga?: GaSubmitMeta;
}

// COPY: confirm met Marlon
const CODE_EMAIL_ALREADY_BOOKED_MESSAGE =
  "Dit e-mailadres staat al ingeschreven voor deze les.";
// Weigeringen van tmc.redeem_trial_code (jsonb-reason, conventie
// book_class_session). Bestaat-niet, ingetrokken, op en verlopen komen alle
// vier als code_invalid terug: de bezoeker mag niet kunnen afleiden welke
// codes bestaan. Een dubbele inschrijving op dezelfde les, een code voor
// nieuwe klanten (already_customer) en een code die deze persoon al gebruikte
// (already_used_code) krijgen wel een eigen tekst; de code blijft dan geldig
// en de bezoeker blijft op de sessiekiezer.
// COPY: confirm met Marlon
const REDEEM_REASON_MESSAGE: Record<string, string> = {
  code_invalid: CODE_INVALID_MESSAGE,
  email_already_booked: CODE_EMAIL_ALREADY_BOOKED_MESSAGE,
  already_customer: CODE_ALREADY_CUSTOMER_MESSAGE,
  already_used_code: CODE_ALREADY_USED_MESSAGE,
  invalid_phone: CODE_INVALID_PHONE_MESSAGE,
  invalid_email: CODE_INVALID_EMAIL_MESSAGE,
  missing_fields: "Vul alle velden in.",
  capacity_full: "Deze sessie is helaas vol.",
  session_not_found: "Deze sessie bestaat niet (meer).",
  session_not_scheduled: "Deze sessie is niet meer beschikbaar.",
  session_in_past: "Deze sessie is al voorbij.",
  session_not_trial_eligible: "Deze discipline is niet beschikbaar als proefles.",
  // COPY: confirm met Marlon
  scope_mismatch: "Je code is niet geldig voor deze les. Kies een les uit de lijst.",
  scope_not_available: CODE_NOT_AVAILABLE_MESSAGE,
  // Vrij trainen via een code (PR 2): de server beslist over het slot.
  // COPY: confirm met Marlon
  slot_required: "Kies eerst een starttijd.",
  // COPY: confirm met Marlon
  slot_invalid: "Deze starttijd is niet beschikbaar. Kies een andere.",
  // COPY: confirm met Marlon
  slot_in_past: "Deze starttijd is al voorbij. Kies een andere.",
  // COPY: confirm met Marlon
  slot_outside_session: "Deze starttijd is niet beschikbaar. Kies een andere.",
  // COPY: confirm met Marlon
  outside_presence: "Vrij trainen met een proefcode kan alleen als Marlon er is. Kies een andere starttijd.",
  // COPY: confirm met Marlon
  slot_blocked: "Op dat moment is er een les. Kies een andere starttijd.",
  // COPY: confirm met Marlon
  slot_full: "Net iemand je voor: dit uur is niet meer vrij. Kies een andere starttijd.",
  slot_not_allowed: "Boeken lukte niet. Probeer het opnieuw.",
};

/** Terug naar de codestap of de sessiekiezer, per weigering van de RPC. */
function stepForReason(reason: string | undefined): "code" | "session" | undefined {
  if (reason === "code_invalid" || reason === "scope_not_available") return "code";
  if (
    reason === "capacity_full" ||
    reason === "session_not_found" ||
    reason === "session_not_scheduled" ||
    reason === "session_in_past" ||
    reason === "session_not_trial_eligible" ||
    reason === "scope_mismatch" ||
    reason === "slot_required" ||
    reason === "slot_invalid" ||
    reason === "slot_in_past" ||
    reason === "slot_outside_session" ||
    reason === "outside_presence" ||
    reason === "slot_blocked" ||
    reason === "slot_full" ||
    reason === "slot_not_allowed"
  ) {
    return "session";
  }
  return undefined;
}

interface RedeemArgs {
  code: string;
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  isTest: boolean;
  /** Vrij-trainen-code: start van het proefuur (ISO), anders null. */
  slotStartAt: string | null;
  /**
   * Slug van de actiepagina uit het ondertekende cookie tmc_actie, of null.
   * Gaat als p_campaign_slug naar de RPC, die hem valideert en in
   * trial_bookings.action_page schrijft (spec-proefles-funnel.md).
   */
  campaignSlug: string | null;
  attribution: LeadAttributionInput | undefined;
  ga: GaSubmitMeta | undefined;
}

/**
 * Gratis pad: poortcheck per IP (tmc.register_trial_code_attempt, alleen
 * lezen: staat dit IP op slot?), telefoonnummer naar E.164 (parsePhone,
 * zoals de openingsflow; de RPC eist dat formaat voor de
 * een-per-persoon-regel), daarna de atomaire inwissel-RPC. Alleen een
 * afgewezen code telt als misser op de teller; een geslaagde boeking laat
 * hem met rust. Bij succes krijgt de bezoeker dezelfde bevestigingsmail als
 * een betaalde proefles (zonder prijsregel) en bij een herhaalde gratis
 * proefles van hetzelfde e-mailadres gaat de misbruikmelding naar Marlon en
 * Ilja. Mail en melding lopen na de commit van de boeking en draaien die
 * nooit terug.
 */
async function redeemTrialCodeBooking(args: RedeemArgs): Promise<StartTrialBookingResult> {
  const admin = createAdminClient();
  const ip = await clientIp();

  const { data: attempt, error: attemptErr } = await admin.rpc(
    "register_trial_code_attempt",
    { p_ip: ip },
  );
  if (attemptErr) {
    console.error("[startTrialBooking] register_trial_code_attempt failed", attemptErr);
    return { ok: false, error: CODE_INVALID_MESSAGE };
  }
  if (!(attempt as { allowed?: boolean } | null)?.allowed) {
    return { ok: false, error: CODE_RATE_LIMITED_MESSAGE };
  }

  const phone = parsePhone(args.phone);
  if (!phone.ok) {
    return { ok: false, error: CODE_INVALID_PHONE_MESSAGE };
  }

  // p_campaign_slug: de slug van de actiepagina of null. De RPC valideert
  // hem en schrijft hem alleen in action_page als hij bij de code hoort
  // (migratie 20261117090000, live sinds 2026-11-16).
  const { data, error } = await admin.rpc("redeem_trial_code", {
    p_code: args.code,
    p_session_id: args.sessionId,
    p_name: args.name,
    p_email: args.email,
    p_phone: phone.e164,
    p_is_test: args.isTest,
    p_slot_start_at: args.slotStartAt,
    p_campaign_slug: args.campaignSlug,
  });
  if (error) {
    console.error("[startTrialBooking] redeem_trial_code failed", error);
    // COPY: confirm met Marlon
    return { ok: false, error: "Boeken lukte niet. Probeer het opnieuw." };
  }

  const result = data as {
    ok: boolean;
    reason?: string;
    trial_booking_id?: string;
    cancel_token?: string;
    code_id?: string;
    code?: string;
    session_id?: string;
    session_start_at?: string;
    slot_start_at?: string | null;
    slot_end_at?: string | null;
    prior_free_count?: number;
  };

  if (!result.ok) {
    const step = stepForReason(result.reason);
    // Code niet (meer) geldig: cookie weg, de bezoeker begint bij de
    // codestap, en dit telt als misser op de IP-teller. Bij capacity_full en
    // session_* blijft het cookie staan.
    if (step === "code") {
      await clearTrialCodeCookie();
      await clearActieCookie();
      await registerTrialCodeFailure(ip);
    }
    return {
      ok: false,
      error:
        REDEEM_REASON_MESSAGE[result.reason ?? ""] ??
        // COPY: confirm met Marlon
        "Boeken lukte niet. Probeer het opnieuw.",
      step,
      refusal: trialRefusalForReason(result.reason),
    };
  }

  // Geslaagd: de cookies zijn verbruikt (een volgende boeking vraagt weer
  // om een codestap of een actiepagina).
  await clearTrialCodeCookie();
  await clearActieCookie();

  // Geslaagd: de teller van dit IP mag weg (zelfde patroon als de kiosk).
  const { error: clearErr } = await admin.from("trial_code_attempts").delete().eq("ip", ip);
  if (clearErr) console.error("[startTrialBooking] teller-reset", clearErr);

  const trialBookingId = result.trial_booking_id ?? "";
  const cancelToken = result.cancel_token ?? "";

  // Conversiemeting (spec-conversiemeting.md): GA4-id's en advertentiekeuze
  // met losse updates na de RPC, daarna het server-side trial_booked na de
  // respons. Beide throwen nooit; een mislukte update wordt alleen gelogd.
  await storeTrialBookingGaMeta(admin, trialBookingId, args.ga);
  after(async () => {
    await sendTrialBookedToGa4({ trialBookingId });
  });

  // Attributie na de commit van de boeking; logt en gaat door bij een fout.
  await recordLeadAttribution({
    sourceType: "trial_booking",
    sourceId: trialBookingId,
    email: args.email,
    attribution: args.attribution,
  });

  await sendTrialBookingConfirmationEmail({
    id: trialBookingId,
    session_id: args.sessionId,
    name: args.name,
    email: args.email,
    cancel_token: cancelToken,
    price_paid_cents: 0,
  });

  // Last-minute trainersmelding (spec-last-minute-alerts.md): fire-and-forget,
  // de helper throwt nooit en slaat een proefuur vrij trainen zelf over.
  void notifyTrainerLastMinuteBooking({
    sessionId: args.sessionId,
    source: "trial",
    participantId: trialBookingId,
  });

  // Stafmelding met de gegevens van de bezoeker (src/lib/ntfy-signup.ts):
  // naam, les, tijd, telefoon, e-mail en de bron. Dat kan sinds PR #365: het
  // topic is niet anoniem leesbaar en elke post draagt het access token.
  // Nooit de code zelf: codes staan nergens leesbaar (spec-proefles-funnel.md),
  // de code staat bij de boeking in de admin.
  //
  // Beide takken plannen de melding met after(), niet met een losse promise:
  // Vercel mag een functie na de respons bevriezen, en dan valt de melding
  // stil weg. after() houdt de functie in leven tot de callback klaar is en
  // vertraagt de respons aan de bezoeker niet. sendNotification en de
  // lookup throwen nooit.
  if (result.slot_start_at && result.slot_end_at) {
    // Proefuur vrij trainen: alles staat al in scope, geen lookup.
    const signup = buildSignupNotification({
      // COPY: confirm met Marlon
      what: "Proefuur vrij trainen",
      name: args.name,
      lesson: VRIJ_TRAINEN_LABEL,
      startAt: result.slot_start_at,
      endAt: result.slot_end_at,
      phone: phone.e164,
      email: args.email,
      source: trialSource(args.campaignSlug),
    });
    after(async () => {
      await sendNotification(
        signup.title,
        signup.message,
        "ticket,muscle",
        { test: isTrialNotificationTest(args.isTest, args.email) },
      );
    });
  } else {
    // Lesnaam en eindtijd komen uit een eigen lookup die nooit throwt; faalt
    // die, dan gaat de tekst zonder gegevens de deur uit.
    after(async () => {
      const session = await loadSessionSignupContext(admin, args.sessionId);
      const signup = session
        ? buildSignupNotification({
            // COPY: confirm met Marlon
            what: "Proefles met code",
            name: args.name,
            lesson: session.lesson,
            startAt: session.startAt,
            endAt: session.endAt,
            phone: phone.e164,
            email: args.email,
            source: trialSource(args.campaignSlug),
          })
        : null;
      await sendNotification(
        signup?.title ?? "Proefles geboekt met code!",
        signup?.message ??
          `Proefles-boeking ${trialBookingId} is gratis geboekt met een proefcode. Zie de sessie in het admin-rooster.`,
        "ticket,muscle",
        { test: isTrialNotificationTest(args.isTest, args.email) },
      );
    });
  }

  if ((result.prior_free_count ?? 0) > 0) {
    const { data: session } = await admin
      .from("class_sessions")
      .select("start_at, end_at, class_type:class_types(name)")
      .eq("id", args.sessionId)
      .maybeSingle();
    type ClassTypeRel = { name: string } | { name: string }[] | null;
    const classTypeRaw = session?.class_type as ClassTypeRel;
    const className = Array.isArray(classTypeRaw)
      ? (classTypeRaw[0]?.name ?? "Proefles")
      : (classTypeRaw?.name ?? "Proefles");
    const times = bookingTimes(
      { slot_start_at: result.slot_start_at, slot_end_at: result.slot_end_at },
      {
        start_at: session?.start_at ?? result.session_start_at ?? new Date().toISOString(),
        end_at: session?.end_at ?? session?.start_at ?? result.session_start_at ?? new Date().toISOString(),
      },
    );
    const startAt = new Date(times.startAt);
    const endAt = new Date(times.endAt);

    await sendTrialCodeAbuseAlert({
      trialBookingId,
      codeId: result.code_id ?? "",
      code: result.code ?? args.code,
      name: args.name,
      email: args.email,
      phone: args.phone,
      // COPY: confirm met Marlon
      className: result.slot_start_at ? "Vrij trainen" : className,
      whenLabel: `${formatWeekdayDate(startAt)} · ${formatTimeRange(startAt, endAt)}`,
    });
  }

  return {
    ok: true,
    free: true,
    redirectUrl: `/proefles/boeken/bedankt?trial=${trialBookingId}`,
  };
}

/**
 * Start een proefles-boeking voor een bezoeker zonder account. Bewust
 * publiek (geen auth.getUser()-check): dit is precies het punt van
 * deze flow, zie spec-community-growth.md §1.
 *
 * Volgorde: valideer sessie + capaciteit, insert pending trial_booking,
 * maak een one-off Mollie-betaling (geen sequenceType, dus Mollie's
 * oneoff-modus), koppel het payment-id. Bevestiging via de webhook,
 * niet hier.
 */
export async function startTrialBooking(
  input: StartTrialBookingInput,
): Promise<StartTrialBookingResult> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const phone = input.phone.trim();

  if (!input.sessionId || !name || !email || !phone) {
    return { ok: false, error: "Vul alle velden in." };
  }

  // Code-modus: de code komt alleen van de server. Ofwel uit het
  // ondertekende proefcode-cookie, ofwel via de slug uit het ondertekende
  // actie-cookie (resolveBookingCode; de code zelf staat dan nergens bij de
  // bezoeker). Zonder een van beide is er geen gratis pad: terug naar de
  // codestap.
  const codeMode = input.mode === "code";
  let code: string | null = null;
  let campaignSlug: string | null = null;
  if (codeMode) {
    const resolved = await resolveBookingCode();
    if (!resolved) {
      return { ok: false, error: CODE_INVALID_MESSAGE, step: "code" };
    }
    code = resolved.code;
    campaignSlug = resolved.slug;
  }

  const admin = createAdminClient();

  const { data: session, error: sessionErr } = await admin
    .from("class_sessions")
    .select("id, pillar, start_at, status")
    .eq("id", input.sessionId)
    .maybeSingle();

  if (sessionErr || !session) {
    return { ok: false, error: "Deze sessie bestaat niet (meer).", step: "session" };
  }
  if (session.status !== "scheduled") {
    return { ok: false, error: "Deze sessie is niet meer beschikbaar.", step: "session" };
  }
  // Een vrij-trainen-dagsessie begint 's ochtends; het proefuur zelf wordt
  // server-side tegen nu gecontroleerd (slot_in_past), dus hier geen
  // sessiestartcheck voor de code-modus op vrij trainen.
  const freeTrainingViaCode = codeMode && session.pillar === "vrij_trainen";
  if (!freeTrainingViaCode && new Date(session.start_at) <= new Date()) {
    return { ok: false, error: "Deze sessie is al voorbij.", step: "session" };
  }

  // Vrij trainen via een code: geen drop-in-prijs, geen sessiecapaciteit (de
  // RPC telt het maximum per kwartier onder de sessielock). Alles wat de
  // toegang bepaalt (scope, slot, aanwezigheid, maximum) beslist de RPC.
  if (freeTrainingViaCode && code) {
    return redeemTrialCodeBooking({
      code,
      sessionId: session.id,
      name,
      email,
      phone,
      isTest: trialBookingMode() === "test",
      slotStartAt: input.slotStartAt ?? null,
      campaignSlug,
      attribution: input.attribution,
      ga: input.ga,
    });
  }

  const catalogue = await getCatalogue();
  const dropInSlug = dropInSlugForPillar(session.pillar);
  const priceCents = dropInSlug ? (catalogue.get(dropInSlug)?.price_cents ?? null) : null;
  if (priceCents === null) {
    return {
      ok: false,
      error: "Deze discipline is niet beschikbaar als proefles.",
      step: "session",
    };
  }

  const { data: availability } = await admin
    .from("v_session_availability")
    .select("spots_available")
    .eq("id", session.id)
    .maybeSingle();
  // spots_available NULL betekent onbeperkte capaciteit (alleen kettlebell):
  // nooit vol. Geen rij gevonden blijft, net als voorheen, vol.
  const trialSpots =
    availability === null ? 0 : availability.spots_available;
  if (trialSpots !== null && trialSpots <= 0) {
    // COPY: confirm met Marlon
    return { ok: false, error: "Deze sessie is helaas vol.", step: "session" };
  }

  // Publieke route: de deployment bepaalt de modus (mollie-mode.ts).
  const mode = trialBookingMode();

  // Code-modus: het gratis pad. Alle checks hierboven (sessie, discipline,
  // capaciteits-voorcheck) gelden ook hier; de RPC herhaalt ze onder de
  // rijlocks en beslist als enige of de les gratis is. De betaalde modus
  // komt hier nooit, ook niet met een codecookie.
  if (codeMode && code) {
    return redeemTrialCodeBooking({
      code,
      sessionId: session.id,
      name,
      email,
      phone,
      isTest: mode === "test",
      slotStartAt: null,
      campaignSlug,
      attribution: input.attribution,
      ga: input.ga,
    });
  }

  const mollie = getMollieClient(mode);
  if (!mollie) {
    return { ok: false, error: "Betalingsprovider niet geconfigureerd." };
  }

  const { data: trial, error: insertErr } = await admin
    .from("trial_bookings")
    .insert({
      session_id: session.id,
      name,
      email,
      phone,
      price_paid_cents: priceCents,
      status: "pending",
      // Snapshot van de deployment-modus (PR 5): testrijen tellen niet mee
      // in de bezetting en niet in de omzet.
      is_test: mode === "test",
    })
    .select("id, cancel_token")
    .single();

  if (insertErr || !trial) {
    // De databasetrigger (enforce_session_capacity, migratie 20260811) is
    // de harde grens: hij vangt de race af waarin twee bezoekers
    // tegelijk de laatste plek zagen. De view-check hierboven is alleen
    // de vriendelijke voorcheck.
    if (insertErr?.message?.includes("session_capacity_exceeded")) {
      // COPY: confirm met Marlon
      return { ok: false, error: "Deze sessie is helaas vol." };
    }
    console.error("[startTrialBooking] insert failed", insertErr);
    return { ok: false, error: "Kon boeking niet opslaan." };
  }

  // Conversiemeting (spec-conversiemeting.md): GA4-id's en advertentiekeuze
  // met losse updates na de insert, nooit in de insert zelf. De webhook (of
  // de cron) vuurt trial_booked pas bij de overgang naar paid en leest ze
  // dan van de rij. Throwt nooit; een mislukte update wordt alleen gelogd.
  await storeTrialBookingGaMeta(admin, trial.id, input.ga);

  const amountValue = (priceCents / 100).toFixed(2);
  const url = siteUrl();

  let payment;
  try {
    payment = await mollie.payments.create({
      amount: { currency: "EUR", value: amountValue },
      // Sinds 2026-12-20 heet de betaalde boeking een losse les; de proefles
      // is altijd gratis. COPY: confirm met Marlon
      description: "The Movement Club | Losse les",
      redirectUrl: buildReturnUrl(
        url,
        `/proefles/boeken/bedankt?trial=${trial.id}`,
        isReturnTarget(input.returnTarget) ? input.returnTarget : "web",
      ),
      webhookUrl: trialWebhookUrl(mode),
      // Een pending-rij houdt een plek bezet tot Mollie de betaling laat
      // verlopen, en die vervaltijd is per methode: iDEAL 15 min, kaart
      // 30 min, maar Klarna/in3 48 uur en bankoverschrijving 12+ dagen.
      // De Payments API kent geen expiresAt-parameter (alleen Payment
      // Links hebben die), dus we begrenzen de reserveringsduur door de
      // methodekeuze expliciet te beperken tot iDEAL en kaart: maximaal
      // 30 min plek-bezetting per betaalpoging. De expire-orders cron is
      // de backstop voor gemiste webhooks.
      method: [PaymentMethod.ideal, PaymentMethod.creditcard],
      metadata: {
        trialBookingId: trial.id,
        sessionId: session.id,
      },
    });
  } catch (err) {
    console.error("[startTrialBooking] mollie payment create failed", err);
    // Geen betaling gelukt, dus geen echte plek-claim: de pending-rij
    // direct opruimen. Anders houdt een mislukte betaalpoging een
    // "spookplek" bezet in v_session_availability.
    await admin.from("trial_bookings").delete().eq("id", trial.id);
    return { ok: false, error: "Betaling starten lukte niet. Probeer opnieuw." };
  }

  await admin
    .from("trial_bookings")
    .update({ mollie_payment_id: payment.id })
    .eq("id", trial.id);

  // Attributie pas nu: een mislukte payments.create ruimt de pending-rij
  // hierboven weer op, en dan hoort er ook geen attributierij te zijn. De
  // status (pending, later paid via de webhook) komt bij de export via de
  // join. Logt en gaat door bij een fout.
  await recordLeadAttribution({
    sourceType: "trial_booking",
    sourceId: trial.id,
    email,
    attribution: input.attribution,
  });

  await emitEvent({
    type: "trial_booking.created",
    actorType: "visitor",
    actorId: null,
    subjectType: "trial_booking",
    subjectId: trial.id,
    payload: {
      session_id: session.id,
      price_paid_cents: priceCents,
    },
  });

  const checkoutUrl = payment.getCheckoutUrl();
  if (!checkoutUrl) {
    return { ok: false, error: "Kon betaallink niet genereren." };
  }

  return { ok: true, free: false, checkoutUrl };
}

interface TrialBookingSummary {
  id: string;
  name: string;
  status: string;
  cancelledAt: string | null;
  sessionStartAt: string;
  sessionEndAt: string;
  sessionClassName: string;
  cancellationWindowHours: number;
  /**
   * De knop mag getoond worden: status 'paid' en de les is nog niet
   * begonnen. Sinds de zelfservice-refund ook na de termijn (zoals leden),
   * dan zonder terugbetaling; zie withinWindow.
   */
  canCancel: boolean;
  /**
   * Nu kosteloos te annuleren: binnen de annuleringstermijn (inclusief de
   * grens), of de les is na de boeking verschoven en nog niet begonnen.
   * Alleen weergave; de RPC beslist.
   */
  withinWindow: boolean;
  /** De les is na deze boeking eenmalig verschoven (kosteloos tot de start). */
  freeAfterReschedule: boolean;
  /** 0 bij een codeboeking. */
  pricePaidCents: number;
  /**
   * True wanneer deze boeking via een proefcode is ontstaan en die code na
   * de release-trigger weer bruikbaar is (niet ingetrokken en niet op).
   * De annuleerpagina toont dan expliciet dat de code opnieuw te gebruiken is.
   */
  codeStillUsable: boolean;
}

export async function getTrialBookingByToken(
  token: string,
): Promise<TrialBookingSummary | null> {
  const admin = createAdminClient();

  // Sinds proefcodes v2 is er nog een FK tussen de twee tabellen
  // (trial_bookings.trial_code_id); de expliciete naam blijft staan als
  // documentatie van de joinrichting.
  const { data: trial } = await admin
    .from("trial_bookings")
    .select(
      `
        id, name, status, cancelled_at, price_paid_cents, booked_at,
        slot_start_at, slot_end_at,
        session:class_sessions(start_at, end_at, rescheduled_at, class_type:class_types(name)),
        trial_code:trial_codes!trial_bookings_trial_code_id_fkey(revoked_at, max_uses, uses_count)
      `,
    )
    .eq("cancel_token", token)
    .maybeSingle();

  if (!trial) return null;

  const { data: settings } = await admin
    .from("booking_settings")
    .select("cancellation_window_hours")
    .limit(1)
    .maybeSingle();
  const windowHours = settings?.cancellation_window_hours ?? 6;

  type SessionRel = {
    start_at: string;
    end_at: string;
    rescheduled_at: string | null;
    class_type: { name: string } | { name: string }[] | null;
  } | null;
  const session = trial.session as unknown as SessionRel;
  // Een proefuur vrij trainen rekent en toont het slot, niet de dagsessie.
  const nowIso = new Date().toISOString();
  const times = bookingTimes(
    { slot_start_at: trial.slot_start_at, slot_end_at: trial.slot_end_at },
    { start_at: session?.start_at ?? nowIso, end_at: session?.end_at ?? session?.start_at ?? nowIso },
  );
  const startAt = times.startAt;
  const endAt = times.endAt;
  const classTypeRaw = session?.class_type;
  const className = trial.slot_start_at
    ? // COPY: confirm met Marlon
      "Vrij trainen"
    : Array.isArray(classTypeRaw)
      ? (classTypeRaw[0]?.name ?? "Proefles")
      : (classTypeRaw?.name ?? "Proefles");

  const now = new Date();
  // Zelfde regel als visitor_cancel_trial_booking: binnen de termijn, of
  // geboekt voor een verschuiving en de les is nog niet begonnen.
  const freeAfterReschedule = isFreeAfterReschedule({
    bookedAt: new Date(trial.booked_at),
    rescheduledAt: session?.rescheduled_at ? new Date(session.rescheduled_at) : null,
    startAt: new Date(startAt),
    now,
  });
  const withinWindow =
    isWithinCancelWindow(new Date(startAt), windowHours, now) || freeAfterReschedule;
  const notStarted = new Date(startAt).getTime() > now.getTime();

  type TrialCodeRow = {
    revoked_at: string | null;
    max_uses: number | null;
    uses_count: number;
  };
  type TrialCodeRel = TrialCodeRow | TrialCodeRow[] | null;
  const trialCodeRaw = trial.trial_code as unknown as TrialCodeRel;
  const trialCode = Array.isArray(trialCodeRaw)
    ? (trialCodeRaw[0] ?? null)
    : trialCodeRaw;
  const codeStillUsable = Boolean(
    trialCode &&
      trialCode.revoked_at === null &&
      (trialCode.max_uses === null || trialCode.uses_count < trialCode.max_uses),
  );

  return {
    id: trial.id,
    name: trial.name,
    status: trial.status,
    cancelledAt: trial.cancelled_at,
    sessionStartAt: startAt,
    sessionEndAt: endAt,
    sessionClassName: className,
    cancellationWindowHours: windowHours,
    canCancel: trial.status === "paid" && !trial.cancelled_at && notStarted,
    withinWindow,
    freeAfterReschedule,
    pricePaidCents: trial.price_paid_cents ?? 0,
    codeStillUsable,
  };
}

export type CancelTrialBookingResult =
  | { ok: true; message: string }
  | { ok: false; message: string };

/**
 * Zelfservice-annulering via de annuleerlink, beleid identiek aan leden
 * (spec-community-growth.md §1, cancel_class_booking): binnen de termijn
 * uit booking_settings volledige terugbetaling, daarna annuleren zonder
 * terugbetaling (reden 'late'). Een no-show verbeurt de betaalde prijs.
 */
export async function cancelTrialBooking(
  token: string,
): Promise<CancelTrialBookingResult> {
  // COPY: confirm met Marlon
  const NOT_FOUND = "Boeking niet gevonden.";
  if (!isCancelTokenFormat(token)) {
    return { ok: false, message: NOT_FOUND };
  }

  // De database beslist: termijn uit booking_settings (inclusief de grens,
  // zoals cancel_class_booking voor leden), annulering, reden en
  // refund-intentie in een transactie (tmc.visitor_cancel_trial_booking,
  // alleen service_role). Na de termijn annuleert hij zonder intentie.
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("visitor_cancel_trial_booking", {
    p_token: token,
  });

  if (error) {
    console.error("[cancelTrialBooking] rpc failed", error);
    // COPY: confirm met Marlon
    return { ok: false, message: "Annuleren lukte niet. Probeer opnieuw." };
  }

  const result = data as {
    ok: boolean;
    reason?: string;
    price_paid_cents?: number;
    refund_id?: string | null;
    refund_skipped?: string | null;
    within_window?: boolean;
    cancellation_window_hours?: number;
  };

  if (!result.ok) {
    if (result.reason === "booking_not_open") {
      return {
        ok: false,
        // COPY: confirm met Marlon
        message: "Deze boeking staat niet (meer) open om te annuleren.",
      };
    }
    if (result.reason === "booking_not_found") {
      return { ok: false, message: NOT_FOUND };
    }
    console.error("[cancelTrialBooking] refused", result.reason);
    // COPY: confirm met Marlon
    return { ok: false, message: "Annuleren lukte niet. Probeer opnieuw." };
  }

  // Terugbetaling via het enige refund-pad. Een mislukking laat de
  // intentie als failed staan met retry-knop voor de admin; de bezoeker
  // krijgt de toezegging hoe dan ook, zonder termijn. Geen mail bij
  // zelfservice (besluit spec-community-growth.md §1).
  if (result.refund_id) {
    const refund = await processPaymentRefund(result.refund_id);
    if (!refund.ok) {
      console.error("[cancelTrialBooking] refund niet ingediend", result.refund_id, refund.message);
    }
  }

  // Verse read na de update: de release-trigger heeft het gebruik intussen
  // al teruggegeven aan de code (released_at gezet, uses_count omlaag).
  const refreshed = await getTrialBookingByToken(token);

  return {
    ok: true,
    message: selfCancelMessage({
      withinWindow: Boolean(result.within_window),
      pricePaidCents: result.price_paid_cents ?? 0,
      refundRequested:
        Boolean(result.refund_id) || result.refund_skipped === "refund_already_active",
      codeStillUsable: Boolean(refreshed?.codeStillUsable),
      windowHours: result.cancellation_window_hours ?? refreshed?.cancellationWindowHours ?? 6,
    }),
  };
}
