/**
 * Links van de uitslag en de mail naar /proefles. Pure module.
 *
 * Sinds het besluit van 2026-12-20 is de proefles altijd gratis: de uitslag
 * en de mail linken altijd direct naar /proefles, met de les voorgeselecteerd.
 * Er is geen code en geen startroute meer nodig; de code van de quiz blijft
 * bestaan voor wie hem nog met de hand invoert op /proefles/code.
 *
 * Altijd mee: ?les=<class_type_id>, de tijdsvoorkeur (?tijd=) en de
 * attributieparameters, omdat resolveAttribution alleen de URL van de
 * huidige pagina leest.
 */

import { attributionQuery, type AttributionParams } from "@/lib/attribution/params";
import type { TimeBucket } from "./config";

export const QUIZ_PATH = "/welke-yoga-past-bij-jou";
/** De gratis proefles; ook het doel van de oude startroute /proefles/code/start. */
export const FREE_TRIAL_PATH = "/proefles";

/** Standaardbron voor bezoekers die zonder eigen utm-parameters komen. */
export const QUIZ_DEFAULT_UTM = {
  utm_source: "yoga_test",
  utm_medium: "quiz",
  utm_campaign: "welke_yoga",
} as const;

/**
 * Attributie voor de doorlink: wat de bezoeker meebracht blijft ongewijzigd
 * staan. Heeft hij nog geen utm_source, dan krijgt hij de quizbron, zodat de
 * boeking in tmc.lead_attributions als quizlead herkenbaar is (zonder
 * schemawijziging; de les zit in het landingspad via ?les=).
 */
export function withQuizSource(params: AttributionParams | null | undefined): AttributionParams {
  const base: AttributionParams = { ...(params ?? {}) };
  if (base.utm_source) return base;
  return { ...base, ...QUIZ_DEFAULT_UTM };
}

function build(
  path: string,
  query: Record<string, string | null | undefined>,
  attribution: AttributionParams | null | undefined,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value) search.set(key, value);
  }
  const attr = attributionQuery(withQuizSource(attribution));
  const own = search.toString();
  const joined = [own, attr].filter(Boolean).join("&");
  return joined ? `${path}?${joined}` : path;
}

/** De gratis proefles met de les van de uitslag voorgeselecteerd. */
export function trialBookingPath(
  classTypeId: string,
  bucket: TimeBucket | null,
  attribution: AttributionParams | null | undefined,
): string {
  return build(FREE_TRIAL_PATH, { les: classTypeId, tijd: bucket }, attribution);
}

/** Het terugbelformulier op /proefles (?kaart=bellen). */
export function callPath(attribution: AttributionParams | null | undefined): string {
  return build("/proefles", { kaart: "bellen" }, attribution);
}
