import type { Metadata } from "next";
import { getTrialSessionOptions } from "@/lib/trial-sessions";
import { resolveAttribution } from "@/lib/attribution/params";
import { isLoggedInVisitor } from "@/lib/public-session";
import { singleClassPriceLabel } from "@/lib/single-class-price";
import { pickPreselectedSessionId } from "@/lib/yoga-test/preselect";
import { getOpeningTrialPeriod } from "@/lib/opening-trial/period";
import { isOpeningPeriodActive } from "@/lib/opening-trial/rules";
import { SingleClassFlow } from "./SingleClassFlow";

// COPY: confirm met Marlon
// Title zonder merknaam: de layout-template (%s | The Movement Club) voegt die toe.
export const metadata: Metadata = {
  title: "Losse les boeken",
  description:
    "Train een keer mee bij The Movement Club in Loosdrecht. Kies een groepsles yoga, mobility of kettlebell en reken direct online af, zonder abonnement.",
  alternates: { canonical: "/losse-les" },
  openGraph: {
    title: "Losse les boeken | The Movement Club",
    description:
      "Train een keer mee bij The Movement Club in Loosdrecht. Kies een groepsles yoga, mobility of kettlebell en reken direct online af, zonder abonnement.",
  },
};

// Dynamisch: de lijst is live en de campagneparameters komen uit de URL.
export const dynamic = "force-dynamic";

/**
 * /losse-les: de betaalde losse les (besluit 2026-12-20,
 * spec-community-growth.md par. 1). Dit is de betaalde flow die tot die
 * datum "proefles" heette op /proefles/boeken: dezelfde lijst, dezelfde
 * actie (startTrialBooking), dezelfde Mollie-betaling en dezelfde rij in
 * tmc.trial_bookings (source 'paid'). Alleen de naam en de plek zijn anders;
 * de proefles zelf is altijd gratis en staat op /proefles.
 *
 * Alleen groepslessen (vrij trainen heeft geen los tarief), geen limiet per
 * persoon. Prijzen komen uit tmc.catalogue: wat hier staat is wat Mollie
 * afrekent. Zonder catalogusrij toont de kop geen bedrag.
 */
export default async function SingleClassPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await props.searchParams;
  // Advertentie- en campagneparameters reizen mee in de boeking
  // (spec-marketing-attribution.md).
  const attribution = resolveAttribution(sp, "/losse-les");
  const [options, priceLabel, loggedIn, period] = await Promise.all([
    getTrialSessionOptions({ withPrices: true }),
    singleClassPriceLabel(),
    isLoggedInVisitor(),
    getOpeningTrialPeriod(),
  ]);
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  return (
    <SingleClassFlow
      options={options}
      priceLabel={priceLabel}
      loggedIn={loggedIn}
      // Staat de noodrem aan (periode dicht), dan belooft de balk bovenaan
      // geen gratis les die online niet te boeken is.
      freeTrialOpen={isOpeningPeriodActive(period)}
      attribution={attribution}
      preselectedSessionId={pickPreselectedSessionId(options, first(sp.les), first(sp.tijd))}
    />
  );
}
