"use client";

import { useEffect, useState } from "react";
import { ProgrammaIntakeButton } from "./ProgrammaIntakeButton";

/** Id van het element rond de primaire knop in het eerste scherm. */
export const HERO_CTA_ID = "programma-hero-cta";
/** Id van de afsluitende sectie (ook het anker). */
const INTAKE_SECTION_ID = "intake";

/**
 * Vaste intakeknop onderaan op mobiel, naar het patroon van ActieLanding.
 *
 * Zichtbaar als: de knop in het eerste scherm boven het scherm uit is
 * gescrold, de afsluitende sectie (#intake) nog niet is bereikt, en de
 * cookiebanner niet open is. Na #intake blijft hij weg, zodat hij ook niet
 * terugkomt over de footer. Start verborgen (server en eerste render gelijk);
 * de observers corrigeren direct na het laden.
 *
 * Verborgen betekent inert en aria-hidden, zodat hij niet in de tabvolgorde
 * zit. z-40 ligt onder de cookiebanner (z-50), maar de banner heeft een
 * transparante rand, dus de balk wijkt er expliciet voor via het attribuut
 * dat CookieConsent op <html> zet.
 */
export function ProgrammaStickyCta({ href }: { href: string }) {
  const [heroPast, setHeroPast] = useState(false);
  const [intakeReached, setIntakeReached] = useState(false);
  const [bannerOpen, setBannerOpen] = useState(false);

  useEffect(() => {
    const hero = document.getElementById(HERO_CTA_ID);
    const intake = document.getElementById(INTAKE_SECTION_ID);
    if (typeof IntersectionObserver === "undefined") return;

    const observers: IntersectionObserver[] = [];
    if (hero) {
      const observer = new IntersectionObserver(([entry]) => {
        // Alleen "voorbij" als hij boven het scherm uit is, niet als hij nog
        // onder de vouw ligt.
        setHeroPast(!entry.isIntersecting && entry.boundingClientRect.top < 0);
      });
      observer.observe(hero);
      observers.push(observer);
    }
    if (intake) {
      const observer = new IntersectionObserver(([entry]) => {
        // Bereikt: (deels) in beeld, of al voorbij (de footer eronder).
        setIntakeReached(entry.isIntersecting || entry.boundingClientRect.top < 0);
      });
      observer.observe(intake);
      observers.push(observer);
    }

    const root = document.documentElement;
    const readBanner = () => setBannerOpen(root.hasAttribute("data-cookie-banner"));
    readBanner();
    const mutation = new MutationObserver(readBanner);
    mutation.observe(root, { attributes: true, attributeFilter: ["data-cookie-banner"] });

    return () => {
      observers.forEach((o) => o.disconnect());
      mutation.disconnect();
    };
  }, []);

  const show = heroPast && !intakeReached && !bannerOpen;

  return (
    <div
      inert={!show}
      aria-hidden={!show}
      className={`fixed inset-x-0 bottom-0 z-40 border-t border-bg-subtle bg-bg/95 px-4 pt-3 backdrop-blur-sm transition-transform duration-300 motion-reduce:transition-none md:hidden ${show ? "translate-y-0" : "translate-y-full"}`}
      style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}
    >
      <ProgrammaIntakeButton
        href={href}
        label="Plan je gratis intake"
        position="vaste balk"
        className="w-full"
      >
        {/* COPY: confirm met Marlon */}
        Plan je gratis intake
      </ProgrammaIntakeButton>
    </div>
  );
}
