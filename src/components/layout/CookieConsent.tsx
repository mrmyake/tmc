"use client";

import { useState, useEffect, useId } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  COOKIE_SETTINGS_EVENT,
  getStoredConsent,
  setConsent,
} from "@/lib/consent";
import { needsConsentPrompt } from "@/lib/consent-core";
import { Button } from "@/components/ui/Button";
import { QuietLink } from "@/components/ui/QuietLink";
import Link from "next/link";

/**
 * Cookiebanner met twee categorieen (spec-conversiemeting.md,
 * Consentmapping): analytische cookies (analytics_storage) en
 * advertentiemeting (ad_storage en ad_user_data). ad_personalization blijft
 * altijd denied.
 *
 * Verschijnt zonder keuze, en eenmalig opnieuw bij een keuze in het oude
 * formaat (die ging alleen over analytisch). De link "Cookie-instellingen"
 * (CookieSettingsButton) heropent hem met de huidige keuze voorgevuld.
 *
 * Onder 640 px breed is de dichte toestand compact (een zin, twee even
 * brede knoppen, hoogstens 150 px); "Zelf kiezen" opent daar het gewone
 * uitgebreide paneel. Vanaf 640 px, en zodra het paneel uitgeklapt is,
 * verandert er niets. Keuzes, opslag en logica zijn in beide gelijk.
 *
 * Een component, twee mounts: SiteShell en, via ProgrammaCookieConsent, de
 * layout van /12-weken-programma. Het gedrag is daardoor overal gelijk.
 */
export function CookieConsent() {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [ads, setAds] = useState(false);
  const analyticsId = useId();
  const adsId = useId();

  useEffect(() => {
    const prefill = () => {
      const stored = getStoredConsent();
      setAnalytics(stored?.choice.analytics === "granted");
      // Een oude keuze is nooit advertentietoestemming.
      setAds(Boolean(stored && !stored.legacy && stored.choice.ads === "granted"));
      return stored;
    };

    if (needsConsentPrompt(prefill())) setVisible(true);

    const reopen = () => {
      prefill();
      setExpanded(true);
      setVisible(true);
    };
    window.addEventListener(COOKIE_SETTINGS_EVENT, reopen);
    return () => window.removeEventListener(COOKIE_SETTINGS_EVENT, reopen);
  }, []);

  // Zolang de banner zichtbaar is staat er een attribuut op <html>, zodat
  // andere vaste elementen (de vaste intakebalk op /12-weken-programma) hem
  // niet overlappen. Het verdwijnt bij sluiten en bij unmount. Geen invloed op
  // de toestemmingslogica of het uiterlijk.
  useEffect(() => {
    if (!visible) return;
    const root = document.documentElement;
    root.setAttribute("data-cookie-banner", "open");
    return () => root.removeAttribute("data-cookie-banner");
  }, [visible]);

  const save = (choice: { analytics: boolean; ads: boolean }) => {
    setConsent({
      analytics: choice.analytics ? "granted" : "denied",
      ads: choice.ads ? "granted" : "denied",
    });
    setVisible(false);
    setExpanded(false);
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ y: 100, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 100, opacity: 0 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className={`fixed bottom-0 left-0 right-0 z-50 ${expanded ? "p-4 md:p-6" : "p-0 sm:p-4 md:p-6"}`}
          role="dialog"
          aria-label="Cookie-instellingen"
        >
          <div
            className={`mx-auto max-w-3xl max-h-[85vh] overflow-y-auto bg-bg-elevated border border-bg-subtle shadow-2xl ${expanded ? "p-6 md:p-8" : "p-4 sm:p-6 md:p-8"}`}
            style={
              expanded
                ? undefined
                : { paddingBottom: "max(1rem, env(safe-area-inset-bottom, 0px))" }
            }
          >
            {/* Compact, alleen op een telefoon en alleen dicht. */}
            {!expanded && (
              <div className="sm:hidden">
                <p className="text-text-muted text-[13px] leading-snug">
                  {/* COPY: confirm met Marlon */}
                  Mogen we je bezoek meten? Alleen statistieken en advertentiemeting, geen profielen.{" "}
                  <Link
                    href="/privacybeleid"
                    className="text-text underline underline-offset-4 decoration-text-muted/40 hover:text-accent"
                  >
                    {/* COPY: confirm met Marlon */}
                    Privacy
                  </Link>
                  <span aria-hidden className="mx-1.5 text-text-muted/50">
                    &middot;
                  </span>
                  <button
                    type="button"
                    onClick={() => setExpanded(true)}
                    className="text-text underline underline-offset-4 decoration-text-muted/40 hover:text-accent cursor-pointer"
                  >
                    {/* COPY: confirm met Marlon */}
                    Zelf kiezen
                  </button>
                </p>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => save({ analytics: true, ads: true })}
                    className="inline-flex min-h-[44px] items-center justify-center bg-accent border border-accent text-bg text-xs font-medium uppercase tracking-[0.18em] cursor-pointer active:scale-[0.99]"
                  >
                    {/* COPY: confirm met Marlon */}
                    Accepteren
                  </button>
                  <button
                    type="button"
                    onClick={() => save({ analytics: false, ads: false })}
                    className="inline-flex min-h-[44px] items-center justify-center border border-text-muted/30 text-text text-xs font-medium uppercase tracking-[0.18em] cursor-pointer active:scale-[0.99]"
                  >
                    {/* COPY: confirm met Marlon */}
                    Weigeren
                  </button>
                </div>
              </div>
            )}

            <div className={expanded ? "" : "hidden sm:block"}>
            <p className="text-text text-sm leading-relaxed mb-1">
              {/* COPY: confirm met Marlon */}
              Wij gebruiken cookies
            </p>
            <p className="text-text-muted text-sm leading-relaxed mb-2">
              {/* COPY: confirm met Marlon */}
              We gebruiken analytische cookies om onze website te verbeteren.
              Met jouw toestemming meten we ook of onze advertenties tot een
              proefles of aanmelding leiden. We bouwen geen advertentieprofielen
              en doen niet aan remarketing.
            </p>
            <p className="text-text-muted text-sm leading-relaxed mb-6">
              {/* COPY: confirm met Marlon */}
              Meer weten? Lees onze{" "}
              <QuietLink href="/privacybeleid">privacyverklaring</QuietLink>.
            </p>

            {expanded && (
              <fieldset className="mb-6 border-y border-bg-subtle divide-y divide-bg-subtle">
                <legend className="sr-only">
                  {/* COPY: confirm met Marlon */}
                  Kies per categorie
                </legend>
                <label
                  htmlFor={analyticsId}
                  className="flex items-start gap-4 py-4 cursor-pointer"
                >
                  <input
                    id={analyticsId}
                    type="checkbox"
                    checked={analytics}
                    onChange={(e) => setAnalytics(e.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                  />
                  <span>
                    <span className="block text-text text-sm">
                      {/* COPY: confirm met Marlon */}
                      Analytische cookies
                    </span>
                    <span className="block text-text-muted text-sm leading-relaxed">
                      {/* COPY: confirm met Marlon */}
                      Bezoekersstatistieken via Google Analytics, zodat we zien
                      welke pagina&apos;s werken en welke niet.
                    </span>
                  </span>
                </label>
                <label
                  htmlFor={adsId}
                  className="flex items-start gap-4 py-4 cursor-pointer"
                >
                  <input
                    id={adsId}
                    type="checkbox"
                    checked={ads}
                    onChange={(e) => setAds(e.target.checked)}
                    className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-accent)]"
                  />
                  <span>
                    <span className="block text-text text-sm">
                      {/* COPY: confirm met Marlon */}
                      Advertentiemeting
                    </span>
                    <span className="block text-text-muted text-sm leading-relaxed">
                      {/* COPY: confirm met Marlon */}
                      Meten of een advertentie van Google tot een proefles of
                      aanmelding leidt. Geen persoonlijke advertenties en geen
                      remarketing.
                    </span>
                  </span>
                </label>
              </fieldset>
            )}

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
              <Button
                onClick={() => save({ analytics: true, ads: true })}
                className="text-sm"
              >
                {/* COPY: confirm met Marlon */}
                Accepteren
              </Button>
              <Button
                variant="secondary"
                onClick={() => save({ analytics: false, ads: false })}
                className="text-sm"
              >
                {/* COPY: confirm met Marlon */}
                Weigeren
              </Button>
              {expanded ? (
                <Button
                  variant="secondary"
                  onClick={() => save({ analytics, ads })}
                  className="text-sm"
                >
                  {/* COPY: confirm met Marlon */}
                  Keuze opslaan
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  onClick={() => setExpanded(true)}
                  className="text-sm"
                >
                  {/* COPY: confirm met Marlon */}
                  Zelf kiezen
                </Button>
              )}
            </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
