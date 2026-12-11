"use client";

import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { trackCTA } from "@/lib/analytics";

/**
 * De plekken waar een knop naar de intake op /12-weken-programma kan staan.
 * De plek gaat mee in het label van het bestaande GA4-event cta_click, zodat
 * de klikken per plek te onderscheiden zijn (spec-analytics.md).
 */
export type ProgrammaCtaPosition =
  | "eerste scherm"
  | "vaste balk"
  | "prijsblok studio"
  | "prijsblok online"
  | "afsluiting"
  | "kopbalk";

interface ProgrammaIntakeButtonProps {
  href: string;
  /** Knoptekst zoals die in het label komt; de zichtbare inhoud is `children`. */
  label: string;
  position: ProgrammaCtaPosition;
  variant?: ComponentProps<typeof Button>["variant"];
  className?: string;
  children: ReactNode;
}

/**
 * Knop naar de intake met meting op de klik (nooit op mount). Hergebruikt het
 * bestaande cta_click-event via trackCTA, met dezelfde page_location-conventie
 * als de andere call-sites (het pad). Geen nieuw event, geen waarde.
 */
export function ProgrammaIntakeButton({
  href,
  label,
  position,
  variant = "primary",
  className,
  children,
}: ProgrammaIntakeButtonProps) {
  return (
    <Button
      href={href}
      variant={variant}
      className={className}
      onClick={() => trackCTA(`${label} | ${position}`, "/12-weken-programma")}
    >
      {children}
    </Button>
  );
}
