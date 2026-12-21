import type { MetadataRoute } from "next";
import {
  getYogaStyleSlugs,
  getYogaTeacherSlugs,
} from "../../sanity/lib/fetch";
import { SITE_URL } from "@/lib/constants";
import { LOKALE_PAGINAS } from "@/content/lokaal";
import { LEGACY_DOMAINS } from "@/lib/legacy-domains/registry";
import { resolveMode } from "@/lib/legacy-domains/mode";
import { HP_PAGE_KEYS, sectionPath } from "@/lib/hormoonprofiel/slugs";
import { HP_PAGES } from "../../content/hormoonprofiel";

// De modus van hormoonprofiel.com kan wijzigen zonder deploy: de sitemap
// ververst elk uur.
export const revalidate = 3600;

// Canonieke base-URL (www) uit de gedeelde constant. Alle sitemap-URL's
// staan zo exact in de geserveerde, niet-redirectende vorm.
const BASE_URL = SITE_URL;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();

  // Alleen routes die echt bestaan en indexeerbaar zijn. /bedankt, /login,
  // /checkin en het member-portaal hebben noindex en horen hier niet.
  const staticRoutes: MetadataRoute.Sitemap = [
    { url: BASE_URL, lastModified: now, changeFrequency: "monthly", priority: 1 },
    { url: `${BASE_URL}/over`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE_URL}/aanbod`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE_URL}/prijzen`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${BASE_URL}/contact`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE_URL}/proefles`, lastModified: now, changeFrequency: "monthly", priority: 0.9 },
    { url: `${BASE_URL}/losse-les`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE_URL}/12-weken-programma`, lastModified: now, changeFrequency: "monthly", priority: 0.9 },
    { url: `${BASE_URL}/12-weken-programma/intake`, lastModified: now, changeFrequency: "monthly", priority: 0.6 },
    { url: `${BASE_URL}/rooster`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${BASE_URL}/yoga`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${BASE_URL}/yoga/docenten`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE_URL}/yoga/rooster`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${BASE_URL}/welke-yoga-past-bij-jou`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
  ];

  // Dynamische yoga-routes uit Sanity (alleen docs met een ingevulde slug;
  // docenten ook alleen als isActive). Bij een fetch-fout valt de sitemap
  // terug op de statische routes zodat de build nooit sneuvelt.
  let yogaDynamic: MetadataRoute.Sitemap = [];
  try {
    const [styleSlugs, teacherSlugs] = await Promise.all([
      getYogaStyleSlugs(),
      getYogaTeacherSlugs(),
    ]);
    yogaDynamic = [
      ...styleSlugs.map((slug) => ({
        url: `${BASE_URL}/yoga/${slug}`,
        lastModified: now,
        changeFrequency: "monthly" as const,
        priority: 0.8,
      })),
      ...teacherSlugs.map((slug) => ({
        url: `${BASE_URL}/yoga/docenten/${slug}`,
        lastModified: now,
        changeFrequency: "monthly" as const,
        priority: 0.6,
      })),
    ];
  } catch (e) {
    console.error("[sitemap] Sanity fetch failed, static routes only:", e);
  }

  // Lokale dienst- en locatiepagina's: alleen status 'live' (concept-pagina's
  // geven een redirect en horen niet in de sitemap). lastModified komt uit het
  // veld `bijgewerkt` van het contentbestand.
  const lokaal: MetadataRoute.Sitemap = Object.values(LOKALE_PAGINAS)
    .filter((p) => p.status === "live")
    .map((p) => ({
      url: `${BASE_URL}/${p.slug}`,
      lastModified: new Date(p.bijgewerkt),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    }));

  // Hormoonprofiel: alleen in een redirect-modus bestaat de sectie op TMC. Bij
  // standalone (en off) heeft hormoonprofiel.com een eigen sitemap en staat
  // /hormoonprofiel hier niet in.
  const hpMode = await resolveMode(LEGACY_DOMAINS["hormoonprofiel.com"]);
  const hormoonprofiel: MetadataRoute.Sitemap =
    hpMode === "redirect_temporary" || hpMode === "redirect_permanent"
      ? HP_PAGE_KEYS.map((key) => ({
          url: `${BASE_URL}${sectionPath(key)}`,
          lastModified: new Date(HP_PAGES[key].dateModified),
          changeFrequency: "monthly" as const,
          priority: key === "home" ? 0.8 : 0.6,
        }))
      : [];

  return [...staticRoutes, ...yogaDynamic, ...lokaal, ...hormoonprofiel];
}
