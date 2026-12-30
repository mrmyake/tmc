import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildSessionWaitlist,
  sessionShowsWaitlist,
  type SessionWaitlistRow,
  type WaitlistEntryInput,
} from "./session-waitlist";

/**
 * Laadt de wachtlijst van een sessie voor de deelnemerslijst in de admin
 * (spec-community-growth.md, sectie Wachtlijst). Alleen voor de rol admin:
 * een trainer krijgt een lege lijst en er wordt dan ook niets opgevraagd.
 * Alleen voor geplande lessen in de toekomst. Zonder e-mail, telefoon of
 * health_notes.
 *
 * Faalt een query, dan komt `failed: true` terug en blijft de rest van de
 * deelnemerslijst gewoon werken.
 */
export async function loadSessionWaitlist(
  admin: Pick<SupabaseClient, "from">,
  args: {
    role: "admin" | "trainer";
    session: { id: string; status: string; startAt: string; pillar: string };
    now?: Date;
  },
): Promise<{ rows: SessionWaitlistRow[]; failed: boolean }> {
  const now = args.now ?? new Date();
  if (args.role !== "admin") return { rows: [], failed: false };
  if (!sessionShowsWaitlist(args.session, now)) return { rows: [], failed: false };

  try {
    const { data: entries, error } = await admin
      .from("waitlist_entries")
      .select(
        "id, profile_id, position, promoted_at, confirmation_deadline, confirmed_at, expired_at, created_at",
      )
      .eq("session_id", args.session.id)
      .is("confirmed_at", null)
      .is("expired_at", null)
      .order("position", { ascending: true });
    if (error) {
      console.error("[loadSessionWaitlist] entries query failed", error);
      return { rows: [], failed: true };
    }

    type EntryRow = Omit<WaitlistEntryInput, "first_name" | "last_name" | "avatar_url">;
    const rows = (entries ?? []) as EntryRow[];
    if (rows.length === 0) return { rows: [], failed: false };

    const { data: profiles, error: profilesError } = await admin
      .from("profiles")
      .select("id, first_name, last_name, avatar_url")
      .in(
        "id",
        rows.map((r) => r.profile_id),
      );
    if (profilesError) {
      console.error("[loadSessionWaitlist] profiles query failed", profilesError);
      return { rows: [], failed: true };
    }

    type ProfileRow = {
      id: string;
      first_name: string | null;
      last_name: string | null;
      avatar_url: string | null;
    };
    const byId = new Map(((profiles ?? []) as ProfileRow[]).map((p) => [p.id, p]));

    return {
      rows: buildSessionWaitlist(
        rows.map((r) => {
          const p = byId.get(r.profile_id);
          return {
            ...r,
            first_name: p?.first_name ?? null,
            last_name: p?.last_name ?? null,
            avatar_url: p?.avatar_url ?? null,
          };
        }),
        now,
      ),
      failed: false,
    };
  } catch (err) {
    console.error("[loadSessionWaitlist] failed", err);
    return { rows: [], failed: true };
  }
}
