import { formatTime, formatTimeRange, formatWeekdayDate } from "@/lib/format-date";

/**
 * Tekst van een aanmeldmelding naar ntfy: een titel "<wat>: <naam>" en een
 * bericht met een gegeven per regel. Puur en zonder netwerk, zodat
 * scripts/ntfy/signup.test.mts het formaat kan bewijzen. Deze module bouwt
 * alleen tekst: de aanroep van sendNotification en de testvlag blijven in de
 * bestanden van de paden zelf.
 *
 * Wel in een melding: naam, telefoon, e-mail, les of product, datum en tijd,
 * bron of soort. Nooit: vrije tekst (bericht, onderwerp, voorkeur of
 * ervaring uit een formulier), gezondheidsantwoorden, de proefcode zelf of
 * Mollie-ids. Dat kan sinds PR #365: het topic is niet anoniem leesbaar en
 * elke post draagt het access token (spec-community-growth.md).
 *
 * Het prefix "TEST: " komt hier nooit in een titel; dat loopt uitsluitend
 * via withTestPrefix in src/lib/ntfy.ts.
 */

const MAX_VALUE_LENGTH = 200;

/** Vaste lesnaam voor de pillar vrij trainen. */
// COPY: confirm met Marlon
export const VRIJ_TRAINEN_LABEL = "Vrij trainen";

type Text = string | null | undefined;
type Moment = Date | string | null | undefined;

/**
 * Een waarde op een regel: witruimte en regeleinden samengevoegd (een naam
 * met een regeleinde mag geen eigen regel in het bericht worden) en
 * afgekapt. Geen string of leeg geeft een lege string.
 */
export function cleanValue(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, MAX_VALUE_LENGTH);
}

function toDate(value: Moment): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

/** "woensdag 22 april 19:00 – 20:00", zonder eindtijd alleen de dag en de starttijd. */
export function whenLabel(startAt: Moment, endAt: Moment): string {
  const start = toDate(startAt);
  if (!start) return "";
  const end = toDate(endAt);
  if (!end) return `${formatWeekdayDate(start)} ${formatTime(start)}`;
  return `${formatWeekdayDate(start)} ${formatTimeRange(start, end)}`;
}

/** Lesnaam: class_types.name, behalve voor vrij trainen de vaste tekst. */
export function lessonLabel(pillar: Text, className: Text): string {
  if (pillar === "vrij_trainen") return VRIJ_TRAINEN_LABEL;
  return cleanValue(className);
}

/** "Anna de Vries" uit losse naamdelen. */
export function fullName(firstName: Text, lastName: Text): string {
  return [cleanValue(firstName), cleanValue(lastName)].filter(Boolean).join(" ");
}

/**
 * Bron van een proefles: de actiepagina als er een slug is (campaignSlug of
 * trial_bookings.action_page), anders de proeflespagina. Zegt waar iemand
 * vandaan komt, niet hoe er betaald is.
 */
export function trialSource(actionSlug: Text): string {
  const slug = cleanValue(actionSlug);
  // COPY: confirm met Marlon
  return slug ? `actie/${slug}` : "proeflespagina";
}

/** Bron van een intake: utm_campaign als die er is, anders het aanmeldpad. */
export function intakeSource(utmCampaign: Text, signupPath: Text): string {
  return cleanValue(utmCampaign) || cleanValue(signupPath);
}

/** "€ 89,00" */
export function euroAmount(cents: number): string {
  return `€ ${(cents / 100).toFixed(2).replace(".", ",")}`;
}

export interface SignupNotificationInput {
  /** Wat er gebeurde, of bij een boeking de lesnaam: het deel voor de dubbele punt. */
  what: string;
  name?: Text;
  /** Titel als er geen naam is (yoga-test zonder naam). Zonder waarde alleen `what`. */
  titleWithoutName?: string;
  /** Les of product op de eerste regel. */
  lesson?: Text;
  startAt?: Moment;
  endAt?: Moment;
  /** Achter les en tijd op de eerste regel, bijvoorbeeld het ontvangen bedrag. */
  detail?: Text;
  phone?: Text;
  email?: Text;
  /** Voorkeursdag van de intake (keuzelijst, geen vrije tekst). */
  preferredDay?: Text;
  /** Waar iemand vandaan komt; wordt "Bron: <bron>". */
  source?: Text;
  /** Soort boeking (Lid, Gast van ..., Extra les): een eigen regel zonder label. */
  kind?: Text;
  /** Laatste regel, bijvoorbeeld "Order <id>". */
  reference?: Text;
}

export interface SignupNotification {
  title: string;
  message: string;
}

/**
 * Titel en bericht van een aanmeldmelding. Lege waarden geven geen lege
 * regel; zonder naam valt ook de dubbele punt in de titel weg.
 */
export function buildSignupNotification(input: SignupNotificationInput): SignupNotification {
  const what = cleanValue(input.what);
  const name = cleanValue(input.name);
  const title = name ? `${what}: ${name}` : (input.titleWithoutName ?? what);

  const first = [cleanValue(input.lesson), whenLabel(input.startAt, input.endAt), cleanValue(input.detail)]
    .filter(Boolean)
    .join(", ");
  const preferredDay = cleanValue(input.preferredDay);
  const source = cleanValue(input.source);

  const lines = [
    first,
    cleanValue(input.phone),
    cleanValue(input.email),
    // COPY: confirm met Marlon
    preferredDay ? `Voorkeur: ${preferredDay}` : "",
    // COPY: confirm met Marlon
    source ? `Bron: ${source}` : "",
    cleanValue(input.kind),
    cleanValue(input.reference),
  ].filter(Boolean);

  return { title, message: lines.join("\n") };
}
