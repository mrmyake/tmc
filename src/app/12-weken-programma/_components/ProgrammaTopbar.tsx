import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Container } from "@/components/layout/Container";
import {
  hasAttribution,
  withAttribution,
  type AttributionParams,
} from "@/lib/attribution/params";
import { ProgrammaIntakeButton } from "./ProgrammaIntakeButton";

const HOME = "/12-weken-programma";
const INTAKE = "/12-weken-programma/intake";

const LOGO_CLASS =
  "shrink-0 whitespace-nowrap font-[family-name:var(--font-playfair)] text-lg tracking-[0.02em] text-text";

function Logo({ href }: { href: string }) {
  return (
    // COPY: confirm met Marlon
    <Link href={href} className={LOGO_CLASS}>
      The Movement <span className="text-accent">Club</span>
    </Link>
  );
}

/**
 * Eigen, minimale topbar voor /12-weken-programma (en /intake): teruglink
 * (alleen zonder campagneparameters), merknaam en, op desktop, één "Plan je
 * intake"-CTA, transparant over de donkere hero. Bewust géén standaard Navbar,
 * zie mockup `.topbar`. Niet sticky/fixed: hij schuift mee met de hero uit
 * beeld; op mobiel neemt de vaste balk (ProgrammaStickyCta) de CTA over.
 *
 * Server component, door beide pagina's zelf gerenderd met de attributie uit
 * hun searchParams (spec-marketing-attribution.md, alleen de URL, geen
 * opslag). Hij staat dus niet in de layout: de layout kent searchParams niet,
 * en een client-hook daar gaf een Suspense-fallback die eerst de variant
 * zonder campagne toonde. Zo staat de juiste variant al in de eerste HTML en
 * is er geen verspringing.
 */
export function ProgrammaTopbar({
  attribution,
  showCta = true,
}: {
  attribution: AttributionParams;
  /** Niet op /intake: een knop naar de pagina waar je al bent is overbodig. */
  showCta?: boolean;
}) {
  const fromCampaign = hasAttribution(attribution);

  return (
    <div className="absolute inset-x-0 top-0 z-10">
      <Container className="flex items-center justify-between py-6">
        <div className="flex items-center gap-3 sm:gap-5">
          {/*
            Terug naar /aanbod alleen voor wie via de site binnenkwam (de
            Aanbod-dropdown is het enige binnenkomstpunt). Advertentieverkeer
            draagt campagneparameters en heeft die weg niet: voor die
            bezoekers is het een uitgang, dus geen teruglink. Onder sm alleen
            het pijltje, met een tikvlak van 44 bij 44 px.
          */}
          {!fromCampaign && (
            // COPY: confirm met Marlon
            <Link
              href="/aanbod"
              aria-label="Terug naar aanbod"
              className="-ml-3.5 -my-2 inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 text-xs text-text-muted transition-colors duration-300 hover:text-accent sm:ml-0 sm:my-0 sm:min-h-0 sm:min-w-0 sm:justify-start"
            >
              <ArrowLeft size={14} strokeWidth={1.5} aria-hidden />
              <span className="hidden sm:inline">Terug naar aanbod</span>
            </Link>
          )}
          <Logo href={withAttribution(HOME, attribution)} />
        </div>
        {/*
          De knop zit in een omhullend element met de zichtbaarheidsklassen:
          de basisklasse inline-flex van Button wint van hidden op dezelfde
          specificiteit, dus Button zelf kan hier niet verborgen worden. Onder
          md bewust weg: de hero toont de CTA al, daarna de vaste balk.
        */}
        {showCta && (
          <div className="hidden md:block">
            <ProgrammaIntakeButton
              href={withAttribution(INTAKE, attribution)}
              label="Plan je gratis intake"
              position="kopbalk"
            >
              {/* COPY: confirm met Marlon */}
              Plan je gratis intake
            </ProgrammaIntakeButton>
          </div>
        )}
      </Container>
    </div>
  );
}
