// De bevestigingsmail van een ledenboeking is verhuisd van
// src/lib/member/booking-actions.ts naar
// src/lib/member/booking-confirmation-email.ts, zodat de admin-wachtlijst
// dezelfde mail stuurt. Deze test legt vast dat ontvanger, onderwerp en
// inhoud ongewijzigd zijn, voor een groepsles en voor een vrij-trainen-slot.
// Tegen een LOKALE Supabase-stack; de mail zelf gaat naar de stub.
//
// Gebruik: zelfde omgeving als npm run test:waitlist-db
//   SO_SUPABASE_URL=http://127.0.0.1:54321 SO_SERVICE_KEY=... SO_ANON_KEY=... \
//     npm run test:waitlist-db
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const URL_ = process.env.SO_SUPABASE_URL ?? "";
const SERVICE = process.env.SO_SERVICE_KEY ?? "";
const host = URL_ ? new URL(URL_).hostname : "";
if (!URL_ || !SERVICE || !["127.0.0.1", "localhost"].includes(host)) {
  throw new Error("Alleen tegen een lokale stack: zet SO_SUPABASE_URL (localhost) en SO_SERVICE_KEY.");
}
process.env.NEXT_PUBLIC_SUPABASE_URL = URL_;
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE;
process.env.NEXT_PUBLIC_SITE_URL = "https://www.themovementclub.nl";

declare global {
  var __sentEmails: Array<{ to: string; subject: string; text: string }> | undefined;
}

const RUN = Date.now().toString(36);
const MIN = 60_000;
const svc = createClient(URL_, SERVICE, {
  db: { schema: "tmc" },
  auth: { persistSession: false, autoRefreshToken: false },
});

const ctx = {} as {
  memberId: string;
  memberEmail: string;
  trainerUserId: string;
  trainerId: string;
  classTypeId: string;
  sessionId: string;
  startAt: Date;
};

before(async () => {
  async function user(key: string, firstName: string) {
    const email = `bcm-${key}-${RUN}@tmc.test`;
    const { data, error } = await svc.auth.admin.createUser({
      email,
      password: "Test-Mail-1",
      email_confirm: true,
      user_metadata: { first_name: firstName, last_name: "Test" },
    });
    if (error) throw error;
    return { id: data.user.id, email };
  }
  const m = await user("lid", "Mila");
  const t = await user("trainer", "Tess");
  ctx.memberId = m.id;
  ctx.memberEmail = m.email;
  ctx.trainerUserId = t.id;
  await svc.from("class_pillars").upsert(
    { code: "yoga_mobility", name_nl: "Yoga", age_category: "adult", display_order: 1 },
    { onConflict: "code", ignoreDuplicates: true },
  );
  const tr = await svc
    .from("trainers")
    .insert({ profile_id: t.id, display_name: "Tess Trainer", slug: `bcm-${RUN}`, is_active: true })
    .select("id")
    .single();
  if (tr.error) throw tr.error;
  ctx.trainerId = tr.data.id;
  const ct = await svc
    .from("class_types")
    .insert({ slug: `bcm-yoga-${RUN}`, name: "Vinyasa Flow", pillar: "yoga_mobility", age_category: "adult", default_capacity: 8 })
    .select("id")
    .single();
  if (ct.error) throw ct.error;
  ctx.classTypeId = ct.data.id;
  // Vier dagen vooruit om 18:00 UTC, ruim buiten "vandaag" en "morgen".
  const start = new Date(Date.now() + 4 * 24 * 60 * MIN);
  start.setUTCHours(18, 0, 0, 0);
  ctx.startAt = start;
  const s = await svc
    .from("class_sessions")
    .insert({
      class_type_id: ctx.classTypeId,
      trainer_id: ctx.trainerId,
      pillar: "yoga_mobility",
      age_category: "adult",
      start_at: start.toISOString(),
      end_at: new Date(start.getTime() + 60 * MIN).toISOString(),
      occurrence_start_at: start.toISOString(),
      capacity: 8,
      status: "scheduled",
    })
    .select("id")
    .single();
  if (s.error) throw s.error;
  ctx.sessionId = s.data.id;
});

after(async () => {
  await svc.from("class_sessions").delete().eq("id", ctx.sessionId);
  await svc.from("class_types").delete().eq("id", ctx.classTypeId);
  await svc.from("trainers").delete().eq("id", ctx.trainerId);
  await svc.auth.admin.deleteUser(ctx.memberId);
  await svc.auth.admin.deleteUser(ctx.trainerUserId);
});

test("bevestigingsmail groepsles: ontvanger, onderwerp en inhoud ongewijzigd", async () => {
  const { sendBookingConfirmationEmail } = await import("../../src/lib/member/booking-confirmation-email.ts");
  const { formatRelativeWhen, formatTimeRange } = await import("../../src/lib/format-date.ts");
  globalThis.__sentEmails = [];
  await sendBookingConfirmationEmail({ profileId: ctx.memberId, sessionId: ctx.sessionId });
  const sent = globalThis.__sentEmails ?? [];
  assert.equal(sent.length, 1);
  const end = new Date(ctx.startAt.getTime() + 60 * MIN);
  // Dezelfde opbouw als de oorspronkelijke functie in booking-actions.ts.
  const whenLabel = `${formatRelativeWhen(ctx.startAt).replace(/\s·\s.*/, "")} · ${formatTimeRange(ctx.startAt, end)}`;
  assert.equal(sent[0].to, ctx.memberEmail);
  assert.equal(sent[0].subject, `Bevestigd: Vinyasa Flow ${whenLabel}`);
  assert.match(sent[0].text, /Mila/i);
  assert.match(sent[0].text, /Vinyasa Flow/);
  assert.match(sent[0].text, /Tess Trainer/);
  assert.ok(sent[0].text.includes(whenLabel));
});

test("bevestigingsmail met slot: de slottijd staat in het onderwerp", async () => {
  const { sendBookingConfirmationEmail } = await import("../../src/lib/member/booking-confirmation-email.ts");
  const { formatRelativeWhen, formatTimeRange } = await import("../../src/lib/format-date.ts");
  globalThis.__sentEmails = [];
  const slotStart = new Date(ctx.startAt.getTime() + 15 * MIN);
  const slotEnd = new Date(slotStart.getTime() + 30 * MIN);
  await sendBookingConfirmationEmail({
    profileId: ctx.memberId,
    sessionId: ctx.sessionId,
    slotStartAt: slotStart.toISOString(),
    slotEndAt: slotEnd.toISOString(),
  });
  const sent = globalThis.__sentEmails ?? [];
  assert.equal(sent.length, 1);
  const whenLabel = `${formatRelativeWhen(slotStart).replace(/\s·\s.*/, "")} · ${formatTimeRange(slotStart, slotEnd)}`;
  assert.equal(sent[0].subject, `Bevestigd: Vinyasa Flow ${whenLabel}`);
});

test("onbekend profiel of onbekende sessie: geen mail en geen exception", async () => {
  const { sendBookingConfirmationEmail } = await import("../../src/lib/member/booking-confirmation-email.ts");
  globalThis.__sentEmails = [];
  await sendBookingConfirmationEmail({ profileId: "00000000-0000-4000-8000-000000000000", sessionId: ctx.sessionId });
  await sendBookingConfirmationEmail({ profileId: ctx.memberId, sessionId: "00000000-0000-4000-8000-000000000000" });
  assert.equal((globalThis.__sentEmails ?? []).length, 0);
});
