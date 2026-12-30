import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail } from "@/lib/email";
import BookingConfirmation from "@/emails/booking_confirmation";
import { formatRelativeWhen, formatTimeRange } from "@/lib/format-date";
import { bookingTimes } from "./booking-times";

/**
 * Bevestigingsmail van een boeking op een les of een vrij-trainen-slot.
 * Verhuisd uit booking-actions.ts zodat ook de admin-wachtlijst
 * (src/lib/admin/waitlist-actions.ts) dezelfde mail stuurt; de inhoud is
 * ongewijzigd. Throwt nooit: een mailfout mag een boeking niet laten
 * mislukken.
 */

function siteUrl(): string {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://www.themovementclub.nl";
}

/** Fire-and-forget booking-confirmation email. Never blocks the action. */
export async function sendBookingConfirmationEmail(args: {
  profileId: string;
  sessionId: string;
  /** Vrij trainen: het geboekte slot is de tijd in de mail. */
  slotStartAt?: string | null;
  slotEndAt?: string | null;
}): Promise<void> {
  try {
    const admin = createAdminClient();
    const [profileRes, sessionRes] = await Promise.all([
      admin
        .from("profiles")
        .select("first_name, email")
        .eq("id", args.profileId)
        .maybeSingle(),
      admin
        .from("class_sessions")
        .select(
          `start_at, end_at,
           class_type:class_types(name),
           trainer:trainers(display_name)`,
        )
        .eq("id", args.sessionId)
        .maybeSingle(),
    ]);
    const profile = profileRes.data;
    const sessionRow = sessionRes.data;
    if (!profile?.email || !sessionRow) return;

    type Ref<T> = T | T[] | null;
    const ct = (Array.isArray(sessionRow.class_type)
      ? sessionRow.class_type[0]
      : sessionRow.class_type) as { name: string | null } | null;
    const tr = (Array.isArray(sessionRow.trainer)
      ? sessionRow.trainer[0]
      : sessionRow.trainer) as { display_name: string | null } | null;
    void (0 as unknown as Ref<never>);

    const times = bookingTimes(
      { slot_start_at: args.slotStartAt, slot_end_at: args.slotEndAt },
      sessionRow,
    );
    const start = new Date(times.startAt);
    const end = new Date(times.endAt);
    const whenLabel = `${formatRelativeWhen(start).replace(/\s·\s.*/, "")} · ${formatTimeRange(start, end)}`;

    await sendEmail({
      to: profile.email,
      toName: profile.first_name ?? undefined,
      subject: `Bevestigd: ${ct?.name ?? "Sessie"} ${whenLabel}`,
      react: BookingConfirmation({
        firstName: profile.first_name ?? "",
        className: ct?.name ?? "Sessie",
        trainerName: tr?.display_name ?? "je coach",
        whenLabel,
        siteUrl: siteUrl(),
      }),
    });
  } catch (err) {
    console.error("[booking-confirmation email] skipped", err);
  }
}
