import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

/**
 * Is deze bezoeker van een publieke pagina ingelogd? Alleen voor een hint
 * (de balk "Je bent ingelogd, boek je les in de app" op /proefles en
 * /losse-les, besluit 2026-12-20), nooit voor een beslissing: de publieke
 * boekingsflows hebben bewust geen auth-check en de RPC's beslissen.
 *
 * Zonder Supabase-cookie geen netwerkverzoek. Elke fout (geen env, timeout)
 * telt als niet ingelogd, zodat de pagina nooit op deze hint struikelt.
 */
export async function isLoggedInVisitor(): Promise<boolean> {
  try {
    if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
      return false;
    }
    const store = await cookies();
    if (!store.getAll().some((c) => c.name.startsWith("sb-"))) return false;
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    return Boolean(data.user);
  } catch {
    return false;
  }
}
