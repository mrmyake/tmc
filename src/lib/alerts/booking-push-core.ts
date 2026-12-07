import { buildSignupNotification, lessonLabel } from "@/lib/ntfy-signup";
import { isTestEmail } from "@/lib/test-email";

/**
 * Boekingspush (spec-last-minute-alerts.md, sectie "Boekingspush"): pure kern.
 *
 * Marlon krijgt een ntfy-push bij elke definitieve boeking van een lid of
 * gast op een groepsles of op vrij trainen. De push gaat naar een eigen,
 * afgeschermd topic (NTFY_BOOKINGS_TOPIC) en nooit naar het standaardtopic.
 * Geen Supabase en geen netwerk hier; alles komt binnen via `deps`, zodat
 * scripts/ntfy/booking-push.test.mts de soorten, de configuratie en het
 * topic zonder netwerk kan bewijzen. De dunne wrapper in booking-push.ts
 * koppelt de echte afhankelijkheden.
 *
 * Exactly-once zit in het pad zelf, niet in een stempel: de aanroeper belt
 * alleen bij `ok: true` van book_class_session of book_guest_session (een
 * herhaling geeft already_booked) en bij confirmed of confirmed_late van
 * confirm_extra_class_booking (een herhaling geeft already_confirmed).
 * memberBookingPushSource en extraClassBookingPushSource leggen die poort
 * vast. Geen push bij een wachtlijstpromotie (dat is een reservering),
 * annuleringen, walk-ins, proeflessen en PT.
 */

export type BookingPushSource = "member" | "waitlist" | "extra" | "extra_waitlist" | "guest";

export interface BookingPushInput {
  source: BookingPushSource;
  /** bookings.id, of guest_bookings.id bij source guest. */
  participantId: string;
  /** Testvlag die de aanroeper al heeft (extra les: profiles.is_test). */
  test?: boolean;
}

/** Wat de wrapper over een boeking ophaalt. */
export interface BookingPushData {
  /** Naam van de deelnemer: het lid, of de gast bij source guest. */
  name: string;
  /** Leeg bij een gast: guest_bookings kent geen telefoonnummer. */
  phone: string | null;
  email: string | null;
  pillar: string | null;
  /** class_types.name. */
  className: string | null;
  /** Bij vrij trainen het geboekte tijdvak, anders de sessietijden. */
  startAt: string;
  endAt: string;
  /** profiles.is_test van het lid (bij een gast: van het lid dat uitnodigt). */
  isTest: boolean;
  /** Alleen bij source guest: de naam van het lid dat uitnodigt. */
  hostName?: string | null;
}

export interface BookingPushDeps {
  env: {
    /** NTFY_BOOKINGS_TOPIC, of null als de variabele ontbreekt. */
    topic: string | null;
    /** Of NTFY_ACCESS_TOKEN gezet is. */
    hasToken: boolean;
  };
  /** Geeft null als de boeking, het profiel of de sessie niet te lezen is. */
  loadBooking: (source: BookingPushSource, participantId: string) => Promise<BookingPushData | null>;
  send: (
    title: string,
    message: string,
    opts: { topic: string; test: boolean },
  ) => Promise<boolean>;
  log: { warn: (...args: unknown[]) => void };
}

export type BookingPushOutcome = "sent" | "rejected" | "skipped";

export interface BookingPushResult {
  outcome: BookingPushOutcome;
  reason?: "not_configured" | "lookup_failed";
}

/**
 * Bron voor een boeking via book_class_session. Alleen een geslaagde aanroep
 * met een boekings-id levert een push op; already_booked en elke andere
 * weigering niet.
 */
export function memberBookingPushSource(result: {
  ok: boolean;
  booking_id?: string | null;
  waitlist_confirmed?: boolean;
}): Extract<BookingPushSource, "member" | "waitlist"> | null {
  if (!result.ok || !result.booking_id) return null;
  return result.waitlist_confirmed ? "waitlist" : "member";
}

/**
 * Bron voor een extra les via confirm_extra_class_booking. Alleen confirmed
 * en confirmed_late (de betaling is bevestigd en de plek staat); niet
 * already_confirmed, released, refund_needed of ignored.
 */
export function extraClassBookingPushSource(
  result: string | null | undefined,
  waitlistConfirmed: boolean | null | undefined,
): Extract<BookingPushSource, "extra" | "extra_waitlist"> | null {
  if (result !== "confirmed" && result !== "confirmed_late") return null;
  return waitlistConfirmed ? "extra_waitlist" : "extra";
}

/** De soortregel onder de melding. */
export function bookingKindLabel(source: BookingPushSource, hostName?: string | null): string {
  switch (source) {
    case "member":
      // COPY: confirm met Marlon
      return "Lid";
    case "waitlist":
      // COPY: confirm met Marlon
      return "Van wachtlijst";
    case "extra":
      // COPY: confirm met Marlon
      return "Extra les";
    case "extra_waitlist":
      // COPY: confirm met Marlon
      return "Extra les, van wachtlijst";
    case "guest": {
      const host = (hostName ?? "").trim();
      // COPY: confirm met Marlon
      return host ? `Gast van ${host}` : "Gast";
    }
  }
}

/** Titel "<lestype>: <naam>" en bericht met tijd, telefoon, e-mail en soort. */
export function buildBookingPush(
  source: BookingPushSource,
  data: BookingPushData,
): { title: string; message: string } {
  return buildSignupNotification({
    // COPY: confirm met Marlon
    what: lessonLabel(data.pillar, data.className) || "Sessie",
    name: data.name,
    startAt: data.startAt,
    endAt: data.endAt,
    // Een gast heeft geen telefoonnummer; nooit dat van het lid tonen.
    phone: source === "guest" ? null : data.phone,
    email: data.email,
    kind: bookingKindLabel(source, data.hostName),
  });
}

/**
 * Stuurt de push voor een definitieve boeking. Zonder topic of token doet de
 * kern niets (een preview heeft ze niet); faalt de lookup, dan geen push en
 * een waarschuwing met het boekings-id.
 */
export async function runBookingPush(
  input: BookingPushInput,
  deps: BookingPushDeps,
): Promise<BookingPushResult> {
  const topic = deps.env.topic;
  if (!topic || !deps.env.hasToken) return { outcome: "skipped", reason: "not_configured" };

  const data = await deps.loadBooking(input.source, input.participantId);
  if (!data) {
    deps.log.warn("[booking-push] gegevens niet gelezen, geen push", input.participantId);
    return { outcome: "skipped", reason: "lookup_failed" };
  }

  const { title, message } = buildBookingPush(input.source, data);
  const test = input.test === true || data.isTest || isTestEmail(data.email);
  // Altijd het eigen topic: sendNotification valt met opts.topic nooit terug
  // op het standaardtopic.
  const delivered = await deps.send(title, message, { topic, test });
  return { outcome: delivered ? "sent" : "rejected" };
}
