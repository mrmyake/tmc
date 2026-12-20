/**
 * Yoga-quiz (spec-yoga-test.md): puntentelling en rangschikking, voorselectie
 * en de beslislogica van /proefles/code/start.
 * Run: node --import ./scripts/ts-loader.mjs --test scripts/yoga-test/quiz.test.mts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OUTCOME_KEYS,
  QUIZ_TRIAL_CODES,
  TIE_BREAK_ORDER,
  outcomes,
  questions,
  yogaQuiz,
  type OutcomeKey,
} from "../../src/lib/yoga-test/config.ts";
import {
  bucketFor,
  chosenBucket,
  emptySchedule,
  firstName,
  formatSlot,
  parseAnswers,
  rankOutcomes,
  sortSlots,
  wantsCareNote,
  type ScheduleByOutcome,
} from "../../src/lib/yoga-test/scoring.ts";
import { amsterdamDayAndTime, pickPreselectedSessionId } from "../../src/lib/yoga-test/preselect.ts";
import { resolveQuizStart } from "../../src/lib/yoga-test/start.ts";
import { callPath, trialBookingPath } from "../../src/lib/yoga-test/links.ts";

// Roosterpunten zoals live op 2026-11-07 (day: 0 = zondag).
const LIVE: ScheduleByOutcome = {
  v: [
    { day: 1, time: "10:30", trainerFirstName: "Kim" },
    { day: 2, time: "09:00", trainerFirstName: "Monique" },
    { day: 5, time: "09:00", trainerFirstName: "Kim" },
  ],
  p: [{ day: 6, time: "09:00", trainerFirstName: "Patricia" }],
  ym: [{ day: 4, time: "19:30", trainerFirstName: "Patricia" }],
  y: [
    { day: 1, time: "19:30", trainerFirstName: "Gerrianne" },
    { day: 6, time: "10:15", trainerFirstName: "Patricia" },
  ],
  r: [{ day: 3, time: "09:00", trainerFirstName: "Bionda" }],
  n: [
    { day: 2, time: "19:30", trainerFirstName: "Constanze" },
    { day: 4, time: "09:00", trainerFirstName: "Constanze" },
  ],
};

/** Alle antwoordcombinaties van de zeven vragen die de uitslag bepalen. */
function* allAnswers(): Generator<number[]> {
  const sizes = questions.slice(0, 7).map((q) => q.options.length);
  const current = sizes.map(() => 0);
  for (;;) {
    yield [...current];
    let i = sizes.length - 1;
    while (i >= 0) {
      current[i] += 1;
      if (current[i] < sizes[i]) break;
      current[i] = 0;
      i -= 1;
    }
    if (i < 0) return;
  }
}

function winShares(schedule: ScheduleByOutcome): { wins: Record<OutcomeKey, number>; total: number } {
  const wins: Record<OutcomeKey, number> = { v: 0, p: 0, ym: 0, y: 0, r: 0, n: 0 };
  let total = 0;
  for (const answers of allAnswers()) {
    const top = rankOutcomes(answers, schedule)[0];
    if (top) wins[top.key] += 1;
    total += 1;
  }
  return { wins, total };
}

test("elke uitkomst is te bereiken en het aandeel overwinningen wordt gelogd", () => {
  const { wins, total } = winShares(LIVE);
  const shares = OUTCOME_KEYS.map((k) => `${k} ${((wins[k] / total) * 100).toFixed(1)}%`).join(", ");
  console.log(`Overwinningen over ${total} combinaties met het live rooster: ${shares}`);
  for (const key of OUTCOME_KEYS) {
    assert.ok(wins[key] > 0, `uitkomst ${key} is onbereikbaar`);
  }
  assert.equal(
    Object.values(wins).reduce((a, b) => a + b, 0),
    total,
    "elke combinatie heeft precies een uitslag",
  );
});

test("een uitkomst zonder roostertijden wordt nooit getoond; de volgende schuift op", () => {
  for (const missing of OUTCOME_KEYS) {
    const schedule: ScheduleByOutcome = { ...LIVE, [missing]: [] };
    for (const answers of allAnswers()) {
      const ranking = rankOutcomes(answers, schedule);
      assert.ok(!ranking.some((r) => r.key === missing), `${missing} staat in de ranking`);
      assert.equal(ranking.length, 5);
    }
  }
});

test("zonder enig rooster is er geen uitslag", () => {
  assert.deepEqual(rankOutcomes([0, 0, 0, 0, 0, 0, 3], emptySchedule()), []);
});

test("gelijke score: volgorde v, y, p, ym, r, n", () => {
  assert.deepEqual([...TIE_BREAK_ORDER], ["v", "y", "p", "ym", "r", "n"]);
  // Over alle combinaties: de lijst is aflopend gesorteerd en bij gelijke
  // score gaat de uitkomst die eerder in de tie-breakvolgorde staat voor.
  let checked = 0;
  for (const answers of allAnswers()) {
    const ranking = rankOutcomes(answers, LIVE);
    for (let i = 1; i < ranking.length; i++) {
      const a = ranking[i - 1];
      const b = ranking[i];
      assert.ok(a.score >= b.score);
      if (a.score === b.score) {
        assert.ok(
          TIE_BREAK_ORDER.indexOf(a.key) < TIE_BREAK_ORDER.indexOf(b.key),
          `${a.key} hoort voor ${b.key} bij gelijke score`,
        );
        checked += 1;
      }
    }
  }
  assert.ok(checked > 0, "er moet minstens een gelijkspel in de combinaties zitten");
});

test("de bucketbonus volgt het live rooster en is niet hardcoded", () => {
  // Alle antwoorden 0, tijdvraag: weekend. Alleen uitkomsten met een weekendtijd krijgen +1.
  const base = [0, 0, 0, 0, 0, 0];
  const weekend = [...base, 2];
  const none = [...base, 3];
  const scoreOf = (answers: number[], schedule: ScheduleByOutcome, key: OutcomeKey) =>
    rankOutcomes(answers, schedule).find((r) => r.key === key)!.score;
  assert.equal(scoreOf(weekend, LIVE, "p"), scoreOf(none, LIVE, "p") + 1);
  assert.equal(scoreOf(weekend, LIVE, "y"), scoreOf(none, LIVE, "y") + 1);
  assert.equal(scoreOf(weekend, LIVE, "v"), scoreOf(none, LIVE, "v"));
  // Verandert het rooster, dan verandert de bonus mee.
  const changed: ScheduleByOutcome = { ...LIVE, v: [{ day: 0, time: "10:00", trainerFirstName: "Kim" }] };
  assert.equal(scoreOf(weekend, changed, "v"), scoreOf(none, changed, "v") + 1);
});

test("tijdsbuckets: ma t/m vr voor 17:00 is dag, vanaf 17:00 avond, za en zo weekend", () => {
  assert.equal(bucketFor(1, "10:30"), "weekdag-dag");
  assert.equal(bucketFor(5, "16:59"), "weekdag-dag");
  assert.equal(bucketFor(5, "17:00"), "weekdag-avond");
  assert.equal(bucketFor(2, "19:30"), "weekdag-avond");
  assert.equal(bucketFor(6, "09:00"), "weekend");
  assert.equal(bucketFor(0, "19:30"), "weekend");
});

test("zorgvraag en tijdvraag worden uit de antwoorden gelezen", () => {
  assert.equal(chosenBucket([0, 0, 0, 0, 0, 0, 1]), "weekdag-avond");
  assert.equal(chosenBucket([0, 0, 0, 0, 0, 0, 3]), null);
  assert.equal(wantsCareNote([0, 0, 0, 0, 0, 0, 0, 1]), true);
  assert.equal(wantsCareNote([0, 0, 0, 0, 0, 0, 0, 0]), false);
  assert.equal(wantsCareNote([0, 0, 0, 0, 0, 0, 0]), false);
});

test("parseAnswers weigert ongeldige invoer", () => {
  assert.deepEqual(parseAnswers([0, 0, 0, 0, 0, 0, 0]), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(parseAnswers([0, 0, 0, 0, 0, 0]), null);
  assert.equal(parseAnswers([0, 0, 0, 0, 0, 0, 4]), null);
  assert.equal(parseAnswers([0, 0, 0, 0, 0, 3, 0]), null);
  assert.equal(parseAnswers([0, 0, 0, 0, 0, 0, 0.5]), null);
  assert.equal(parseAnswers("0000000"), null);
  assert.equal(parseAnswers(null), null);
});

test("weergave: voornaam trainer en rooster als 'ma 10:30, met Kim'", () => {
  assert.equal(firstName("Kim Pfaff"), "Kim");
  assert.equal(firstName(null), "");
  assert.equal(formatSlot(LIVE.v[0]), "ma 10:30, met Kim");
  assert.equal(formatSlot({ day: 0, time: "09:00", trainerFirstName: "" }), "zo 09:00");
  const sorted = sortSlots([
    { day: 0, time: "09:00", trainerFirstName: "A" },
    { day: 2, time: "09:00", trainerFirstName: "B" },
    { day: 1, time: "19:30", trainerFirstName: "C" },
    { day: 1, time: "10:30", trainerFirstName: "D" },
  ]);
  assert.deepEqual(sorted.map((s) => `${s.day} ${s.time}`), ["1 10:30", "1 19:30", "2 09:00", "0 09:00"]);
});

test("config: acht vragen, zes uitkomsten op class_types.id, JOUWYOGA in hoofdletters", () => {
  assert.equal(questions.length, 8);
  assert.equal(yogaQuiz.trialCode, "JOUWYOGA");
  assert.equal(yogaQuiz.trialCode, yogaQuiz.trialCode.toUpperCase());
  assert.deepEqual(QUIZ_TRIAL_CODES, { yoga: "JOUWYOGA" });
  const ids = OUTCOME_KEYS.map((k) => outcomes[k].classTypeId);
  assert.equal(new Set(ids).size, 6);
  for (const id of ids) assert.match(id, /^[0-9a-f-]{36}$/);
});

test("geen em dashes in de quizconfiguratie", () => {
  const text = JSON.stringify({ questions, outcomes, yogaQuiz });
  assert.ok(!text.includes("\u2014"), "em dash gevonden");
  assert.ok(!text.includes("\u2013"), "en dash gevonden");
});

// ---- Voorselectie ----

const CT_V = outcomes.v.classTypeId;
const CT_Y = outcomes.y.classTypeId;

test("Amsterdamse dag en tijd, ook rond zomer- en wintertijd", () => {
  // 2026-11-09 is een maandag; 09:30 UTC is 10:30 in Amsterdam (wintertijd).
  assert.deepEqual(amsterdamDayAndTime("2026-11-09T09:30:00Z"), { day: 1, time: "10:30" });
  // 2026-10-03 (zaterdag) 07:00 UTC is 09:00 in Amsterdam (zomertijd).
  assert.deepEqual(amsterdamDayAndTime("2026-10-03T07:00:00Z"), { day: 6, time: "09:00" });
  assert.equal(amsterdamDayAndTime("onzin"), null);
});

test("voorselectie: eerste sessie in de gekozen bucket, anders de eerstvolgende van de les", () => {
  const options = [
    { id: "a", startAt: "2026-11-09T09:30:00Z", classTypeId: CT_V }, // ma 10:30
    { id: "b", startAt: "2026-11-10T08:00:00Z", classTypeId: CT_V }, // di 09:00
    { id: "c", startAt: "2026-11-10T18:30:00Z", classTypeId: CT_Y }, // di 19:30
    { id: "d", startAt: "2026-11-14T09:15:00Z", classTypeId: CT_Y }, // za 10:15
  ];
  assert.equal(pickPreselectedSessionId(options, CT_V, null), "a");
  assert.equal(pickPreselectedSessionId(options, CT_V, "weekdag-dag"), "a");
  // Vinyasa Flow heeft geen avond of weekend: de eerstvolgende sessie van de les.
  assert.equal(pickPreselectedSessionId(options, CT_V, "weekdag-avond"), "a");
  assert.equal(pickPreselectedSessionId(options, CT_V, "weekend"), "a");
  assert.equal(pickPreselectedSessionId(options, CT_Y, "weekend"), "d");
  assert.equal(pickPreselectedSessionId(options, CT_Y, "weekdag-avond"), "c");
  assert.equal(pickPreselectedSessionId(options, CT_Y, "onzin"), "c");
  assert.equal(pickPreselectedSessionId(options, "geen-uuid", null), null);
  assert.equal(pickPreselectedSessionId(options, outcomes.n.classTypeId, null), null);
  assert.equal(pickPreselectedSessionId(options, undefined, null), null);
});

// ---- Startroute ----
//
// Sinds 2026-12-20 is de proefles altijd gratis: de startroute zoekt geen
// code meer op en zet geen cookie. Hij bestaat alleen nog voor links in al
// verstuurde mails en stuurt een bekende quiz naar /proefles.

const LES = outcomes.p.classTypeId;
const qs = (s: string) => new URLSearchParams(s);

test("start: bekende quiz gaat naar de gratis proefles met les en tijd, zonder code", () => {
  const target = resolveQuizStart(qs(`quiz=yoga&les=${LES}&tijd=weekend`));
  assert.equal(target, `/proefles?les=${LES}&tijd=weekend`);
  assert.ok(!/JOUWYOGA/i.test(target), "de code staat nooit in de redirect");
  assert.equal(resolveQuizStart(qs(`quiz=yoga&les=${LES}`)), `/proefles?les=${LES}`);
});

test("start: onbekend quiz-id valt terug op /proefles/code", () => {
  for (const quiz of ["kracht", "", "constructor", "__proto__", "toString"]) {
    assert.equal(resolveQuizStart(qs(`quiz=${quiz}&les=${LES}`)), `/proefles/code?les=${LES}`, `quiz "${quiz}"`);
  }
  assert.equal(resolveQuizStart(qs(`les=${LES}`)), `/proefles/code?les=${LES}`);
});

test("start: een meegegeven ?code= wordt genegeerd en komt nooit in de redirect", () => {
  for (const params of [`quiz=kracht&code=GRATIS&les=${LES}`, `quiz=yoga&code=MOVENOW&les=${LES}`]) {
    const target = resolveQuizStart(qs(params));
    assert.ok(!target.includes("MOVENOW") && !target.includes("GRATIS") && !target.includes("code="), target);
  }
});

test("start: ongeldige les en tijd worden weggelaten", () => {
  assert.equal(resolveQuizStart(qs("quiz=yoga&les=niet-een-uuid&tijd=nacht")), "/proefles");
  // Een geldige UUID die geen quizles is, telt ook niet.
  assert.equal(resolveQuizStart(qs("quiz=yoga&les=06e5bc5b-0d81-49d3-9ecb-741e6d0395be")), "/proefles");
});

test("start: attributieparameters overleven de redirect, bij een bekende en een onbekende quiz", () => {
  const params =
    `quiz=yoga&les=${LES}&gclid=abc123&gbraid=gb1&wbraid=wb1&fbclid=fb1` +
    `&utm_source=google&utm_medium=cpc&utm_campaign=yoga&utm_term=t&utm_content=c` +
    `&lp=${encodeURIComponent("/welke-yoga-past-bij-jou?gclid=abc123")}`;
  const check = (target: string) => {
    const url = new URL(target, "https://example.test");
    for (const [k, v] of [
      ["gclid", "abc123"],
      ["gbraid", "gb1"],
      ["wbraid", "wb1"],
      ["fbclid", "fb1"],
      ["utm_source", "google"],
      ["utm_medium", "cpc"],
      ["utm_campaign", "yoga"],
      ["utm_term", "t"],
      ["utm_content", "c"],
      ["lp", "/welke-yoga-past-bij-jou?gclid=abc123"],
    ]) {
      assert.equal(url.searchParams.get(k), v, `${k} in ${target}`);
    }
    assert.equal(url.searchParams.get("les"), LES);
    assert.equal(url.searchParams.has("quiz"), false);
  };
  const known = resolveQuizStart(qs(params));
  assert.ok(known.startsWith("/proefles?"));
  check(known);
  const unknown = resolveQuizStart(qs(params.replace("quiz=yoga", "quiz=nee")));
  assert.ok(unknown.startsWith("/proefles/code?"));
  check(unknown);
});

// ---- Links ----

test("links: de doorlink gaat direct naar de gratis proefles, zonder code, met les, tijd en bron", () => {
  const href = trialBookingPath(LES, "weekend", { gclid: "g1", utm_source: "instagram", utm_medium: "social" });
  assert.ok(href.startsWith("/proefles?"));
  assert.ok(!/JOUWYOGA/i.test(href) && !href.includes("code="));
  const url = new URL(href, "https://example.test");
  assert.equal(url.pathname, "/proefles");
  assert.equal(url.searchParams.has("quiz"), false);
  assert.equal(url.searchParams.get("les"), LES);
  assert.equal(url.searchParams.get("tijd"), "weekend");
  assert.equal(url.searchParams.get("gclid"), "g1");
  assert.equal(url.searchParams.get("utm_source"), "instagram", "een eigen bron blijft staan");
});

test("links: zonder eigen bron krijgt de doorlink de quizbron; bellen opent het terugbelformulier", () => {
  const url = new URL(trialBookingPath(LES, null, {}), "https://example.test");
  assert.equal(url.pathname, "/proefles");
  assert.equal(url.searchParams.get("les"), LES);
  assert.equal(url.searchParams.get("utm_source"), "yoga_test");
  assert.equal(url.searchParams.get("utm_medium"), "quiz");
  assert.equal(url.searchParams.has("tijd"), false);
  const call = new URL(callPath({}), "https://example.test");
  assert.equal(call.pathname, "/proefles");
  assert.equal(call.searchParams.get("kaart"), "bellen");
});
