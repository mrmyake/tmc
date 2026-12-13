import { euroLabel } from "@/lib/extra-class/core";

/**
 * Ledencopy rond het annuleren van een groepsles of vrij-trainen-slot
 * (spec-weekcap-extra-les.md, ledger PR "extra-class-cancel-flow"). Puur en
 * zonder I/O. Een bron voor twee plekken: de melding die cancelBooking
 * teruggeeft aan de app en de annuleringsmail (src/emails/booking_cancelled.tsx)
 * gebruiken dezelfde functie, zodat ze nooit meer iets anders beloven.
 *
 * Ook hier: de zin over de annuleringstermijn in de boekingsbevestiging. De
 * termijnen komen uit tmc.booking_settings, nooit hard in de tekst.
 *
 * Woordkeus: "op tijd" en "na de annuleringstermijn". Het woord "venster"
 * komt in ledencopy niet voor: het werd zowel voor op tijd als voor te laat
 * gebruikt. Er wordt geen termijn genoemd voor een terugbetaling.
 */

export type CancelVariant =
  | "extra_refund"
  | "extra_refund_pending"
  | "credit_returned"
  | "subscription"
  | "neutral"
  | "late_extra"
  | "late_class"
  | "late_vrij_trainen";

/** De velden van tmc.cancel_class_booking die de tekst bepalen, plus wat de aanroeper erbij leest. */
export interface CancelFacts {
  pillar?: string | null;
  /** Op tijd, of kosteloos door een verschuiving van de les. */
  within_window?: boolean | null;
  /** Alleen true als het zonder de verschuiving te laat was geweest. */
  free_after_reschedule?: boolean | null;
  credits_refunded?: boolean | null;
  paid_extra_class?: boolean | null;
  refund_skipped?: string | null;
  /**
   * Bedrag dat teruggaat, in centen: wat Mollie aannam, anders het bedrag
   * van de refund-intentie. Null als er geen bedrag bekend is.
   */
  refundAmountCents?: number | null;
  /**
   * bookings.credits_used, gelezen na de RPC. De RPC zet hem op 0 als de rit
   * is teruggezet; staat hij nog boven nul bij een annulering op tijd, dan is
   * het terugzetten mislukt. Null als de waarde niet gelezen kon worden.
   */
  creditsUsedAfter?: number | null;
}

export interface CancelOutcome {
  variant: CancelVariant;
  /** De les was verschoven en daardoor kosteloos te annuleren. */
  rescheduled: boolean;
  /** Alleen bij extra_refund. */
  amountCents: number | null;
  /**
   * Op tijd geannuleerd met een rit van de rittenkaart die niet is
   * teruggezet. Het lid krijgt de neutrale zin; staf krijgt een melding.
   */
  creditReturnFailed: boolean;
}

/** Welke variant bij deze combinatie van RPC-velden hoort. */
export function cancelOutcome(facts: CancelFacts): CancelOutcome {
  const onTime = facts.within_window === true;
  const rescheduled = onTime && facts.free_after_reschedule === true;
  const isVrijTrainen = facts.pillar === "vrij_trainen";
  const base = { rescheduled, amountCents: null, creditReturnFailed: false };

  if (!onTime) {
    if (facts.paid_extra_class) return { ...base, variant: "late_extra" };
    return { ...base, variant: isVrijTrainen ? "late_vrij_trainen" : "late_class" };
  }

  if (facts.paid_extra_class) {
    const cents = facts.refundAmountCents ?? null;
    if (!facts.refund_skipped && cents !== null && cents > 0) {
      return { ...base, variant: "extra_refund", amountCents: cents };
    }
    return { ...base, variant: "extra_refund_pending" };
  }

  if (facts.credits_refunded) return { ...base, variant: "credit_returned" };

  if ((facts.creditsUsedAfter ?? 0) > 0) {
    return { ...base, variant: "neutral", creditReturnFailed: true };
  }

  return { ...base, variant: isVrijTrainen ? "neutral" : "subscription" };
}

// COPY: confirm met Marlon
const ON_TIME = "Je hebt op tijd geannuleerd.";
// COPY: confirm met Marlon
const RESCHEDULED = "De les is verschoven, dus je annuleert kosteloos.";
// COPY: confirm met Marlon
const AFTER_TERM = "Je annuleerde na de annuleringstermijn.";

/**
 * De twee zinnen van een variant: de eerste zegt wat er gebeurde, de tweede
 * wat dat voor het lid betekent (leeg bij de neutrale variant).
 */
function sentences(outcome: CancelOutcome): [string, string] {
  switch (outcome.variant) {
    case "extra_refund":
      return [
        ON_TIME,
        // COPY: confirm met Marlon
        `We storten ${euroLabel(outcome.amountCents ?? 0)} terug op de rekening waarmee je betaalde.`,
      ];
    case "extra_refund_pending":
      // COPY: confirm met Marlon
      return [ON_TIME, "De terugbetaling van je extra les loopt."];
    case "credit_returned":
      // COPY: confirm met Marlon
      return [ON_TIME, "Je rit staat weer op je rittenkaart."];
    case "subscription":
      // COPY: confirm met Marlon
      return [ON_TIME, "Deze les telt niet mee."];
    case "neutral":
      return [ON_TIME, ""];
    case "late_extra":
      // COPY: confirm met Marlon
      return [AFTER_TERM, "Het bedrag van de extra les storten we niet terug."];
    case "late_class":
      // COPY: confirm met Marlon
      return [AFTER_TERM, "Deze les telt mee."];
    case "late_vrij_trainen":
      return [
        // COPY: confirm met Marlon
        "Je annuleerde vlak voor de start van je tijdslot.",
        // COPY: confirm met Marlon
        "Deze sessie telt mee.",
      ];
  }
}

/**
 * De tekst voor het lid, gelijk in de app en in de mail. Bij een verschoven
 * les vervangt de verschuivingszin de eerste zin; de tweede zin van de
 * passende variant blijft staan.
 */
export function cancelMessage(outcome: CancelOutcome): string {
  const [first, second] = sentences(outcome);
  return [outcome.rescheduled ? RESCHEDULED : first, second].filter(Boolean).join(" ");
}

/** Variant en tekst in een keer, voor de aanroepers. */
export function cancelCopy(facts: CancelFacts): { outcome: CancelOutcome; message: string } {
  const outcome = cancelOutcome(facts);
  return { outcome, message: cancelMessage(outcome) };
}

/**
 * Stafmelding als een rit van de rittenkaart bij een annulering op tijd niet
 * is teruggezet, zodat iemand hem handmatig terugzet.
 */
export function creditReturnFailedAlert(args: {
  bookingId: string;
  profileId: string;
  memberName?: string | null;
  credits: number;
}): { title: string; message: string } {
  const name = (args.memberName ?? "").trim();
  const member = name ? `${name} (${args.profileId})` : args.profileId;
  const rides = args.credits === 1 ? "1 rit" : `${args.credits} ritten`;
  return {
    // COPY: confirm met Marlon
    title: "Rit niet teruggezet na annulering",
    // COPY: confirm met Marlon
    message: `Boeking ${args.bookingId} van ${member} is op tijd geannuleerd, maar ${rides} ${args.credits === 1 ? "is" : "zijn"} niet teruggezet op de rittenkaart. Zet ${args.credits === 1 ? "de rit" : "de ritten"} handmatig terug.`,
  };
}

/**
 * De zin over de annuleringstermijn in de boekingsbevestiging. Groepsles in
 * uren, vrij trainen in minuten voor de start van het eigen tijdslot. Null
 * als de termijn niet bekend is: liever geen zin dan een verkeerd getal.
 */
export function cancelTermSentence(args: {
  pillar: string | null | undefined;
  cancellationWindowHours: number | null | undefined;
  vrijTrainenCancelWindowMinutes: number | null | undefined;
}): string | null {
  if (args.pillar === "vrij_trainen") {
    const minutes = args.vrijTrainenCancelWindowMinutes;
    if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0) return null;
    // COPY: confirm met Marlon
    return `Annuleren kan tot ${minutes === 1 ? "1 minuut" : `${minutes} minuten`} voor de start van je tijdslot via de app.`;
  }
  const hours = args.cancellationWindowHours;
  if (typeof hours !== "number" || !Number.isFinite(hours) || hours < 0) return null;
  // COPY: confirm met Marlon
  return `Annuleren kan tot ${hours} uur van tevoren via de app.`;
}
