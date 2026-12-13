"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cancelBooking } from "@/lib/member/booking-actions";
import { resumeExtraClassCheckout } from "@/lib/member/extra-class-actions";
import { openCheckout } from "@/lib/native/checkout";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  amsterdamParts,
  DAY_SHORT_NL,
  MONTH_SHORT_NL,
  formatRelativeWhen,
  formatTimeRange,
} from "@/lib/format-date";

export interface UpcomingRowData {
  bookingId: string;
  startAt: string;
  endAt: string;
  className: string;
  trainerName: string;
  status: "booked" | "waitlisted" | "pending_payment";
  /**
   * Annuleertermijn in minuten voor deze boeking: vrij trainen heeft een
   * eigen termijn, gerekend vanaf het slot (spec-vrij-trainen-slots.md).
   */
  cancelWindowMinutes: number;
  /** "Ingecheckt 09:14" (past) of "Check in bij de tablet" (future today). */
  checkInHint?: string | null;
  checkedIn?: boolean;
  /** Oude starttijd ("18:00") als de studio de les eenmalig verschoof. */
  rescheduledFrom?: string | null;
  /** Geboekt voor de verschuiving: kosteloos annuleren tot de start. */
  freeCancel?: boolean;
}

interface UpcomingRowProps {
  row: UpcomingRowData;
}

function isLateCancel(startMs: number, windowMinutes: number): boolean {
  return (startMs - Date.now()) / 60_000 < windowMinutes;
}

export function UpcomingRow({ row }: UpcomingRowProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const start = new Date(row.startAt);
  const end = new Date(row.endAt);
  const isPendingPayment = row.status === "pending_payment";

  // Pending extra les: terug naar de open Mollie-betaling
  // (spec-weekcap-extra-les.md).
  function doResume() {
    setError(null);
    startTransition(async () => {
      let res;
      try {
        res = await resumeExtraClassCheckout(row.bookingId);
      } catch {
        setError("Geen verbinding. Controleer je internet en probeer het opnieuw.");
        return;
      }
      if (res.ok) {
        await openCheckout(res.checkoutUrl);
        return;
      }
      setError(res.message);
      router.refresh();
    });
  }

  function doCancel() {
    const note = isPendingPayment
      ? null
      : !row.freeCancel && isLateCancel(start.getTime(), row.cancelWindowMinutes)
        ? // COPY: confirm met Marlon
          "De annuleringstermijn is voorbij. Deze sessie telt mee. Weet je het zeker?"
        : null;
    if (note && !window.confirm(note)) return;
    startTransition(async () => {
      let res;
      try {
        res = await cancelBooking(row.bookingId);
      } catch {
        // De server action-fetch zelf kan falen (bv. offline in de PWA) —
        // dat is geen `{ ok: false }` van de action maar een thrown
        // exception, die anders ongevangen doorschiet naar de
        // `/app`-errorboundary en de hele boekingenlijst wegvaagt. Vang
        // 'm hier af zodat de bestaande inline foutmelding hieronder
        // gewoon werkt (zelfde patroon als CancellationDialog/PauseDialog).
        setError("Geen verbinding. Controleer je internet en probeer het opnieuw.");
        return;
      }
      if (!res.ok) setError(res.message);
    });
  }

  return (
    <article
      className={`grid grid-cols-[72px_1fr_auto] items-start gap-6 py-8 border-b border-[color:var(--ink-500)]/60 ${
        pending ? "opacity-50" : ""
      }`}
    >
      <div className="flex flex-col items-start gap-1">
        <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-text-muted">
          {DAY_SHORT_NL[amsterdamParts(start).weekday]} ·{" "}
          {MONTH_SHORT_NL[amsterdamParts(start).month - 1]}
        </span>
        <span className="font-[family-name:var(--font-playfair)] text-5xl leading-none tracking-[-0.02em]">
          {amsterdamParts(start).day}
        </span>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-[family-name:var(--font-playfair)] text-2xl md:text-3xl text-text leading-[1.05] tracking-[-0.01em]">
          {row.className}
        </h3>
        <p className="text-text-muted text-sm">Met {row.trainerName}</p>
        <p className="text-text-muted text-sm">{formatTimeRange(start, end)}</p>
        {row.rescheduledFrom && (
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-accent">
            {/* COPY: confirm met Marlon */}
            Nieuwe tijd · was {row.rescheduledFrom}
            {row.freeCancel ? " · kosteloos annuleren tot de start" : ""}
          </p>
        )}
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-accent">
          {formatRelativeWhen(start)}
        </p>
        {row.checkInHint && (
          <p
            className={`text-[11px] font-medium uppercase tracking-[0.18em] ${
              row.checkedIn
                ? "text-[color:var(--success)]"
                : "text-accent"
            }`}
          >
            {row.checkInHint}
          </p>
        )}
        {error && (
          <p role="alert" className="text-[color:var(--danger)] text-xs mt-2">
            {error}
          </p>
        )}
      </div>
      <div className="flex flex-col items-end gap-4">
        <StatusBadge status={row.status} />
        {isPendingPayment && (
          <button
            type="button"
            onClick={doResume}
            disabled={pending}
            className="text-[11px] font-medium uppercase tracking-[0.18em] text-accent transition-colors duration-300 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:text-text disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
          >
            {/* COPY: confirm met Marlon */}
            {pending ? "Bezig" : "Ga verder met betalen"}
          </button>
        )}
        <button
          type="button"
          onClick={doCancel}
          disabled={pending}
          className="text-[11px] font-medium uppercase tracking-[0.18em] text-text-muted transition-colors duration-300 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:text-accent disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
        >
          {/* COPY: confirm met Marlon */}
          {pending ? "Bezig" : isPendingPayment ? "Betaling afbreken" : "Annuleer"}
        </button>
      </div>
    </article>
  );
}
