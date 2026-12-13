/**
 * Ledencopy bij annuleren (src/lib/member/cancel-copy.ts): de juiste variant
 * en tekst bij elke combinatie van velden uit tmc.cancel_class_booking, de
 * stafmelding als een rit niet is teruggezet, en de termijnzin in de
 * boekingsbevestiging.
 * Run: npm run test:extra-class
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cancelCopy,
  cancelMessage,
  cancelOutcome,
  cancelTermSentence,
  creditReturnFailedAlert,
  type CancelFacts,
  type CancelVariant,
} from "../../src/lib/member/cancel-copy";

const onTime: CancelFacts = { pillar: "kettlebell", within_window: true, free_after_reschedule: false };
const late: CancelFacts = { pillar: "kettlebell", within_window: false, free_after_reschedule: false };

const CASES: Array<{ label: string; facts: CancelFacts; variant: CancelVariant; text: string }> = [
  {
    label: "betaalde extra les op tijd, bedrag bekend",
    facts: { ...onTime, paid_extra_class: true, refundAmountCents: 1500 },
    variant: "extra_refund",
    text: "Je hebt op tijd geannuleerd. We storten 15,00 euro terug op de rekening waarmee je betaalde.",
  },
  {
    label: "betaalde extra les op tijd, refund overgeslagen",
    facts: { ...onTime, paid_extra_class: true, refund_skipped: "refund_already_active", refundAmountCents: 1500 },
    variant: "extra_refund_pending",
    text: "Je hebt op tijd geannuleerd. De terugbetaling van je extra les loopt.",
  },
  {
    label: "betaalde extra les op tijd, geen bedrag bekend",
    facts: { ...onTime, paid_extra_class: true, refundAmountCents: null },
    variant: "extra_refund_pending",
    text: "Je hebt op tijd geannuleerd. De terugbetaling van je extra les loopt.",
  },
  {
    label: "rittenkaart op tijd, rit teruggezet",
    facts: { ...onTime, credits_refunded: true, creditsUsedAfter: 0 },
    variant: "credit_returned",
    text: "Je hebt op tijd geannuleerd. Je rit staat weer op je rittenkaart.",
  },
  {
    label: "groepsles op abonnement op tijd",
    facts: { ...onTime, credits_refunded: false, creditsUsedAfter: 0 },
    variant: "subscription",
    text: "Je hebt op tijd geannuleerd. Deze les telt niet mee.",
  },
  {
    label: "vrij trainen op tijd",
    facts: { ...onTime, pillar: "vrij_trainen", creditsUsedAfter: 0 },
    variant: "neutral",
    text: "Je hebt op tijd geannuleerd.",
  },
  {
    label: "betaalde extra les te laat",
    facts: { ...late, paid_extra_class: true },
    variant: "late_extra",
    text: "Je annuleerde na de annuleringstermijn. Het bedrag van de extra les storten we niet terug.",
  },
  {
    label: "betaalde extra les op vrij trainen te laat",
    facts: { ...late, pillar: "vrij_trainen", paid_extra_class: true },
    variant: "late_extra",
    text: "Je annuleerde na de annuleringstermijn. Het bedrag van de extra les storten we niet terug.",
  },
  {
    label: "groepsles te laat",
    facts: late,
    variant: "late_class",
    text: "Je annuleerde na de annuleringstermijn. Deze les telt mee.",
  },
  {
    label: "vrij trainen te laat",
    facts: { ...late, pillar: "vrij_trainen" },
    variant: "late_vrij_trainen",
    text: "Je annuleerde vlak voor de start van je tijdslot. Deze sessie telt mee.",
  },
];

for (const c of CASES) {
  test(`variant en tekst: ${c.label}`, () => {
    const { outcome, message } = cancelCopy(c.facts);
    assert.equal(outcome.variant, c.variant);
    assert.equal(outcome.rescheduled, false);
    assert.equal(outcome.creditReturnFailed, false);
    assert.equal(message, c.text);
  });
}

test("verschoven les: de verschuivingszin plus de tweede zin van de passende variant", () => {
  const rescheduled = { ...onTime, free_after_reschedule: true };
  const cases: Array<[CancelFacts, string]> = [
    [
      { ...rescheduled, paid_extra_class: true, refundAmountCents: 1500 },
      "De les is verschoven, dus je annuleert kosteloos. We storten 15,00 euro terug op de rekening waarmee je betaalde.",
    ],
    [
      { ...rescheduled, paid_extra_class: true },
      "De les is verschoven, dus je annuleert kosteloos. De terugbetaling van je extra les loopt.",
    ],
    [
      { ...rescheduled, credits_refunded: true },
      "De les is verschoven, dus je annuleert kosteloos. Je rit staat weer op je rittenkaart.",
    ],
    [
      { ...rescheduled, creditsUsedAfter: 0 },
      "De les is verschoven, dus je annuleert kosteloos. Deze les telt niet mee.",
    ],
    [{ ...rescheduled, pillar: "vrij_trainen" }, "De les is verschoven, dus je annuleert kosteloos."],
  ];
  for (const [facts, text] of cases) {
    const { outcome, message } = cancelCopy(facts);
    assert.equal(outcome.rescheduled, true);
    assert.equal(message, text);
  }
});

test("free_after_reschedule zonder within_window (kan de RPC niet geven) blijft een late annulering", () => {
  const { outcome, message } = cancelCopy({ ...late, free_after_reschedule: true });
  assert.equal(outcome.rescheduled, false);
  assert.equal(message, "Je annuleerde na de annuleringstermijn. Deze les telt mee.");
});

test("rittenkaart waarvan het terugzetten mislukte: neutrale zin en de vlag voor staf", () => {
  for (const credits of [1, 2]) {
    const { outcome, message } = cancelCopy({ ...onTime, credits_refunded: false, creditsUsedAfter: credits });
    assert.equal(outcome.variant, "neutral");
    assert.equal(outcome.creditReturnFailed, true);
    assert.equal(message, "Je hebt op tijd geannuleerd.");
    assert.doesNotMatch(message, /telt niet mee|rittenkaart/);
  }
  // Ook na een verschuiving: alleen de verschuivingszin, geen belofte over de rit.
  const moved = cancelCopy({ ...onTime, free_after_reschedule: true, creditsUsedAfter: 1 });
  assert.equal(moved.outcome.creditReturnFailed, true);
  assert.equal(moved.message, "De les is verschoven, dus je annuleert kosteloos.");
});

test("geen valse melding: credits_used onleesbaar of nul, te laat, of rit wel teruggezet", () => {
  for (const facts of [
    { ...onTime, creditsUsedAfter: null },
    { ...onTime, creditsUsedAfter: undefined },
    { ...onTime, creditsUsedAfter: 0 },
    { ...onTime, credits_refunded: true, creditsUsedAfter: 1 },
    // Te laat: de rit vervalt, credits_used blijft terecht staan.
    { ...late, creditsUsedAfter: 1 },
    // Extra les heeft geen rit.
    { ...onTime, paid_extra_class: true, refundAmountCents: 1500, creditsUsedAfter: 1 },
  ] as CancelFacts[]) {
    assert.equal(cancelOutcome(facts).creditReturnFailed, false, JSON.stringify(facts));
  }
});

test("stafmelding: boeking-id, lid en aantal ritten, zonder testprefix in de titel", () => {
  const one = creditReturnFailedAlert({ bookingId: "b-1", profileId: "p-1", memberName: "Anna de Vries", credits: 1 });
  assert.equal(one.title, "Rit niet teruggezet na annulering");
  assert.equal(
    one.message,
    "Boeking b-1 van Anna de Vries (p-1) is op tijd geannuleerd, maar 1 rit is niet teruggezet op de rittenkaart. Zet de rit handmatig terug.",
  );
  const two = creditReturnFailedAlert({ bookingId: "b-2", profileId: "p-2", memberName: null, credits: 2 });
  assert.equal(
    two.message,
    "Boeking b-2 van p-2 is op tijd geannuleerd, maar 2 ritten zijn niet teruggezet op de rittenkaart. Zet de ritten handmatig terug.",
  );
  assert.equal(one.title.startsWith("TEST: "), false);
});

test("cancelBooking: leest credits_used, logt en meldt staf via sendNotification binnen after()", () => {
  const src = readFileSync("src/lib/member/booking-actions.ts", "utf8");
  const body = src.slice(src.indexOf("export async function cancelBooking("));
  assert.match(body, /creditsUsedAfter = await readCreditsUsed\(bookingId\)/);
  assert.match(body, /if \(outcome\.creditReturnFailed\) \{[\s\S]*?console\.error\([\s\S]*?after\(async \(\) => \{\s*await notifyCreditReturnFailed\(/);
  assert.match(src, /const alert = creditReturnFailedAlert\(\{ \.\.\.args, memberName \}\);\s*await sendNotification\(alert\.title, alert\.message, "warning", \{ test \}\);/);
  // Een bron voor app en mail.
  assert.match(body, /const \{ outcome, message \} = cancelCopy\(/);
  assert.match(body, /return \{ ok: true, action: "cancelled", message \};/);
  assert.match(body, /void sendBookingCancelledEmail\(\{[\s\S]*?outcome,\s*\}\);/);
});

test("het woord venster staat niet meer in de ledencopy van deze flow", () => {
  const stripComments = (s: string) =>
    s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const file of [
    "src/lib/member/cancel-copy.ts",
    "src/lib/member/booking-actions.ts",
    "src/emails/booking_cancelled.tsx",
    "src/emails/booking_confirmation.tsx",
    "src/emails/session_rescheduled.tsx",
    "src/emails/visitor_session_rescheduled.tsx",
    "src/app/app/boekingen/_components/UpcomingRow.tsx",
    "src/app/app/rooster/_components/BookingSheet.tsx",
  ]) {
    assert.doesNotMatch(stripComments(readFileSync(file, "utf8")), /venster/i, file);
  }
  const upcoming = readFileSync("src/app/app/boekingen/_components/UpcomingRow.tsx", "utf8");
  assert.ok(upcoming.includes('"De annuleringstermijn is voorbij. Deze sessie telt mee. Weet je het zeker?"'));
  const sheet = readFileSync("src/app/app/rooster/_components/BookingSheet.tsx", "utf8").replace(/\s+/g, " ");
  assert.ok(sheet.includes("De annuleringstermijn is voorbij. Annuleren kan, maar de sessie telt wel mee."));
  for (const file of ["src/emails/session_rescheduled.tsx", "src/emails/visitor_session_rescheduled.tsx"]) {
    assert.ok(readFileSync(file, "utf8").replace(/\s+/g, " ").includes("ook als de gewone annuleringstermijn al voorbij is"), file);
  }
});

test("geen tekst noemt een termijn voor de terugbetaling", () => {
  const variants: CancelVariant[] = [
    "extra_refund", "extra_refund_pending", "credit_returned", "subscription",
    "neutral", "late_extra", "late_class", "late_vrij_trainen",
  ];
  for (const variant of variants) {
    for (const rescheduled of [false, true]) {
      const text = cancelMessage({ variant, rescheduled, amountCents: 1500, creditReturnFailed: false });
      assert.doesNotMatch(text, /werkdag|dagen|binnen \d|\u2014/, `${variant}: ${text}`);
    }
  }
});

test("termijnzin in de bevestiging: groepsles in uren, vrij trainen in minuten", () => {
  const settings = { cancellationWindowHours: 6, vrijTrainenCancelWindowMinutes: 5 };
  assert.equal(cancelTermSentence({ pillar: "kettlebell", ...settings }), "Annuleren kan tot 6 uur van tevoren via de app.");
  assert.equal(cancelTermSentence({ pillar: "yoga_mobility", ...settings, cancellationWindowHours: 12 }), "Annuleren kan tot 12 uur van tevoren via de app.");
  assert.equal(cancelTermSentence({ pillar: "kettlebell", ...settings, cancellationWindowHours: 1 }), "Annuleren kan tot 1 uur van tevoren via de app.");
  assert.equal(
    cancelTermSentence({ pillar: "vrij_trainen", ...settings }),
    "Annuleren kan tot 5 minuten voor de start van je tijdslot via de app.",
  );
  assert.equal(
    cancelTermSentence({ pillar: "vrij_trainen", ...settings, vrijTrainenCancelWindowMinutes: 1 }),
    "Annuleren kan tot 1 minuut voor de start van je tijdslot via de app.",
  );
});

test("termijnzin: onbekende termijn geeft geen zin in plaats van een verkeerd getal", () => {
  assert.equal(cancelTermSentence({ pillar: "kettlebell", cancellationWindowHours: null, vrijTrainenCancelWindowMinutes: 5 }), null);
  assert.equal(cancelTermSentence({ pillar: "vrij_trainen", cancellationWindowHours: 6, vrijTrainenCancelWindowMinutes: undefined }), null);
  assert.equal(cancelTermSentence({ pillar: "kettlebell", cancellationWindowHours: Number.NaN, vrijTrainenCancelWindowMinutes: 5 }), null);
});
