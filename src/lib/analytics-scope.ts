/**
 * De meetgrens als code: welke paden meet GA4 (G-2VFCDM4KRZ)?
 *
 * Dit bestand is leidend; `spec-analytics-scope.md` verwijst ernaar.
 * Het is een ALLOWLIST: een pad dat hier niet in staat wordt niet gemeten.
 * Een nieuwe publieke pagina moet dus bewust worden toegevoegd.
 *
 * Prefix-match op padsegmenten: "/proefles" matcht "/proefles" en
 * "/proefles/code", niet "/proefles-extra". Querystring en hash tellen
 * niet mee, een trailing slash ook niet.
 */

/** Exact te matchen paden (geen subpaden). */
const EXACT_PATHS = ["/"] as const;

/** Paden die zelf en alles eronder gemeten worden. */
const PREFIX_PATHS = [
  "/over",
  "/aanbod",
  "/prijzen",
  "/rooster",
  "/contact",
  "/proefles",
  // De betaalde losse les (sinds 2026-12-20; daarvoor /proefles/boeken).
  "/losse-les",
  "/actie",
  "/welke-yoga-past-bij-jou",
  "/yoga",
  "/12-weken-programma",
  "/huisregels",
  "/voorwaarden",
  "/privacybeleid",
  "/abonnement",
  "/kopen",
  // Hormoonprofiel (spec-hormoonprofiel.md). /hormoonprofiel is de sectie op
  // TMC. /hp-site is de interne route van hormoonprofiel.com; de browser ziet
  // daar echter de publieke paden hieronder (een rewrite verandert usePathname
  // niet), dus die staan er ook in. Ze bestaan op TMC niet als pagina.
  "/hormoonprofiel",
  "/hp-site",
  "/wat-is-personal-hormonal-profiling",
  "/waarom-is-een-persoonlijk-hormoonprofiel-belangrijk",
  "/hoe-werkt-personal-hormonal-profiling",
  "/het-belang-van-hormoontraining",
  "/voedingssupplementen",
  "/voedingsrichtlijnen",
  "/verschillende-hormoonprofielen",
  "/veel-gestelde-vragen",
  "/contact-gegevens",
] as const;

/** Uitzonderingen binnen een gemeten prefix: zelfservice na conversie. */
const EXCLUDED_PREFIXES = ["/proefles/annuleren"] as const;

function normalise(pathname: string): string {
  const [path] = pathname.split(/[?#]/);
  const trimmed = path.length > 1 ? path.replace(/\/+$/, "") : path;
  return trimmed === "" ? "/" : trimmed;
}

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function isMeasuredPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  const path = normalise(pathname);
  if (EXCLUDED_PREFIXES.some((p) => matchesPrefix(path, p))) return false;
  if ((EXACT_PATHS as readonly string[]).includes(path)) return true;
  return PREFIX_PATHS.some((p) => matchesPrefix(path, p));
}
