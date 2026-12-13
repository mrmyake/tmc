/**
 * Extra-les-webhook: een refund-update van Mollie laat een geannuleerde
 * boeking niet herleven. De beslisfunctie (src/lib/extra-class/core.ts) en de
 * volgorde in de route: na de refund- en chargeback-sync stoppen, voor
 * applyExtraClassOutcome. De RPC-kant van dezelfde regel staat in
 * scripts/test-extra-class-db.sh.
 * Run: npm run test:extra-class
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  centsFromMollieAmount,
  outcomeForMollieStatus,
  shouldStopAfterRefundSync,
} from "../../src/lib/extra-class/core";

test("op tijd geannuleerd, daarna webhook met status paid en een refundbedrag: stoppen", () => {
  // Wat Mollie stuurt zodra de refund verwerkt is: de betaling blijft paid.
  assert.equal(outcomeForMollieStatus("paid"), "paid", "zonder de poort zou de uitkomst paid worden toegepast");
  assert.equal(
    shouldStopAfterRefundSync({ amountRefundedCents: centsFromMollieAmount("15.00"), hasRefundRow: true }),
    true,
  );
});

test("stoppen bij een refundbedrag groter dan nul, ook zonder eigen refund-rij (refund via het Mollie-dashboard)", () => {
  assert.equal(shouldStopAfterRefundSync({ amountRefundedCents: 1500, hasRefundRow: false }), true);
  assert.equal(shouldStopAfterRefundSync({ amountRefundedCents: 1, hasRefundRow: false }), true);
});

test("stoppen bij een aangevraagde terugbetaling die Mollie nog niet toont", () => {
  assert.equal(shouldStopAfterRefundSync({ amountRefundedCents: 0, hasRefundRow: true }), true);
  assert.equal(shouldStopAfterRefundSync({ amountRefundedCents: null, hasRefundRow: true }), true);
});

test("gewone betaling en te late betaling zonder refund: niet stoppen, bestaand gedrag", () => {
  assert.equal(shouldStopAfterRefundSync({ amountRefundedCents: 0, hasRefundRow: false }), false);
  assert.equal(shouldStopAfterRefundSync({ amountRefundedCents: null, hasRefundRow: false }), false);
  assert.equal(shouldStopAfterRefundSync({ amountRefundedCents: undefined, hasRefundRow: false }), false);
});

test("centsFromMollieAmount: Mollie's tekstbedrag naar centen", () => {
  assert.equal(centsFromMollieAmount("15.00"), 1500);
  assert.equal(centsFromMollieAmount("0.00"), 0);
  assert.equal(centsFromMollieAmount("7.50"), 750);
  assert.equal(centsFromMollieAmount(undefined), null);
  assert.equal(centsFromMollieAmount(null), null);
  assert.equal(centsFromMollieAmount(""), null);
  assert.equal(centsFromMollieAmount("x"), null);
});

test("volgorde in de route: sync, dan de poort, dan pas applyExtraClassOutcome", () => {
  const src = readFileSync("src/app/api/bookings/extra-class/webhook/route.ts", "utf8");
  const refundSync = src.indexOf("await syncPaymentRefundsFromMollie(");
  const chargebackSync = src.indexOf("await syncPaymentChargebacksFromMollie(");
  const gate = src.indexOf("shouldStopAfterRefundSync({");
  const apply = src.indexOf("await applyExtraClassOutcome(");
  assert.ok(refundSync > 0 && chargebackSync > refundSync, "refunds en chargebacks worden gespiegeld");
  assert.ok(gate > chargebackSync, "de poort staat na de sync");
  assert.ok(apply > gate, "de poort staat voor applyExtraClassOutcome");
  assert.equal(src.split("applyExtraClassOutcome(").length - 1, 1, "een aanroep, dus geen pad om de poort heen");

  // De poort leest beide signalen en antwoordt 200 zonder vervolg: geen mail,
  // trainersmelding, push of event (die zitten allemaal in applyExtraClassOutcome).
  const block = src.slice(gate, apply);
  assert.match(block, /amountRefundedCents: centsFromMollieAmount\(payment\.amountRefunded\?\.value\)/);
  assert.match(block, /hasRefundRow: \(refundRows\?\.length \?\? 0\) > 0/);
  assert.match(block, /return NextResponse\.json\(\{ ok: true, result: "refund_only" \}\);/);
  assert.doesNotMatch(block.slice(0, block.indexOf("const outcome")), /status: 500|emitEvent|sendEmail|sendNotification/);
  assert.match(src, /\.from\("payment_refunds"\)\s*\.select\("id"\)\s*\.eq\("booking_id", booking\.id\)/);
});

test("applyExtraClassOutcome doet niets bij de uitkomst ignored van de RPC", () => {
  const src = readFileSync("src/lib/extra-class/confirm.ts", "utf8");
  // Alle zijeffecten zitten in de takken confirmed, released en refund_needed.
  const tail = src.slice(src.indexOf('if (r.result === "already_confirmed")'), src.indexOf("async function sendExtraClassConfirmationEmail"));
  assert.match(tail, /return "ignored";/);
  assert.doesNotMatch(tail, /emitEvent|sendEmail|sendNotification|notifyBookingPush|notifyTrainerLastMinuteBooking/);
});
