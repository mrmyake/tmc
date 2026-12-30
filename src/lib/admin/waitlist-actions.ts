"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "./require-admin";
import { loadParticipants, type ParticipantRow } from "./attendance-actions";
import { sendBookingConfirmationEmail } from "@/lib/member/booking-confirmation-email";
import { notifyTrainerLastMinuteBooking } from "@/lib/alerts/last-minute-trainer";
import {
  toWaitlistPreview,
  waitlistRefusalMessage,
  type SessionWaitlistRow,
  type WaitlistPreviewData,
} from "./session-waitlist";

/**
 * Wachtlijst in de admin (spec-community-growth.md, sectie Wachtlijst): een
 * admin schrijft een wachtend lid in op de les. De regels staan in
 * tmc.admin_book_from_waitlist (migratie 20261230120000); hier de gate, de
 * RPC als de ingelogde gebruiker (auth.uid() is de gate in de database), en
 * na een geslaagde boeking de bevestigingsmail en de last-minute melding aan
 * de trainer. Het event booking.created komt uit de RPC en wordt hier niet
 * nogmaals geschreven. Geen boekingspush: de admin doet het zelf.
 */

type RpcResult = {
  ok?: boolean;
  reason?: string;
  booking_id?: string;
  session_id?: string;
  profile_id?: string;
  capacity?: number | null;
  capacity_raised?: boolean;
  occupancy?: number | null;
  capacity_full?: boolean | null;
  new_capacity?: number | null;
  credits_used?: number | null;
  ahead_count?: number | null;
  has_reservation?: boolean | null;
};

export type WaitlistPreviewResult =
  | { ok: true; preview: WaitlistPreviewData }
  | { ok: false; reason: string; message: string };

export type AddFromWaitlistResult =
  | {
      ok: true;
      bookingId: string;
      /** Capaciteit van de les na het toevoegen (NULL betekent onbeperkt). */
      capacity: number | null;
      capacityRaised: boolean;
      /**
       * De verse lijst hieronder is geladen. False als het herladen na de
       * boeking mislukte: de boeking staat er dan wel, en de client ververst
       * de pagina in plaats van de lijst te vervangen.
       */
      fresh: boolean;
      /** Verse lijst, zodat de client niets zelf hoeft bij te rekenen. */
      participants: ParticipantRow[];
      waitlist: SessionWaitlistRow[];
      waitlistFailed: boolean;
      takenCount: number;
    }
  | {
      ok: false;
      reason: string;
      message: string;
      /** Bij capacity_full: de nieuwe stand, om opnieuw akkoord te vragen. */
      preview?: WaitlistPreviewData;
    };

function refusal(reason: string): { ok: false; reason: string; message: string } {
  return { ok: false, reason, message: waitlistRefusalMessage(reason) };
}

/**
 * Roept de RPC aan als de ingelogde admin. Een fout van PostgREST (ook: de
 * functie bestaat nog niet, in het venster tussen merge en db push) wordt
 * een nette weigering in plaats van een exception.
 */
async function callRpc(
  entryId: string,
  commit: boolean,
  allowCapacityRaise: boolean,
): Promise<{ ok: true; data: RpcResult } | { ok: false; reason: string }> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("admin_book_from_waitlist", {
      p_entry_id: entryId,
      p_commit: commit,
      p_allow_capacity_raise: allowCapacityRaise,
    });
    if (error) {
      console.error("[admin_book_from_waitlist] rpc failed", error);
      if (error.code === "42501") return { ok: false, reason: "unauthorized" };
      return { ok: false, reason: "unavailable" };
    }
    if (!data || typeof data !== "object") return { ok: false, reason: "unavailable" };
    return { ok: true, data: data as RpcResult };
  } catch (err) {
    console.error("[admin_book_from_waitlist] rpc threw", err);
    return { ok: false, reason: "unavailable" };
  }
}

/** Preview voor het bevestigvenster: schrijft niets. */
export async function previewWaitlistBooking(
  entryId: string,
): Promise<WaitlistPreviewResult> {
  if (!entryId) return refusal("entry_not_found");
  const auth = await requireAdmin();
  if (!auth.ok) return refusal("unauthorized");

  const res = await callRpc(entryId, false, false);
  if (!res.ok) return refusal(res.reason);
  if (!res.data.ok) return refusal(res.data.reason ?? "unknown");
  return { ok: true, preview: toWaitlistPreview(res.data) };
}

/**
 * Schrijft het lid in. `allowCapacityRaise` is het expliciete akkoord uit het
 * bevestigvenster om een volle les met een plek te vergroten; zonder dat
 * akkoord weigert de RPC een volle les met capacity_full en de nieuwe stand.
 */
export async function addFromWaitlist(
  entryId: string,
  allowCapacityRaise: boolean,
): Promise<AddFromWaitlistResult> {
  if (!entryId) return refusal("entry_not_found");
  const auth = await requireAdmin();
  if (!auth.ok) return refusal("unauthorized");

  const res = await callRpc(entryId, true, allowCapacityRaise === true);
  if (!res.ok) return refusal(res.reason);
  const data = res.data;
  if (!data.ok) {
    const reason = data.reason ?? "unknown";
    return reason === "capacity_full"
      ? { ...refusal(reason), preview: toWaitlistPreview(data) }
      : refusal(reason);
  }

  const bookingId = data.booking_id ?? "";
  const sessionId = data.session_id ?? "";
  const profileId = data.profile_id ?? "";

  // Mail en trainersmelding na de respons. Beide helpers vangen hun eigen
  // fouten af; een mailfout laat de boeking nooit mislukken.
  if (bookingId && sessionId && profileId) {
    after(async () => {
      await sendBookingConfirmationEmail({ profileId, sessionId });
      await notifyTrainerLastMinuteBooking({
        sessionId,
        source: "waitlist",
        participantId: bookingId,
      });
    });
  }

  revalidatePath("/app/admin");
  revalidatePath("/app/admin/rooster");
  revalidatePath(`/app/admin/sessies/${sessionId}`);
  revalidatePath(`/app/trainer/sessies/${sessionId}`);
  revalidatePath("/kiosk");
  revalidatePath("/app/rooster");
  revalidatePath("/app/boekingen");

  // Dezelfde rijvorm als de lijst zelf. Lukt het herladen niet, dan staat de
  // boeking er wel; de client ververst dan de pagina.
  const list = await loadParticipants(sessionId);
  return {
    ok: true,
    bookingId,
    capacity: list.ok ? list.session.capacity : (data.capacity ?? null),
    capacityRaised: data.capacity_raised === true,
    fresh: list.ok,
    participants: list.ok ? list.participants : [],
    waitlist: list.ok ? list.waitlist : [],
    waitlistFailed: list.ok ? list.waitlistFailed : true,
    takenCount: list.ok ? list.takenCount : 0,
  };
}
