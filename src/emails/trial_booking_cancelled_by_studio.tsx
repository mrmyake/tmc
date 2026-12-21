import { Heading, Link, Text } from "@react-email/components";
import * as React from "react";
import { EmailLayout, emailTokens } from "./_layout";

export interface TrialBookingCancelledByStudioProps {
  firstName: string;
  className: string;
  whenLabel: string;
  reason: string;
  /** Bv. "17,00". Alleen bij een betaalde proefles; null bij een codeboeking. */
  refundAmountLabel: string | null;
  /** True als de proefcode na deze annulering weer bruikbaar is. */
  codeReusable: boolean;
  siteUrl: string;
  /** Betaalde boeking: een losse les, geen proefles (besluit 2026-12-20). */
  paid?: boolean;
}

/**
 * Annulering van een proefles door de studio (losse annulering of hele
 * sessie), spec-community-growth.md §1 "Annulering door de studio". Zelfde
 * vorm als session_cancelled_by_admin.tsx voor leden, met in plaats van de
 * credit-regel een terugbetalingsregel (betaald) of een code-regel (gratis).
 * De terugbetalingsregel noemt bewust geen termijn.
 */
export default function TrialBookingCancelledByStudio({
  firstName,
  className,
  whenLabel,
  reason,
  refundAmountLabel,
  codeReusable,
  siteUrl,
  paid = false,
}: TrialBookingCancelledByStudioProps) {
  // COPY: confirm met Marlon
  const noun = paid ? "losse les" : "proefles";
  // Een nieuwe les kiezen: de losse les op /losse-les, de proefles op
  // /proefles (daar is hij gratis). De URL staat alleen in het href-attribuut,
  // nooit als zichtbare tekst (linkregel voor mails).
  const rebookHref = `${siteUrl}${paid ? "/losse-les" : "/proefles"}`;
  return (
    // COPY: confirm met Marlon
    <EmailLayout preview={`${className} op ${whenLabel} is geannuleerd`}>
      <Text
        style={{
          color: emailTokens.CHAMPAGNE,
          fontSize: 11,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          margin: "0 0 16px 0",
        }}
      >
        {/* COPY: confirm met Marlon */}
        {paid ? "Losse les geannuleerd" : "Proefles geannuleerd"}
      </Text>
      <Heading
        as="h1"
        style={{
          fontFamily: emailTokens.FONT_SERIF,
          fontWeight: 300,
          fontSize: 34,
          lineHeight: 1.15,
          letterSpacing: "-0.02em",
          color: emailTokens.STONE_100,
          margin: "0 0 24px 0",
        }}
      >
        {/* COPY: confirm met Marlon */}
        Hé {firstName || "daar"}, je {noun} gaat niet door.
      </Heading>

      <Text style={{ color: emailTokens.STONE_100, margin: "0 0 20px 0" }}>
        {/* COPY: confirm met Marlon */}
        We moeten je {noun} {className} van {whenLabel} annuleren. Reden: {reason}.
      </Text>

      {refundAmountLabel && (
        <Text style={{ color: emailTokens.STONE_100, margin: "0 0 20px 0" }}>
          {/* COPY: confirm met Marlon */}
          Je betaling van {refundAmountLabel} euro storten we volledig terug op
          de rekening waarmee je hebt betaald. Je hoeft daar niets voor te doen.
        </Text>
      )}

      {codeReusable && (
        <Text style={{ color: emailTokens.STONE_100, margin: "0 0 20px 0" }}>
          {/* COPY: confirm met Marlon */}
          Je proefcode is weer te gebruiken voor een andere les.
        </Text>
      )}

      <Text
        style={{
          color: emailTokens.STONE_500,
          fontSize: 13,
          margin: "0 0 28px 0",
          lineHeight: 1.6,
        }}
      >
        {/* COPY: confirm met Marlon */}
        Wil je een andere les proberen?{" "}
        <Link href={rebookHref} style={{ color: emailTokens.CHAMPAGNE, textDecoration: "underline" }}>
          Kies een nieuwe les
        </Link>
        . Vragen? Antwoord gerust op deze mail.
      </Text>
    </EmailLayout>
  );
}
