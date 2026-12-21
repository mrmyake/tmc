/**
 * Linkregel voor de mails van de gratis proefles (testplan h): in de
 * HTML-versie staat nooit een URL of kaal domein als zichtbare tekst; de
 * annuleerlink is een tekstlink. Rendert de bevestiging (variant opening,
 * groepsles en vrij trainen) en de nieuwe herinnering met @react-email/render.
 * Run: node --import tsx --test scripts/opening-trial/emails.test.mts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { render } from "@react-email/render";
import * as ConfirmationModule from "../../src/emails/trial_code_confirmation";
import * as ReminderModule from "../../src/emails/trial_booking_reminder";
import * as CancelledModule from "../../src/emails/trial_booking_cancelled_by_studio";
import * as RescheduledModule from "../../src/emails/visitor_session_rescheduled";

// tsx levert de default export van een .tsx als CJS-interop ({ default: fn })
// of direct als functie, afhankelijk van de node-versie; beide vormen vangen.
function defaultExport<T>(mod: unknown): T {
  const m = mod as { default?: unknown };
  const d = m.default as { default?: unknown } | undefined;
  return (typeof d === "function" ? d : d?.default) as T;
}
const TrialCodeConfirmation = defaultExport<typeof import("../../src/emails/trial_code_confirmation").default>(ConfirmationModule);
const TrialBookingReminder = defaultExport<typeof import("../../src/emails/trial_booking_reminder").default>(ReminderModule);
const TrialBookingCancelledByStudio = defaultExport<typeof import("../../src/emails/trial_booking_cancelled_by_studio").default>(CancelledModule);
const VisitorSessionRescheduled = defaultExport<typeof import("../../src/emails/visitor_session_rescheduled").default>(RescheduledModule);

const CANCEL_URL = "https://www.themovementclub.nl/proefles/annuleren/2d8f1d7d-b7cc-46c3-bc30-c6b921e5e824";

/** Zichtbare tekst: alle tags weg, entities genegeerd (ruwe check, streng genoeg). */
function visibleText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    // React zet commentaarknopen tussen tekst en variabelen; na het strippen
    // van de tags blijven dubbele spaties over.
    .replace(/\s+/g, " ");
}

/**
 * Het kale domein in de voettekst van EmailLayout (_layout.tsx) valt onder de
 * guardrails-PR (#281, nog open); hier toetsen we alleen de inhoud van deze
 * twee templates: alles voor de voettekst.
 */
function bodyText(html: string): string {
  const text = visibleText(html);
  const idx = text.lastIndexOf("themovementclub.nl");
  return idx === -1 ? text : text.slice(0, idx);
}

function assertLinkRule(html: string, label: string) {
  const text = bodyText(html);
  assert.doesNotMatch(text, /https?:\/\//, `${label}: zichtbare URL`);
  assert.doesNotMatch(text, /themovementclub\.nl/i, `${label}: zichtbaar domein`);
  assert.doesNotMatch(text, /\/proefles\/annuleren/, `${label}: zichtbaar pad`);
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length > 0, `${label}: minstens een link`);
  for (const h of hrefs) {
    assert.ok(
      h.startsWith("https://www.themovementclub.nl") || h.startsWith("mailto:") || h.startsWith("tel:"),
      `${label}: href buiten themovementclub.nl: ${h}`,
    );
  }
  assert.ok(hrefs.includes(CANCEL_URL), `${label}: annuleerlink aanwezig`);
  assert.doesNotMatch(html, /\u2014/, `${label}: em dash`);
}

test("bevestiging gratis proefles (groepsles) houdt de linkregel en zegt dat de proefles gratis is", async () => {
  const html = await render(
    TrialCodeConfirmation({
      firstName: "Sam",
      className: "Yoga & Mobility",
      trainerName: "Marlon",
      whenLabel: "maandag 20 oktober · 10:00 tot 11:00",
      cancelUrl: CANCEL_URL,
      cancellationWindowHours: 6,
      source: "opening",
      priceLabel: null,
    }),
  );
  assertLinkRule(html, "bevestiging groepsles");
  assert.match(visibleText(html), /Deze proefles is gratis/);
  assert.doesNotMatch(visibleText(html), /openingsperiode/);
  assert.match(visibleText(html), /Proefles bevestigd/);
  assert.match(visibleText(html), /Annuleer je proefles/);
  assert.doesNotMatch(visibleText(html), /Betaald:/);
});

test("bevestiging gratis proefuur vrij trainen houdt de linkregel", async () => {
  const html = await render(
    TrialCodeConfirmation({
      firstName: "Sam",
      className: "Vrij trainen",
      trainerName: "Marlon",
      whenLabel: "maandag 20 oktober · 09:00 tot 10:00",
      cancelUrl: CANCEL_URL,
      cancellationWindowHours: 6,
      source: "opening",
      variant: "vrij_trainen",
    }),
  );
  assertLinkRule(html, "bevestiging vrij trainen");
  assert.match(visibleText(html), /eigen handdoek/);
});

test("bevestiging via code blijft zonder de gratis-regel; betaald is een losse les", async () => {
  const code = await render(
    TrialCodeConfirmation({
      firstName: "Sam", className: "Kettlebell", trainerName: "Marlon",
      whenLabel: "x", cancelUrl: CANCEL_URL, cancellationWindowHours: 6, source: "code",
    }),
  );
  assert.doesNotMatch(visibleText(code), /Deze proefles is gratis/);
  assert.match(visibleText(code), /Je proefles staat gepland/);
  const paid = await render(
    TrialCodeConfirmation({
      firstName: "Sam", className: "Kettlebell", trainerName: "Marlon",
      whenLabel: "x", cancelUrl: CANCEL_URL, cancellationWindowHours: 6, source: "paid", priceLabel: "€17,-",
    }),
  );
  assert.doesNotMatch(visibleText(paid), /Deze proefles is gratis/);
  assert.match(visibleText(paid), /Betaald:/);
  // Een betaalde boeking heet nergens meer proefles.
  assert.match(visibleText(paid), /Losse les bevestigd/);
  assert.match(visibleText(paid), /Je losse les staat gepland/);
  assert.match(visibleText(paid), /Annuleer je losse les/);
  assert.doesNotMatch(visibleText(paid), /proefles/i);
});

test("herinnering proefles houdt de linkregel, met tekstlink en termijn", async () => {
  for (const variant of ["group", "vrij_trainen"] as const) {
    const html = await render(
      TrialBookingReminder({
        firstName: "Sam",
        className: variant === "group" ? "Yoga & Mobility" : "Vrij trainen",
        trainerName: "Marlon",
        whenLabel: "maandag 20 oktober · 10:00 tot 11:00",
        cancelUrl: CANCEL_URL,
        cancellationWindowHours: 6,
        variant,
      }),
    );
    assertLinkRule(html, `herinnering ${variant}`);
    assert.match(visibleText(html), /tot\s+6\s+uur van tevoren/);
    assert.match(visibleText(html), /Annuleer je proefles/);
    assert.doesNotMatch(html, /\/app\/boekingen/);
  }
});

test("herinnering voor een betaalde boeking heet losse les", async () => {
  const html = await render(
    TrialBookingReminder({
      firstName: "Sam", className: "Kettlebell", trainerName: "Marlon",
      whenLabel: "x", cancelUrl: CANCEL_URL, cancellationWindowHours: 6, paid: true,
    }),
  );
  assertLinkRule(html, "herinnering losse les");
  assert.match(visibleText(html), /Morgen je losse les/);
  assert.match(visibleText(html), /Annuleer je losse les/);
  assert.doesNotMatch(visibleText(html), /proefles/i);
});

test("annulering door de studio: nieuwe les als tekstlink, doel en naam per bron", async () => {
  const SITE = "https://www.themovementclub.nl";
  const base = {
    firstName: "Sam", className: "Kettlebell", whenLabel: "maandag 20 oktober · 10:00 tot 11:00",
    reason: "de docent is ziek", siteUrl: SITE,
  };
  const linkRule = (html: string, label: string) => {
    const text = bodyText(html);
    // De oude tekst toonde de volledige URL; die mag nergens meer zichtbaar zijn.
    assert.doesNotMatch(text, /https?:\/\//, `${label}: zichtbare URL`);
    assert.doesNotMatch(text, /themovementclub\.nl/i, `${label}: zichtbaar domein`);
    assert.doesNotMatch(text, /\/proefles|\/losse-les/, `${label}: zichtbaar pad`);
    assert.match(text, /Kies een nieuwe les/, `${label}: tekstlink`);
    assert.doesNotMatch(html, /\u2014/, `${label}: em dash`);
  };
  const free = await render(
    TrialBookingCancelledByStudio({ ...base, refundAmountLabel: null, codeReusable: false }),
  );
  linkRule(free, "gratis");
  assert.ok(free.includes(`href="${SITE}/proefles"`), "gratis: link naar /proefles");
  assert.match(visibleText(free), /je proefles gaat niet door/);
  assert.doesNotMatch(free, /proefles\/boeken/);

  const paid = await render(
    TrialBookingCancelledByStudio({ ...base, refundAmountLabel: "17,00", codeReusable: false, paid: true }),
  );
  linkRule(paid, "losse les");
  assert.ok(paid.includes(`href="${SITE}/losse-les"`), "betaald: link naar /losse-les");
  assert.match(visibleText(paid), /je losse les gaat niet door/);
  assert.match(visibleText(paid), /Losse les geannuleerd/);
  assert.match(visibleText(paid), /17,00 euro/);
  assert.doesNotMatch(visibleText(paid), /proefles/i);
});

test("verzetmail: alleen wie een code gebruikte leest proefcode; gratis en betaald hebben eigen tekst", async () => {
  const base = {
    recipient: "trial" as const, firstName: "Sam", className: "Kettlebell",
    oldWhenLabel: "ma 10:00", newWhenLabel: "ma 11:00", cancelUrl: CANCEL_URL,
  };
  const free = visibleText(await render(VisitorSessionRescheduled({ ...base, trialKind: "free" })));
  assert.doesNotMatch(free, /proefcode/i, "gratis boeker kreeg eerder de codezin");
  assert.match(free, /Je proefles is gratis/);
  assert.match(free, /Proefles annuleren/);

  const code = visibleText(await render(VisitorSessionRescheduled({ ...base, trialKind: "code" })));
  assert.match(code, /Omdat je met een proefcode boekte/);

  const paid = visibleText(await render(VisitorSessionRescheduled({ ...base, trialKind: "paid" })));
  assert.match(paid, /volledige bedrag terug/);
  assert.match(paid, /losse les\s+blijft gewoon staan/);
  assert.match(paid, /Losse les annuleren/);
  assert.doesNotMatch(paid, /proefles|proefcode/i);
});
