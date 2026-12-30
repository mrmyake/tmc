/**
 * Pure kern van de actiepagina's (spec-proefles-funnel.md): slugvorm, het
 * ondertekende cookie en het pijlerfilter. Zonder "server-only", zonder
 * next/headers en zonder database, zodat node:test hem direct laadt
 * (scripts/actie/core.test.mts). De server-only schil staat in cookie.ts en
 * lookup.ts.
 *
 * In dit bestand en in het cookie staat nooit een proefcode: het cookie
 * draagt alleen de slug. De code hangt in tmc.campaign_landings aan de slug
 * en wordt bij elk gebruik server-side opgezocht (B1).
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import type { TrialCodeScope } from "@/lib/trial-codes/scope";

/** Zelfde vorm als de checks op campaign_landings.slug en trial_bookings.action_page. */
const SLUG_RE = /^[a-z0-9-]{1,64}$/;

export function isActieSlug(value: unknown): value is string {
  return typeof value === "string" && SLUG_RE.test(value);
}

export const ACTIE_COOKIE = "tmc_actie";
/** 24 uur: lang genoeg om later op de dag terug te komen en alsnog te boeken. */
export const ACTIE_TTL_SECONDS = 24 * 60 * 60;

export type ActiePillarFilter = "yoga_mobility" | "kettlebell" | "vrij_trainen";

export function isActiePillarFilter(value: unknown): value is ActiePillarFilter {
  return value === "yoga_mobility" || value === "kettlebell" || value === "vrij_trainen";
}

// Eigen prefix in de ondertekende tekst: een handtekening van het
// proefcode-cookie (zelfde sleutel) is zo nooit geldig als actie-cookie.
function sign(slug: string, expiresAt: number, secret: string): string {
  return createHmac("sha256", secret).update(`actie.${slug}.${expiresAt}`).digest("base64url");
}

/** Cookiewaarde `slug.verlooptijd.handtekening`, of null zonder sleutel of met een ongeldige slug. */
export function buildActieCookieValue(
  slug: string,
  secret: string,
  nowSeconds: number,
): { value: string; expiresAt: number } | null {
  if (!secret || !isActieSlug(slug)) return null;
  const expiresAt = nowSeconds + ACTIE_TTL_SECONDS;
  return { value: `${slug}.${expiresAt}.${sign(slug, expiresAt, secret)}`, expiresAt };
}

/** De slug uit een echt, niet-verlopen cookie, anders null. */
export function parseActieCookieValue(
  raw: string | null | undefined,
  secret: string,
  nowSeconds: number,
): string | null {
  if (!raw || !secret) return null;
  const parts = raw.split(".");
  if (parts.length !== 3) return null;
  const [slug, exp, sig] = parts;
  const expiresAt = Number(exp);
  if (!isActieSlug(slug) || !sig || !Number.isInteger(expiresAt)) return null;
  if (expiresAt <= nowSeconds) return null;
  const expected = Buffer.from(sign(slug, expiresAt, secret));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return slug;
}

/**
 * Welke lijst of kiezer de boekingsstap toont voor een actiepagina: de scope
 * van de code, versmald tot het pijlerfilter van de slug als dat binnen de
 * scope valt. Past het filter niet bij de code (verkeerd ingerichte rij), dan
 * geldt de scope van de code. Dit is alleen weergave: tmc.redeem_trial_code
 * beslist bij het boeken op de scope van de code, nooit op het filter.
 */
export function displayScopeFor(
  codeScope: TrialCodeScope,
  pillarFilter: ActiePillarFilter | null,
): TrialCodeScope {
  if (!pillarFilter || pillarFilter === codeScope) return codeScope;
  if (codeScope === "all") return pillarFilter;
  if (codeScope === "group" && pillarFilter !== "vrij_trainen") return pillarFilter;
  return codeScope;
}

// ---------------------------------------------------------------------------
// Gekozen les doorgeven (actiepagina naar /proefles, spec-proefles-funnel.md)
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Horizon van de slotkiezer van vrij trainen (VISITOR_HORIZON_DAYS): vandaag plus 13 dagen. */
export const SLOT_HORIZON_DAYS = 14;

/**
 * De lesparameter `sessie` (tmc.class_sessions.id): alleen een uuid, anders
 * null. Een ongeldige waarde valt stil weg; de bezoeker krijgt dan gewoon de
 * lijst. Dit is een weergavekeuze, geen beveiliging: tmc.book_opening_trial
 * valideert de sessie bij het boeken opnieuw.
 */
export function parseSessieParam(value: unknown): string | null {
  return typeof value === "string" && UUID_RE.test(value) ? value.toLowerCase() : null;
}

/** De soortparameter: alleen de waarde `vrij`, alles anders null. */
export function parseSoortParam(value: unknown): "vrij" | null {
  return value === "vrij" ? "vrij" : null;
}

function addDaysUtc(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * De dagparameter `dag`: een echte kalenderdatum (YYYY-MM-DD) binnen de
 * horizon van de slotkiezer, vandaag (Europe/Amsterdam, door de aanroeper
 * aangeleverd) tot en met vandaag plus horizon min een. Anders null.
 */
export function parseDagParam(
  value: unknown,
  todayIso: string,
  horizonDays: number = SLOT_HORIZON_DAYS,
): string | null {
  if (typeof value !== "string" || !ISO_DATE_RE.test(value)) return null;
  const roundTrip = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(roundTrip.getTime()) || roundTrip.toISOString().slice(0, 10) !== value) {
    return null;
  }
  if (value < todayIso || value > addDaysUtc(todayIso, horizonDays - 1)) return null;
  return value;
}

/**
 * Het zoekgedeelte dat de startroute aan /proefles meegeeft voor de gekozen
 * rij: een les (`sessie`) of een dag vrij trainen (`soort=vrij` en `dag`).
 * Ongeldige waarden vallen stil weg. Een geldige `sessie` gaat voor.
 */
export function pickedRowQuery(
  input: { sessie?: unknown; soort?: unknown; dag?: unknown },
  todayIso: string,
): string {
  const sessie = parseSessieParam(input.sessie);
  if (sessie) return `sessie=${sessie}`;
  const soort = parseSoortParam(input.soort);
  const dag = parseDagParam(input.dag, todayIso);
  if (soort && dag) return `soort=vrij&dag=${dag}`;
  return "";
}

/**
 * De voorgeselecteerde les van /proefles uit ?sessie=: het id, maar alleen
 * als het in de lijst staat. Anders null (de gewone lijst, geen foutmelding).
 */
export function pickSessionById(
  options: readonly { id: string }[],
  sessie: unknown,
): string | null {
  const id = parseSessieParam(sessie);
  if (!id) return null;
  return options.find((o) => o.id.toLowerCase() === id)?.id ?? null;
}
