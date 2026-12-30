"use client";

import { useState } from "react";
import { Container } from "@/components/layout/Container";
import { Section } from "@/components/layout/Section";
import { ScrollReveal } from "@/components/ui/ScrollReveal";
import { Button } from "@/components/ui/Button";
import { Field, fieldInputClasses } from "@/components/ui/Field";
import { formatEuro } from "@/lib/format";
import { formatWeekdayDate, formatTimeRange } from "@/lib/format-date";
import { startTrialBooking } from "@/lib/actions/trial-booking";
import { startOpeningTrialBooking } from "@/lib/actions/opening-trial";
import { trackFormStart } from "@/lib/analytics";
import { openCheckout, returnTargetForThisClient } from "@/lib/native/checkout";
import { leadAttributionForSubmit } from "@/lib/attribution/consent";
import { readGaSubmitMeta } from "@/lib/ga-submit-meta";
import type { AttributionParams } from "@/lib/attribution/params";

import type { TrialSessionOption } from "@/lib/trial-sessions";
import type { TrialCodeScope } from "@/lib/trial-codes/scope";
import type { TrialRefusal } from "@/lib/opening-trial/rules";
import {
  CodeInfoBanner,
  codeFlowEyebrow,
  type CodeDisplay,
} from "../_components/CodeInfoBanner";

interface Props {
  options: TrialSessionOption[];
  /**
   * "paid": de losse les op /losse-les, catalogusprijs betalen via Mollie.
   * "code": gratis via een proefcode uit /proefles/code (geen prijzen, geen
   * Mollie); de code zelf zit in het httpOnly-cookie en wordt server-side
   * gelezen. "free": de gratis proefles op /proefles
   * (tmc.book_opening_trial); spotsAvailable is dan het aantal gratis
   * plekken dat nog over is.
   */
  mode: "paid" | "code" | "free";
  /** Code-modus: de code bleek bij het boeken niet (meer) geldig. */
  onCodeInvalid?: (message: string) => void;
  /**
   * Code-modus: de ingevoerde code (of in de actieflow alleen de aanbodnaam,
   * nooit de code) en de scope, alleen voor weergave.
   */
  codeInfo?: { display: CodeDisplay; scope: TrialCodeScope; onChangeCode: () => void };
  /**
   * De pagina heeft zelf al een kop (gratis proefles: ook de keuze tussen
   * groepsles en vrij trainen; losse les: kop en prijs); de lijst toont dan
   * geen eigen kop.
   */
  embedded?: boolean;
  /**
   * Gratis modus: slug van de actiepagina uit ?actie= (nooit een code). Gaat
   * mee naar de actie; de RPC valideert hem en schrijft trial_bookings.action_page.
   */
  campaignSlug?: string | null;
  /**
   * Gratis en code-modus: deze persoon krijgt geen gratis proefles (al lid of
   * al gehad). De pagina toont dan het weigerscherm met de weg naar de losse
   * les. Zonder callback blijft het de foutregel onder het formulier.
   */
  onRefused?: (refusal: TrialRefusal) => void;
  /**
   * Advertentie- en campagneparameters uit de URL van de pagina
   * (spec-marketing-attribution.md); gaan met de bannerkeuze mee in de
   * action-input en worden server-side opnieuw gevalideerd.
   */
  attribution?: AttributionParams;
  /**
   * Sessie die bij het openen al gekozen is (voorselectie vanuit de
   * yoga-quiz, spec-yoga-test.md). De bezoeker kan altijd een andere kiezen;
   * een id dat niet in de lijst staat doet niets.
   */
  initialSelectedId?: string | null;
  /**
   * Compacte formulierkaart (alleen de actiemodus van /proefles): kleinere
   * binnenmarge en minder ruimte, zodat de boekknop op een telefoon zonder
   * scrollen in beeld staat. Velden, validatie en actie zijn gelijk.
   */
  compact?: boolean;
}

export function TrialBookingList({
  options: initialOptions,
  mode,
  onCodeInvalid,
  codeInfo,
  embedded = false,
  campaignSlug = null,
  onRefused,
  attribution = {},
  initialSelectedId = null,
  compact = false,
}: Props) {
  const isCode = mode === "code";
  const isFree = mode === "free";
  const showPrices = mode === "paid";
  const [options, setOptions] = useState(initialOptions);
  const [notice, setNotice] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [formStarted, setFormStarted] = useState(false);

  const selected = options.find((o) => o.id === selectedId) ?? null;
  // Compact: een tikhoogte van 44 px (py-2.5 plus regelhoogte) in plaats van 48 px.
  const inputClasses = compact
    ? fieldInputClasses.replace("py-3", "py-2.5 md:py-3")
    : fieldInputClasses;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!selected) return;
    setBusy(true);
    setError("");
    // Conversiemeting (spec-conversiemeting.md): GA4-id's en advertentiekeuze
    // van dit moment gaan mee naar de server action, die het event
    // trial_booked server-side vuurt. Er is geen client-side lead-event meer.
    const gaMeta = await readGaSubmitMeta();

    if (isFree) {
      // Gratis proefles: eigen actie en RPC, geen Mollie en geen code.
      const result = await startOpeningTrialBooking({
        sessionId: selected.id,
        name,
        email,
        phone,
        campaignSlug,
        attribution: leadAttributionForSubmit(attribution),
        ga: gaMeta,
      });
      if (!result.ok) {
        setBusy(false);
        if (result.step === "period") {
          // De gratis proefles staat intussen dicht (noodrem): /proefles
          // toont dan het terugbelformulier.
          window.location.assign("/proefles");
          return;
        }
        if (result.refusal && onRefused) {
          onRefused(result.refusal);
          return;
        }
        if (result.step === "session") {
          // De les is niet (meer) bruikbaar; lokaal uit de lijst zodat hij
          // niet meteen weer wordt gekozen.
          setOptions((prev) => prev.filter((o) => o.id !== selected.id));
          setSelectedId(null);
          setNotice(result.error);
          return;
        }
        setError(result.error);
        return;
      }
      window.location.assign(result.redirectUrl);
      return;
    }

    const result = await startTrialBooking({
      sessionId: selected.id,
      name,
      email,
      phone,
      mode,
      returnTarget: returnTargetForThisClient(),
      attribution: leadAttributionForSubmit(attribution),
      ga: gaMeta,
    });

    if (!result.ok) {
      setBusy(false);
      if (isCode && result.step === "code") {
        // Het cookie is server-side gewist; terug naar de codestap.
        onCodeInvalid?.(result.error);
        return;
      }
      if (isCode && result.refusal && onRefused) {
        onRefused(result.refusal);
        return;
      }
      if (isCode && result.step === "session") {
        // De net gekozen sessie is niet (meer) bruikbaar; de code blijft
        // geldig. Lokaal uit de lijst halen voorkomt dat 'm meteen weer
        // wordt gekozen zonder nieuwe paginalaad.
        setOptions((prev) => prev.filter((o) => o.id !== selected.id));
        setSelectedId(null);
        setNotice(result.error);
        return;
      }
      setError(result.error);
      return;
    }

    if (result.free) {
      // Gratis via proefcode: geen Mollie, de boeking staat al vast.
      window.location.assign(result.redirectUrl);
      return;
    }

    await openCheckout(result.checkoutUrl);
  }

  function spotsLabel(spots: number | null): string {
    if (spots === null) {
      // COPY: confirm met Marlon
      return "Onbeperkt aantal plekken";
    }
    if (isFree) {
      // COPY: confirm met Marlon
      return `Nog ${spots} gratis ${spots === 1 ? "plek" : "plekken"}`;
    }
    return `${spots} ${spots === 1 ? "plek" : "plekken"}`;
  }

  const body = (
    <>
      {!embedded && (
        <ScrollReveal>
          <span className="inline-flex items-center gap-4 text-accent text-[11px] font-medium uppercase tracking-[0.3em] mb-8">
            <span aria-hidden className="w-12 h-px bg-accent" />
            {/* COPY: confirm met Marlon */}
            {isCode
              ? codeFlowEyebrow(codeInfo?.display)
              : isFree
                ? "Gratis proefles"
                : "Losse les"}
            <span aria-hidden className="w-12 h-px bg-accent" />
          </span>
          <h1 className="font-[family-name:var(--font-playfair)] text-4xl md:text-5xl text-text mb-6 leading-[1.05] tracking-[-0.02em]">
            {/* COPY: confirm with Marlon */}
            Kies je sessie
          </h1>
          {isCode && codeInfo && (
            <CodeInfoBanner
              display={codeInfo.display}
              scope={codeInfo.scope}
              onChangeCode={codeInfo.onChangeCode}
            />
          )}
        </ScrollReveal>
      )}

      {notice && !selected && (
        <div className="mb-6 text-sm text-red-400 border border-red-500/30 bg-red-500/10 px-4 py-3">
          {notice}
        </div>
      )}

      {options.length === 0 && (
        <ScrollReveal delay={0.05}>
          <div className="bg-bg-elevated p-8 text-center">
            <p className="text-text-muted text-sm">
              {isFree
                ? // COPY: confirm met Marlon
                  "Op dit moment zijn alle gratis proefplekken voor de komende twee weken vergeven. Kies vrij trainen, of laat je gegevens achter via \"Marlon belt je terug\" hieronder, dan nemen we persoonlijk contact op."
                : isCode
                  ? // COPY: confirm met Marlon
                    "Op dit moment zijn er geen lessen met een vrije plek voor je code. Kijk later opnieuw, of neem contact met ons op."
                  : // COPY: confirm met Marlon
                    "Op dit moment zijn er geen lessen met een vrije plek. Kijk later opnieuw, of neem contact met ons op."}
            </p>
          </div>
        </ScrollReveal>
      )}

      {!selected && options.length > 0 && (
        <ScrollReveal delay={0.05}>
          <ul className="border-t border-[color:var(--ink-500)]/60">
            {options.map((o) => (
              <li
                key={o.id}
                className="border-b border-[color:var(--ink-500)]/40"
              >
                <button
                  type="button"
                  onClick={() => setSelectedId(o.id)}
                  className="w-full flex items-center justify-between gap-4 py-5 text-left hover:bg-bg-elevated/60 transition-colors duration-300"
                >
                  <div className="min-w-0">
                    <p className="text-text text-sm font-medium">
                      {o.className}{" "}
                      <span className="text-text-muted">
                        &middot; {o.pillarLabel}
                      </span>
                    </p>
                    <p className="text-text-muted text-xs mt-1">
                      {formatWeekdayDate(new Date(o.startAt))} &middot;{" "}
                      {formatTimeRange(
                        new Date(o.startAt),
                        new Date(o.endAt),
                      )}{" "}
                      &middot; {o.trainerName}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    {showPrices && (
                      <p className="text-text text-sm font-medium tabular-nums">
                        {formatEuro(Math.round(o.priceCents / 100))}
                      </p>
                    )}
                    <p className="text-text-muted text-xs">{spotsLabel(o.spotsAvailable)}</p>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </ScrollReveal>
      )}

      {selected && (
        <ScrollReveal delay={0.05}>
          <div
            className={`bg-bg-elevated relative ${compact ? "p-4 md:p-10" : "p-8 md:p-10"}`}
          >
            <div
              aria-hidden
              className="absolute top-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-accent/40 to-transparent"
            />
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className={`text-xs font-medium uppercase tracking-[0.18em] text-text-muted hover:text-accent ${compact ? "mb-3 md:mb-6" : "mb-6"}`}
            >
              &larr; Andere sessie kiezen
            </button>
            <p className="text-text text-sm font-medium mb-1">
              {selected.className} &middot; {selected.pillarLabel}
            </p>
            <p className={`text-text-muted text-xs ${compact ? "mb-4 md:mb-8" : "mb-8"}`}>
              {formatWeekdayDate(new Date(selected.startAt))} &middot;{" "}
              {formatTimeRange(
                new Date(selected.startAt),
                new Date(selected.endAt),
              )}
              {showPrices && (
                <> &middot; {formatEuro(Math.round(selected.priceCents / 100))}</>
              )}
              {isFree && (
                <>
                  {" "}
                  {/* COPY: confirm met Marlon */}
                  &middot; Gratis
                </>
              )}
            </p>

            <form
              onSubmit={handleSubmit}
              className={
                compact
                  ? "space-y-4 md:space-y-6 [&_.tmc-eyebrow]:mb-1 md:[&_.tmc-eyebrow]:mb-2"
                  : "space-y-6"
              }
            >
              <Field label="Naam">
                <input
                  type="text"
                  required
                  autoComplete="name"
                  value={name}
                  onFocus={() => {
                    if (!formStarted) {
                      trackFormStart("trial_booking_form");
                      setFormStarted(true);
                    }
                  }}
                  onChange={(e) => setName(e.target.value)}
                  className={inputClasses}
                />
              </Field>
              <Field label="E-mailadres">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClasses}
                />
              </Field>
              <Field
                label="Telefoon"
                // COPY: confirm met Marlon
                hint={isFree ? "Met landcode als je geen Nederlands nummer hebt, bijvoorbeeld +32." : undefined}
              >
                <input
                  type="tel"
                  required
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className={inputClasses}
                />
              </Field>
              {error && (
                <div
                  role="alert"
                  className="text-sm text-red-400 border border-red-500/30 bg-red-500/10 px-4 py-3"
                >
                  {error}
                </div>
              )}

              <Button
                type="submit"
                className={`w-full text-center ${busy ? "opacity-50 pointer-events-none" : ""}`}
              >
                {/* COPY: confirm met Marlon */}
                {busy
                  ? "Bezig..."
                  : isCode || isFree
                    ? "Gratis boeken"
                    : `Verder naar betalen · ${formatEuro(Math.round(selected.priceCents / 100))}`}
              </Button>
              <p className="text-text-muted text-xs text-center">
                {/* COPY: confirm met Marlon */}
                {isCode
                  ? codeInfo?.display.kind === "actie"
                    ? "De les is gratis en je plek staat direct vast."
                    : "Met je proefcode is de les gratis en staat je plek direct vast."
                  : isFree
                    ? "Je proefles is gratis en je plek staat direct vast. Een gratis proefles per persoon."
                    : "Je wordt doorgestuurd naar Mollie om veilig te betalen."}
              </p>
            </form>
          </div>
        </ScrollReveal>
      )}
    </>
  );

  if (embedded) return <div>{body}</div>;

  return (
    <Section className="pt-32 md:pt-40 min-h-[80vh]">
      <Container className="max-w-3xl">{body}</Container>
    </Section>
  );
}
