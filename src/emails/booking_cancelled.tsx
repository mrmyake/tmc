import { Button, Heading, Text } from "@react-email/components";
import * as React from "react";
import { EmailLayout, emailTokens } from "./_layout";
import { cancelMessage, type CancelVariant } from "@/lib/member/cancel-copy";

export interface BookingCancelledProps {
  firstName: string;
  className: string;
  whenLabel: string;
  /**
   * Wat deze annulering voor het lid betekent (src/lib/member/cancel-copy.ts).
   * Dezelfde variant en dezelfde tekst als de melding in de app.
   */
  variant: CancelVariant;
  /** De les was verschoven en daardoor kosteloos te annuleren. */
  rescheduled?: boolean;
  /** Alleen bij extra_refund: het bedrag dat teruggaat, in centen. */
  amountCents?: number | null;
  siteUrl: string;
}

export default function BookingCancelled({
  firstName,
  className,
  whenLabel,
  variant,
  rescheduled = false,
  amountCents = null,
  siteUrl,
}: BookingCancelledProps) {
  const message = cancelMessage({ variant, rescheduled, amountCents, creditReturnFailed: false });
  return (
    <EmailLayout preview={`Geannuleerd: ${className} · ${whenLabel}`}>
      <Text
        style={{
          color: emailTokens.CHAMPAGNE,
          fontSize: 11,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          margin: "0 0 16px 0",
        }}
      >
        Annulering bevestigd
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
        Hé {firstName || "daar"}, je sessie staat niet meer.
      </Heading>

      <Text style={{ color: emailTokens.STONE_100, margin: "0 0 20px 0" }}>
        {className}, {whenLabel}.
      </Text>

      <Text
        style={{
          color: emailTokens.STONE_500,
          fontSize: 13,
          margin: "0 0 28px 0",
        }}
      >
        {message}
      </Text>

      <Button
        href={`${siteUrl}/app/rooster`}
        style={{
          backgroundColor: emailTokens.CHAMPAGNE,
          color: emailTokens.INK_900,
          fontSize: 12,
          fontWeight: 500,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          padding: "14px 28px",
          textDecoration: "none",
        }}
      >
        {/* COPY: confirm met Marlon */}
        Open je rooster
      </Button>
    </EmailLayout>
  );
}
