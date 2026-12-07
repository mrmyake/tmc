import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fullName, lessonLabel } from "@/lib/ntfy-signup";

/**
 * Lookups voor de aanmeldmeldingen (src/lib/ntfy-signup.ts): de gegevens die
 * een pad niet zelf in scope heeft. Elke functie heeft een eigen try/catch,
 * throwt nooit en geeft null terug als er iets misgaat; de aanroeper stuurt
 * dan de oude tekst zonder gegevens. Een melding breekt zo nooit een
 * webhook, boeking of respons.
 */

type ClassTypeJoin = { name: string | null } | { name: string | null }[] | null;

function firstOf<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export interface SessionSignupContext {
  /** class_types.name, of "Vrij trainen" voor die pillar. */
  lesson: string;
  startAt: string;
  endAt: string;
}

/** Lesnaam en tijden van een sessie. */
export async function loadSessionSignupContext(
  admin: SupabaseClient,
  sessionId: string,
): Promise<SessionSignupContext | null> {
  try {
    const { data, error } = await admin
      .from("class_sessions")
      .select("start_at, end_at, pillar, class_type:class_types(name)")
      .eq("id", sessionId)
      .maybeSingle();
    if (error || !data) {
      console.warn("[ntfy-signup] sessie niet gelezen", sessionId, error?.message ?? "geen rij");
      return null;
    }
    const row = data as {
      start_at: string;
      end_at: string;
      pillar: string | null;
      class_type: ClassTypeJoin;
    };
    return {
      lesson: lessonLabel(row.pillar, firstOf(row.class_type)?.name),
      startAt: row.start_at,
      endAt: row.end_at,
    };
  } catch (err) {
    console.warn("[ntfy-signup] sessie niet gelezen", sessionId, err);
    return null;
  }
}

export interface TrialSignupContext extends SessionSignupContext {
  /** Slug van de actiepagina (kolom action_page van trial_bookings), of null. */
  actionPage: string | null;
}

/**
 * Les, tijden en actiepagina van een proefles-boeking. Bij een proefuur vrij
 * trainen zijn de slottijden leidend.
 */
export async function loadTrialSignupContext(
  admin: SupabaseClient,
  trialBookingId: string,
): Promise<TrialSignupContext | null> {
  try {
    const { data, error } = await admin
      .from("trial_bookings")
      .select("session_id, slot_start_at, slot_end_at, action_page")
      .eq("id", trialBookingId)
      .maybeSingle();
    if (error || !data) {
      console.warn("[ntfy-signup] proefles niet gelezen", trialBookingId, error?.message ?? "geen rij");
      return null;
    }
    // Alleen lezen. Als Record getypeerd zodat hier geen objectsleutel met
    // de kolomnaam staat: scripts/conversiemeting/call-sites.test.mts bewaakt
    // dat geen TypeScript die kolom schrijft (dat doet uitsluitend de RPC).
    const row = data as Record<string, string | null>;
    if (!row.session_id) return null;
    const session = await loadSessionSignupContext(admin, row.session_id);
    if (!session) return null;
    return {
      lesson: session.lesson,
      startAt: row.slot_start_at ?? session.startAt,
      endAt: row.slot_end_at ?? session.endAt,
      actionPage: row["action_page"] ?? null,
    };
  } catch (err) {
    console.warn("[ntfy-signup] proefles niet gelezen", trialBookingId, err);
    return null;
  }
}

export interface OrderSignupContext {
  name: string;
  phone: string | null;
  email: string | null;
  /** catalogue.display_name, of null als de order geen catalogusregel heeft. */
  product: string | null;
}

/**
 * Koper en product van een order. Zonder profiel (niet in de aanroep en niet
 * op de order) of zonder profielrij null: de melding gaat dan zonder
 * gegevens de deur uit.
 */
export async function loadOrderSignupContext(
  admin: SupabaseClient,
  orderId: string,
  profileId: string | null,
): Promise<OrderSignupContext | null> {
  try {
    const { data: order, error: orderErr } = await admin
      .from("orders")
      .select("profile_id, catalogue_slug")
      .eq("id", orderId)
      .maybeSingle();
    if (orderErr) {
      console.warn("[ntfy-signup] order niet gelezen", orderId, orderErr.message);
      return null;
    }
    const orderRow = order as { profile_id: string | null; catalogue_slug: string | null } | null;
    const buyerId = profileId ?? orderRow?.profile_id ?? null;
    if (!buyerId) return null;

    const [profileRes, catalogueRes] = await Promise.all([
      admin
        .from("profiles")
        .select("first_name, last_name, phone, email")
        .eq("id", buyerId)
        .maybeSingle(),
      orderRow?.catalogue_slug
        ? admin
            .from("catalogue")
            .select("display_name")
            .eq("slug", orderRow.catalogue_slug)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (profileRes.error || !profileRes.data) {
      console.warn("[ntfy-signup] profiel van order niet gelezen", orderId, profileRes.error?.message ?? "geen rij");
      return null;
    }
    const profile = profileRes.data as {
      first_name: string | null;
      last_name: string | null;
      phone: string | null;
      email: string | null;
    };
    const name = fullName(profile.first_name, profile.last_name);
    if (!name) return null;
    return {
      name,
      phone: profile.phone ?? null,
      email: profile.email ?? null,
      product: (catalogueRes.data as { display_name: string | null } | null)?.display_name ?? null,
    };
  } catch (err) {
    console.warn("[ntfy-signup] order niet gelezen", orderId, err);
    return null;
  }
}
