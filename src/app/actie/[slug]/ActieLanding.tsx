"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { MessageCircle } from "lucide-react";
import { pushDataLayer } from "@/lib/data-layer";

/**
 * De actiepagina zelf (spec-proefles-funnel.md): alleen het woordmerk, één
 * aanbod, de eerste lessen om direct aan te tikken en één knop. Mobiele
 * volgorde: woordmerk, foto (132 px), pill, kop, lead, lijst "Kies je les",
 * link naar alle lessen, knop, voordelen, kleine lettertjes, footer. Alle teksten komen als props van de server
 * (src/lib/actie/content.ts); deze component kent geen proefcode en krijgt er
 * ook geen: de knop gaat naar /actie/[slug]/start, die de rest server-side
 * regelt.
 *
 * De knop en de lesrijen zijn gewone <a>, geen next/link: de startroute mag
 * nooit vooraf opgehaald worden.
 */

export interface ActieRoosterRow {
  key: string;
  /** Startroute met de gekozen les (of dag vrij trainen) en de attributie. */
  href: string;
  /** "di 18 nov", al opgemaakt in Europe/Amsterdam. */
  day: string;
  /** "09:00". */
  time: string;
  title: string;
  /** "60 min, Marlon". */
  meta: string;
  /** Rechts in de rij: "Gratis", "Nog 2" of "Bijna vol". */
  badge: string;
  /** Weinig plekken: het label krijgt de accentkleur. */
  few: boolean;
}

/** Foto bovenaan: de yogaruimte (met terugval op het portret) of het portret. */
export interface ActiePhoto {
  kind: "portret" | "yogaruimte";
  portraitUrl: string | null;
  yoga: { src: string; alt: string };
}

interface Props {
  slug: string;
  content: {
    pill: string;
    h1: string;
    lead: string;
    benefits: readonly { title: string; text: string }[];
    roosterTitle: string;
    allLessonsLink: string;
  };
  shared: {
    cta: string;
    ctaSub: string;
    whatsappHelp: string;
    whatsappAria: string;
    roosterLive: string;
    roosterEmpty: string;
    smallPrint: string;
    privacy: string;
    terms: string;
  };
  googleScore: { score: string; reviews: string };
  rows: ActieRoosterRow[];
  photo: ActiePhoto;
  startHref: string;
  whatsappHref: string;
  address: string;
}

const FOCUS_RING =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const CTA_CLASS = `flex min-h-[54px] w-full items-center justify-center rounded-[4px] bg-accent px-6 text-[15px] font-semibold text-ink-900 transition-colors duration-300 hover:bg-accent-hover ${FOCUS_RING}`;
const SERIF = "font-[family-name:var(--font-playfair)]";

export function ActieLanding({
  slug,
  content,
  shared,
  googleScore,
  rows,
  photo,
  startHref,
  whatsappHref,
  address,
}: Props) {
  // De vaste balk op mobiel is er alleen als zowel de lijst als de knop in de
  // pagina uit beeld zijn, en nooit zolang de cookiemelding open is (die
  // zet data-cookie-banner op <html>; zelfde patroon als ProgrammaStickyCta).
  // Beide starten op "in beeld" (server en eerste render gelijk); de
  // observers corrigeren direct na het laden. Zonder lijst (lege preview)
  // telt alleen de knop.
  const ctaRef = useRef<HTMLAnchorElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [ctaInView, setCtaInView] = useState(true);
  const [listInView, setListInView] = useState(true);
  const [bannerOpen, setBannerOpen] = useState(false);
  const [yogaFailed, setYogaFailed] = useState(false);

  useEffect(() => {
    const observers: IntersectionObserver[] = [];
    if (typeof IntersectionObserver !== "undefined") {
      const watch = (el: Element | null, set: (visible: boolean) => void) => {
        if (!el) return;
        const observer = new IntersectionObserver(([entry]) => set(entry.isIntersecting), {
          threshold: 0,
        });
        observer.observe(el);
        observers.push(observer);
      };
      watch(ctaRef.current, setCtaInView);
      watch(listRef.current, setListInView);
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

  const hasRows = rows.length > 0;
  const showBar = !ctaInView && (!hasRows || !listInView) && !bannerOpen;
  const useYoga = photo.kind === "yogaruimte" && !yogaFailed;
  const onWhatsapp = () => pushDataLayer("actie_whatsapp_click", { slug });

  const ctaBlock = (
    <div className="mt-6 min-[900px]:mt-8">
      <a
        ref={ctaRef}
        href={startHref}
        onClick={() => pushDataLayer("proefles_cta_click", { variant: "actie", slug })}
        className={CTA_CLASS}
      >
        {shared.cta}
      </a>
      <p className="mt-3 text-center text-sm text-stone-100/62">{shared.ctaSub}</p>
      <a
        href={whatsappHref}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onWhatsapp}
        className={`mt-4 flex items-center justify-center gap-2 rounded-[4px] text-sm text-stone-100 underline decoration-stone-100/40 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent ${FOCUS_RING}`}
      >
        <MessageCircle size={16} strokeWidth={1.5} aria-hidden />
        {shared.whatsappHelp}
      </a>
    </div>
  );

  return (
    <div className="min-h-screen bg-ink-900 text-stone-100">
      <header className="mx-auto max-w-6xl px-6 py-3 min-[900px]:py-5 lg:px-8">
        {/* Alleen het woordmerk: geen link, geen menu. */}
        <p className={`${SERIF} text-xl tracking-[-0.01em] text-stone-100`}>
          The Movement <span className="text-accent">Club</span>
        </p>
      </header>

      <main className="mx-auto max-w-6xl pb-32 min-[900px]:grid min-[900px]:grid-cols-2 min-[900px]:items-start min-[900px]:gap-14 min-[900px]:px-8 min-[900px]:pb-20">
        {/* Foto: mobiel een strook van 132 px over de volle breedte, desktop sticky links */}
        <div className="relative h-[132px] w-full overflow-hidden bg-[#171412] min-[900px]:sticky min-[900px]:top-8 min-[900px]:h-[640px] min-[900px]:rounded-[8px]">
          {useYoga ? (
            <Image
              src={photo.yoga.src}
              alt={photo.yoga.alt}
              fill
              priority
              sizes="(min-width: 900px) 560px, 100vw"
              onError={() => setYogaFailed(true)}
              className="object-cover object-[center_48%] min-[900px]:object-center"
            />
          ) : (
            photo.portraitUrl && (
              <Image
                src={photo.portraitUrl}
                alt="Trainer Marlon in de studio"
                fill
                priority
                sizes="(min-width: 900px) 560px, 100vw"
                className="object-cover object-[center_25%]"
              />
            )
          )}
          <div className="absolute bottom-2 left-3 flex items-center gap-2 rounded-[4px] bg-ink-900/85 px-2.5 py-1.5 text-xs backdrop-blur-sm min-[900px]:bottom-4 min-[900px]:left-4 min-[900px]:px-3 min-[900px]:py-2 min-[900px]:text-sm">
            <span aria-hidden className="text-accent">
              ★
            </span>
            <span className="font-semibold text-stone-100">{googleScore.score}</span>
            <span className="text-stone-100/80">op Google, {googleScore.reviews}</span>
          </div>
        </div>

        <div className="px-6 pt-4 min-[900px]:px-0 min-[900px]:pt-2">
          <span className="inline-flex items-center rounded-full border border-accent/60 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.16em] text-accent min-[900px]:px-4 min-[900px]:py-1.5 min-[900px]:text-xs">
            {content.pill}
          </span>
          <h1
            className={`${SERIF} mt-3 text-[30px] leading-[1.08] tracking-[-0.02em] text-stone-100 min-[900px]:mt-6 min-[900px]:text-5xl min-[900px]:leading-[1.05]`}
          >
            {content.h1}
          </h1>
          <p className="mt-3 max-w-xl text-base leading-snug text-stone-100/70 min-[900px]:mt-5 min-[900px]:text-lg min-[900px]:leading-relaxed min-[900px]:text-stone-100/62">
            {content.lead}
          </p>

          {hasRows ? (
            <section aria-labelledby="actie-rooster" className="mt-5 min-[900px]:mt-8">
              <div className="flex items-baseline justify-between gap-4">
                <h2 id="actie-rooster" className={`${SERIF} text-xl text-stone-100 min-[900px]:text-2xl`}>
                  {content.roosterTitle}
                </h2>
                <span className="hidden text-xs uppercase tracking-[0.16em] text-stone-100/62 min-[900px]:inline">
                  {shared.roosterLive}
                </span>
              </div>
              <ul ref={listRef} className="mt-3 overflow-hidden rounded-[8px] bg-[#171412]">
                {rows.map((row) => (
                  <li key={row.key} className="border-b border-stone-100/14 last:border-b-0">
                    <a
                      href={row.href}
                      onClick={() =>
                        pushDataLayer("proefles_cta_click", { variant: "actie_les", slug })
                      }
                      className={`flex min-h-[54px] items-center gap-3 px-4 py-2.5 transition-colors hover:bg-stone-100/5 min-[900px]:gap-4 min-[900px]:py-4 ${FOCUS_RING}`}
                    >
                      <div className="w-[78px] shrink-0 whitespace-nowrap min-[900px]:w-[76px]">
                        <div className="text-[11px] uppercase tracking-[0.08em] text-stone-100/62 min-[900px]:text-xs">
                          {row.day}
                        </div>
                        <div className={`${SERIF} mt-0.5 text-lg leading-none text-stone-100 min-[900px]:text-xl`}>
                          {row.time}
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-stone-100">{row.title}</div>
                        <div className="mt-0.5 truncate text-xs text-stone-100/62">{row.meta}</div>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-medium ${row.few ? "text-accent" : "text-stone-100/62"}`}
                      >
                        {row.badge}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-center text-sm">
                <a
                  href={startHref}
                  className={`rounded-[4px] text-stone-100 underline decoration-stone-100/40 underline-offset-4 transition-colors hover:text-accent hover:decoration-accent ${FOCUS_RING}`}
                >
                  {content.allLessonsLink}
                </a>
              </p>
              {ctaBlock}
            </section>
          ) : (
            <>
              <p className="mt-5 text-sm text-stone-100/62">{shared.roosterEmpty}</p>
              {ctaBlock}
            </>
          )}

          <ol className="mt-10 divide-y divide-stone-100/14 border-y border-stone-100/14 min-[900px]:mt-12">
            {content.benefits.map((benefit, i) => (
              <li key={benefit.title} className="flex gap-5 py-5">
                <span aria-hidden className={`${SERIF} w-6 shrink-0 text-2xl leading-none text-accent`}>
                  {i + 1}
                </span>
                <div>
                  <h2 className="text-base font-medium text-stone-100">{benefit.title}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-stone-100/62">{benefit.text}</p>
                </div>
              </li>
            ))}
          </ol>

          <p className="mt-10 text-xs leading-relaxed text-stone-100/62">{shared.smallPrint}</p>

          <footer className="mt-10 border-t border-stone-100/14 pt-6 text-xs text-stone-100/62">
            <p>{address}</p>
            <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
              <Link
                href="/privacybeleid"
                className={`rounded-[4px] underline underline-offset-4 hover:text-accent ${FOCUS_RING}`}
              >
                {shared.privacy}
              </Link>
              <Link
                href="/voorwaarden"
                className={`rounded-[4px] underline underline-offset-4 hover:text-accent ${FOCUS_RING}`}
              >
                {shared.terms}
              </Link>
            </p>
          </footer>
        </div>
      </main>

      {/* Vaste balk, alleen mobiel en alleen als de knop in de pagina uit
          beeld is. inert zolang hij verborgen is, zodat hij niet in de
          tabvolgorde zit; padding houdt rekening met de home-indicator. */}
      <div
        inert={!showBar}
        aria-hidden={!showBar}
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-stone-100/14 bg-ink-900/95 px-4 pt-3 backdrop-blur-sm transition-transform duration-300 min-[900px]:hidden ${showBar ? "translate-y-0" : "translate-y-full"}`}
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}
      >
        <div className="flex gap-3">
          <a
            href={startHref}
            onClick={() => pushDataLayer("proefles_cta_click", { variant: "actie_sticky", slug })}
            className={CTA_CLASS}
          >
            {shared.cta}
          </a>
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={shared.whatsappAria}
            onClick={onWhatsapp}
            className={`flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-[4px] border border-stone-100/14 text-stone-100 transition-colors hover:border-accent hover:text-accent ${FOCUS_RING}`}
          >
            <MessageCircle size={22} strokeWidth={1.5} aria-hidden />
          </a>
        </div>
      </div>
    </div>
  );
}
