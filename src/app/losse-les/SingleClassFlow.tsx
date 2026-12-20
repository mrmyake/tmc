import Link from "next/link";
import { Container } from "@/components/layout/Container";
import { Section } from "@/components/layout/Section";
import { ScrollReveal } from "@/components/ui/ScrollReveal";
import type { TrialSessionOption } from "@/lib/trial-sessions";
import { withAttribution, type AttributionParams } from "@/lib/attribution/params";
import { TrialBookingList } from "../proefles/boeken/TrialBookingList";
import { MemberHintBar } from "../proefles/_components/MemberHintBar";

/**
 * De losse les: balk naar de gratis proefles voor wie nog nooit geweest is,
 * kop met de catalogusprijs, de lijst met groepslessen (hergebruikt, mode
 * "paid") en de verwijzing naar abonnementen en rittenkaarten.
 */
export function SingleClassFlow({
  options,
  priceLabel,
  loggedIn = false,
  freeTrialOpen = true,
  attribution = {},
  preselectedSessionId = null,
}: {
  options: TrialSessionOption[];
  /** Prijs van een losse les uit tmc.catalogue, al opgemaakt; null = niet tonen. */
  priceLabel: string | null;
  loggedIn?: boolean;
  /** Gratis proefles online te boeken; false verbergt de balk ernaartoe. */
  freeTrialOpen?: boolean;
  attribution?: AttributionParams;
  preselectedSessionId?: string | null;
}) {
  return (
    <Section className="pt-32 md:pt-40 min-h-[80vh]">
      <Container className="max-w-3xl">
        {loggedIn && <MemberHintBar />}
        {freeTrialOpen && (
          <p className="mb-10 border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-text">
            {/* COPY: confirm met Marlon */}
            Nog nooit geweest? Je eerste les is gratis.{" "}
            <Link
              href={withAttribution("/proefles", attribution)}
              className="text-accent underline underline-offset-4 hover:no-underline"
            >
              {/* COPY: confirm met Marlon */}
              Boek je gratis proefles
            </Link>
          </p>
        )}
        <ScrollReveal>
          <span className="inline-flex items-center gap-4 text-accent text-[11px] font-medium uppercase tracking-[0.3em] mb-8">
            <span aria-hidden className="w-12 h-px bg-accent" />
            {/* COPY: confirm met Marlon */}
            Losse les
          </span>
          <h1 className="font-[family-name:var(--font-playfair)] text-4xl md:text-5xl lg:text-6xl text-text mb-6 leading-[1.05] tracking-[-0.02em]">
            {/* COPY: confirm met Marlon */}
            Train een keer mee.
          </h1>
          <p className="text-text-muted text-base md:text-lg leading-relaxed mb-10 max-w-2xl">
            {/* COPY: confirm met Marlon */}
            Kies een groepsles uit het rooster en reken direct online af.
            Zonder abonnement, zo vaak als je wilt.
            {priceLabel && (
              <>
                {" "}
                {/* COPY: confirm met Marlon */}
                Een losse les kost <span className="text-text">{priceLabel}</span>.
              </>
            )}
          </p>
        </ScrollReveal>

        <TrialBookingList
          options={options}
          mode="paid"
          embedded
          attribution={attribution}
          initialSelectedId={preselectedSessionId}
        />

        <p className="mt-12 text-text-muted text-sm leading-relaxed max-w-2xl">
          {/* COPY: confirm met Marlon */}
          Kom je vaker? Met een abonnement of een rittenkaart train je
          voordeliger.{" "}
          <Link href="/prijzen" className="text-text underline underline-offset-4 hover:text-accent">
            Bekijk de abonnementen en rittenkaarten
          </Link>
          .
        </p>
      </Container>
    </Section>
  );
}
