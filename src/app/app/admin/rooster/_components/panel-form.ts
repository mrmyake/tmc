/**
 * Formulierlogica van het rooster-zijpaneel (SessionEditPanel), als pure
 * functies zodat scripts/admin-waitlist/panel-form.test.mts ze zonder React
 * kan draaien.
 *
 * Waarom: het paneel krijgt na een router.refresh() een nieuw sessie-object
 * met dezelfde id, bijvoorbeeld nadat iemand vanaf de wachtlijst is
 * toegevoegd en de capaciteit van 8 naar 9 is gegaan. Het formulier mag dan
 * niet in zijn geheel resetten (een getypte notitie zou weg zijn), maar het
 * mag ook niet op de oude serverwaarde blijven staan: save() zou dan
 * capacity 8 !== 9 zien en de les bij het opslaan van een notitie stil
 * terugzetten naar 8. Daarom neemt elk veld de nieuwe serverwaarde over
 * zolang de gebruiker het niet zelf had gewijzigd.
 */

export interface PanelServerValues {
  trainerId: string;
  startLabel: string;
  durationMin: number;
  /** NULL betekent onbeperkt. */
  capacity: number | null;
  notes: string | null;
  blocksFreeTraining: boolean;
}

export interface PanelFormValues {
  trainerId: string;
  newStartTime: string;
  newDuration: number;
  capacity: number | null;
  notes: string;
  blocksFreeTraining: boolean;
}

export function panelServerValues(session: PanelServerValues): PanelServerValues {
  return {
    trainerId: session.trainerId,
    startLabel: session.startLabel,
    durationMin: session.durationMin,
    capacity: session.capacity,
    notes: session.notes,
    blocksFreeTraining: session.blocksFreeTraining,
  };
}

export function formFromServer(server: PanelServerValues): PanelFormValues {
  return {
    trainerId: server.trainerId,
    newStartTime: server.startLabel,
    newDuration: server.durationMin,
    capacity: server.capacity,
    notes: server.notes ?? "",
    blocksFreeTraining: server.blocksFreeTraining,
  };
}

/**
 * Een veld na een refresh: niet door de gebruiker gewijzigd (gelijk aan de
 * vorige serverwaarde) dan de nieuwe serverwaarde, anders de eigen invoer.
 */
export function reconcileField<T>(formValue: T, prevServer: T, nextServer: T): T {
  return formValue === prevServer ? nextServer : formValue;
}

/** Notities: lege string en null zijn hetzelfde. */
export function reconcileNotes(
  formValue: string,
  prevServer: string | null,
  nextServer: string | null,
): string {
  return (formValue || null) === (prevServer || null) ? (nextServer ?? "") : formValue;
}

/**
 * Capaciteit: verandert de serverwaarde (toevoegen vanaf de wachtlijst
 * verhoogde hem), dan wint die altijd, ook van een eigen niet-opgeslagen
 * wijziging. Blijft de serverwaarde gelijk, dan blijft de eigen invoer staan.
 */
export function reconcileCapacity(
  formValue: number | null,
  prevServer: number | null,
  nextServer: number | null,
): number | null {
  return nextServer !== prevServer ? nextServer : formValue;
}

export function reconcileForm(
  form: PanelFormValues,
  prev: PanelServerValues,
  next: PanelServerValues,
): PanelFormValues {
  return {
    trainerId: reconcileField(form.trainerId, prev.trainerId, next.trainerId),
    newStartTime: reconcileField(form.newStartTime, prev.startLabel, next.startLabel),
    newDuration: reconcileField(form.newDuration, prev.durationMin, next.durationMin),
    capacity: reconcileCapacity(form.capacity, prev.capacity, next.capacity),
    notes: reconcileNotes(form.notes, prev.notes, next.notes),
    blocksFreeTraining: reconcileField(
      form.blocksFreeTraining,
      prev.blocksFreeTraining,
      next.blocksFreeTraining,
    ),
  };
}

export interface SessionSavePatch {
  id: string;
  capacity?: number | null;
  notes?: string | null;
  blocksFreeTraining?: boolean;
}

/** De patch van "Opslaan": alleen velden die afwijken van de serverwaarde. */
export function buildSavePatch(
  sessionId: string,
  form: Pick<PanelFormValues, "capacity" | "notes" | "blocksFreeTraining">,
  server: Pick<PanelServerValues, "capacity" | "notes" | "blocksFreeTraining">,
): SessionSavePatch {
  const patch: SessionSavePatch = { id: sessionId };
  if (form.capacity !== server.capacity) patch.capacity = form.capacity;
  if ((form.notes || null) !== (server.notes || null)) patch.notes = form.notes;
  if (form.blocksFreeTraining !== server.blocksFreeTraining) {
    patch.blocksFreeTraining = form.blocksFreeTraining;
  }
  return patch;
}

export function isSavePatchDirty(patch: SessionSavePatch): boolean {
  return Object.keys(patch).length > 1;
}
