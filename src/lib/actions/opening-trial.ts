"use server";

import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { trialBookingMode } from "@/lib/mollie-mode";
import { sendNotification } from "@/lib/ntfy";
import { isTrialNotificationTest } from "@/lib/test-email";
import { VRIJ_TRAINEN_LABEL, buildSignupNotification, trialSource } from "@/lib/ntfy-signup";
import { loadSessionSignupContext } from "@/lib/ntfy-signup-context";
import { formatWeekdayDate, formatTimeRange } from "@/lib/format-date";
import { parsePhone } from "@/lib/phone-parse";
import { sendTrialBookingConfirmationEmail } from "@/lib/trial-booking-email";
import { clientIp } from "@/lib/trial-codes/server";
import { getOpeningTrialPeriod } from "@/lib/opening-trial/period";
import { recordLeadAttribution } from "@/lib/attribution/record";
import { notifyTrainerLastMinuteBooking } from "@/lib/alerts/last-minute-trainer";
import type { LeadAttributionInput } from "@/lib/attribution/params";
import { storeTrialBookingGaMeta, type GaSubmitMeta } from "@/lib/ga-mp/store";
import { sendTrialBookedToGa4 } from "@/lib/trial-bookings/ga-trial-booked";
import {
  OPENING_GENERIC_ERROR,
  OPENING_RATE_LIMITED_MESSAGE,
  isOpeningPeriodActive,
  openingReasonMessage,
  openingStepForReason,
  trialRefusalForReason,
  type TrialRefusal,
} from "@/lib/opening-trial/rules";
import { isActieSlug } from "@/lib/actie/core";

export type StartOpeningTrialBookingResult =
  | { ok: true; redirectUrl: string }
  /**
   * step: "period" (de gratis periode is voorbij, terug naar /proefles),
   * "person" (deze persoon krijgt geen gratis proefles; de sessiekeuze helpt
   * niet), "session" (de gekozen les of het slot is niet meer bruikbaar, kies
   * een andere), of niets (fout in de invoer).
   */
  | {
      ok: false;
      error: string;
      step?: "period" | "person" | "session";
      /** Bij step "person": welke variant van het weigerscherm (lid of al gehad). */
      refusal?: TrialRefusal;
    };

interface StartOpeningTrialBookingInput {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  /**
   * Alleen vrij trainen: de starttijd van het proefuur (ISO). De duur is altijd
   * 60 minuten en wordt, net als het kwartier en de aanwezigheid van Marlon,
   * server-side afgedwongen door tmc.book_opening_trial. Nooit een eindtijd
   * uit de client.
   */
  slotStartAt?: string;
  /**
   * Slug van de actiepagina uit ?actie= op /proefles (besluit 2026-12-20).
   * Alleen de slug, nooit een code. Hier op vorm gecontroleerd; de RPC
   * valideert hem (bestaat, actief, niet verlopen) en schrijft hem in
   * trial_bookings.action_page. Een ongeldige slug weigert de boeking nooit.
   */
  campaignSlug?: string | null;
  /**
   * Advertentie- en campagneparameters uit de URL plus de bannerkeuze
   * (spec-marketing-attribution.md). Wordt na de geslaagde boeking opnieuw
   * gevalideerd en weggeschreven; laat de boeking nooit falen.
   */
  attribution?: LeadAttributionInput;
  /**
   * GA4-id's van de sessie en de advertentiekeuze uit de cookiebanner
   * (spec-conversiemeting.md), voor het server-side event trial_booked. Gaat
   * met losse updates op de rij, na de RPC; laat de boeking nooit falen.
   */
  ga?: GaSubmitMeta;
}

const NAME_MAX = 120;
const EMAIL_MAX = 254;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * De gratis proefles (spec-community-growth.md par. 1 "Gratis
 * openingsperiode"; sinds 2026-12-20 de enige proefles, op /proefles), voor
 * een bezoeker zonder account. Bewust publiek
 * (geen auth-check): dat is het punt van deze flow. Geen Mollie.
 *
 * Volgorde: invoer valideren (naam, e-mail, telefoon naar E.164 met
 * libphonenumber, buitenlandse nummers toegestaan), periode (vriendelijke
 * voorcheck; de RPC beslist opnieuw), rate limiting per IP
 * (tmc.register_opening_trial_attempt, geen reset bij succes), dan de
 * atomaire RPC tmc.book_opening_trial die periode, een-per-persoon, quotum
 * van 4, capaciteit en de vrij-trainen-regels onder rijlocks afdwingt. Bij
 * succes de bevestigingsmail met annuleerlink en een stafmelding met de
 * gegevens van de bezoeker; die lopen na de commit en draaien de boeking
 * nooit terug.
 */
export async function startOpeningTrialBooking(
  input: StartOpeningTrialBookingInput,
): Promise<StartOpeningTrialBookingResult> {
  const name = (input.name ?? "").trim().slice(0, NAME_MAX);
  const email = (input.email ?? "").trim().toLowerCase().slice(0, EMAIL_MAX);
  const phoneRaw = (input.phone ?? "").trim();

  if (!input.sessionId || !name || !email || !phoneRaw) {
    return { ok: false, error: openingReasonMessage("missing_fields") };
  }
  if (!EMAIL_RE.test(email)) {
    return { ok: false, error: openingReasonMessage("invalid_email") };
  }
  const phone = parsePhone(phoneRaw);
  if (!phone.ok) {
    return { ok: false, error: openingReasonMessage("invalid_phone") };
  }
  const slotStartAt = input.slotStartAt ? String(input.slotStartAt) : null;
  if (slotStartAt && !Number.isFinite(Date.parse(slotStartAt))) {
    return { ok: false, error: openingReasonMessage("slot_invalid"), step: "session" };
  }

  // Vriendelijke voorcheck; de RPC controleert de periode opnieuw.
  if (!isOpeningPeriodActive(await getOpeningTrialPeriod())) {
    return { ok: false, error: openingReasonMessage("period_closed"), step: "period" };
  }

  const admin = createAdminClient();
  const ip = await clientIp();

  const { data: attempt, error: attemptErr } = await admin.rpc(
    "register_opening_trial_attempt",
    { p_ip: ip },
  );
  if (attemptErr) {
    console.error("[startOpeningTrialBooking] register_opening_trial_attempt failed", attemptErr);
    return { ok: false, error: OPENING_GENERIC_ERROR };
  }
  if (!(attempt as { allowed?: boolean } | null)?.allowed) {
    return { ok: false, error: OPENING_RATE_LIMITED_MESSAGE };
  }

  // Publieke route: de deployment bepaalt de modus (mollie-mode.ts); een
  // preview boekt is_test en telt alleen tegen andere testrijen.
  const isTest = trialBookingMode() === "test";

  // p_campaign_slug gaat alleen mee als er een slug is: de aanroep zonder de
  // parameter werkt voor en na migratie 20261220120000. Met slug en een nog
  // niet gepushte migratie kent PostgREST de signatuur niet (PGRST202); dan
  // boekt de bezoeker alsnog, zonder actiepagina. De boeking gaat altijd voor.
  const campaignSlug = isActieSlug(input.campaignSlug) ? input.campaignSlug : null;
  const baseArgs = {
    p_session_id: input.sessionId,
    p_name: name,
    p_email: email,
    p_phone_e164: phone.e164,
    p_is_test: isTest,
    p_slot_start_at: slotStartAt,
  };
  let { data, error } = campaignSlug
    ? await admin.rpc("book_opening_trial", { ...baseArgs, p_campaign_slug: campaignSlug })
    : await admin.rpc("book_opening_trial", baseArgs);
  if (error && campaignSlug && error.code === "PGRST202") {
    console.warn("[startOpeningTrialBooking] p_campaign_slug onbekend, boeking zonder actiepagina");
    ({ data, error } = await admin.rpc("book_opening_trial", baseArgs));
  }
  if (error) {
    console.error("[startOpeningTrialBooking] book_opening_trial failed", error);
    return { ok: false, error: OPENING_GENERIC_ERROR };
  }

  const result = data as {
    ok: boolean;
    reason?: string;
    trial_booking_id?: string;
    cancel_token?: string;
    session_id?: string;
    pillar?: string;
    session_start_at?: string;
    session_end_at?: string;
    slot_start_at?: string | null;
    slot_end_at?: string | null;
    /** De gevalideerde slug zoals de RPC hem opsloeg, of null. */
    action_page?: string | null;
  };

  if (!result.ok) {
    return {
      ok: false,
      error: openingReasonMessage(result.reason),
      step: openingStepForReason(result.reason),
      refusal: trialRefusalForReason(result.reason),
    };
  }

  const trialBookingId = result.trial_booking_id ?? "";

  // Conversiemeting (spec-conversiemeting.md): GA4-id's en advertentiekeuze
  // met losse updates na de RPC, daarna het server-side trial_booked na de
  // respons. Beide throwen nooit; een mislukte update wordt alleen gelogd.
  await storeTrialBookingGaMeta(admin, trialBookingId, input.ga);
  after(async () => {
    await sendTrialBookedToGa4({ trialBookingId });
  });

  // Attributie na de commit van de boeking; logt en gaat door bij een fout.
  await recordLeadAttribution({
    sourceType: "trial_booking",
    sourceId: trialBookingId,
    email,
    attribution: input.attribution,
  });

  await sendTrialBookingConfirmationEmail({
    id: trialBookingId,
    session_id: input.sessionId,
    name,
    email,
    cancel_token: result.cancel_token ?? "",
    price_paid_cents: 0,
    source: "opening",
  });

  // Last-minute trainersmelding (spec-last-minute-alerts.md): fire-and-forget,
  // de helper throwt nooit en slaat een proefuur vrij trainen zelf over.
  void notifyTrainerLastMinuteBooking({
    sessionId: input.sessionId,
    source: "trial",
    participantId: trialBookingId,
  });

  // Stafmelding met de gegevens van de bezoeker (src/lib/ntfy-signup.ts).
  // Dat kan sinds PR #365: het topic is niet anoniem leesbaar en elke post
  // draagt het access token. Een proefuur vrij trainen heeft alles al in
  // scope; voor een groepsles komt de lesnaam uit een eigen lookup die nooit
  // throwt. Faalt die, dan gaat de tekst zonder gegevens de deur uit.
  // Gepland met after(), niet met een losse promise: Vercel mag een functie
  // na de respons bevriezen, en dan valt de melding stil weg. after() houdt
  // de functie in leven tot de callback klaar is en vertraagt de respons aan
  // de bezoeker niet.
  const startIso = result.slot_start_at ?? result.session_start_at;
  const endIso = result.slot_end_at ?? result.session_end_at;
  const whenLabel =
    startIso && endIso
      ? `${formatWeekdayDate(new Date(startIso))} · ${formatTimeRange(new Date(startIso), new Date(endIso))}`
      : "";
  const isSlot = Boolean(result.slot_start_at);
  after(async () => {
    const lesson = isSlot
      ? VRIJ_TRAINEN_LABEL
      : ((await loadSessionSignupContext(admin, input.sessionId))?.lesson ?? null);
    const signup =
      lesson !== null
        ? buildSignupNotification({
            // COPY: confirm met Marlon
            what: isSlot ? "Gratis proefuur vrij trainen" : "Gratis proefles",
            name,
            lesson,
            startAt: startIso,
            endAt: endIso,
            phone: phone.e164,
            email,
            source: trialSource(result.action_page ?? null),
          })
        : null;
    await sendNotification(
      // COPY: confirm met Marlon
      signup?.title ?? (isSlot ? "Gratis proefuur vrij trainen geboekt" : "Gratis proefles geboekt"),
      signup?.message ??
        // COPY: confirm met Marlon
        `${isSlot ? "Gratis proefuur vrij trainen" : "Gratis proefles"} geboekt${whenLabel ? `: ${whenLabel}` : ""}. Zie Proeflessen in de admin.`,
      "ticket,muscle",
      { test: isTrialNotificationTest(isTest, email) },
    );
  });

  return { ok: true, redirectUrl: `/proefles/boeken/bedankt?trial=${trialBookingId}` };
}
