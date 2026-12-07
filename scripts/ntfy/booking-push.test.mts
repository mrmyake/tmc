import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  bookingKindLabel,
  buildBookingPush,
  extraClassBookingPushSource,
  memberBookingPushSource,
  runBookingPush,
  type BookingPushData,
  type BookingPushDeps,
  type BookingPushSource,
} from "../../src/lib/alerts/booking-push-core.ts";

// Draait via `npm run test:ntfy`. Geen netwerk: de afhankelijkheden zijn nep
// en registreren wat de kern doet.

const TOPIC = "tmc-boekingen";
const DEFAULT_TOPIC = "tmc-leads";

function member(overrides: Partial<BookingPushData> = {}): BookingPushData {
  return {
    name: "Anna de Vries",
    phone: "+31612345678",
    email: "anna@example.com",
    pillar: "kettlebell",
    className: "Kettlebell",
    // Woensdag 9 december 2026, 19:00 tot 20:00 Amsterdamse tijd.
    startAt: "2026-12-09T18:00:00Z",
    endAt: "2026-12-09T19:00:00Z",
    isTest: false,
    ...overrides,
  };
}

interface Sent {
  title: string;
  message: string;
  opts: { topic: string; test: boolean };
}

function makeDeps(args: {
  data?: BookingPushData | null;
  topic?: string | null;
  hasToken?: boolean;
  delivered?: boolean;
}) {
  const sent: Sent[] = [];
  const warnings: unknown[][] = [];
  const lookups: Array<{ source: BookingPushSource; id: string }> = [];
  const deps: BookingPushDeps = {
    env: {
      topic: args.topic === undefined ? TOPIC : args.topic,
      hasToken: args.hasToken ?? true,
    },
    loadBooking: async (source, id) => {
      lookups.push({ source, id });
      return args.data === undefined ? member() : args.data;
    },
    send: async (title, message, opts) => {
      sent.push({ title, message, opts });
      return args.delivered ?? true;
    },
    log: { warn: (...a: unknown[]) => warnings.push(a) },
  };
  return { deps, sent, warnings, lookups };
}

test("lid op een groepsles", async () => {
  const { deps, sent } = makeDeps({});
  const result = await runBookingPush({ source: "member", participantId: "b-1" }, deps);
  assert.deepEqual(result, { outcome: "sent" });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].title, "Kettlebell: Anna de Vries");
  assert.equal(
    sent[0].message,
    ["woensdag 9 december 19:00 – 20:00", "+31612345678", "anna@example.com", "Lid"].join("\n"),
  );
  assert.deepEqual(sent[0].opts, { topic: TOPIC, test: false });
});

test("vrij trainen: vaste lesnaam en het geboekte tijdvak", async () => {
  const { deps, sent } = makeDeps({
    data: member({
      pillar: "vrij_trainen",
      className: "Open gym",
      startAt: "2026-12-09T17:00:00Z",
      endAt: "2026-12-09T18:30:00Z",
    }),
  });
  await runBookingPush({ source: "member", participantId: "b-2" }, deps);
  assert.equal(sent[0].title, "Vrij trainen: Anna de Vries");
  assert.equal(sent[0].message.split("\n")[0], "woensdag 9 december 18:00 – 19:30");
});

test("gast: e-mail van de gast, geen telefoonregel, soort met de naam van het lid", async () => {
  const { deps, sent } = makeDeps({
    data: member({
      name: "Noor Jansen",
      // Zou de wrapper ooit een nummer meegeven, dan nog komt het er niet in.
      phone: "+31600000000",
      email: "noor@example.com",
      hostName: "Anna de Vries",
    }),
  });
  await runBookingPush({ source: "guest", participantId: "g-1" }, deps);
  assert.equal(sent[0].title, "Kettlebell: Noor Jansen");
  assert.equal(
    sent[0].message,
    ["woensdag 9 december 19:00 – 20:00", "noor@example.com", "Gast van Anna de Vries"].join("\n"),
  );
  assert.doesNotMatch(sent[0].message, /\+316/);
});

test("extra les, van wachtlijst en extra les van wachtlijst krijgen elk hun soort", async () => {
  const cases: Array<[BookingPushSource, string]> = [
    ["extra", "Extra les"],
    ["waitlist", "Van wachtlijst"],
    ["extra_waitlist", "Extra les, van wachtlijst"],
  ];
  for (const [source, kind] of cases) {
    const { deps, sent } = makeDeps({ data: member({ pillar: "yoga_mobility", className: "Yin Yoga" }) });
    await runBookingPush({ source, participantId: "b-3" }, deps);
    assert.equal(sent[0].title, "Yin Yoga: Anna de Vries");
    assert.equal(sent[0].message.split("\n").at(-1), kind);
  }
  assert.equal(bookingKindLabel("guest", null), "Gast");
  assert.equal(bookingKindLabel("member"), "Lid");
});

test("niet geconfigureerd is niets doen: geen topic of geen token, ook geen lookup", async () => {
  for (const env of [
    { topic: null, hasToken: true },
    { topic: "", hasToken: true },
    { topic: TOPIC, hasToken: false },
    { topic: null, hasToken: false },
  ]) {
    const { deps, sent, lookups, warnings } = makeDeps(env);
    const result = await runBookingPush({ source: "member", participantId: "b-4" }, deps);
    assert.deepEqual(result, { outcome: "skipped", reason: "not_configured" });
    assert.equal(sent.length, 0);
    assert.equal(lookups.length, 0);
    assert.equal(warnings.length, 0);
  }
});

test("eigen topic: elke push draagt NTFY_BOOKINGS_TOPIC en gaat nooit naar tmc-leads", async () => {
  const sources: BookingPushSource[] = ["member", "waitlist", "extra", "extra_waitlist", "guest"];
  for (const source of sources) {
    const { deps, sent } = makeDeps({});
    await runBookingPush({ source, participantId: "b-5" }, deps);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].opts.topic, TOPIC);
    assert.notEqual(sent[0].opts.topic, DEFAULT_TOPIC);
  }
  // De wrapper geeft het topic altijd door aan sendNotification, die met
  // opts.topic nooit terugvalt op het standaardtopic (scripts/ntfy/ntfy.test.mts).
  const wrapper = readFileSync("src/lib/alerts/booking-push.ts", "utf8");
  assert.match(wrapper, /sendNotification\(title, message, "calendar", \{ topic: opts\.topic, test: opts\.test \}\)/);
  assert.match(wrapper, /topic: env\("NTFY_BOOKINGS_TOPIC"\)/);
  assert.doesNotMatch(wrapper, /tmc-leads|priority/i);
});

test("lookup faalt: geen push en een waarschuwing met het boekings-id", async () => {
  const { deps, sent, warnings } = makeDeps({ data: null });
  const result = await runBookingPush({ source: "member", participantId: "b-6" }, deps);
  assert.deepEqual(result, { outcome: "skipped", reason: "lookup_failed" });
  assert.equal(sent.length, 0);
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].includes("b-6"));
});

test("testvlag: is_test van het profiel, een testadres of de vlag van de aanroeper", async () => {
  const cases: Array<[Partial<BookingPushData>, boolean | undefined, boolean]> = [
    [{}, undefined, false],
    [{ isTest: true }, undefined, true],
    [{ email: "anna+test@example.com" }, undefined, true],
    [{}, true, true],
    [{}, false, false],
  ];
  for (const [overrides, inputTest, expected] of cases) {
    const { deps, sent } = makeDeps({ data: member(overrides) });
    await runBookingPush({ source: "extra", participantId: "b-7", test: inputTest }, deps);
    assert.equal(sent[0].opts.test, expected);
    // Het prefix loopt via withTestPrefix, nooit via de titel zelf.
    assert.equal(sent[0].title.startsWith("TEST: "), false);
  }
  // Gast: is_test van het lid of een testadres van de gast.
  const guest = makeDeps({ data: member({ email: "noor+test@example.com", hostName: "Anna" }) });
  await runBookingPush({ source: "guest", participantId: "g-2" }, guest.deps);
  assert.equal(guest.sent[0].opts.test, true);
});

test("ntfy weigert de push: uitkomst rejected, geen fout", async () => {
  const { deps } = makeDeps({ delivered: false });
  assert.deepEqual(await runBookingPush({ source: "member", participantId: "b-8" }, deps), {
    outcome: "rejected",
  });
});

test("zonder lesnaam valt de titel terug op Sessie", () => {
  assert.equal(buildBookingPush("member", member({ className: null })).title, "Sessie: Anna de Vries");
});

test("book_class_session: alleen ok met boekings-id geeft een push, already_booked niet", () => {
  assert.equal(memberBookingPushSource({ ok: true, booking_id: "b-1" }), "member");
  assert.equal(memberBookingPushSource({ ok: true, booking_id: "b-1", waitlist_confirmed: true }), "waitlist");
  assert.equal(memberBookingPushSource({ ok: false }), null);
  assert.equal(memberBookingPushSource({ ok: false, booking_id: "b-1" }), null);
  assert.equal(memberBookingPushSource({ ok: true, booking_id: null }), null);
});

test("confirm_extra_class_booking: alleen confirmed en confirmed_late, already_confirmed niet", () => {
  assert.equal(extraClassBookingPushSource("confirmed", false), "extra");
  assert.equal(extraClassBookingPushSource("confirmed_late", undefined), "extra");
  assert.equal(extraClassBookingPushSource("confirmed", true), "extra_waitlist");
  for (const result of ["already_confirmed", "released", "refund_needed", "ignored", undefined, null]) {
    assert.equal(extraClassBookingPushSource(result, true), null);
  }
});

test("haakpunten: een push per pad, in server actions ge-awaited binnen after()", () => {
  const count = (src: string, needle: string) => src.split(needle).length - 1;

  const member = readFileSync("src/lib/member/booking-actions.ts", "utf8");
  assert.equal(count(member, "notifyBookingPush("), 1);
  // Geen losse promise: Vercel mag die na de respons bevriezen.
  const awaitedInAfter = /after\(async \(\) => \{\s*await notifyBookingPush\(/;
  assert.match(member, awaitedInAfter);
  assert.equal(count(member, "void notifyBookingPush("), 0);
  assert.equal(count(member, "memberBookingPushSource(result)"), 1);

  const guest = readFileSync("src/lib/member/guest-pass-actions.ts", "utf8");
  assert.equal(count(guest, "notifyBookingPush("), 1);
  assert.match(guest, awaitedInAfter);
  assert.equal(count(guest, "void notifyBookingPush("), 0);
  assert.equal(count(guest, 'source: "guest"'), 2, "trainersmelding en boekingspush");

  const extra = readFileSync("src/lib/extra-class/confirm.ts", "utf8");
  assert.equal(count(extra, "notifyBookingPush("), 1);
  assert.equal(count(extra, "await notifyBookingPush("), 1);
  assert.equal(count(extra, "extraClassBookingPushSource(r.result, r.waitlist_confirmed)"), 1);
  // De push staat in de tak van confirmed en confirmed_late, voor de andere uitkomsten.
  assert.ok(extra.indexOf("await notifyBookingPush(") < extra.indexOf('if (r.result === "released")'));

  // De aanmeldmeldingen van de proefles-acties lopen ook via after().
  for (const file of ["src/lib/actions/trial-booking.ts", "src/lib/actions/opening-trial.ts"]) {
    const src = readFileSync(file, "utf8");
    assert.equal(count(src, "void sendNotification("), 0, file);
    assert.equal(/void [A-Za-z]+\([^)]*\)\.then\(/.test(src), false, `${file}: losse promise-keten`);
    assert.match(src, /after\(async \(\) => \{[\s\S]*?await sendNotification\(/, file);
  }

  // Geen push bij de wachtlijstpromotie, annuleringen, walk-ins en proeflessen.
  for (const file of [
    "src/app/api/cron/waitlist-promote/route.ts",
    "src/app/api/trial-bookings/webhook/route.ts",
    "src/app/api/cron/expire-trial-bookings/route.ts",
    "src/lib/actions/trial-booking.ts",
    "src/lib/actions/opening-trial.ts",
  ]) {
    assert.equal(count(readFileSync(file, "utf8"), "notifyBookingPush"), 0, file);
  }
});
