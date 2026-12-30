"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  addFromWaitlist,
  previewWaitlistBooking,
  type AddFromWaitlistResult,
} from "@/lib/admin/waitlist-actions";
import {
  confirmLabel,
  previewLines,
  waitlistRefusalMessage,
  waitlistSinceLabel,
  type SessionWaitlistRow,
  type WaitlistPreviewData,
} from "@/lib/admin/session-waitlist";
import { confirmDeadlineLabel } from "@/lib/member/waitlist";
import { AvatarBubble } from "./AvatarBubble";

/**
 * Wachtlijst op de deelnemerslijst in de admin (spec-community-growth.md,
 * sectie Wachtlijst). Alleen voor admins: AttendanceList rendert dit blok
 * niet voor een trainer en loadParticipants geeft een trainer ook geen
 * rijen. Aangeboden plekken staan bovenaan, daarna de wachtenden op rang.
 *
 * "Toevoegen aan les" opent een bevestigvenster dat volledig door de preview
 * van tmc.admin_book_from_waitlist wordt gevoed; hier wordt niets zelf
 * uitgerekend. Geen knop om iemand te verwijderen of handmatig te promoveren.
 */

export type WaitlistAdded = Extract<AddFromWaitlistResult, { ok: true }>;

interface WaitlistBlockProps {
  rows: SessionWaitlistRow[];
  /** De wachtlijst kon niet worden geladen; de rest van de lijst werkt wel. */
  failed: boolean;
  disabled?: boolean;
  onAdded: (result: WaitlistAdded, row: SessionWaitlistRow) => void;
}

type DialogState =
  | { kind: "loading" }
  | { kind: "ready"; preview: WaitlistPreviewData; notice: string | null }
  | { kind: "refused"; message: string };

export function WaitlistBlock({ rows, failed, disabled = false, onAdded }: WaitlistBlockProps) {
  const [target, setTarget] = useState<SessionWaitlistRow | null>(null);
  const [state, setState] = useState<DialogState>({ kind: "loading" });
  const [pending, startTransition] = useTransition();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  // Een preview die terugkomt nadat het venster al voor een ander lid is
  // geopend mag de stand niet overschrijven.
  const requestRef = useRef(0);

  useEffect(() => {
    if (target && dialogRef.current && !dialogRef.current.open) {
      dialogRef.current.showModal();
    }
  }, [target]);

  function open(row: SessionWaitlistRow) {
    const request = ++requestRef.current;
    setState({ kind: "loading" });
    setTarget(row);
    previewWaitlistBooking(row.entryId)
      .then((res) => {
        if (requestRef.current !== request) return;
        setState(
          res.ok
            ? { kind: "ready", preview: res.preview, notice: null }
            : { kind: "refused", message: res.message },
        );
      })
      .catch(() => {
        if (requestRef.current !== request) return;
        setState({ kind: "refused", message: waitlistRefusalMessage("unavailable") });
      });
  }

  function close() {
    requestRef.current++;
    dialogRef.current?.close();
    setTarget(null);
  }

  function confirm() {
    if (!target || state.kind !== "ready") return;
    const row = target;
    // Het akkoord op een extra plek geldt alleen voor de stand die in het
    // venster staat. Loopt de les intussen vol, dan komt capacity_full
    // terug en vraagt het venster opnieuw akkoord.
    const allowRaise = state.preview.capacityFull;
    startTransition(async () => {
      let res: AddFromWaitlistResult;
      try {
        res = await addFromWaitlist(row.entryId, allowRaise);
      } catch {
        setState({ kind: "refused", message: waitlistRefusalMessage("unavailable") });
        return;
      }
      if (res.ok) {
        close();
        onAdded(res, row);
        return;
      }
      if (res.reason === "capacity_full" && res.preview) {
        setState({ kind: "ready", preview: res.preview, notice: res.message });
        return;
      }
      setState({ kind: "refused", message: res.message });
    });
  }

  if (rows.length === 0 && !failed) return null;

  return (
    <section className="mb-8" aria-label="Wachtlijst">
      <span className="tmc-eyebrow tmc-eyebrow--accent block mb-4">
        {/* COPY: confirm met Marlon */}
        Wachtlijst{rows.length > 0 ? ` (${rows.length})` : ""}
      </span>

      {failed && (
        <p role="alert" className="text-sm text-[color:var(--danger)]">
          {/* COPY: confirm met Marlon */}
          Wachtlijst kon niet worden geladen.
        </p>
      )}

      {rows.length > 0 && (
        <ul className="flex flex-col divide-y divide-[color:var(--ink-500)]/60 border border-accent/40 rounded-[8px] px-4">
          {rows.map((row) => {
            const fullName = `${row.firstName} ${row.lastName}`.trim();
            return (
              <li key={row.entryId} className="flex flex-wrap items-center gap-4 py-4">
                <span
                  aria-hidden={row.rank === null}
                  className="w-6 shrink-0 text-center font-[family-name:var(--font-playfair)] text-2xl leading-none text-accent"
                >
                  {row.rank !== null && (
                    <>
                      <span className="sr-only">Plek </span>
                      {row.rank}
                    </>
                  )}
                </span>
                <AvatarBubble
                  firstName={row.firstName}
                  lastName={row.lastName}
                  avatarUrl={row.avatarUrl}
                />
                <div className="flex-1 min-w-0">
                  <Link
                    href={`/app/admin/leden/${row.profileId}`}
                    className="block text-text text-sm font-medium truncate transition-colors duration-300 hover:text-accent"
                  >
                    {/* COPY: confirm met Marlon */}
                    {fullName || "Naamloos lid"}
                  </Link>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                    {row.state === "promoted" && (
                      <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-accent border border-accent/40 px-2 py-0.5">
                        {/* COPY: confirm met Marlon */}
                        Plek aangeboden
                      </span>
                    )}
                    {row.state === "promoted" && row.confirmationDeadline && (
                      <span className="text-xs text-accent">
                        {/* COPY: confirm met Marlon */}
                        Bevestigen{" "}
                        {confirmDeadlineLabel(new Date(row.confirmationDeadline))}
                      </span>
                    )}
                    <span className="text-xs text-text-muted">
                      {waitlistSinceLabel(row.createdAt)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => open(row)}
                  disabled={disabled || pending}
                  className="inline-flex items-center px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.16em] border border-accent text-accent transition-colors duration-300 hover:bg-accent/10 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {/* COPY: confirm met Marlon */}
                  Toevoegen aan les
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {target && (
        <dialog
          ref={dialogRef}
          onClose={close}
          // Escape sluit alleen dit venster, niet ook het rooster-zijpaneel
          // eronder (dat luistert op window).
          onKeyDown={(e) => {
            if (e.key === "Escape") e.stopPropagation();
          }}
          aria-labelledby="waitlist-add-title"
          className="m-auto bg-bg border border-[color:var(--ink-500)] text-text p-8 w-[min(92vw,480px)] backdrop:bg-bg/55 backdrop:backdrop-blur-sm"
        >
          <h3
            id="waitlist-add-title"
            className="font-[family-name:var(--font-playfair)] text-2xl md:text-3xl tracking-[-0.01em] mb-4"
          >
            {/* COPY: confirm met Marlon */}
            {target.firstName.trim() || "Dit lid"} toevoegen aan deze les?
          </h3>

          {state.kind === "loading" && (
            <p role="status" className="text-text-muted text-sm mb-6">
              {/* COPY: confirm met Marlon */}
              Bezig met controleren
            </p>
          )}

          {state.kind === "refused" && (
            <p role="alert" className="text-sm leading-relaxed text-[color:var(--danger)] mb-6">
              {state.message}
            </p>
          )}

          {state.kind === "ready" && (
            <>
              {state.notice && (
                <p role="alert" className="text-sm leading-relaxed text-[color:var(--warning)] mb-4">
                  {state.notice}
                </p>
              )}
              <ul className="flex flex-col gap-2 text-sm leading-relaxed text-text-muted mb-6">
                {previewLines(state.preview, target.firstName).map((line, i) => (
                  <li
                    key={line}
                    className={i === 0 && state.preview.capacityFull ? "text-text" : undefined}
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={close}
              className="text-xs font-medium uppercase tracking-[0.18em] text-text-muted hover:text-text transition-colors px-5 py-3 cursor-pointer"
            >
              {state.kind === "refused" ? "Sluiten" : "Annuleren"}
            </button>
            {state.kind === "ready" && (
              <button
                type="button"
                onClick={confirm}
                disabled={pending}
                className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:bg-accent-hover hover:border-accent-hover active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
              >
                {pending ? "Bezig" : confirmLabel(state.preview)}
              </button>
            )}
          </div>
        </dialog>
      )}
    </section>
  );
}
