import type { Metadata } from "next";
import Link from "next/link";
import { resolveAttribution, withAttribution } from "@/lib/attribution/params";
import { lookupActiveLanding } from "@/lib/actie/lookup";
import { actieContent, ACTIE_SHARED } from "@/lib/actie/content";
import { pickSessionById } from "@/lib/actie/core";
import { getOpeningTrialPeriod } from "@/lib/opening-trial/period";
import {
  FREE_TRIAL_VIEW_FALLBACK,
  freeTrialView,
  isOpeningPeriodActive,
} from "@/lib/opening-trial/rules";
import {
  getOpeningTrialSessionOptions,
  loadOpeningSlotPicker,
} from "@/lib/opening-trial/sessions";
import { isLoggedInVisitor } from "@/lib/public-session";
import { singleClassPriceLabel } from "@/lib/single-class-price";
import { pickPreselectedSessionId } from "@/lib/yoga-test/preselect";
import { FreeTrialFlow } from "./_components/FreeTrialFlow";
import { ProeflesContent } from "./ProeflesContent";

// COPY: confirm met Marlon
// Title zonder merknaam: de layout-template (%s | The Movement Club) voegt die toe.
export const metadata: Metadata = {
  title: "Gratis proefles",
  description:
    "Je eerste les bij The Movement Club in Loosdrecht is gratis. Kies zelf een groepsles yoga, mobility of kettlebell, of een uur vrij trainen. Geen betaling, geen abonnement.",
  alternates: { canonical: "/proefles" },
  openGraph: {
    title: "Gratis proefles | The Movement Club",
    description:
      "Je eerste les bij The Movement Club in Loosdrecht is gratis. Kies zelf een groepsles yoga, mobility of kettlebell, of een uur vrij trainen. Geen betaling, geen abonnement.",
  },
};

// Dynamisch: de lijst is live en de campagneparameters komen uit de URL.
export const dynamic = "force-dynamic";

/**
 * Verbergt de marketing-chrome (Navbar, Footer, InfoOptInBanner dragen
 * data-site-chrome) op een actie-/proefles. Alleen weergave; de
 * cookiemelding blijft staan.
 */
const ACTIE_CHROME_CSS = "[data-site-chrome]{display:none !important}";

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/**
 * /proefles: de gratis proefles (besluit 2026-12-20, spec-community-growth.md
 * par. 1; draait PR #296 terug). Er bestaat nog maar een proefles en die is
 * gratis; de betaalde variant staat als losse les op /losse-les.
 *
 * Of een les gratis is beslist uitsluitend tmc.book_opening_trial. De periode
 * uit tmc.booking_settings blijft de noodrem: staat hij dicht, dan toont deze
 * pagina het terugbelformulier en de weg naar de losse les, nooit een
 * betaalde "proefles".
 *
 * Querystring:
 * - ?soort=vrij en ?dag=: de vrij-trainen-tak en de dag van de slotkiezer.
 * - ?les=<class_type_id>&tijd=: voorselectie vanuit de yoga-test.
 * - ?actie=<slug>: de actiepagina waarlangs de bezoeker kwam
 *   (/actie/[slug]/start). Alleen de slug, nooit een code. Hier server-side
 *   opgezocht voor het pijlerfilter; bij het boeken valideert de RPC hem
 *   opnieuw en schrijft trial_bookings.action_page.
 * - ?sessie=<class_sessions.id>: de les die de bezoeker op de actiepagina
 *   aantikte. Alleen een uuid die in de lijst met gratis lessen staat, anders
 *   de gewone lijst; gaat voor op ?les=&tijd=. Het formulier staat dan open.
 * - ?kaart=bellen: opent direct het terugbelformulier.
 *
 * Met een geldige ?actie= (de slug bestaat, is actief en niet verlopen) is
 * de pagina kaal: de sitenavigatie, de sitefooter en de nieuwsbriefbanner
 * zijn verborgen met een stijlregel die server-side meekomt, dus zonder
 * flits. Een ongeldige of verlopen slug houdt de gewone chrome, en de
 * noodrem-tak hierboven ook.
 */
export default async function ProeflesPage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await props.searchParams;
  // Advertentie- en campagneparameters uit de URL (spec-marketing-attribution.md):
  // alleen gelezen en als props doorgegeven; de tabs, de dagstrip en de
  // boeking dragen ze mee. Zonder parameters een leeg object en schone links.
  const attribution = resolveAttribution(sp, "/proefles");
  const [period, landing, loggedIn] = await Promise.all([
    getOpeningTrialPeriod(),
    lookupActiveLanding(first(sp.actie)),
    isLoggedInVisitor(),
  ]);

  if (!isOpeningPeriodActive(period)) {
    // Noodrem: de gratis proefles staat dicht. Terugbelformulier en de losse
    // les; geen prijs op deze pagina.
    return (
      <ProeflesContent
        attribution={attribution}
        footnote={
          <>
            {/* COPY: confirm met Marlon */}
            De gratis proefles is op dit moment niet online te boeken. Laat je
            gegevens achter, dan belt Marlon je terug. Liever direct een keer
            meetrainen?{" "}
            <Link
              href={withAttribution("/losse-les", attribution)}
              className="text-text underline underline-offset-4 hover:text-accent"
            >
              Boek een losse les
            </Link>
            .
          </>
        }
      />
    );
  }

  // Het pijlerfilter van de actiepagina versmalt alleen de weergave
  // (freeTrialView in rules.ts, met tests).
  const view = freeTrialView(landing?.pillarFilter, first(sp.soort));
  const soort = view.soort;
  let { showLes, showVrij } = view;
  let options = soort === "les" ? await getOpeningTrialSessionOptions(view.listPillar) : [];
  if (soort === "les" && view.listPillar && options.length === 0) {
    // Geen gratis plek meer binnen het filter: liever alle lessen en vrij
    // trainen tonen dan een dood spoor.
    options = await getOpeningTrialSessionOptions(FREE_TRIAL_VIEW_FALLBACK.listPillar);
    showLes = FREE_TRIAL_VIEW_FALLBACK.showLes;
    showVrij = FREE_TRIAL_VIEW_FALLBACK.showVrij;
  }
  const [slotData, priceLabel] = await Promise.all([
    soort === "vrij" ? loadOpeningSlotPicker(first(sp.dag)) : Promise.resolve(null),
    singleClassPriceLabel(),
  ]);

  const preselectedSessionId =
    soort === "les"
      ? (pickSessionById(options, first(sp.sessie)) ??
        pickPreselectedSessionId(options, first(sp.les), first(sp.tijd)))
      : null;

  return (
    <>
      {landing && <style>{ACTIE_CHROME_CSS}</style>}
      <FreeTrialFlow
        soort={soort}
        options={options}
        slotData={slotData}
        showLes={showLes}
        showVrij={showVrij}
        campaignSlug={landing?.slug ?? null}
        preselectedSessionId={preselectedSessionId}
        singleClassPriceLabel={priceLabel}
        loggedIn={loggedIn}
        initialChoice={first(sp.kaart) === "bellen" ? "call" : "none"}
        attribution={attribution}
        actieKaal={
          landing
            ? {
                pill: actieContent(landing.slug).pill,
                privacy: ACTIE_SHARED.privacy,
                terms: ACTIE_SHARED.terms,
              }
            : null
        }
      />
    </>
  );
}
