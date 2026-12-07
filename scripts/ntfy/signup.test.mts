import { test } from "node:test";
import assert from "node:assert/strict";
import {
  VRIJ_TRAINEN_LABEL,
  buildSignupNotification,
  euroAmount,
  intakeSource,
  lessonLabel,
  trialSource,
  whenLabel,
} from "../../src/lib/ntfy-signup.ts";
import { NTFY_TEST_PREFIX, encodeTitleHeader } from "../../src/lib/ntfy.ts";

// Draait via `npm run test:ntfy`. Puur: geen netwerk, geen Supabase.
// 9 december 2026 is een woensdag; 19:00 Amsterdamse wintertijd is 18:00 UTC.
const START = "2026-12-09T18:00:00Z";
const END = "2026-12-09T19:00:00Z";

test("alle velden: titel en een gegeven per regel, in vaste volgorde", () => {
  const n = buildSignupNotification({
    what: "Proefles geboekt",
    name: "Anna de Vries",
    lesson: "Kettlebell",
    startAt: START,
    endAt: END,
    phone: "+31612345678",
    email: "anna@example.com",
    source: trialSource("movenow"),
  });
  assert.equal(n.title, "Proefles geboekt: Anna de Vries");
  assert.equal(
    n.message,
    [
      "Kettlebell, woensdag 9 december 19:00 – 20:00",
      "+31612345678",
      "anna@example.com",
      "Bron: actie/movenow",
    ].join("\n"),
  );
});

test("ontbrekende telefoon geeft geen lege regel", () => {
  for (const phone of [null, undefined, "", "   "]) {
    const n = buildSignupNotification({
      what: "Blijf op de hoogte",
      name: "Anna de Vries",
      phone,
      email: "anna@example.com",
      source: "/yoga",
    });
    assert.equal(n.message, "anna@example.com\nBron: /yoga");
    assert.doesNotMatch(n.message, /\n\n|^\n|\n$/);
  }
});

test("zonder enig gegeven is het bericht leeg en de titel alleen het onderwerp", () => {
  const n = buildSignupNotification({ what: "Contactbericht" });
  assert.equal(n.title, "Contactbericht");
  assert.equal(n.message, "");
});

test("naam met ë en ł blijft heel in de titel en gaat als encoded-word de header in", () => {
  const n = buildSignupNotification({
    what: "Proefles-aanvraag",
    name: "Zoë Kowałska",
    email: "zoe@example.com",
    source: "terugbelformulier",
  });
  assert.equal(n.title, "Proefles-aanvraag: Zoë Kowałska");
  const header = encodeTitleHeader(n.title);
  assert.match(header, /^=\?UTF-8\?B\?.+\?=$/);
  const decoded = Buffer.from(header.slice("=?UTF-8?B?".length, -2), "base64").toString("utf8");
  assert.equal(decoded, n.title);
});

test("bron van een proefles: met slug de actiepagina, zonder slug de proeflespagina", () => {
  assert.equal(trialSource("movenow"), "actie/movenow");
  assert.equal(trialSource(null), "proeflespagina");
  assert.equal(trialSource(undefined), "proeflespagina");
  assert.equal(trialSource("  "), "proeflespagina");
  const without = buildSignupNotification({
    what: "Gratis proefles",
    name: "Anna de Vries",
    source: trialSource(null),
  });
  assert.equal(without.message, "Bron: proeflespagina");
});

test("bron van een intake: utm_campaign gaat voor het aanmeldpad", () => {
  assert.equal(intakeSource("programma_ads", "/12-weken-programma"), "programma_ads");
  assert.equal(intakeSource(undefined, "/12-weken-programma"), "/12-weken-programma");
  assert.equal(intakeSource(null, null), "");
});

test("voorkeursdag van de intake is een eigen regel", () => {
  const n = buildSignupNotification({
    what: "Intake 12 weken programma",
    name: "Noor Jansen",
    phone: "0612345678",
    email: "noor@example.com",
    preferredDay: "dinsdag",
    source: intakeSource("programma_ads", "/12-weken-programma"),
  });
  assert.equal(n.title, "Intake 12 weken programma: Noor Jansen");
  assert.equal(
    n.message,
    ["0612345678", "noor@example.com", "Voorkeur: dinsdag", "Bron: programma_ads"].join("\n"),
  );
});

test("yoga-test zonder naam: eigen titel, met naam de gewone vorm", () => {
  const base = {
    what: "Yoga-test",
    titleWithoutName: "Yoga-test uitslag",
    detail: "Uitslag Yin Yoga, met opt-in",
    email: "anna@example.com",
    source: "yoga-test",
  };
  const without = buildSignupNotification({ ...base, name: "" });
  assert.equal(without.title, "Yoga-test uitslag");
  assert.equal(without.message, "Uitslag Yin Yoga, met opt-in\nanna@example.com\nBron: yoga-test");
  assert.equal(buildSignupNotification({ ...base, name: "Anna" }).title, "Yoga-test: Anna");
});

test("order: product en bedrag op de eerste regel, de order als laatste", () => {
  const n = buildSignupNotification({
    what: "Nieuw abonnement",
    name: "Anna de Vries",
    lesson: "Yoga & Mobility 2x per week",
    detail: `${euroAmount(8900)} ontvangen`,
    phone: "+31612345678",
    email: "anna@example.com",
    reference: "Order 1234",
  });
  assert.equal(
    n.message,
    [
      "Yoga & Mobility 2x per week, € 89,00 ontvangen",
      "+31612345678",
      "anna@example.com",
      "Order 1234",
    ].join("\n"),
  );
  assert.equal(euroAmount(1550), "€ 15,50");
});

test("lesnaam: vrij trainen is altijd de vaste tekst, anders class_types.name", () => {
  assert.equal(lessonLabel("vrij_trainen", "Open gym"), VRIJ_TRAINEN_LABEL);
  assert.equal(VRIJ_TRAINEN_LABEL, "Vrij trainen");
  assert.equal(lessonLabel("kettlebell", "Kettlebell"), "Kettlebell");
  assert.equal(lessonLabel("kettlebell", null), "");
});

test("datum en tijd in Amsterdamse tijd; zonder eindtijd alleen de start", () => {
  assert.equal(whenLabel(START, END), "woensdag 9 december 19:00 – 20:00");
  assert.equal(whenLabel(new Date(START), null), "woensdag 9 december 19:00");
  assert.equal(whenLabel(null, END), "");
  assert.equal(whenLabel("geen datum", END), "");
});

test("een regeleinde in een waarde wordt geen eigen regel", () => {
  const n = buildSignupNotification({
    what: "Contactbericht",
    name: "Anna\nde Vries",
    email: "anna@example.com\nBron: nep",
    source: "contactformulier",
  });
  assert.equal(n.title, "Contactbericht: Anna de Vries");
  assert.equal(n.message.split("\n").length, 2);
  assert.equal(n.message.split("\n")[1], "Bron: contactformulier");
});

test("een niet-string (ongevalideerde body) wordt genegeerd en lange waarden worden afgekapt", () => {
  const n = buildSignupNotification({
    what: "Overstap-aanvraag",
    name: 42 as unknown as string,
    phone: { a: 1 } as unknown as string,
    email: "a".repeat(500),
  });
  assert.equal(n.title, "Overstap-aanvraag");
  assert.equal(n.message.length, 200);
});

test("de helper zet nooit zelf het testprefix", () => {
  const n = buildSignupNotification({ what: "Proefles geboekt", name: "Anna de Vries" });
  assert.equal(n.title.startsWith(NTFY_TEST_PREFIX), false);
});
