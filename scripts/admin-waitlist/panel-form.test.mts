/**
 * Rooster-zijpaneel: formulier na een refresh (panel-form.ts). Achtergrond:
 * toevoegen vanaf de wachtlijst kan de capaciteit van een les verhogen terwijl
 * het paneel open staat. Het formulier mag dan geen eigen invoer weggooien en
 * mag de les bij het opslaan van iets anders niet stil terugzetten.
 * Run: npm run test:admin-waitlist
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSavePatch,
  formFromServer,
  isSavePatchDirty,
  reconcileCapacity,
  reconcileField,
  reconcileForm,
  reconcileNotes,
  type PanelServerValues,
} from "../../src/app/app/admin/rooster/_components/panel-form";

const SERVER: PanelServerValues = {
  trainerId: "t1",
  startLabel: "18:00",
  durationMin: 60,
  capacity: 8,
  notes: null,
  blocksFreeTraining: false,
};

test("onaangeraakt formulier neemt alle nieuwe serverwaarden over", () => {
  const next: PanelServerValues = {
    trainerId: "t2", startLabel: "19:00", durationMin: 75, capacity: 9, notes: "nieuw", blocksFreeTraining: true,
  };
  assert.deepEqual(reconcileForm(formFromServer(SERVER), SERVER, next), formFromServer(next));
});

test("toevoegen aan een volle les, dan een notitie opslaan: capaciteit blijft 9 en de patch bevat geen capacity", () => {
  // Marlon typt een notitie, voegt daarna iemand toe; de server zet 8 naar 9.
  const typed = { ...formFromServer(SERVER), notes: "Mat meenemen" };
  const next = { ...SERVER, capacity: 9 };
  const form = reconcileForm(typed, SERVER, next);
  assert.equal(form.capacity, 9);
  assert.equal(form.notes, "Mat meenemen", "de getypte notitie overleeft het toevoegen");
  const patch = buildSavePatch("s1", form, next);
  assert.deepEqual(patch, { id: "s1", notes: "Mat meenemen" });
  assert.equal("capacity" in patch, false);
});

test("zonder reconciliatie zou de les stil terug naar 8 gaan (de bug die dit voorkomt)", () => {
  const stale = { ...formFromServer(SERVER), notes: "Mat meenemen" };
  const patch = buildSavePatch("s1", stale, { ...SERVER, capacity: 9 });
  assert.equal(patch.capacity, 8);
});

test("eigen niet-opgeslagen capaciteit wijkt voor een verhoging door de server", () => {
  const typed = { ...formFromServer(SERVER), capacity: 12 };
  const form = reconcileForm(typed, SERVER, { ...SERVER, capacity: 9 });
  assert.equal(form.capacity, 9);
  assert.equal(reconcileCapacity(12, 8, 9), 9);
});

test("eigen niet-opgeslagen capaciteit blijft staan als de server niets wijzigt", () => {
  assert.equal(reconcileCapacity(12, 8, 8), 12);
  assert.equal(reconcileCapacity(null, 8, 8), null);
  // Onbeperkt blijft onbeperkt.
  assert.equal(reconcileCapacity(null, null, null), null);
});

test("per veld: eigen wijziging blijft, onaangeraakt veld volgt de server", () => {
  const typed = {
    ...formFromServer(SERVER),
    trainerId: "t9",
    newStartTime: "20:00",
    blocksFreeTraining: true,
  };
  const next = { ...SERVER, trainerId: "t2", startLabel: "19:00", durationMin: 90, blocksFreeTraining: false };
  const form = reconcileForm(typed, SERVER, next);
  assert.equal(form.trainerId, "t9");
  assert.equal(form.newStartTime, "20:00");
  assert.equal(form.newDuration, 90);
  assert.equal(form.blocksFreeTraining, true);
  assert.equal(reconcileField("a", "a", "b"), "b");
  assert.equal(reconcileField("x", "a", "b"), "x");
});

test("notities: leeg en null zijn hetzelfde", () => {
  assert.equal(reconcileNotes("", null, "van server"), "van server");
  assert.equal(reconcileNotes("eigen", null, "van server"), "eigen");
  assert.equal(reconcileNotes("zelfde", "zelfde", null), "");
  assert.deepEqual(buildSavePatch("s1", { capacity: 8, notes: "", blocksFreeTraining: false }, SERVER), { id: "s1" });
});

test("patch bevat alleen wat afwijkt; dirty volgt de patch", () => {
  const clean = buildSavePatch("s1", formFromServer(SERVER), SERVER);
  assert.deepEqual(clean, { id: "s1" });
  assert.equal(isSavePatchDirty(clean), false);
  const changed = buildSavePatch("s1", { capacity: null, notes: "x", blocksFreeTraining: true }, SERVER);
  assert.deepEqual(changed, { id: "s1", capacity: null, notes: "x", blocksFreeTraining: true });
  assert.equal(isSavePatchDirty(changed), true);
});
