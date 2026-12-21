import "server-only";
import { getCatalogue } from "@/lib/catalogue";
import { dropInSlugForPillar } from "@/lib/trial-pricing";
import { formatEuro, formatEuroCents } from "@/lib/format";

/**
 * De prijs van een losse les, al opgemaakt: dezelfde catalogusrij als het
 * betaalpad (startTrialBooking gebruikt dropInSlugForPillar voor het
 * Mollie-bedrag), dus wat hier staat is wat er wordt afgerekend. Yoga &
 * mobility en kettlebell delen de rij 'drop_in'. Geen rij of geen database:
 * null, en dan toont de pagina geen bedrag. Nooit een bedrag uit de code.
 */
export async function singleClassPriceLabel(): Promise<string | null> {
  try {
    const slug = dropInSlugForPillar("yoga_mobility");
    if (!slug) return null;
    const cents = (await getCatalogue()).get(slug)?.price_cents;
    if (typeof cents !== "number") return null;
    return cents % 100 === 0 ? formatEuro(cents / 100) : formatEuroCents(cents);
  } catch (err) {
    console.error("[single-class-price] catalogus niet leesbaar", err);
    return null;
  }
}
