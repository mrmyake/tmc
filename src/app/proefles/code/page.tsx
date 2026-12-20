import type { Metadata } from "next";
import { getTrialSessionOptions } from "@/lib/trial-sessions";
import { resolveCodeFlowView } from "@/lib/actie/resolve";
import { actieContent } from "@/lib/actie/content";
import { loadVisitorSlotPicker } from "@/lib/trial-codes/vrij-trainen-query";
import { redirect } from "next/navigation";
import { resolveAttribution, withAttribution } from "@/lib/attribution/params";
import { isActieSlug } from "@/lib/actie/core";
import { singleClassPriceLabel } from "@/lib/single-class-price";
import { normalizeTrialCode } from "@/lib/trial-codes/normalize";
import { pickPreselectedSessionId } from "@/lib/yoga-test/preselect";
import { CodeFlow, type CodeSoort } from "./CodeFlow";
import type { CodeDisplay } from "../_components/CodeInfoBanner";

// Title zonder merknaam: de layout-template (%s | The Movement Club) voegt die toe.
export const metadata: Metadata = {
  title: "Proefles met proefcode",
  description:
    "Heb je een proefcode gekregen? Vul die in en boek gratis je proefles bij The Movement Club in Loosdrecht.",
  alternates: { canonical: "/proefles/code" },
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

/**
 * Codeflow (spec-community-growth.md §1 "Proefcodes"). De sessielijst is
 * dezelfde als in de betaalde flow, beperkt tot de scope van de code en
 * zonder prijzen; bij scope vrij trainen de slotkiezer. Bij scope all kiest
 * de bezoeker eerst zelf (groepsles of vrij trainen) en houdt ?soort=les|vrij
 * die keuze vast, zoals op /proefles; zonder of met een onbekende
 * soort toont de pagina de keuzestap. Bij elke andere scope wordt soort
 * genegeerd. Het cookie bewijst alleen een recente geldige codecheck
 * en bevat de scope niet: die zoeken we hier bij elke render opnieuw op in
 * de database. De betaling wordt uitsluitend bij het boeken overgeslagen,
 * door tmc.redeem_trial_code, dat de scope opnieuw controleert.
 *
 * Actieflow (spec-proefles-funnel.md): wie via /actie/[slug]/start komt,
 * heeft alleen het ondertekende cookie tmc_actie met de slug. De code wordt
 * server-side via de slug opgezocht en gaat NOOIT als prop naar de client:
 * de boekingsstap toont de naam van het aanbod. Het pijlerfilter van de slug
 * komt ook uit dat cookie (geen URL-parameter) en versmalt de scope voor de
 * weergave, zodat bij bijvoorbeeld kettlebell alleen kettlebell verschijnt,
 * zonder keuzestap en zonder tabs.
 */
export default async function TrialCodePage(props: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await props.searchParams;
  const dagRaw = sp.dag;
  const dag = Array.isArray(dagRaw) ? dagRaw[0] : dagRaw;
  // Advertentie- en campagneparameters uit de URL (spec-marketing-attribution.md);
  // de codestap ververst dezelfde URL, dus ze blijven staan tot de boeking.
  const attribution = resolveAttribution(sp, "/proefles/code");
  // ?code=... (terugval van de yoga-quiz, oude links): alleen om het veld van
  // de codestap vooraf in te vullen. De bezoeker bevestigt zelf met "Code
  // controleren"; hier wordt niets gecontroleerd en geen cookie gezet, dus
  // een link met een gegokte code kost geen poging op de IP-teller.
  const codeParamRaw = Array.isArray(sp.code) ? sp.code[0] : sp.code;
  const initialCode = normalizeTrialCode(codeParamRaw ?? "").slice(0, 32);

  // Zelf ingevoerde code (proefcode-cookie) gaat voor; anders de actie.
  const view = await resolveCodeFlowView();
  // Geen code en geen actie-cookie, maar wel via een actiepagina
  // binnengekomen (andere browser, cookie geweigerd of verlopen): direct door
  // naar de gratis proefles met de slug in de URL (besluit 2026-12-20). De
  // slug komt uit het landingspad; /proefles valideert hem opnieuw.
  if (!view && !initialCode) {
    const landingSlug = /^\/actie\/([a-z0-9-]{1,64})(?:[/?#]|$)/.exec(
      attribution.landing_path ?? "",
    )?.[1];
    if (isActieSlug(landingSlug)) {
      redirect(withAttribution(`/proefles?actie=${landingSlug}`, attribution));
    }
  }
  const scope = view?.scope ?? null;
  const display: CodeDisplay | null = !view
    ? null
    : view.via === "cookie"
      ? { kind: "code", code: view.code }
      : { kind: "actie", offerName: actieContent(view.slug).pill };
  const soortRaw = Array.isArray(sp.soort) ? sp.soort[0] : sp.soort;
  const soort: CodeSoort | null =
    scope === "all" ? (soortRaw === "les" || soortRaw === "vrij" ? soortRaw : null) : null;
  // Vrij trainen heeft geen sessielijst maar een slotkiezer (dagstrip en
  // kwartierraster); alle andere scopes tonen de gefilterde sessielijst.
  // Bij all bepaalt de keuze van de bezoeker welke van de twee we laden.
  const showList = scope !== null && scope !== "vrij_trainen" && (scope !== "all" || soort === "les");
  const showSlots = scope === "vrij_trainen" || (scope === "all" && soort === "vrij");
  const [options, slotData] = await Promise.all([
    showList && scope ? getTrialSessionOptions({ withPrices: false, scope }) : Promise.resolve([]),
    showSlots ? loadVisitorSlotPicker(dag) : Promise.resolve(null),
  ]);
  // Voorselectie vanuit de yoga-quiz (?les=<class_type_id>&tijd=...); alleen
  // zinvol als de sessielijst getoond wordt.
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const preselectedSessionId = showList
    ? pickPreselectedSessionId(options, first(sp.les), first(sp.tijd))
    : null;
  // Alleen voor het weigerscherm (al lid of code al gebruikt); zonder
  // catalogusrij geen bedrag.
  const priceLabel = await singleClassPriceLabel();
  return (
    <CodeFlow
      preselectedSessionId={preselectedSessionId}
      options={options}
      slotData={slotData}
      display={display}
      scope={scope}
      soort={soort}
      initialCode={initialCode}
      attribution={attribution}
      singleClassPriceLabel={priceLabel}
    />
  );
}
