import { NextResponse } from "next/server";
import { attributionQuery, parseAttribution } from "@/lib/attribution/params";
import { lookupActiveLanding } from "@/lib/actie/lookup";

// Dynamisch: leest de database. Nooit prefetchen of cachen.
export const dynamic = "force-dynamic";

function go(origin: string, path: string, attr: string, status: 303 | 307): NextResponse {
  const target = attr ? `${path}${path.includes("?") ? "&" : "?"}${attr}` : path;
  const response = NextResponse.redirect(new URL(target, origin), status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * GET /actie/[slug]/start (spec-proefles-funnel.md; besluit 2026-12-20)
 *
 * De knop "Kies je gratis les". Sinds het besluit van 2026-12-20 is de
 * proefles altijd gratis en leiden de actiepagina's naar de gratis proefles
 * op /proefles, niet meer naar de codeflow. Deze route valideert de slug
 * (bestaat, actief, niet verlopen) en stuurt door naar /proefles?actie=<slug>.
 *
 * - De slug staat in de URL, de code nergens: dit pad gebruikt geen code. Er
 *   wordt geen cookie meer gezet, dus het pad werkt ook in een andere browser
 *   (bijvoorbeeld vanuit de Instagram-app naar Safari).
 * - /proefles zoekt de slug opnieuw op voor het pijlerfilter en de
 *   boekingsactie geeft hem als p_campaign_slug aan tmc.book_opening_trial,
 *   die hem valideert en in trial_bookings.action_page schrijft.
 * - Onbekende, inactieve of verlopen slug: 307 naar /proefles zonder slug.
 *   Dat is nog steeds de gratis proefles.
 * - Attributieparameters (gclid, gbraid, wbraid, fbclid, utm_*, lp) gaan
 *   ongewijzigd mee naar de boekingsstap (B11).
 */
export async function GET(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const url = new URL(request.url);
  const { slug } = await ctx.params;
  const attr = attributionQuery(parseAttribution(url.searchParams));

  const landing = await lookupActiveLanding(slug);
  if (!landing) return go(url.origin, "/proefles", attr, 307);

  return go(url.origin, `/proefles?actie=${landing.slug}`, attr, 303);
}
