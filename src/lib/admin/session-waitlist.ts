/**
 * Wachtlijst in de admin (spec-community-growth.md, sectie Wachtlijst): pure
 * regels voor het blok "Wachtlijst" op de deelnemerslijst en het
 * bevestigvenster. Geen database, geen imports met een pad-alias, zodat
 * scripts/admin-waitlist/*.test.mts dit zonder stack draait.
 *
 * De regels zelf leven in de database (tmc.admin_book_from_waitlist,
 * tmc.booking_gate); hier staat alleen wat er getoond wordt en in welke
 * volgorde.
 */

/** Een rij uit tmc.waitlist_entries, aangevuld met de naam van het lid. */
export interface WaitlistEntryInput {
  id: string;
  profile_id: string;
  position: number;
  promoted_at: string | null;
  confirmation_deadline: string | null;
  confirmed_at: string | null;
  expired_at: string | null;
  created_at: string;
  first_name: string | null;
  last_name: string | null;
  avatar_url: string | null;
}

/**
 * Een wachtende zoals de admin hem ziet. Bewust zonder e-mail, telefoon of
 * health_notes: het blok heeft die niet nodig.
 */
export interface SessionWaitlistRow {
  entryId: string;
  profileId: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  /** promoted: er is een plek aangeboden en de deadline loopt nog. */
  state: "waiting" | "promoted";
  /** Plek onder de wachtenden, 1 = eerste. Null bij een aangeboden plek. */
  rank: number | null;
  createdAt: string;
  confirmationDeadline: string | null;
}

/**
 * Open: niet bevestigd, niet vervallen, en een promotie alleen zolang de
 * deadline loopt. Zelfde definitie als tmc.my_waitlist_entries en
 * tmc.admin_book_from_waitlist. Een promotie waarvan de deadline net voorbij
 * is maar die de cron nog niet heeft gesloten is dus niet open.
 */
export function isOpenWaitlistEntry(
  entry: Pick<
    WaitlistEntryInput,
    "promoted_at" | "confirmation_deadline" | "confirmed_at" | "expired_at"
  >,
  now: Date,
): boolean {
  if (entry.confirmed_at || entry.expired_at) return false;
  if (!entry.promoted_at) return true;
  if (!entry.confirmation_deadline) return false;
  return new Date(entry.confirmation_deadline).getTime() > now.getTime();
}

/**
 * Filtert op open entries en rangschikt: aangeboden plekken eerst (op
 * position), daarna de wachtenden op rang. `position` is niet de rang: na
 * vervallen of bevestigde entries zitten er gaten in. De rang is de volgorde
 * op position onder de open wachtenden zonder promotie, beginnend bij 1.
 */
export function buildSessionWaitlist(
  entries: WaitlistEntryInput[],
  now: Date,
): SessionWaitlistRow[] {
  const open = entries
    .filter((e) => isOpenWaitlistEntry(e, now))
    .sort((a, b) => a.position - b.position);

  const promoted: SessionWaitlistRow[] = [];
  const waiting: SessionWaitlistRow[] = [];
  for (const e of open) {
    const base = {
      entryId: e.id,
      profileId: e.profile_id,
      firstName: e.first_name ?? "",
      lastName: e.last_name ?? "",
      avatarUrl: e.avatar_url ?? null,
      createdAt: e.created_at,
    };
    if (e.promoted_at) {
      promoted.push({
        ...base,
        state: "promoted",
        rank: null,
        confirmationDeadline: e.confirmation_deadline,
      });
    } else {
      waiting.push({
        ...base,
        state: "waiting",
        rank: waiting.length + 1,
        confirmationDeadline: null,
      });
    }
  }
  return [...promoted, ...waiting];
}

/** De wachtlijst is er alleen voor geplande lessen die nog moeten beginnen. */
export function sessionShowsWaitlist(
  session: { status: string; startAt: string; pillar: string },
  now: Date,
): boolean {
  return (
    session.status === "scheduled" &&
    session.pillar !== "vrij_trainen" &&
    new Date(session.startAt).getTime() > now.getTime()
  );
}

/** Uitkomst van tmc.admin_book_from_waitlist met p_commit = false. */
export interface WaitlistPreviewData {
  /** NULL betekent onbeperkt. */
  capacity: number | null;
  /** Bezetting zonder de eigen open promotie van dit lid. */
  occupancy: number;
  capacityFull: boolean;
  /** Capaciteit na het toevoegen; gelijk aan capacity als er plek is. */
  newCapacity: number | null;
  creditsUsed: number;
  /** Wachtenden met een lagere position. */
  aheadCount: number;
  /** Er is al een plek vastgehouden (open promotie). */
  hasReservation: boolean;
}

type RpcPreviewShape = {
  capacity?: number | null;
  occupancy?: number | null;
  capacity_full?: boolean | null;
  new_capacity?: number | null;
  credits_used?: number | null;
  ahead_count?: number | null;
  has_reservation?: boolean | null;
};

/** Vertaalt de jsonb van de RPC naar de vorm voor de client. */
export function toWaitlistPreview(raw: RpcPreviewShape): WaitlistPreviewData {
  return {
    capacity: raw.capacity ?? null,
    occupancy: raw.occupancy ?? 0,
    capacityFull: raw.capacity_full === true,
    newCapacity: raw.new_capacity ?? null,
    creditsUsed: raw.credits_used ?? 0,
    aheadCount: raw.ahead_count ?? 0,
    hasReservation: raw.has_reservation === true,
  };
}

/**
 * Weigerredenen in gewone taal voor de admin. De redenen komen uit
 * tmc.admin_book_from_waitlist en, doorgegeven, uit tmc.booking_gate.
 */
export const WAITLIST_ADMIN_REASON_COPY: Record<string, string> = {
  // COPY: confirm met Marlon
  no_coverage:
    "Dit lid heeft geen abonnement of rittenkaart die deze les dekt. Toevoegen kan niet.",
  // COPY: confirm met Marlon
  weekly_cap_reached:
    "Dit lid zit deze week al aan het maximum van het abonnement. Toevoegen kan niet.",
  // COPY: confirm met Marlon
  strike_blocked:
    "Dit lid is tijdelijk geblokkeerd door no-shows. Toevoegen kan niet.",
  // COPY: confirm met Marlon
  daily_cap_reached:
    "Dit lid heeft op deze dag al het maximum aantal lessen geboekt. Toevoegen kan niet.",
  // COPY: confirm met Marlon
  already_booked: "Dit lid staat al in de les.",
  // COPY: confirm met Marlon
  booking_window_closed:
    "Deze les ligt nog buiten het boekingsvenster. Toevoegen kan nog niet.",
  // COPY: confirm met Marlon
  entry_not_open:
    "Deze wachtlijstplek is niet meer open. Het lid heeft al geboekt, is afgehaakt of de aangeboden plek is verlopen.",
  // COPY: confirm met Marlon
  entry_not_found: "Deze wachtlijstplek bestaat niet meer.",
  // COPY: confirm met Marlon
  entry_busy:
    "Deze wachtlijstplek wordt net bijgewerkt. Probeer het zo opnieuw.",
  // COPY: confirm met Marlon
  age_mismatch: "Deze les valt buiten de leeftijdscategorie van dit lid.",
  // COPY: confirm met Marlon
  session_in_past: "Deze les is al begonnen. Toevoegen kan niet meer.",
  // COPY: confirm met Marlon
  session_not_scheduled: "Deze les gaat niet door. Toevoegen kan niet.",
  // COPY: confirm met Marlon
  session_not_found: "Deze les bestaat niet meer.",
  // COPY: confirm met Marlon
  profile_not_found: "Het profiel van dit lid is niet gevonden.",
  // COPY: confirm met Marlon
  not_a_class: "Vrij trainen heeft geen wachtlijst.",
  // COPY: confirm met Marlon
  slot_required: "Vrij trainen heeft geen wachtlijst.",
  // COPY: confirm met Marlon
  capacity_full: "De les is net volgelopen. Bekijk de nieuwe stand en bevestig opnieuw.",
  // COPY: confirm met Marlon
  unauthorized: "Alleen beheer kan iemand vanaf de wachtlijst toevoegen.",
  // COPY: confirm met Marlon
  unavailable:
    "Toevoegen vanaf de wachtlijst is op dit moment niet beschikbaar. Probeer het later opnieuw.",
};

// COPY: confirm met Marlon
export const WAITLIST_ADMIN_FALLBACK_COPY =
  "Toevoegen lukte niet. Probeer het opnieuw.";

export function waitlistRefusalMessage(reason: string | null | undefined): string {
  return WAITLIST_ADMIN_REASON_COPY[reason ?? ""] ?? WAITLIST_ADMIN_FALLBACK_COPY;
}

/** "Er staat 1 persoon eerder" of "Er staan 3 mensen eerder"; null bij 0. */
export function aheadLine(aheadCount: number): string | null {
  if (aheadCount <= 0) return null;
  // COPY: confirm met Marlon
  if (aheadCount === 1) return "Er staat 1 persoon eerder op de wachtlijst.";
  // COPY: confirm met Marlon
  return `Er staan ${aheadCount} mensen eerder op de wachtlijst.`;
}

/**
 * De regels van het bevestigvenster, in volgorde. Alles komt uit de preview
 * van de RPC; de client rekent niets zelf uit.
 */
export function previewLines(preview: WaitlistPreviewData, firstName: string): string[] {
  const name = firstName.trim() || "Dit lid";
  const lines: string[] = [];
  if (preview.capacityFull && preview.capacity !== null && preview.newCapacity !== null) {
    // COPY: confirm met Marlon
    lines.push(
      `De les is vol (${preview.occupancy}/${preview.capacity}). Deze les gaat naar ${preview.newCapacity} plekken.`,
    );
  }
  if (preview.hasReservation) {
    // COPY: confirm met Marlon
    lines.push(`Er is al een plek vastgehouden voor ${name}.`);
  }
  const ahead = aheadLine(preview.aheadCount);
  if (ahead) lines.push(ahead);
  if (preview.creditsUsed > 0) {
    // COPY: confirm met Marlon
    lines.push("Er gaat 1 rit van de rittenkaart af.");
  }
  // COPY: confirm met Marlon
  lines.push(`${name} krijgt een bevestiging per mail.`);
  return lines;
}

/** Knoptekst van het bevestigvenster. */
export function confirmLabel(preview: WaitlistPreviewData): string {
  // COPY: confirm met Marlon
  return preview.capacityFull ? "Plek erbij en toevoegen" : "Toevoegen aan les";
}

const amsterdamSince = new Intl.DateTimeFormat("nl-NL", {
  timeZone: "Europe/Amsterdam",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "Sinds 28 dec 14:05" in Amsterdamse tijd. */
export function waitlistSinceLabel(createdAt: string): string {
  const parts = amsterdamSince.formatToParts(new Date(createdAt));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const month = get("month").replace(".", "");
  // COPY: confirm met Marlon
  return `Sinds ${get("day")} ${month} ${get("hour")}:${get("minute")}`;
}

/** "3 op wachtlijst"; null als er niets te melden is. */
export function waitlistCountLabel(count: number): string | null {
  if (count <= 0) return null;
  // COPY: confirm met Marlon
  return `${count} op wachtlijst`;
}
