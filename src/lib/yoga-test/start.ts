/**
 * Beslislogica van GET /proefles/code/start (spec-yoga-test.md). Geeft het
 * pad (met querystring) waar de route naartoe stuurt. Pure module, zodat
 * node:test hem zonder Next.js draait.
 *
 * Sinds het besluit van 2026-12-20 (de proefles is altijd gratis) linkt de
 * uitslag van de yoga-test direct naar /proefles. Deze route bestaat alleen
 * nog voor links in al verstuurde mails en zet geen cookie meer.
 *
 * Regels:
 * - De querystring bevat nooit een code: een meegegeven ?code= wordt
 *   genegeerd en er wordt nooit een code aan de URL toegevoegd.
 * - Bekende quiz: /proefles?les=...&tijd=... (de gratis proefles, met de les
 *   voorgeselecteerd). Geen opzoeking van de code, geen cookie.
 * - Onbekend quiz-id: /proefles/code?les=... met het gewone gedrag.
 * - Alle attributieparameters (gclid, gbraid, wbraid, fbclid, utm_*, lp)
 *   gaan ongewijzigd mee.
 */

import { attributionQuery, parseAttribution } from "@/lib/attribution/params";
import { QUIZ_TRIAL_CODES, isTimeBucket, outcomeByClassTypeId } from "./config";
import { FREE_TRIAL_PATH } from "./links";
import { isUuid } from "./preselect";

const CODE_PATH = "/proefles/code";

function withQuery(path: string, own: Record<string, string | null>, attr: string): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(own)) {
    if (value) search.set(key, value);
  }
  const joined = [search.toString(), attr].filter(Boolean).join("&");
  return joined ? `${path}?${joined}` : path;
}

export function resolveQuizStart(searchParams: URLSearchParams): string {
  const quizId = searchParams.get("quiz") ?? "";
  const lesRaw = searchParams.get("les") ?? "";
  const les = isUuid(lesRaw) && outcomeByClassTypeId(lesRaw) ? lesRaw : null;
  const tijdRaw = searchParams.get("tijd");
  const tijd = isTimeBucket(tijdRaw) ? tijdRaw : null;
  const attr = attributionQuery(parseAttribution(searchParams));
  const own = { les, tijd };

  // Object.hasOwn: "constructor" of "__proto__" als quiz-id is geen quiz.
  const knownQuiz = Object.hasOwn(QUIZ_TRIAL_CODES, quizId);
  return withQuery(knownQuiz ? FREE_TRIAL_PATH : CODE_PATH, own, attr);
}
