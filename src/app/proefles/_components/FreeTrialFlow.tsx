"use client";

import { useState } from "react";
import Link from "next/link";
import { Container } from "@/components/layout/Container";
import { Section } from "@/components/layout/Section";
import { ScrollReveal } from "@/components/ui/ScrollReveal";
import type { TrialSessionOption } from "@/lib/trial-sessions";
import type { VisitorSlotData } from "@/lib/trial-codes/vrij-trainen-query";
import type { TrialRefusal as TrialRefusalKind } from "@/lib/opening-trial/rules";
import { trackCTA } from "@/lib/analytics";
import { pushDataLayer } from "@/lib/data-layer";
import { withAttribution, type AttributionParams } from "@/lib/attribution/params";
import { TrialBookingList } from "../boeken/TrialBookingList";
import { VisitorSlotPicker } from "../code/VisitorSlotPicker";
import { ProeflesContent } from "../ProeflesContent";
import { MemberHintBar } from "./MemberHintBar";
import { TrialRefusal } from "./TrialRefusal";

// De score is een vaste tekst, geen live widget (spec-proefles-funnel.md, B13).
// COPY: confirm met Marlon
const GOOGLE_SCORE_TEXT = "5.0 op Google, 25+ reviews";

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

/**
 * /proefles: de gratis proefles (besluit 2026-12-20, spec-community-growth.md;
 * vervangt de betaalde hoofdkaart van 16-11-2026 en de aparte pagina
 * /proefles/gratis). Kop, de keuze tussen groepsles en vrij trainen (links,
 * zodat de dagstrip van de slotkiezer de keuze in de URL houdt) en direct
 * daaronder de lijst met per les het aantal gratis plekken, of de
 * slotkiezer. Geen kaarten, geen prijs, geen codeveld.
 *
 * Drie toestanden naast de lijst: het terugbelformulier ("Marlon belt je
 * terug" of ?kaart=bellen), het formulier van de gekozen les (in de lijst
 * zelf) en het weigerscherm voor wie al lid is of de gratis proefles al had.
 * Alles is weergave: tmc.book_opening_trial beslist bij het boeken.
 */
export function FreeTrialFlow({
  soort,
  options,
  slotData,
  showLes = true,
  showVrij = true,
  campaignSlug = null,
  preselectedSessionId = null,
  singleClassPriceLabel = null,
  loggedIn = false,
  initialChoice = "none",
  attribution = {},
  actieKaal = null,
}: {
  soort: "les" | "vrij";
  options: TrialSessionOption[];
  slotData: VisitorSlotData | null;
  /** Het pijlerfilter van een actiepagina verbergt de tab die er niet bij hoort. */
  showLes?: boolean;
  showVrij?: boolean;
  /** Gevalideerde slug uit ?actie= (nooit een code); blijft in de links en gaat mee in de boeking. */
  campaignSlug?: string | null;
  /** Voorgeselecteerde les (yoga-test, ?les=&tijd=); de bezoeker kiest vrij een andere. */
  preselectedSessionId?: string | null;
  /** Prijs van een losse les uit tmc.catalogue; alleen voor het weigerscherm. */
  singleClassPriceLabel?: string | null;
  /** Ingelogde bezoeker: hint naar de app, geen blokkade. */
  loggedIn?: boolean;
  /** "call" opent het terugbelformulier direct (?kaart=bellen). */
  initialChoice?: "none" | "call";
  /** Advertentie- en campagneparameters uit de URL; reizen mee in de tabs en de boeking. */
  attribution?: AttributionParams;
  /**
   * Actiemodus: de bezoeker kwam via een geldige ?actie= (de pagina heeft
   * dan ook de sitenavigatie en de footer verborgen). Kale kop met woordmerk,
   * de pill van de slug en twee wettelijke links; geen inleiding.
   */
  actieKaal?: { pill: string; privacy: string; terms: string } | null;
}) {
  const [choice, setChoice] = useState<"none" | "call">(initialChoice);
  const [refusal, setRefusal] = useState<TrialRefusalKind | null>(null);

  if (refusal) {
    return (
      <TrialRefusal
        variant={refusal}
        singleClassPriceLabel={singleClassPriceLabel}
        attribution={attribution}
      />
    );
  }

  if (choice === "call") {
    return <ProeflesContent attribution={attribution} onBack={() => setChoice("none")} />;
  }

  const actie = campaignSlug ? `actie=${campaignSlug}` : "";
  const hrefLes = withAttribution(actie ? `/proefles?${actie}` : "/proefles", attribution);
  const hrefVrij = withAttribution(
    `/proefles?soort=vrij${actie ? `&${actie}` : ""}`,
    attribution,
  );

  const tabClass = (active: boolean) =>
    `inline-flex items-center justify-center px-6 py-3 text-[11px] font-medium uppercase tracking-[0.18em] border transition-colors duration-300 ${
      active
        ? "bg-accent text-bg border-accent"
        : "border-text-muted/30 text-text-muted hover:border-accent hover:text-accent"
    }`;

  return (
    <Section className={actieKaal ? "pt-5 md:pt-8 min-h-[80vh]" : "pt-32 md:pt-40 min-h-[80vh]"}>
      <Container className="max-w-3xl">
        {actieKaal && (
          // Alleen het woordmerk, zonder link, zoals op de actiepagina.
          <p className="mb-2 md:mb-8 font-[family-name:var(--font-playfair)] text-xl tracking-[-0.01em] text-text">
            The Movement <span className="text-accent">Club</span>
          </p>
        )}
        {loggedIn && <MemberHintBar />}
        <ScrollReveal>
          {actieKaal ? (
            <>
              <span className="mb-2 md:mb-5 inline-flex items-center rounded-full border border-accent/60 px-4 py-1.5 text-xs font-medium uppercase tracking-[0.16em] text-accent">
                {actieKaal.pill}
              </span>
              <h1 className="font-[family-name:var(--font-playfair)] text-3xl md:text-5xl text-text mb-3 md:mb-8 leading-[1.05] tracking-[-0.02em]">
                {/* COPY: confirm met Marlon */}
                {preselectedSessionId && soort === "les" ? "Nog één stap." : "Kies je les."}
              </h1>
            </>
          ) : (
            <>
          <span className="inline-flex items-center gap-4 text-accent text-[11px] font-medium uppercase tracking-[0.3em] mb-8">
            <span aria-hidden className="w-12 h-px bg-accent" />
            {/* COPY: confirm met Marlon */}
            Gratis proefles
          </span>
          <h1 className="font-[family-name:var(--font-playfair)] text-4xl md:text-5xl lg:text-6xl text-text mb-6 leading-[1.05] tracking-[-0.02em]">
            {/* COPY: confirm met Marlon */}
            Je eerste les is gratis.
          </h1>
          <p className="text-text-muted text-base md:text-lg leading-relaxed mb-5 max-w-2xl">
            {/* COPY: confirm met Marlon. Met het pijlerfilter van een
                actiepagina staat er maar een van de twee; de zin noemt dan
                alleen wat er te kiezen valt. */}
            {showLes && showVrij
              ? "Kies een groepsles uit het rooster of een uur vrij trainen terwijl Marlon er is."
              : showVrij
                ? "Kies een uur vrij trainen terwijl Marlon er is."
                : "Kies een les uit het rooster."}{" "}
            Kleine groepen en echte coaching, in een rustige studio in
            Loosdrecht.
          </p>
          <p className="mb-10 flex items-center gap-2 text-sm text-text-muted">
            <span aria-hidden className="text-accent tracking-[0.1em]">
              ★★★★★
            </span>
            {GOOGLE_SCORE_TEXT}
          </p>
            </>
          )}

          {showLes && showVrij && (
            <nav aria-label="Soort proefles" className="flex flex-wrap gap-3 mb-10">
              <Link
                href={hrefLes}
                className={tabClass(soort === "les")}
                aria-current={soort === "les" ? "page" : undefined}
              >
                {/* COPY: confirm met Marlon */}
                Groepsles
              </Link>
              <Link
                href={hrefVrij}
                className={tabClass(soort === "vrij")}
                aria-current={soort === "vrij" ? "page" : undefined}
              >
                {/* COPY: confirm met Marlon */}
                Vrij trainen
              </Link>
            </nav>
          )}
        </ScrollReveal>

        {soort === "les" ? (
          <TrialBookingList
            key="free"
            options={options}
            mode="free"
            embedded
            campaignSlug={campaignSlug}
            onRefused={setRefusal}
            attribution={attribution}
            initialSelectedId={preselectedSessionId}
            compact={Boolean(actieKaal)}
          />
        ) : slotData ? (
          <VisitorSlotPicker
            key="opening"
            data={slotData}
            variant="opening"
            campaignSlug={campaignSlug}
            onRefused={setRefusal}
            attribution={attribution}
          />
        ) : null}

        <p className="mt-12 text-text-muted text-sm leading-relaxed max-w-2xl">
          {/* COPY: confirm met Marlon */}
          Geen betaling, geen abonnement. Een gratis proefles per persoon, voor
          wie nog niet bij ons traint.
        </p>

        <div className="mt-8 border-t border-[color:var(--ink-500)]/40">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-4">
            <span className="text-sm text-text-muted">
              {/* COPY: confirm met Marlon */}
              Liever eerst bellen?
            </span>
            <button
              type="button"
              onClick={() => {
                // Bestaand GA4-event, ongewijzigd label (eventregister).
                trackCTA("Liever gebeld worden", "/proefles");
                pushDataLayer("proefles_callback_open");
                setChoice("call");
              }}
              className={`cursor-pointer text-sm text-text underline underline-offset-4 decoration-text-muted/40 transition-colors hover:text-accent hover:decoration-accent ${FOCUS_RING}`}
            >
              {/* COPY: confirm met Marlon */}
              Marlon belt je terug
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-[color:var(--ink-500)]/40 py-4">
            <span className="text-sm text-text-muted">
              {/* COPY: confirm met Marlon */}
              Al eens geweest?
            </span>
            <Link
              href={withAttribution("/losse-les", attribution)}
              className={`text-sm text-text underline underline-offset-4 decoration-text-muted/40 transition-colors hover:text-accent hover:decoration-accent ${FOCUS_RING}`}
            >
              {/* COPY: confirm met Marlon */}
              Boek een losse les
            </Link>
          </div>
        </div>
        {actieKaal && (
          <p className="mt-8 flex flex-wrap gap-x-5 gap-y-1 text-xs text-text-muted">
            <Link
              href="/privacybeleid"
              className={`rounded-[4px] underline underline-offset-4 hover:text-accent ${FOCUS_RING}`}
            >
              {actieKaal.privacy}
            </Link>
            <Link
              href="/voorwaarden"
              className={`rounded-[4px] underline underline-offset-4 hover:text-accent ${FOCUS_RING}`}
            >
              {actieKaal.terms}
            </Link>
          </p>
        )}
      </Container>
    </Section>
  );
}
