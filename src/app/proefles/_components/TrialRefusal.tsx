"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Container } from "@/components/layout/Container";
import { Section } from "@/components/layout/Section";
import { Button } from "@/components/ui/Button";
import { SITE } from "@/lib/constants";
import { withAttribution, type AttributionParams } from "@/lib/attribution/params";
import type { TrialRefusal as TrialRefusalKind } from "@/lib/opening-trial/rules";

/**
 * Het scherm voor wie geen gratis proefles (meer) krijgt (besluit 2026-12-20,
 * spec-community-growth.md): in plaats van een foutregel onder het formulier
 * een eigen scherm met de weg vooruit. Twee varianten:
 *
 * - "used": de gratis proefles is al gebruikt (already_used,
 *   already_used_code). Hoofdknop naar de losse les, daarnaast de
 *   abonnementen.
 * - "customer": al lid of klant (already_customer). Hoofdknop naar de app,
 *   daarnaast de losse les.
 *
 * De prijs op de knop komt server-side uit tmc.catalogue en is al opgemaakt;
 * null = geen bedrag tonen. Dit scherm beslist niets: de RPC's weigerden al.
 */
export function TrialRefusal({
  variant,
  singleClassPriceLabel = null,
  attribution = {},
  embedded = false,
}: {
  variant: TrialRefusalKind;
  /** Prijs van een losse les uit tmc.catalogue, al opgemaakt; null = niet tonen. */
  singleClassPriceLabel?: string | null;
  attribution?: AttributionParams;
  /** De pagina levert zelf al de sectie en de container. */
  embedded?: boolean;
}) {
  // Dit scherm vervangt het formulier waar de bezoeker net op "boeken" klikte.
  // De pagina wordt daardoor korter en de browser zou onderaan blijven staan
  // (bij de footer); terug naar boven, zodat de uitleg in beeld is.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  const singleClassHref = withAttribution("/losse-les", attribution);
  // COPY: confirm met Marlon
  const singleClassLabel = singleClassPriceLabel
    ? `Boek een losse les · ${singleClassPriceLabel}`
    : "Boek een losse les";
  const whatsappHref = `${SITE.whatsapp}?text=${encodeURIComponent(
    // COPY: confirm met Marlon
    "Hoi Marlon, ik heb een vraag over een les bij The Movement Club.",
  )}`;

  const body = (
    <div role="status">
      <span className="inline-flex items-center gap-4 text-accent text-[11px] font-medium uppercase tracking-[0.3em] mb-8">
        <span aria-hidden className="w-12 h-px bg-accent" />
        {/* COPY: confirm met Marlon */}
        Gratis proefles
      </span>
      <h1 className="font-[family-name:var(--font-playfair)] text-4xl md:text-5xl text-text mb-6 leading-[1.05] tracking-[-0.02em]">
        {/* COPY: confirm met Marlon */}
        {variant === "customer" ? "Je traint al bij ons." : "Je hebt je gratis proefles al gehad."}
      </h1>
      <p className="text-text-muted text-base leading-relaxed mb-10 max-w-xl">
        {/* COPY: confirm met Marlon */}
        {variant === "customer"
          ? "De gratis proefles is voor wie nog niet bij ons traint. Als lid boek je je lessen in de app. Wil je een keer los meetrainen, dan kan dat ook."
          : "Fijn dat je terug wilt komen. Een tweede gratis proefles kan niet, maar je bent welkom met een losse les of een abonnement."}
      </p>

      <div className="flex flex-col sm:flex-row gap-3">
        {variant === "customer" ? (
          <>
            {/* COPY: confirm met Marlon */}
            <Button href="/app/rooster" className="text-center">
              Log in om te boeken
            </Button>
            <Button href={singleClassHref} variant="secondary" className="text-center">
              {singleClassLabel}
            </Button>
          </>
        ) : (
          <>
            <Button href={singleClassHref} className="text-center">
              {singleClassLabel}
            </Button>
            {/* COPY: confirm met Marlon */}
            <Button href="/prijzen" variant="secondary" className="text-center">
              Bekijk de abonnementen
            </Button>
          </>
        )}
      </div>

      <p className="mt-10 text-sm text-text-muted">
        {variant === "used" && (
          <>
            {/* COPY: confirm met Marlon */}
            Al lid?{" "}
            <Link href="/app/rooster" className="text-text underline underline-offset-4 hover:text-accent">
              Log in om te boeken.
            </Link>{" "}
          </>
        )}
        {/* COPY: confirm met Marlon */}
        Klopt dit niet, of heb je een vraag?{" "}
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className="text-text underline underline-offset-4 hover:text-accent"
        >
          Stuur Marlon een bericht op WhatsApp
        </a>
        .
      </p>
    </div>
  );

  if (embedded) return body;

  return (
    <Section className="pt-32 md:pt-40 min-h-[80vh]">
      <Container className="max-w-3xl">{body}</Container>
    </Section>
  );
}
