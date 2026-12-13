"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { X, UserPlus } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import {
  createBooking,
  cancelBooking,
  joinWaitlist,
  leaveWaitlist,
  type BookingActionResult,
} from "@/lib/member/booking-actions";
import { confirmDeadlineLabel } from "@/lib/member/waitlist";
import {
  resumeExtraClassCheckout,
  startExtraClassCheckout,
} from "@/lib/member/extra-class-actions";
import { openCheckout, returnTargetForThisClient } from "@/lib/native/checkout";
import { euroShort } from "@/lib/extra-class/core";
import { NO_COVERAGE_COPY, WEEKLY_CAP_REACHED_COPY } from "@/lib/member/can-book";
import {
  bookGuest,
  getGuestPassStatus,
  type GuestPassStatus,
} from "@/lib/member/guest-pass-actions";
import { PILLAR_LABELS, type Pillar } from "@/lib/member/plan-coverage";
import {
  formatShortDate,
  formatTimeRange,
  formatWeekdayDate,
} from "@/lib/format-date";
import type { SessionRowData } from "./SessionRow";

interface BookingSheetProps {
  session: SessionRowData | null;
  trainerBio: string | null;
  cancellationWindowHours: number;
  onClose: () => void;
}

const clubEase: [number, number, number, number] = [0.2, 0.7, 0.1, 1];

function hoursUntil(start: Date) {
  return (start.getTime() - Date.now()) / 3_600_000;
}

export function BookingSheet({
  session,
  trainerBio,
  cancellationWindowHours,
  onClose,
}: BookingSheetProps) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<BookingActionResult | null>(null);
  const [guestOpen, setGuestOpen] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestMsg, setGuestMsg] = useState<
    { tone: "success" | "error"; text: string } | null
  >(null);
  const [passStatus, setPassStatus] = useState<GuestPassStatus | null>(null);
  // Bijkopen aangeboden door de boek-RPC (weektegoed op of buiten het
  // abonnement, met de prijs uit de server-respons). Op het rooster zelf
  // komt het aanbod al mee met de sessie (spec-weekcap-extra-les.md).
  const [extraOfferCents, setExtraOfferCents] = useState<number | null>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);

  const open = Boolean(session);
  useEffect(() => {
    if (open && session) {
      lastFocusedRef.current = document.activeElement as HTMLElement;
    } else if (!open) {
      lastFocusedRef.current?.focus?.();
      setResult(null);
      setGuestOpen(false);
      setGuestName("");
      setGuestEmail("");
      setGuestMsg(null);
      setPassStatus(null);
      setExtraOfferCents(null);
    }
  }, [open, session]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Fetch guest-pass status on open so the "Neem een gast mee" button
  // can be disabled with a helpful message when 0 remaining.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getGuestPassStatus().then((s) => {
      if (!cancelled) setPassStatus(s);
    });
    return () => {
      cancelled = true;
    };
  }, [open]);

  function doBook() {
    if (!session) return;
    startTransition(async () => {
      let res: BookingActionResult;
      try {
        res = await createBooking(session.id);
      } catch {
        // De server action-fetch zelf kan falen (bv. offline in de PWA) —
        // dat is geen `{ ok: false }` van de action maar een thrown
        // exception, die anders ongevangen doorschiet naar de
        // `/app`-errorboundary en de hele rooster-pagina wegvaagt. Vang
        // 'm hier af zodat de bestaande inline foutmelding hieronder
        // gewoon werkt (zelfde patroon als CancellationDialog/PauseDialog
        // en UpcomingRow).
        setResult({
          ok: false,
          message: "Geen verbinding. Controleer je internet en probeer het opnieuw.",
        });
        return;
      }
      setResult(res);
      if (res.ok) {
        window.setTimeout(onClose, 1200);
      } else if (res.extraClass?.available && res.extraClass.priceCents !== null) {
        setExtraOfferCents(res.extraClass.priceCents);
      }
    });
  }

  // Extra les bijkopen: de RPC maakt de pending rij en de server action de
  // Mollie-betaling; het bedrag komt uit de RPC. Na betalen landt het lid op
  // /app/boekingen met een bevestiging (webhook zet de rij op booked).
  function doBuyExtra() {
    if (!session) return;
    const target = session;
    startTransition(async () => {
      let res;
      try {
        res = await startExtraClassCheckout(target.id, {
          returnTarget: returnTargetForThisClient(),
        });
      } catch {
        setResult({
          ok: false,
          message: "Geen verbinding. Controleer je internet en probeer het opnieuw.",
        });
        return;
      }
      if (!res.ok) {
        setExtraOfferCents(null);
        setResult({ ok: false, message: res.message, reason: res.reason });
        return;
      }
      await openCheckout(res.checkoutUrl);
    });
  }

  function doResumePayment() {
    if (!session?.bookingId) return;
    const bookingId = session.bookingId;
    startTransition(async () => {
      let res;
      try {
        res = await resumeExtraClassCheckout(bookingId);
      } catch {
        setResult({
          ok: false,
          message: "Geen verbinding. Controleer je internet en probeer het opnieuw.",
        });
        return;
      }
      if (res.ok) {
        await openCheckout(res.checkoutUrl);
        return;
      }
      setResult(
        res.state === "booked"
          ? { ok: true, action: "booked", message: res.message }
          : { ok: false, message: res.message },
      );
      if (res.state !== "pending") window.setTimeout(onClose, 1600);
    });
  }

  function doCancel() {
    if (!session?.bookingId) return;
    const target = session;
    startTransition(async () => {
      let res: BookingActionResult;
      try {
        res = await cancelBooking(target.bookingId!);
      } catch {
        setResult({
          ok: false,
          message: "Geen verbinding. Controleer je internet en probeer het opnieuw.",
        });
        return;
      }
      setResult(res);
      if (res.ok && res.action === "cancelled") {
        window.setTimeout(onClose, 1200);
      }
    });
  }

  // Wachtlijst: inschrijven op een volle les, en een wachtlijstplek of open
  // promotie opgeven. Zelfde offline-vangnet als runBook/doCancel. Na een
  // geslaagde actie sluit de sheet; na een weigering blijft de staat staan,
  // dus bij een gepromoveerde les blijft "Plek opgeven" beschikbaar naast
  // de reden-melding (geen automatische vrijgave).
  function doJoinWaitlist() {
    if (!session) return;
    const target = session;
    startTransition(async () => {
      let res: BookingActionResult;
      try {
        res = await joinWaitlist(target.id);
      } catch {
        setResult({
          ok: false,
          message: "Geen verbinding. Controleer je internet en probeer het opnieuw.",
        });
        return;
      }
      setResult(res);
      if (res.ok) {
        window.setTimeout(onClose, 1200);
      }
    });
  }

  function doLeaveWaitlist() {
    if (!session?.waitlistEntryId) return;
    const entryId = session.waitlistEntryId;
    startTransition(async () => {
      let res: BookingActionResult;
      try {
        res = await leaveWaitlist(entryId);
      } catch {
        setResult({
          ok: false,
          message: "Geen verbinding. Controleer je internet en probeer het opnieuw.",
        });
        return;
      }
      setResult(res);
      if (res.ok) {
        window.setTimeout(onClose, 1200);
      }
    });
  }

  function doBookGuest() {
    if (!session) return;
    setGuestMsg(null);
    startTransition(async () => {
      let res;
      try {
        res = await bookGuest({
          sessionId: session.id,
          guestName,
          guestEmail,
        });
      } catch {
        setGuestMsg({
          tone: "error",
          text: "Geen verbinding. Controleer je internet en probeer het opnieuw.",
        });
        return;
      }
      if (res.ok) {
        setGuestMsg({ tone: "success", text: res.message });
        setGuestName("");
        setGuestEmail("");
        // Refresh status inline so the remaining count decrements.
        const fresh = await getGuestPassStatus();
        setPassStatus(fresh);
      } else {
        setGuestMsg({ tone: "error", text: res.message });
      }
    });
  }

  const isBooked = session?.status === "booked";
  const isWaitlisted = session?.status === "waitlisted";
  // Open wachtlijstpromotie: plek gereserveerd tot de deadline. Bevestigen
  // loopt via dezelfde createBooking als een gewone boeking.
  const isPromoted = session?.status === "promoted";
  const deadlineLabel =
    isPromoted && session?.waitlistDeadline
      ? confirmDeadlineLabel(new Date(session.waitlistDeadline))
      : null;
  const isFull = session?.status === "full";
  // Pending extra les: de betaling loopt nog (spec-weekcap-extra-les.md).
  const isPendingPayment = session?.status === "pending_payment";
  // Bijkopen: op het rooster al bekend, of net door de boek-RPC gemeld.
  const extraPriceCents =
    extraOfferCents ??
    ((session?.status === "limit_reached" || session?.status === "no_coverage") &&
    session?.extraClassAvailable &&
    session.extraClassPriceCents != null
      ? session.extraClassPriceCents
      : null);
  const canBuyExtra = extraPriceCents !== null && !isBooked && !isPendingPayment;
  const extraReason =
    session?.status === "no_coverage" || (result && !result.ok && result.reason === "no_coverage")
      ? NO_COVERAGE_COPY
      : WEEKLY_CAP_REACHED_COPY;
  // Verschoven les en geboekt van voor de verschuiving: kosteloos tot de
  // start, dus geen waarschuwing (zelfde regel als cancel_class_booking).
  const freeCancel = Boolean(isBooked && session?.freeCancel);
  const lateCancel =
    isBooked &&
    session &&
    !freeCancel &&
    hoursUntil(session.startAt) < cancellationWindowHours;
  const canInviteGuest =
    isBooked &&
    passStatus?.eligible &&
    (passStatus?.remaining ?? 0) > 0 &&
    !isFull;

  return (
    <AnimatePresence>
      {open && session && (
        <>
          <motion.button
            type="button"
            aria-label="Sluit"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5, ease: clubEase }}
            className="fixed inset-0 z-40 bg-bg/55 backdrop-blur-sm cursor-default"
          />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="booking-sheet-title"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.6, ease: clubEase }}
            className="fixed top-0 right-0 bottom-0 z-50 w-full sm:w-[460px] bg-bg border-l border-[color:var(--ink-500)] flex flex-col text-text"
          >
            <div className="flex items-start justify-between p-10">
              <span className="tmc-eyebrow tmc-eyebrow--accent">
                {isBooked
                  ? "Jouw sessie"
                  : isWaitlisted
                    ? "Wachtlijst"
                    : isPromoted
                      ? // COPY: confirm met Marlon
                        "Plek vrij"
                      : isPendingPayment
                        ? // COPY: confirm met Marlon
                          "Betaling open"
                        : canBuyExtra
                          ? // COPY: confirm met Marlon
                            "Extra les"
                          : "Sessie boeken"}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Sluit paneel"
                className="text-text-muted transition-colors duration-300 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:text-text"
              >
                <X size={22} strokeWidth={1.5} />
              </button>
            </div>

            <div className="px-10 pb-10 flex-1 overflow-y-auto">
              <h2
                id="booking-sheet-title"
                className="font-[family-name:var(--font-playfair)] text-4xl md:text-5xl leading-[1.05] tracking-[-0.02em] mb-10"
              >
                {session.className}
              </h2>

              <dl className="flex flex-col gap-5 mb-10">
                <Detail label="Wanneer" value={formatWeekdayDate(session.startAt)} />
                <Detail
                  label="Tijd"
                  value={
                    session.rescheduledFrom
                      ? // COPY: confirm met Marlon
                        `${formatTimeRange(session.startAt, session.endAt)} (nieuwe tijd, was ${session.rescheduledFrom})`
                      : formatTimeRange(session.startAt, session.endAt)
                  }
                />
                <Detail label="Coach" value={session.trainerName} />
                <Detail
                  label="Discipline"
                  value={PILLAR_LABELS[session.pillar as Pillar] ?? session.pillar}
                />
                <Detail
                  label="Groep"
                  value={
                    // Bezetting en vrije plekken uit v_session_availability
                    // (leden + proeflessen + gasten), zelfde bron als de
                    // vol-status; geen eigen rekensom meer.
                    session.capacity === null
                      ? // COPY: confirm met Marlon
                        `${session.takenCount} aangemeld · onbeperkt aantal plekken`
                      : isPromoted
                        ? // Eigen reservering telt in de view als bezet.
                          // COPY: confirm met Marlon
                          `Plek voor jou gereserveerd · max ${session.capacity}`
                        : isFull
                          ? `Vol · ${session.takenCount} / ${session.capacity}`
                          : `${Math.max(0, session.spotsAvailable ?? session.capacity)} plekken nog vrij · max ${session.capacity}`
                  }
                />
              </dl>

              {trainerBio && (
                <div className="mb-10 pt-8 border-t border-[color:var(--ink-500)]/60">
                  <span className="tmc-eyebrow block mb-3">Over de coach</span>
                  <p className="text-text-muted text-sm leading-relaxed">
                    {trainerBio}
                  </p>
                </div>
              )}

              {/* Guest-pass invite — only when already booked */}
              {isBooked && (
                <div className="mb-6 pt-8 border-t border-[color:var(--ink-500)]/60">
                  <span className="tmc-eyebrow block mb-3">Gast meenemen</span>
                  {!passStatus ? (
                    <p className="text-text-muted text-xs">Bezig...</p>
                  ) : !passStatus.eligible ? (
                    <p className="text-text-muted text-xs leading-relaxed">
                      Je huidige abonnement geeft geen guest passes. Check je
                      abonnement voor een upgrade.
                    </p>
                  ) : passStatus.remaining === 0 ? (
                    <p className="text-text-muted text-xs leading-relaxed">
                      Je guest passes voor deze periode zijn op. Nieuwe
                      passes op{" "}
                      {passStatus.periodEnd
                        ? formatShortDate(
                            new Date(`${passStatus.periodEnd}T00:00:00Z`),
                          )
                        : "volgende periode"}
                      .
                    </p>
                  ) : guestOpen ? (
                    <div className="flex flex-col gap-3">
                      <label className="flex flex-col gap-1.5">
                        <span className="tmc-eyebrow">Naam gast</span>
                        <input
                          type="text"
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          className="bg-bg border border-[color:var(--ink-500)] px-4 py-3 text-base text-text focus:outline-none focus:border-accent"
                        />
                      </label>
                      <label className="flex flex-col gap-1.5">
                        <span className="tmc-eyebrow">E-mail gast</span>
                        <input
                          type="email"
                          value={guestEmail}
                          onChange={(e) => setGuestEmail(e.target.value)}
                          className="bg-bg border border-[color:var(--ink-500)] px-4 py-3 text-base text-text focus:outline-none focus:border-accent"
                        />
                      </label>
                      <p className="text-[11px] text-text-muted">
                        Nog {passStatus.remaining} pass
                        {passStatus.remaining === 1 ? "" : "es"} deze periode
                        (tot{" "}
                        {passStatus.periodEnd
                          ? formatShortDate(
                              new Date(`${passStatus.periodEnd}T00:00:00Z`),
                            )
                          : "?"}
                        ).
                      </p>
                      {guestMsg && (
                        <p
                          role={
                            guestMsg.tone === "success" ? "status" : "alert"
                          }
                          className={`text-xs ${
                            guestMsg.tone === "success"
                              ? "text-[color:var(--success)]"
                              : "text-[color:var(--danger)]"
                          }`}
                        >
                          {guestMsg.text}
                        </p>
                      )}
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={doBookGuest}
                          disabled={
                            pending ||
                            !guestName.trim() ||
                            !guestEmail.trim()
                          }
                          className="inline-flex items-center justify-center px-5 py-3 text-[11px] font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent hover:bg-accent-hover hover:border-accent-hover transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {pending ? "Bezig" : "Gast toevoegen"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setGuestOpen(false);
                            setGuestMsg(null);
                          }}
                          className="text-[11px] uppercase tracking-[0.18em] text-text-muted hover:text-text transition-colors px-2 cursor-pointer"
                        >
                          Annuleren
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setGuestOpen(true);
                        setGuestMsg(null);
                      }}
                      disabled={!canInviteGuest || pending}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-[11px] font-medium uppercase tracking-[0.18em] border border-text-muted/30 text-text transition-colors duration-300 hover:border-accent hover:text-accent cursor-pointer"
                    >
                      <UserPlus size={14} strokeWidth={1.5} />
                      Neem een gast mee ({passStatus.remaining} over)
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="p-10 pt-6 border-t border-[color:var(--ink-500)]/60 flex flex-col gap-4">
              {result && (
                <div
                  role={result.ok ? "status" : "alert"}
                  className={`text-sm p-4 border ${
                    result.ok
                      ? "border-[color:var(--success)]/40 text-[color:var(--success)]"
                      : "border-[color:var(--danger)]/40 text-[color:var(--danger)]"
                  }`}
                >
                  {result.message}
                </div>
              )}

              {isPendingPayment && (
                <>
                  <p className="text-xs text-text-muted leading-relaxed">
                    {/* COPY: confirm met Marlon */}
                    Je betaling voor deze extra les is nog niet afgerond. De
                    plek staat even voor je vast; rond de betaling af of breek
                    hem af.
                  </p>
                  <button
                    type="button"
                    onClick={doResumePayment}
                    disabled={pending}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:bg-accent-hover hover:border-accent-hover active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {/* COPY: confirm met Marlon */}
                    {pending ? "Bezig" : "Ga verder met betalen"}
                  </button>
                  <button
                    type="button"
                    onClick={doCancel}
                    disabled={pending}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] border border-text-muted/30 text-text-muted transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:border-accent hover:text-accent disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {/* COPY: confirm met Marlon */}
                    {pending ? "Bezig" : "Betaling afbreken"}
                  </button>
                </>
              )}

              {canBuyExtra && (
                <>
                  <p className="text-xs text-text-muted leading-relaxed">
                    {extraReason}{" "}
                    {/* COPY: confirm met Marlon */}
                    Je kunt deze les los bijkopen. Annuleer je op tijd, dan
                    storten we het bedrag terug.
                  </p>
                  <button
                    type="button"
                    onClick={doBuyExtra}
                    disabled={pending}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:bg-accent-hover hover:border-accent-hover active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {/* COPY: confirm met Marlon */}
                    {pending ? "Bezig" : `Boek als extra les (${euroShort(extraPriceCents)})`}
                  </button>
                </>
              )}

              {!isBooked && !isWaitlisted && !isPromoted && !isFull && !isPendingPayment && !canBuyExtra && (
                <>
                  <p className="text-xs text-text-muted leading-relaxed">
                    Annuleren kan tot {cancellationWindowHours} uur voor de
                    sessie. Daarna telt de sessie mee.
                  </p>
                  <button
                    type="button"
                    onClick={doBook}
                    disabled={pending}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:bg-accent-hover hover:border-accent-hover active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {pending ? "Bezig" : "Boek sessie"}
                  </button>
                </>
              )}

              {isPromoted && (
                <>
                  <p className="text-xs text-text-muted leading-relaxed">
                    {/* COPY: confirm met Marlon */}
                    Er is een plek voor je vrijgekomen. Bevestig{" "}
                    {deadlineLabel ?? "op tijd"}, anders gaat de plek door
                    naar de volgende.
                  </p>
                  <button
                    type="button"
                    onClick={doBook}
                    disabled={pending}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:bg-accent-hover hover:border-accent-hover active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {/* COPY: confirm met Marlon */}
                    {pending ? "Bezig" : "Bevestig plek"}
                  </button>
                  <button
                    type="button"
                    onClick={doLeaveWaitlist}
                    disabled={pending || !session.waitlistEntryId}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] border border-text-muted/30 text-text-muted transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:border-accent hover:text-accent disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {/* COPY: confirm met Marlon */}
                    {pending ? "Bezig" : "Plek opgeven"}
                  </button>
                </>
              )}

              {isFull && (
                <>
                  <p className="text-xs text-text-muted leading-relaxed">
                    {/* COPY: confirm met Marlon */}
                    Er is geen plek meer. Zet je op de wachtlijst: komt er
                    een plek vrij, dan wordt die voor je gereserveerd en krijg
                    je bericht om te bevestigen.
                  </p>
                  <button
                    type="button"
                    onClick={doJoinWaitlist}
                    disabled={pending}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] border border-text-muted/30 text-text transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:border-accent hover:text-accent disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {pending ? "Bezig" : "Zet me op wachtlijst"}
                  </button>
                </>
              )}

              {isWaitlisted && (
                <>
                  <p className="text-xs text-text-muted leading-relaxed">
                    {/* COPY: confirm met Marlon */}
                    Je staat op de wachtlijst
                    {session.waitlistRank ? `, plek ${session.waitlistRank}` : ""}.
                    Komt er een plek vrij, dan krijg je bericht om te
                    bevestigen.
                  </p>
                  <button
                    type="button"
                    onClick={doLeaveWaitlist}
                    disabled={pending || !session.waitlistEntryId}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] border border-text-muted/30 text-text-muted transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:border-accent hover:text-accent disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {/* COPY: confirm met Marlon */}
                    {pending ? "Bezig" : "Wachtlijst verlaten"}
                  </button>
                </>
              )}

              {isBooked && (
                <>
                  {freeCancel && (
                    <p className="text-xs text-text-muted leading-relaxed">
                      {/* COPY: confirm met Marlon */}
                      Deze les heeft een nieuwe tijd. Tot de start annuleer je
                      kosteloos.
                    </p>
                  )}
                  {lateCancel && (
                    <p className="text-xs text-[color:var(--danger)] leading-relaxed">
                      {/* COPY: confirm met Marlon */}
                      De annuleringstermijn is voorbij. Annuleren kan, maar de
                      sessie telt wel mee.
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={doCancel}
                    disabled={pending || !session.bookingId}
                    className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] border border-text-muted/30 text-text-muted transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:border-accent hover:text-accent disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
                  >
                    {pending ? "Bezig" : "Annuleer sessie"}
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={onClose}
                className="text-xs text-text-muted hover:text-text transition-colors duration-300 py-2 cursor-pointer"
              >
                Terug naar rooster
              </button>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-5 items-baseline pb-5 border-b border-[color:var(--ink-500)]/60">
      <dt className="tmc-eyebrow">{label}</dt>
      <dd className="text-sm">{value}</dd>
    </div>
  );
}
