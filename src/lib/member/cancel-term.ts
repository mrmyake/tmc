import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cancelTermSentence } from "./cancel-copy";

/**
 * De zin over de annuleringstermijn voor de boekingsbevestiging, met de
 * termijnen uit tmc.booking_settings (cancellation_window_hours voor een
 * groepsles, vrij_trainen_cancel_window_minutes voor vrij trainen). Throwt
 * nooit; bij een fout null, en dan laat de mail de zin weg in plaats van een
 * verkeerd getal te noemen.
 */
export async function loadCancelTermLabel(
  admin: SupabaseClient,
  pillar: string | null | undefined,
): Promise<string | null> {
  try {
    const { data, error } = await admin
      .from("booking_settings")
      .select("cancellation_window_hours, vrij_trainen_cancel_window_minutes")
      .limit(1)
      .maybeSingle();
    if (error || !data) {
      console.warn("[cancel-term] booking_settings niet gelezen", error?.message ?? "geen rij");
      return null;
    }
    const row = data as {
      cancellation_window_hours: number | null;
      vrij_trainen_cancel_window_minutes: number | null;
    };
    return cancelTermSentence({
      pillar,
      cancellationWindowHours: row.cancellation_window_hours,
      vrijTrainenCancelWindowMinutes: row.vrij_trainen_cancel_window_minutes,
    });
  } catch (err) {
    console.warn("[cancel-term] booking_settings niet gelezen", err);
    return null;
  }
}
