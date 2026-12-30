"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Undo2 } from "lucide-react";
import {
  loadParticipants,
  markAttendance,
  markGuestAttendance,
  markTrialAttendance,
  refundCredit,
  type AttendanceActionResult,
  type GuestRow,
  type ParticipantRow,
  type SessionSummary,
  type TrialRow,
} from "@/lib/admin/attendance-actions";
import type { SessionWaitlistRow } from "@/lib/admin/session-waitlist";
import { TrialBookingsBlock } from "./TrialBookingsBlock";
import { WaitlistBlock, type WaitlistAdded } from "./WaitlistBlock";
import { AttendanceCheckbox } from "./AttendanceCheckbox";
import { formatTimeRange, formatWeekdayDate } from "@/lib/format-date";

const CHECK_IN_TIME_FMT = new Intl.DateTimeFormat("nl-NL", {
  timeZone: "Europe/Amsterdam",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
import { PILLAR_LABELS, type Pillar } from "@/lib/member/plan-coverage";
import { StatusBadge, type SessionStatus } from "@/components/ui/StatusBadge";
import { AvatarBubble } from "./AvatarBubble";
import { PlanBadge } from "./PlanBadge";

type DirtyMap = Map<string, "attended" | "booked" | "no_show">;
type TrialDirtyMap = Map<string, "attended" | "paid" | "no_show">;

export interface AttendanceListProps {
  session: SessionSummary;
  initialParticipants: ParticipantRow[];
  /** Gasten van de sessie; apart van leden (ander aanwezigheidsmodel). */
  initialGuests?: GuestRow[];
  /** Proeflessen van de sessie (betaald en via code); afvinken via markTrialAttendance. */
  initialTrials?: TrialRow[];
  /**
   * Totale bezetting uit tmc.v_session_availability (loadParticipants);
   * dezelfde telling als het rooster. Bij selfFetch komt hij mee met de
   * deelnemers; tot die tijd geldt deze startwaarde.
   */
  initialTakenCount?: number;
  /**
   * Open wachtlijst (alleen admin, alleen geplande lessen in de toekomst).
   * Het blok verschijnt alleen als canRefund waar is; de trainerweergave
   * gebruikt dit component niet en krijgt de rijen ook niet.
   */
  initialWaitlist?: SessionWaitlistRow[];
  initialWaitlistFailed?: boolean;
  canRefund: boolean;
  embedded?: boolean;
  /**
   * When true, the component calls `loadParticipants` itself on mount and on
   * save. Useful inside the C2 sidepanel where the parent doesn't pre-fetch.
   */
  selfFetch?: boolean;
}

export function AttendanceList({
  session,
  initialParticipants,
  initialGuests = [],
  initialTrials = [],
  initialTakenCount = 0,
  initialWaitlist = [],
  initialWaitlistFailed = false,
  canRefund,
  embedded = false,
  selfFetch = false,
}: AttendanceListProps) {
  const [participants, setParticipants] =
    useState<ParticipantRow[]>(initialParticipants);
  const [guests, setGuests] = useState<GuestRow[]>(initialGuests);
  const [trials, setTrials] = useState<TrialRow[]>(initialTrials);
  const [takenCount, setTakenCount] = useState<number>(initialTakenCount);
  const [waitlist, setWaitlist] = useState<SessionWaitlistRow[]>(initialWaitlist);
  const [waitlistFailed, setWaitlistFailed] = useState<boolean>(initialWaitlistFailed);
  // Capaciteit als eigen state: toevoegen vanaf de wachtlijst kan een volle
  // les met een plek vergroten. Een nieuwe waarde van de server (na
  // router.refresh of een wijziging in het zijpaneel) wordt overgenomen.
  const [capacity, setCapacity] = useState<number | null>(session.capacity);
  const [serverCapacity, setServerCapacity] = useState<number | null>(session.capacity);
  if (serverCapacity !== session.capacity) {
    setServerCapacity(session.capacity);
    setCapacity(session.capacity);
  }
  const router = useRouter();
  // Afgesloten door de cron close-sessions (fase-2-checkin-model.md PR 4):
  // wie niet als no-show stond telt als aanwezig. Corrigeren kan altijd.
  // Bij selfFetch komt de waarde met de deelnemers mee (het roosterblok
  // kent closed_at niet).
  const [closedAt, setClosedAt] = useState<string | null>(session.closedAt);
  const [dirty, setDirty] = useState<DirtyMap>(new Map());
  const [guestDirty, setGuestDirty] = useState<DirtyMap>(new Map());
  const [trialDirty, setTrialDirty] = useState<TrialDirtyMap>(new Map());
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<
    { tone: "success" | "error"; text: string } | null
  >(null);
  const [refundFor, setRefundFor] = useState<ParticipantRow | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const refundDialogRef = useRef<HTMLDialogElement | null>(null);
  const [loading, setLoading] = useState(false);

  // When embedded in C2, the parent may pass empty initialParticipants and
  // ask us to self-fetch. Also refetch when session id changes.
  useEffect(() => {
    if (!selfFetch) return;
    let cancelled = false;
    setLoading(true);
    loadParticipants(session.id).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setParticipants(res.participants);
        setGuests(res.guests);
        setTrials(res.trials);
        setTakenCount(res.takenCount);
        setWaitlist(res.waitlist);
        setWaitlistFailed(res.waitlistFailed);
        setCapacity(res.session.capacity);
        setClosedAt(res.session.closedAt);
      } else {
        setMessage({ tone: "error", text: res.message });
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [selfFetch, session.id]);

  useEffect(() => {
    if (refundFor && refundDialogRef.current) {
      refundDialogRef.current.showModal();
    }
  }, [refundFor]);

  const closed = Boolean(closedAt);

  // "Totaal" is de bezetting uit de view (zelfde getal als het rooster);
  // aanwezig en no-show tellen leden, gasten en proeflessen samen.
  const stats = useMemo(() => {
    const active = participants.filter((p) => p.status !== "cancelled");
    const attendedMembers = active.filter((p) => {
      const next = dirty.get(p.bookingId) ?? p.status;
      return next === "attended";
    }).length;
    const noShowMembers = active.filter((p) => {
      const next = dirty.get(p.bookingId) ?? p.status;
      return next === "no_show";
    }).length;
    const attendedGuests = guests.filter(
      (g) => (guestDirty.get(g.guestBookingId) ?? g.status) === "attended",
    ).length;
    const noShowGuests = guests.filter(
      (g) => (guestDirty.get(g.guestBookingId) ?? g.status) === "no_show",
    ).length;
    const attendedTrials = trials.filter(
      (t) => (trialDirty.get(t.trialBookingId) ?? t.status) === "attended",
    ).length;
    const noShowTrials = trials.filter(
      (t) => (trialDirty.get(t.trialBookingId) ?? t.status) === "no_show",
    ).length;
    return {
      total: takenCount,
      attended: attendedMembers + attendedGuests + attendedTrials,
      noShow: noShowMembers + noShowGuests + noShowTrials,
    };
  }, [participants, dirty, guests, guestDirty, trials, trialDirty, takenCount]);

  function currentStatus(p: ParticipantRow): AttendanceStatus {
    return dirty.get(p.bookingId) ?? p.status;
  }

  function toggleAttended(p: ParticipantRow) {
    if (p.status === "cancelled") return;
    const next = currentStatus(p) === "attended" ? "booked" : "attended";
    const copy = new Map(dirty);
    if (next === p.status) copy.delete(p.bookingId);
    else copy.set(p.bookingId, next);
    setDirty(copy);
  }

  function markNoShow(p: ParticipantRow) {
    if (p.status === "cancelled") return;
    const next = currentStatus(p) === "no_show" ? "booked" : "no_show";
    const copy = new Map(dirty);
    if (next === p.status) copy.delete(p.bookingId);
    else copy.set(p.bookingId, next);
    setDirty(copy);
  }

  function currentGuestStatus(g: GuestRow): AttendanceStatus {
    return guestDirty.get(g.guestBookingId) ?? g.status;
  }

  function toggleGuestAttended(g: GuestRow) {
    if (g.status === "cancelled") return;
    const next =
      currentGuestStatus(g) === "attended" ? "booked" : "attended";
    const copy = new Map(guestDirty);
    if (next === g.status) copy.delete(g.guestBookingId);
    else copy.set(g.guestBookingId, next);
    setGuestDirty(copy);
  }

  function markGuestNoShow(g: GuestRow) {
    if (g.status === "cancelled") return;
    const next = currentGuestStatus(g) === "no_show" ? "booked" : "no_show";
    const copy = new Map(guestDirty);
    if (next === g.status) copy.delete(g.guestBookingId);
    else copy.set(g.guestBookingId, next);
    setGuestDirty(copy);
  }

  function currentTrialStatus(t: TrialRow): TrialRow["status"] {
    return trialDirty.get(t.trialBookingId) ?? t.status;
  }

  function trialSettable(t: TrialRow): boolean {
    return t.status === "paid" || t.status === "attended" || t.status === "no_show";
  }

  function toggleTrialAttended(t: TrialRow) {
    if (!trialSettable(t)) return;
    const next = currentTrialStatus(t) === "attended" ? "paid" : "attended";
    const copy = new Map(trialDirty);
    if (next === t.status) copy.delete(t.trialBookingId);
    else copy.set(t.trialBookingId, next);
    setTrialDirty(copy);
  }

  function toggleTrialNoShow(t: TrialRow) {
    if (!trialSettable(t)) return;
    const next = currentTrialStatus(t) === "no_show" ? "paid" : "no_show";
    const copy = new Map(trialDirty);
    if (next === t.status) copy.delete(t.trialBookingId);
    else copy.set(t.trialBookingId, next);
    setTrialDirty(copy);
  }

  function save() {
    if (dirty.size === 0 && guestDirty.size === 0 && trialDirty.size === 0) {
      setMessage({ tone: "success", text: "Geen wijzigingen." });
      return;
    }
    setMessage(null);
    const payload = Array.from(dirty.entries()).map(([bookingId, status]) => ({
      bookingId,
      status,
    }));
    const guestPayload = Array.from(guestDirty.entries()).map(
      ([guestBookingId, status]) => ({ guestBookingId, status }),
    );
    const trialPayload = Array.from(trialDirty.entries()).map(
      ([trialBookingId, status]) => ({ trialBookingId, status }),
    );
    startTransition(async () => {
      // Drie bronnen, drie actions: leden via markAttendance
      // (check_ins/attended_at/strikes), gasten via markGuestAttendance
      // (guest_bookings.status), proeflessen via markTrialAttendance
      // (trial_bookings.status). Eerste fout wint als melding.
      let failed: AttendanceActionResult | null = null;

      if (payload.length > 0) {
        const res = await markAttendance(session.id, payload);
        if (res.ok) {
          setParticipants((prev) =>
            prev.map((p) => {
              const next = dirty.get(p.bookingId);
              if (!next) return p;
              return {
                ...p,
                status: next,
                attendedAt:
                  next === "attended"
                    ? new Date().toISOString()
                    : next === "booked"
                      ? null
                      : p.attendedAt,
              };
            }),
          );
          setDirty(new Map());
        } else {
          failed = res;
        }
      }

      if (guestPayload.length > 0) {
        const res = await markGuestAttendance(session.id, guestPayload);
        if (res.ok) {
          setGuests((prev) =>
            prev.map((g) => {
              const next = guestDirty.get(g.guestBookingId);
              return next ? { ...g, status: next } : g;
            }),
          );
          setGuestDirty(new Map());
        } else {
          failed = failed ?? res;
        }
      }

      if (trialPayload.length > 0) {
        const res = await markTrialAttendance(session.id, trialPayload);
        if (res.ok) {
          setTrials((prev) =>
            prev.map((t) => {
              const next = trialDirty.get(t.trialBookingId);
              return next ? { ...t, status: next } : t;
            }),
          );
          setTrialDirty(new Map());
        } else {
          failed = failed ?? res;
        }
      }

      reflect(failed ?? { ok: true, message: "Aanwezigheid opgeslagen." });
    });
  }

  function reflect(res: AttendanceActionResult) {
    setMessage({ tone: res.ok ? "success" : "error", text: res.message });
  }

  // Toegevoegd vanaf de wachtlijst: lijst, totaal, capaciteit en wachtlijst
  // verversen uit de respons. De dirty-maps blijven staan (ze hangen aan
  // bookingId), dus niet-opgeslagen vinkjes gaan niet verloren.
  // router.refresh() werkt de serverprops bij: het lesblok, het tablabel en
  // de capaciteit in het rooster-zijpaneel.
  function handleWaitlistAdded(res: WaitlistAdded, row: SessionWaitlistRow) {
    if (res.fresh) {
      setParticipants(res.participants);
      setTakenCount(res.takenCount);
      setCapacity(res.capacity);
      setWaitlist(res.waitlist);
      setWaitlistFailed(res.waitlistFailed);
    } else {
      setWaitlist((prev) => prev.filter((w) => w.entryId !== row.entryId));
    }
    const name = `${row.firstName} ${row.lastName}`.trim();
    setMessage({
      tone: "success",
      // COPY: confirm met Marlon
      text: `${name || "Het lid"} staat in de les.`,
    });
    router.refresh();
  }

  function openRefund(p: ParticipantRow) {
    setRefundReason("");
    setRefundFor(p);
  }

  function closeRefund() {
    refundDialogRef.current?.close();
    setRefundFor(null);
  }

  function confirmRefund() {
    if (!refundFor) return;
    const target = refundFor;
    startTransition(async () => {
      const res = await refundCredit(target.bookingId, refundReason);
      reflect(res);
      if (res.ok) {
        setParticipants((prev) =>
          prev.map((p) =>
            p.bookingId === target.bookingId
              ? {
                  ...p,
                  creditsUsed: 0,
                  creditsRemaining:
                    (p.creditsRemaining ?? 0) + (target.creditsUsed ?? 0),
                }
              : p,
          ),
        );
        closeRefund();
      }
    });
  }

  function exportCsv() {
    const headers = [
      "Naam",
      "Abonnement",
      "Status",
      "Geboekt op",
      "Aanwezig sinds",
      "Credits gebruikt",
    ];
    const rows = participants.map((p) => [
      `${p.firstName} ${p.lastName}`.trim(),
      p.planType ?? "drop-in",
      currentStatus(p),
      p.bookedAt,
      p.attendedAt ?? "",
      String(p.creditsUsed ?? 0),
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `deelnemers-${session.id.slice(0, 8)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const active = participants.filter((p) => p.status !== "cancelled");
  const cancelled = participants.filter((p) => p.status === "cancelled");
  const activeGuests = guests.filter((g) => g.status !== "cancelled");
  const cancelledGuests = guests.filter((g) => g.status === "cancelled");
  const activeTrials = trials.filter((t) => t.status !== "cancelled");
  const dirtyCount = dirty.size + guestDirty.size + trialDirty.size;

  const paddingClass = embedded ? "" : "px-6 md:px-10 lg:px-12 py-10 md:py-14";

  return (
    <div className={paddingClass}>
      {!embedded && (
        <header className="mb-10">
          <span className="tmc-eyebrow tmc-eyebrow--accent block mb-4">
            Deelnemers
          </span>
          <h1 className="font-[family-name:var(--font-playfair)] text-4xl md:text-6xl text-text leading-[1.02] tracking-[-0.02em] mb-4">
            {session.classTypeName}
          </h1>
          <p className="text-text-muted text-base md:text-lg">
            {formatWeekdayDate(new Date(session.startAt))} ·{" "}
            {formatTimeRange(new Date(session.startAt), new Date(session.endAt))}{" "}
            · {session.trainerName} ·{" "}
            {PILLAR_LABELS[session.pillar as Pillar] ?? session.pillar}
          </p>
        </header>
      )}

      {/* Summary strip */}
      <div className="flex flex-wrap items-center gap-x-8 gap-y-3 mb-6 pb-6 border-b border-[color:var(--ink-500)]/60">
        <SummaryStat
          label="Totaal"
          value={
            capacity === null
              ? String(stats.total)
              : `${stats.total}/${capacity}`
          }
        />
        {closed ? (
          <SummaryStat label="Aanwezig" value={String(stats.attended)} tone="success" />
        ) : (
          // COPY: confirm met Marlon
          <SummaryStat label="Verwacht" value={String(Math.max(0, stats.total - stats.noShow))} />
        )}
        <SummaryStat label="No-show" value={String(stats.noShow)} tone="danger" />
        {canRefund && waitlist.length > 0 && (
          // Eigen teller: de wachtlijst telt nooit mee in Totaal.
          // COPY: confirm met Marlon
          <SummaryStat label="Wachtlijst" value={String(waitlist.length)} tone="accent" />
        )}
        <div className="ml-auto flex items-center gap-3">
          {canRefund && active.length > 0 && (
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.18em] text-text-muted transition-colors duration-300 hover:text-accent cursor-pointer"
            >
              <Download size={14} strokeWidth={1.5} />
              Export CSV
            </button>
          )}
        </div>
      </div>

      {session.status !== "cancelled" && (
        <p
          role="note"
          className={`mb-6 text-sm leading-relaxed ${
            closed ? "text-[color:var(--success)]" : "text-text-muted"
          }`}
        >
          {/* COPY: confirm met Marlon */}
          {closed
            ? "Afgesloten. Corrigeren kan altijd."
            : "Tik op wie er niet is. De rest telt na de les automatisch als aanwezig."}
        </p>
      )}

      {loading && (
        <div className="flex flex-col gap-2 mb-6">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              aria-hidden
              className="h-16 bg-bg-elevated border border-[color:var(--ink-500)]/60 animate-pulse"
            />
          ))}
        </div>
      )}

      {!loading &&
        active.length === 0 &&
        activeGuests.length === 0 &&
        activeTrials.length === 0 && (
          <p className="text-text-muted text-sm py-8">
            Nog geen boekingen voor deze sessie.
          </p>
        )}

      {!loading && active.length > 0 && (
        <ul className="flex flex-col divide-y divide-[color:var(--ink-500)]/60 mb-8">
          {active.map((p) => (
            <li
              key={p.bookingId}
              className="flex flex-wrap items-center gap-4 py-5"
            >
              <AvatarBubble
                firstName={p.firstName}
                lastName={p.lastName}
                avatarUrl={p.avatarUrl}
              />
              <div className="flex-1 min-w-0">
                <p className="text-text text-sm font-medium truncate">
                  {p.firstName} {p.lastName}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <PlanBadge
                    planType={p.planType}
                    planVariant={p.planVariant}
                  />
                  {currentStatus(p) !== "booked" && (
                    <StatusBadge
                      status={currentStatus(p) as SessionStatus}
                    />
                  )}
                  {p.checkedInAt && p.checkInMethod !== "auto_close" && (
                    <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--success)]">
                      Ingecheckt{" "}
                      {CHECK_IN_TIME_FMT.format(new Date(p.checkedInAt))}
                    </span>
                  )}
                  {p.creditsUsed > 0 && (
                    <span className="text-[10px] uppercase tracking-[0.18em] text-text-muted">
                      1 credit gebruikt
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <AttendanceCheckbox
                  id={`att-${p.bookingId}`}
                  label="Aanwezig"
                  checked={currentStatus(p) === "attended"}
                  onChange={() => toggleAttended(p)}
                  disabled={pending}
                />
                <AttendanceCheckbox
                  id={`ns-${p.bookingId}`}
                  label="No-show"
                  tone="danger"
                  checked={currentStatus(p) === "no_show"}
                  onChange={() => markNoShow(p)}
                  disabled={pending}
                />
                {canRefund && (
                  <button
                    type="button"
                    onClick={() => openRefund(p)}
                    disabled={p.creditsUsed === 0 || !p.membershipId || pending}
                    title={
                      p.creditsUsed === 0
                        ? "Geen credits gebruikt"
                        : "Credit terugzetten"
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-[11px] font-medium uppercase tracking-[0.16em] border border-text-muted/30 text-text-muted transition-colors duration-300 hover:border-accent hover:text-accent disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Undo2 size={12} strokeWidth={1.8} />
                    Credit
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Gasten: apart blok met eigen markering. Aanwezigheid leeft in
          guest_bookings.status, dus eigen toggles via markGuestAttendance. */}
      {!loading && activeGuests.length > 0 && (
        <div className="mb-8">
          <span className="tmc-eyebrow block mb-4">
            {/* COPY: confirm met Marlon */}
            Gasten ({activeGuests.length})
          </span>
          <ul className="flex flex-col divide-y divide-[color:var(--ink-500)]/60">
            {activeGuests.map((g) => (
              <li
                key={g.guestBookingId}
                className="flex flex-wrap items-center gap-4 py-5"
              >
                <AvatarBubble
                  firstName={g.guestName.split(" ")[0] ?? g.guestName}
                  lastName={g.guestName.split(" ").slice(1).join(" ")}
                  avatarUrl={null}
                />
                <div className="flex-1 min-w-0">
                  <p className="text-text text-sm font-medium truncate">
                    {g.guestName}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="text-[10px] font-medium uppercase tracking-[0.18em] text-accent border border-accent/40 px-2 py-0.5">
                      {/* COPY: confirm met Marlon */}
                      Gast
                    </span>
                    <span className="text-xs text-text-muted">
                      {/* COPY: confirm met Marlon */}
                      gast van {g.invitedByName}
                    </span>
                    {currentGuestStatus(g) !== "booked" && (
                      <StatusBadge
                        status={currentGuestStatus(g) as SessionStatus}
                      />
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <AttendanceCheckbox
                    id={`gatt-${g.guestBookingId}`}
                    label="Aanwezig"
                    checked={currentGuestStatus(g) === "attended"}
                    onChange={() => toggleGuestAttended(g)}
                    disabled={pending}
                  />
                  <AttendanceCheckbox
                    id={`gns-${g.guestBookingId}`}
                    label="No-show"
                    tone="danger"
                    checked={currentGuestStatus(g) === "no_show"}
                    onChange={() => markGuestNoShow(g)}
                    disabled={pending}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Proeflessen: zelfde rijstijl, afvinken via de dirty-map hier
          (markTrialAttendance bij opslaan). Annuleren en de terugbetaling
          opnieuw indienen alleen voor admins (canRefund). */}
      {!loading && (
        <TrialBookingsBlock
          trials={trials}
          sessionId={session.id}
          canManage={canRefund}
          currentStatus={currentTrialStatus}
          onToggleAttended={toggleTrialAttended}
          onToggleNoShow={toggleTrialNoShow}
          disabled={pending}
        />
      )}

      {/* Wachtlijst: onder deelnemers, gasten en proeflessen, boven de
          geannuleerde blokken. Alleen voor admins; verborgen bij nul. */}
      {!loading && canRefund && (
        <WaitlistBlock
          rows={waitlist}
          failed={waitlistFailed}
          disabled={pending}
          onAdded={handleWaitlistAdded}
        />
      )}

      {cancelledGuests.length > 0 && (
        <details className="mb-8">
          <summary className="tmc-eyebrow cursor-pointer text-text-muted hover:text-text transition-colors">
            {/* COPY: confirm met Marlon */}
            Geannuleerde gasten ({cancelledGuests.length})
          </summary>
          <ul className="mt-4 flex flex-col divide-y divide-[color:var(--ink-500)]/40">
            {cancelledGuests.map((g) => (
              <li
                key={g.guestBookingId}
                className="flex items-center gap-4 py-3 opacity-60"
              >
                <span className="text-sm text-text-muted">{g.guestName}</span>
                <span className="text-xs text-text-muted">
                  {/* COPY: confirm met Marlon */}
                  gast van {g.invitedByName}
                </span>
                <span className="ml-auto">
                  <StatusBadge status="cancelled" />
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {cancelled.length > 0 && (
        <details className="mb-8">
          <summary className="tmc-eyebrow cursor-pointer text-text-muted hover:text-text transition-colors">
            Geannuleerde boekingen ({cancelled.length})
          </summary>
          <ul className="mt-4 flex flex-col divide-y divide-[color:var(--ink-500)]/40">
            {cancelled.map((p) => (
              <li
                key={p.bookingId}
                className="flex items-center gap-4 py-3 opacity-60"
              >
                <AvatarBubble
                  firstName={p.firstName}
                  lastName={p.lastName}
                  avatarUrl={p.avatarUrl}
                  size={32}
                />
                <span className="text-sm text-text-muted">
                  {p.firstName} {p.lastName}
                </span>
                <span className="ml-auto">
                  <StatusBadge status="cancelled" />
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Footer actions */}
      <div className="flex flex-col sm:flex-row gap-3 pt-6 border-t border-[color:var(--ink-500)]/60">
        <button
          type="button"
          onClick={save}
          disabled={pending || dirtyCount === 0}
          className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:bg-accent-hover hover:border-accent-hover active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
        >
          {pending && dirtyCount > 0
            ? "Bezig"
            : dirtyCount === 0
              ? "Opgeslagen"
              : `Opslaan (${dirtyCount})`}
        </button>
      </div>

      {message && (
        <p
          role={message.tone === "success" ? "status" : "alert"}
          className={`mt-5 text-sm ${
            message.tone === "success"
              ? "text-[color:var(--success)]"
              : "text-[color:var(--danger)]"
          }`}
        >
          {message.text}
        </p>
      )}

      {/* Refund dialog */}
      {canRefund && refundFor && (
        <dialog
          ref={refundDialogRef}
          onClose={closeRefund}
          className="m-auto bg-bg border border-[color:var(--ink-500)] text-text p-8 w-[min(92vw,480px)] backdrop:bg-bg/55 backdrop:backdrop-blur-sm"
        >
          <h3 className="font-[family-name:var(--font-playfair)] text-2xl md:text-3xl tracking-[-0.01em] mb-2">
            Credit terugzetten
          </h3>
          <p className="text-text-muted text-sm mb-6">
            Voor {refundFor.firstName} {refundFor.lastName}. De credit wordt
            toegevoegd aan het lopende abonnement.
          </p>
          <label className="flex flex-col gap-2 mb-6">
            <span className="tmc-eyebrow">Reden (verplicht)</span>
            <textarea
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              rows={3}
              placeholder="Bv. trainer ziek, technisch probleem in studio"
              className="bg-bg border border-[color:var(--ink-500)] px-4 py-3 text-sm text-text focus:outline-none focus:border-accent resize-none"
            />
          </label>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={closeRefund}
              className="text-xs font-medium uppercase tracking-[0.18em] text-text-muted hover:text-text transition-colors px-5 py-3 cursor-pointer"
            >
              Annuleren
            </button>
            <button
              type="button"
              onClick={confirmRefund}
              disabled={pending || !refundReason.trim()}
              className="inline-flex items-center justify-center px-7 py-3.5 text-xs font-medium uppercase tracking-[0.18em] bg-accent text-bg border border-accent transition-all duration-500 ease-[cubic-bezier(0.2,0.7,0.1,1)] hover:bg-accent-hover hover:border-accent-hover active:scale-[0.99] disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
            >
              {pending ? "Bezig" : "Bevestig"}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}

type AttendanceStatus = "booked" | "attended" | "no_show" | "cancelled";

function SummaryStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "success" | "danger" | "accent";
}) {
  const valueClass =
    tone === "success"
      ? "text-[color:var(--success)]"
      : tone === "danger"
        ? "text-[color:var(--danger)]"
        : tone === "accent"
          ? "text-accent"
          : "text-text";
  return (
    <div className="flex flex-col">
      <span className="tmc-eyebrow">{label}</span>
      <span
        className={`font-[family-name:var(--font-playfair)] text-2xl mt-1 leading-none ${valueClass}`}
      >
        {value}
      </span>
    </div>
  );
}
