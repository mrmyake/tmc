import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendNotification } from "@/lib/ntfy";
import { fullName } from "@/lib/ntfy-signup";
import { bookingTimes } from "@/lib/member/booking-times";
import {
  runBookingPush,
  type BookingPushData,
  type BookingPushDeps,
  type BookingPushInput,
} from "./booking-push-core";

/**
 * Boekingspush (spec-last-minute-alerts.md, sectie "Boekingspush"): de
 * wrapper die de pure kern (booking-push-core.ts) aan Supabase en ntfy
 * koppelt. Aangeroepen direct naast notifyTrainerLastMinuteBooking: in
 * createBooking en bookGuest gepland met after() uit next/server (de push
 * begint met databasequeries en een losse promise mag Vercel na de respons
 * bevriezen), awaited in de bevestiging van een extra les. Throwt nooit en
 * blokkeert niets: een mislukte push draait de boeking niet terug.
 *
 * Configuratie: NTFY_BOOKINGS_TOPIC en NTFY_ACCESS_TOKEN. Ontbreekt een van
 * de twee, dan doet de wrapper niets (zelfde lijn als het deur-topic).
 */

type ClassTypeJoin = { name: string | null } | { name: string | null }[] | null;

function firstOf<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function env(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

interface ProfileRow {
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  email: string | null;
  is_test: boolean | null;
}

function buildDeps(): BookingPushDeps {
  return {
    env: {
      topic: env("NTFY_BOOKINGS_TOPIC"),
      hasToken: env("NTFY_ACCESS_TOKEN") !== null,
    },

    async loadBooking(source, participantId): Promise<BookingPushData | null> {
      try {
        const admin = createAdminClient();

        async function loadProfile(profileId: string): Promise<ProfileRow | null> {
          const { data } = await admin
            .from("profiles")
            .select("first_name, last_name, phone, email, is_test")
            .eq("id", profileId)
            .maybeSingle();
          return (data as ProfileRow | null) ?? null;
        }

        async function loadSession(sessionId: string) {
          const { data } = await admin
            .from("class_sessions")
            .select("start_at, end_at, pillar, class_type:class_types(name)")
            .eq("id", sessionId)
            .maybeSingle();
          return data as
            | { start_at: string; end_at: string; pillar: string | null; class_type: ClassTypeJoin }
            | null;
        }

        if (source === "guest") {
          const { data } = await admin
            .from("guest_bookings")
            .select("guest_name, guest_email, booked_by, session_id")
            .eq("id", participantId)
            .maybeSingle();
          const guest = data as
            | { guest_name: string | null; guest_email: string | null; booked_by: string; session_id: string }
            | null;
          if (!guest) return null;
          const [host, session] = await Promise.all([
            loadProfile(guest.booked_by),
            loadSession(guest.session_id),
          ]);
          if (!host || !session) return null;
          return {
            name: (guest.guest_name ?? "").trim(),
            phone: null,
            email: guest.guest_email ?? null,
            pillar: session.pillar,
            className: firstOf(session.class_type)?.name ?? null,
            startAt: session.start_at,
            endAt: session.end_at,
            isTest: host.is_test === true,
            hostName: fullName(host.first_name, host.last_name),
          };
        }

        const { data } = await admin
          .from("bookings")
          .select("profile_id, session_id, slot_start_at, slot_end_at")
          .eq("id", participantId)
          .maybeSingle();
        const booking = data as
          | {
              profile_id: string;
              session_id: string;
              slot_start_at: string | null;
              slot_end_at: string | null;
            }
          | null;
        if (!booking) return null;
        const [profile, session] = await Promise.all([
          loadProfile(booking.profile_id),
          loadSession(booking.session_id),
        ]);
        if (!profile || !session) return null;
        const times = bookingTimes(booking, session);
        return {
          name: fullName(profile.first_name, profile.last_name),
          phone: profile.phone ?? null,
          email: profile.email ?? null,
          pillar: session.pillar,
          className: firstOf(session.class_type)?.name ?? null,
          startAt: times.startAt,
          endAt: times.endAt,
          isTest: profile.is_test === true,
        };
      } catch (err) {
        console.warn("[booking-push] lookup mislukt", participantId, err);
        return null;
      }
    },

    send: (title, message, opts) =>
      // Standaardprioriteit; het topic komt altijd uit NTFY_BOOKINGS_TOPIC.
      sendNotification(title, message, "calendar", { topic: opts.topic, test: opts.test }),

    log: console,
  };
}

/**
 * Vanuit server actions binnen after() ge-awaited, zodat de respons niet
 * wacht en de functie blijft leven tot de push weg is; rechtstreeks awaited
 * vanuit de bevestiging van een extra les. Beide veilig: de functie throwt
 * nooit.
 */
export async function notifyBookingPush(input: BookingPushInput): Promise<void> {
  try {
    await runBookingPush(input, buildDeps());
  } catch (err) {
    console.warn("[booking-push] overgeslagen", input.participantId, err);
  }
}
