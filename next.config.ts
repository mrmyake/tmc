import type { NextConfig } from "next";

// Hosts van de oude domeinen (zie src/lib/legacy-domains). Houd gelijk met de
// host-conditie in de matcher van src/proxy.ts.
const LEGACY_HOSTS = "(www\\.)?(ptloosdrecht\\.nl|hormoonprofiel\\.com)";

const nextConfig: NextConfig = {
  // Next's ingebouwde trailing-slash-redirect draait vóór de proxy. Op een
  // oud domein geeft dat een extra hop (eerst /kosten/ naar /kosten op het
  // oude domein zelf, dan pas naar TMC). Daarom uit, en hieronder voor alle
  // andere hosts exact dezelfde redirect expliciet terug. De proxy handelt
  // het trailing-slash-pad van oude hosts in één hop af.
  skipTrailingSlashRedirect: true,
  // De factuur-PDF (react-pdf) leest Fraunces en Inter van schijf. Zonder
  // deze include neemt Vercel de bestanden niet mee in de serverless bundel,
  // omdat ze alleen via een runtime-pad worden geladen.
  outputFileTracingIncludes: {
    "/app/admin/facturen/**": ["./src/fonts/**"],
    // De factuuracties worden ook vanuit het ledendetail aangeroepen
    // (MaakFactuurKnop), dus daar moet de PDF ook zijn fonts vinden.
    "/app/admin/leden/**": ["./src/fonts/**"],
  },

  async redirects() {
    // De crowdfunding-campagne en daarna de Early Member-campagne zijn
    // allebei voorbij (EM gesloten 2026-11-01, fix/end-early-member-campaign).
    // Permanente redirects naar /prijzen zodat oude links (social, mail,
    // QR, Google-index) blijven werken, rechtstreeks en zonder tussenstap
    // via /early-member.
    return [
      {
        // /hormoonprofiel valt hierbuiten: de proxy handelt een pad met slash
        // daar in een hop af (naar hormoonprofiel.com of naar de canonieke
        // vorm), nooit eerst een slash-redirect en dan een domeinredirect.
        source: "/:path((?!hormoonprofiel(?:/|$)).+)/",
        destination: "/:path",
        permanent: true,
        // De header, query en cookie zijn de preview-override voor een oud
        // domein (src/lib/legacy-domains/override.ts): een gesimuleerde host
        // krijgt zijn slash-afhandeling van de proxy, net als de echte host.
        // Op production negeert de proxy ze; de rest van de site blijft gelijk.
        missing: [
          { type: "host", value: LEGACY_HOSTS },
          { type: "header", key: "x-legacy-host-test" },
          { type: "cookie", key: "__host" },
        ],
      },
      {
        source: "/crowdfunding",
        destination: "/prijzen",
        permanent: true,
      },
      {
        source: "/crowdfunding/:path*",
        destination: "/prijzen",
        permanent: true,
      },
      {
        source: "/early-member",
        destination: "/prijzen",
        permanent: true,
      },
      {
        // WS-4: /app/abonnement/nieuw is vervangen door de publieke
        // /abonnement-configurator. Permanente redirect zodat oude links
        // (bedankt-pagina, bookmarks) blijven werken; een ingelogd lid
        // komt op /abonnement uit met identify overgeslagen.
        source: "/app/abonnement/nieuw",
        destination: "/abonnement",
        permanent: true,
      },
      // Proefles altijd gratis (besluit 2026-12-20, spec-community-growth.md):
      // de gratis proefles staat op /proefles zelf en de betaalde variant op
      // /losse-les. De twee oude ingangen sturen door naar /proefles, met
      // behoud van de querystring (Next geeft die vanzelf door: ?soort=,
      // ?dag=, ?les=, ?tijd= en de campagneparameters). Bewust 307 en niet
      // permanent, zodat deze stap omkeerbaar blijft. De source is een exact
      // pad: /proefles/boeken/bedankt (de terugkeer na Mollie) blijft werken.
      {
        source: "/proefles/gratis",
        destination: "/proefles",
        permanent: false,
      },
      {
        source: "/proefles/boeken",
        destination: "/proefles",
        permanent: false,
      },
      // Tijdelijke verwijdering van de lead magnet funnel (2026-09-19,
      // chore/remove-lead-magnets). Niet permanent: deze redirects vervallen
      // zodra de funnel terugkomt.
      {
        source: "/beweeg-beter",
        destination: "/proefles",
        permanent: false,
      },
      {
        source: "/beweeg-beter/bedankt",
        destination: "/proefles",
        permanent: false,
      },
      {
        source: "/mobility-reset",
        destination: "/proefles",
        permanent: false,
      },
      {
        source: "/mobility-reset/bedankt",
        destination: "/proefles",
        permanent: false,
      },
      {
        source: "/mobility-check",
        destination: "/proefles",
        permanent: false,
      },
      {
        source: "/mobility-check/bedankt",
        destination: "/proefles",
        permanent: false,
      },
    ];
  },
  images: {
    formats: ["image/avif", "image/webp"],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
        pathname: "/images/**",
      },
      {
        // Supabase Storage buckets (avatars, etc.).
        protocol: "https",
        hostname: "xoivleieyfcxcfawgveh.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
  experimental: {
    // Tree-shake per-icon / per-component ipv barrel-file import.
    // Bespaart ~15-30 KiB gzipped over alle lucide + motion + react-email
    // callsites.
    optimizePackageImports: [
      "lucide-react",
      "framer-motion",
      "@react-email/components",
    ],
    // Server actions default body-limit is 1 MB — avatar uploads staan
    // 3 MB toe (smartphone-foto's zitten typisch 2-5 MB). Zonder deze
    // override wordt 1-3 MB stilletjes weggerejected voordat de action
    // zelfs run't; de UI ziet dan een generieke fail zonder error-msg.
    serverActions: {
      bodySizeLimit: "3mb",
    },
  },
  compiler: {
    // Strip console.log in productie; console.error/warn blijven staan
    // zodat telemetry via Vercel/Sentry werkt.
    removeConsole:
      process.env.NODE_ENV === "production" ? { exclude: ["error", "warn"] } : false,
  },
};

export default nextConfig;
