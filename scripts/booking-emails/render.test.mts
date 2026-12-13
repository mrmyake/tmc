/**
 * Rendertest van de annuleringsmail en de boekingsbevestiging
 * (src/emails/booking_cancelled.tsx, src/emails/booking_confirmation.tsx):
 * de tekst per variant is die van src/lib/member/cancel-copy.ts, de knoppen
 * kloppen, en in de HTML staat geen volledige URL of domein als zichtbare
 * tekst. Zelfde opzet als scripts/last-minute-alerts/email.test.mts.
 * Run: npm run test:extra-class
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { render } from "@react-email/render";
import * as CancelledModule from "../../src/emails/booking_cancelled";
import * as ConfirmationModule from "../../src/emails/booking_confirmation";
import * as CopyModule from "../../src/lib/member/cancel-copy";
import type { CancelVariant } from "../../src/lib/member/cancel-copy";

// tsx laadt de bronmodules als CommonJS; named exports zitten dan onder default.
type Copy = typeof import("../../src/lib/member/cancel-copy");
const copy = ((CopyModule as unknown as { default?: Copy }).default ?? CopyModule) as Copy;
const { cancelMessage, cancelTermSentence } = copy;

function defaultExport<T>(mod: unknown): T {
  const m = mod as { default?: unknown };
  const d = m.default as { default?: unknown } | undefined;
  return (typeof d === "function" ? d : d?.default) as T;
}
const BookingCancelled = defaultExport<typeof import("../../src/emails/booking_cancelled").default>(CancelledModule);
const BookingConfirmation = defaultExport<typeof import("../../src/emails/booking_confirmation").default>(ConfirmationModule);

const SITE = "https://www.themovementclub.nl";

function visibleText(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");
}

/** Alles voor de voettekst van EmailLayout (die noemt het kale domein). */
function bodyText(html: string): string {
  const text = visibleText(html);
  const idx = text.lastIndexOf("themovementclub.nl");
  return idx === -1 ? text : text.slice(0, idx);
}

function assertLinkRule(html: string, label: string) {
  const text = bodyText(html);
  assert.doesNotMatch(text, /https?:\/\//, `${label}: zichtbare URL`);
  assert.doesNotMatch(text, /themovementclub\.nl/i, `${label}: zichtbaar domein`);
  assert.doesNotMatch(text, /\/app\//, `${label}: zichtbaar pad`);
  assert.doesNotMatch(html, /\u2014/, `${label}: em dash`);
}

const VARIANTS: CancelVariant[] = [
  "extra_refund",
  "extra_refund_pending",
  "credit_returned",
  "subscription",
  "neutral",
  "late_extra",
  "late_class",
  "late_vrij_trainen",
];

for (const variant of VARIANTS) {
  for (const rescheduled of [false, true]) {
    test(`annuleringsmail ${variant}${rescheduled ? " na verschuiving" : ""}: tekst van cancel-copy, knop en linkregel`, async () => {
      const amountCents = variant === "extra_refund" ? 1500 : null;
      const html = await render(
        BookingCancelled({
          firstName: "Anna",
          className: "Kettlebell",
          whenLabel: "zaterdag 5 december · 10:00 – 11:00",
          variant,
          rescheduled,
          amountCents,
          siteUrl: SITE,
        }),
      );
      const text = visibleText(html);
      const expected = cancelMessage({ variant, rescheduled, amountCents, creditReturnFailed: false });
      assert.ok(text.includes(expected), `${variant}: "${expected}" ontbreekt`);
      assert.ok(text.includes("Open je rooster"));
      assert.match(html, /href="https:\/\/www\.themovementclub\.nl\/app\/rooster"/);
      assert.doesNotMatch(text, /venster|Boek iets anders|credit staat weer op je account/i);
      assertLinkRule(html, variant);
    });
  }
}

test("annuleringsmail extra_refund noemt het bedrag en geen termijn", async () => {
  const html = await render(
    BookingCancelled({
      firstName: "Anna",
      className: "Kettlebell",
      whenLabel: "zaterdag 5 december · 10:00 – 11:00",
      variant: "extra_refund",
      amountCents: 1500,
      siteUrl: SITE,
    }),
  );
  const text = visibleText(html);
  assert.ok(text.includes("We storten 15,00 euro terug op de rekening waarmee je betaalde."));
  assert.doesNotMatch(text, /werkdag|dagen/);
});

async function confirmation(cancelTermLabel: string | null | undefined) {
  return render(
    BookingConfirmation({
      firstName: "Anna",
      className: "Kettlebell",
      trainerName: "Marlon",
      whenLabel: "zaterdag · 10:00 – 11:00",
      siteUrl: SITE,
      ...(cancelTermLabel === undefined ? {} : { cancelTermLabel }),
    }),
  );
}

test("bevestiging groepsles: adem even, termijn uit de instellingen, knop Bekijk je boekingen", async () => {
  const label = cancelTermSentence({ pillar: "kettlebell", cancellationWindowHours: 6, vrijTrainenCancelWindowMinutes: 5 });
  const html = await confirmation(label);
  const text = visibleText(html);
  assert.ok(text.includes("Kom tien minuten voor de start binnen, kleed je om en adem even. Annuleren kan tot 6 uur van tevoren via de app."));
  assert.doesNotMatch(text, /ademt even|zes uur|Open je rooster/);
  assert.ok(text.includes("Bekijk je boekingen"));
  assert.match(html, /href="https:\/\/www\.themovementclub\.nl\/app\/boekingen"/);
  assertLinkRule(html, "bevestiging groepsles");
});

test("bevestiging vrij trainen: de termijn in minuten voor de start van het tijdslot", async () => {
  const label = cancelTermSentence({ pillar: "vrij_trainen", cancellationWindowHours: 6, vrijTrainenCancelWindowMinutes: 5 });
  const text = visibleText(await confirmation(label));
  assert.ok(text.includes("adem even. Annuleren kan tot 5 minuten voor de start van je tijdslot via de app."));
  assert.doesNotMatch(text, /uur van tevoren/);
});

test("bevestiging PT (geen termijnlabel): de termijnzin valt weg", async () => {
  for (const label of [undefined, null]) {
    const text = visibleText(await confirmation(label));
    assert.ok(text.includes("Kom tien minuten voor de start binnen, kleed je om en adem even."));
    assert.doesNotMatch(text, /Annuleren kan/);
  }
});

test("de PT-bevestiging geeft geen termijnlabel mee", async () => {
  const { readFileSync } = await import("node:fs");
  assert.doesNotMatch(readFileSync("src/lib/admin/pt-booking-actions.ts", "utf8"), /cancelTermLabel/);
  for (const file of ["src/lib/member/booking-actions.ts", "src/lib/extra-class/confirm.ts"]) {
    assert.match(readFileSync(file, "utf8"), /cancelTermLabel = await loadCancelTermLabel\(admin, sessionRow\.pillar\)/, file);
  }
});
