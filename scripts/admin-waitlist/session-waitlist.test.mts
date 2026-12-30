/**
 * Wachtlijst in de admin, pure regels (spec-community-growth.md, sectie
 * Wachtlijst):
 *   - buildSessionWaitlist: alleen open entries, aangeboden plekken eerst,
 *     rang is de volgorde op position onder de wachtenden (gaten tellen niet);
 *   - loadSessionWaitlist: een trainer krijgt niets en er wordt niets
 *     opgevraagd; een falende query geeft failed zonder te throwen;
 *   - de teksten van het bevestigvenster komen uit de preview.
 * De RPC zelf wordt getest in scripts/test-admin-waitlist-db.sh en
 * scripts/test-admin-waitlist-race.sh tegen de lokale stack.
 * Run: npm run test:admin-waitlist
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aheadLine,
  buildSessionWaitlist,
  confirmLabel,
  isOpenWaitlistEntry,
  previewLines,
  sessionShowsWaitlist,
  toWaitlistPreview,
  waitlistCountLabel,
  waitlistRefusalMessage,
  waitlistSinceLabel,
  WAITLIST_ADMIN_FALLBACK_COPY,
  WAITLIST_ADMIN_REASON_COPY,
  type WaitlistEntryInput,
} from "../../src/lib/admin/session-waitlist";
import { loadSessionWaitlist } from "../../src/lib/admin/session-waitlist-query";

const NOW = new Date("2026-12-30T12:00:00Z");
const MIN = 60_000;

function entry(over: Partial<WaitlistEntryInput> & { id: string; position: number }): WaitlistEntryInput {
  return {
    profile_id: `p-${over.id}`,
    promoted_at: null,
    confirmation_deadline: null,
    confirmed_at: null,
    expired_at: null,
    created_at: "2026-12-28T13:05:00Z",
    first_name: `Voor${over.id}`,
    last_name: "Test",
    avatar_url: null,
    ...over,
  };
}

test("lege invoer geeft een lege lijst", () => {
  assert.deepEqual(buildSessionWaitlist([], NOW), []);
});

test("rang volgt position en slaat gaten over", () => {
  const rows = buildSessionWaitlist(
    [entry({ id: "c", position: 9 }), entry({ id: "a", position: 2 }), entry({ id: "b", position: 5 })],
    NOW,
  );
  assert.deepEqual(
    rows.map((r) => [r.entryId, r.rank, r.state]),
    [
      ["a", 1, "waiting"],
      ["b", 2, "waiting"],
      ["c", 3, "waiting"],
    ],
  );
});

test("aangeboden plekken eerst, zonder rang; wachtenden tellen vanaf 1", () => {
  const deadline = new Date(NOW.getTime() + 20 * MIN).toISOString();
  const rows = buildSessionWaitlist(
    [
      entry({ id: "w1", position: 3 }),
      entry({ id: "p1", position: 4, promoted_at: NOW.toISOString(), confirmation_deadline: deadline }),
      entry({ id: "w2", position: 6 }),
      entry({ id: "p0", position: 1, promoted_at: NOW.toISOString(), confirmation_deadline: deadline }),
    ],
    NOW,
  );
  assert.deepEqual(
    rows.map((r) => [r.entryId, r.rank, r.state]),
    [
      ["p0", null, "promoted"],
      ["p1", null, "promoted"],
      ["w1", 1, "waiting"],
      ["w2", 2, "waiting"],
    ],
  );
  assert.equal(rows[0].confirmationDeadline, deadline);
  assert.equal(rows[2].confirmationDeadline, null);
});

test("verlopen, bevestigd en een promotie voorbij de deadline vallen weg", () => {
  const rows = buildSessionWaitlist(
    [
      entry({ id: "expired", position: 1, expired_at: NOW.toISOString() }),
      entry({ id: "confirmed", position: 2, confirmed_at: NOW.toISOString() }),
      entry({
        id: "stale",
        position: 3,
        promoted_at: new Date(NOW.getTime() - 60 * MIN).toISOString(),
        confirmation_deadline: new Date(NOW.getTime() - MIN).toISOString(),
      }),
      entry({ id: "nodeadline", position: 4, promoted_at: NOW.toISOString(), confirmation_deadline: null }),
      entry({ id: "open", position: 5 }),
    ],
    NOW,
  );
  assert.deepEqual(rows.map((r) => [r.entryId, r.rank]), [["open", 1]]);
});

test("isOpenWaitlistEntry: de deadline zelf is niet meer open", () => {
  const base = { confirmed_at: null, expired_at: null, promoted_at: NOW.toISOString() };
  assert.equal(isOpenWaitlistEntry({ ...base, confirmation_deadline: NOW.toISOString() }, NOW), false);
  assert.equal(
    isOpenWaitlistEntry({ ...base, confirmation_deadline: new Date(NOW.getTime() + 1).toISOString() }, NOW),
    true,
  );
});

test("de rij draagt geen contactgegevens of gezondheidsinformatie", () => {
  const [row] = buildSessionWaitlist(
    [{ ...entry({ id: "a", position: 1 }), email: "x@y.z", phone: "06", health_notes: "{}" } as WaitlistEntryInput],
    NOW,
  );
  assert.deepEqual(Object.keys(row).sort(), [
    "avatarUrl",
    "confirmationDeadline",
    "createdAt",
    "entryId",
    "firstName",
    "lastName",
    "profileId",
    "rank",
    "state",
  ]);
});

test("sessionShowsWaitlist: alleen geplande groepslessen in de toekomst", () => {
  const future = new Date(NOW.getTime() + 60 * MIN).toISOString();
  const past = new Date(NOW.getTime() - MIN).toISOString();
  assert.equal(sessionShowsWaitlist({ status: "scheduled", startAt: future, pillar: "yoga_mobility" }, NOW), true);
  assert.equal(sessionShowsWaitlist({ status: "scheduled", startAt: past, pillar: "yoga_mobility" }, NOW), false);
  assert.equal(sessionShowsWaitlist({ status: "cancelled", startAt: future, pillar: "yoga_mobility" }, NOW), false);
  assert.equal(sessionShowsWaitlist({ status: "scheduled", startAt: future, pillar: "vrij_trainen" }, NOW), false);
});

// --- loadSessionWaitlist ----------------------------------------------------

const FUTURE_SESSION = {
  id: "s1",
  status: "scheduled",
  startAt: new Date(NOW.getTime() + 24 * 60 * MIN).toISOString(),
  pillar: "yoga_mobility",
};

/** Minimale stub van de Supabase query builder: elke schakel geeft zichzelf terug. */
function stubClient(results: Record<string, { data: unknown; error: unknown }>, calls: string[]) {
  return {
    from(table: string) {
      calls.push(table);
      const builder: Record<string, unknown> = {};
      for (const m of ["select", "eq", "is", "in", "order"]) builder[m] = () => builder;
      builder.then = (resolve: (v: unknown) => void) => resolve(results[table]);
      return builder;
    },
  } as never;
}

test("een trainer krijgt een lege wachtlijst en er wordt niets opgevraagd", async () => {
  const calls: string[] = [];
  const client = {
    from(table: string) {
      calls.push(table);
      throw new Error("mag niet worden aangeroepen");
    },
  } as never;
  const res = await loadSessionWaitlist(client, { role: "trainer", session: FUTURE_SESSION, now: NOW });
  assert.deepEqual(res, { rows: [], failed: false });
  assert.deepEqual(calls, []);
});

test("een begonnen of geannuleerde les vraagt niets op", async () => {
  const calls: string[] = [];
  const client = stubClient({}, calls);
  const past = { ...FUTURE_SESSION, startAt: new Date(NOW.getTime() - MIN).toISOString() };
  assert.deepEqual(await loadSessionWaitlist(client, { role: "admin", session: past, now: NOW }), { rows: [], failed: false });
  assert.deepEqual(
    await loadSessionWaitlist(client, { role: "admin", session: { ...FUTURE_SESSION, status: "cancelled" }, now: NOW }),
    { rows: [], failed: false },
  );
  assert.deepEqual(calls, []);
});

test("een admin krijgt de gerangschikte rijen met namen", async () => {
  const calls: string[] = [];
  const client = stubClient(
    {
      waitlist_entries: {
        data: [
          { id: "b", profile_id: "pb", position: 4, promoted_at: null, confirmation_deadline: null, confirmed_at: null, expired_at: null, created_at: "2026-12-29T08:00:00Z" },
          { id: "a", profile_id: "pa", position: 2, promoted_at: null, confirmation_deadline: null, confirmed_at: null, expired_at: null, created_at: "2026-12-28T08:00:00Z" },
        ],
        error: null,
      },
      profiles: {
        data: [
          { id: "pa", first_name: "Anna", last_name: "Jansen", avatar_url: null },
          { id: "pb", first_name: "Bram", last_name: "de Wit", avatar_url: "https://x/y.jpg" },
        ],
        error: null,
      },
    },
    calls,
  );
  const res = await loadSessionWaitlist(client, { role: "admin", session: FUTURE_SESSION, now: NOW });
  assert.equal(res.failed, false);
  assert.deepEqual(
    res.rows.map((r) => [r.rank, r.firstName, r.lastName, r.avatarUrl]),
    [
      [1, "Anna", "Jansen", null],
      [2, "Bram", "de Wit", "https://x/y.jpg"],
    ],
  );
  assert.deepEqual(calls, ["waitlist_entries", "profiles"]);
});

test("een falende query geeft failed in plaats van een exception", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const res = await loadSessionWaitlist(
      stubClient({ waitlist_entries: { data: null, error: { message: "boom" } } }, []),
      { role: "admin", session: FUTURE_SESSION, now: NOW },
    );
    assert.deepEqual(res, { rows: [], failed: true });
    const thrown = await loadSessionWaitlist(
      { from() { throw new Error("netwerk"); } } as never,
      { role: "admin", session: FUTURE_SESSION, now: NOW },
    );
    assert.deepEqual(thrown, { rows: [], failed: true });
  } finally {
    console.error = quiet;
  }
});

// --- Bevestigvenster --------------------------------------------------------

const BASE = { capacity: 8, occupancy: 5, capacityFull: false, newCapacity: 8, creditsUsed: 0, aheadCount: 0, hasReservation: false };

test("venster bij een vrije plek: alleen de mailregel, knop Toevoegen aan les", () => {
  assert.deepEqual(previewLines(BASE, "Anna"), ["Anna krijgt een bevestiging per mail."]);
  assert.equal(confirmLabel(BASE), "Toevoegen aan les");
});

test("venster bij een volle les: stand en nieuwe capaciteit uit de preview", () => {
  const p = { ...BASE, occupancy: 8, capacityFull: true, newCapacity: 9 };
  assert.equal(previewLines(p, "Anna")[0], "De les is vol (8/8). Deze les gaat naar 9 plekken.");
  assert.equal(confirmLabel(p), "Plek erbij en toevoegen");
});

test("venster: vastgehouden plek, eerder wachtenden en rit", () => {
  assert.deepEqual(previewLines({ ...BASE, hasReservation: true }, "Anna"), [
    "Er is al een plek vastgehouden voor Anna.",
    "Anna krijgt een bevestiging per mail.",
  ]);
  assert.deepEqual(previewLines({ ...BASE, aheadCount: 3, creditsUsed: 1 }, "Anna"), [
    "Er staan 3 mensen eerder op de wachtlijst.",
    "Er gaat 1 rit van de rittenkaart af.",
    "Anna krijgt een bevestiging per mail.",
  ]);
  assert.equal(aheadLine(1), "Er staat 1 persoon eerder op de wachtlijst.");
  assert.equal(aheadLine(0), null);
});

test("toWaitlistPreview vertaalt de jsonb van de RPC", () => {
  assert.deepEqual(
    toWaitlistPreview({ capacity: 8, occupancy: 8, capacity_full: true, new_capacity: 9, credits_used: 1, ahead_count: 2, has_reservation: false }),
    { capacity: 8, occupancy: 8, capacityFull: true, newCapacity: 9, creditsUsed: 1, aheadCount: 2, hasReservation: false },
  );
  assert.deepEqual(toWaitlistPreview({}), {
    capacity: null, occupancy: 0, capacityFull: false, newCapacity: null, creditsUsed: 0, aheadCount: 0, hasReservation: false,
  });
});

test("elke weigerreden heeft admin-copy, onbekend valt terug", () => {
  for (const reason of [
    "no_coverage", "weekly_cap_reached", "strike_blocked", "daily_cap_reached", "already_booked",
    "booking_window_closed", "entry_not_open", "entry_busy", "age_mismatch", "session_in_past",
    "session_not_scheduled", "slot_required", "profile_not_found", "session_not_found",
    "entry_not_found", "not_a_class", "capacity_full", "unauthorized", "unavailable",
  ]) {
    assert.ok(WAITLIST_ADMIN_REASON_COPY[reason], `geen copy voor ${reason}`);
    assert.equal(waitlistRefusalMessage(reason), WAITLIST_ADMIN_REASON_COPY[reason]);
  }
  assert.equal(waitlistRefusalMessage("iets_nieuws"), WAITLIST_ADMIN_FALLBACK_COPY);
  assert.equal(waitlistRefusalMessage(undefined), WAITLIST_ADMIN_FALLBACK_COPY);
});

test("geen em dashes in de copy", () => {
  const all = [...Object.values(WAITLIST_ADMIN_REASON_COPY), WAITLIST_ADMIN_FALLBACK_COPY].join(" ");
  assert.equal(/[–—]/.test(all), false);
});

test("labels: sinds in Amsterdamse tijd, teller alleen boven nul", () => {
  // 28 december 13:05 UTC is 14:05 in Amsterdam (wintertijd).
  assert.equal(waitlistSinceLabel("2026-12-28T13:05:00Z"), "Sinds 28 dec 14:05");
  // 1 juli 22:30 UTC is 2 juli 00:30 in Amsterdam (zomertijd).
  assert.equal(waitlistSinceLabel("2026-07-01T22:30:00Z"), "Sinds 2 jul 00:30");
  assert.equal(waitlistCountLabel(3), "3 op wachtlijst");
  assert.equal(waitlistCountLabel(0), null);
});
