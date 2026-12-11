import { ProgrammaFooter } from "./_components/ProgrammaFooter";
import { ProgrammaCookieConsent } from "./_components/ProgrammaCookieConsent";

/**
 * Gedeelde eigen chrome voor /12-weken-programma én /12-weken-programma/intake:
 * de mockup's footer (merk, adres, disclaimer). De topbar (transparant over de
 * donkere hero) renderen de pagina's zelf, omdat hij de campagneparameters uit
 * hun searchParams nodig heeft (zie ProgrammaTopbar). SiteShell sluit beide
 * routes uit van de standaard Navbar/Footer/InfoOptInBanner (zie
 * src/components/layout/SiteShell.tsx), dus deze layout is de enige chrome
 * die deze twee pagina's krijgen.
 *
 * CookieConsent nemen we hier wél expliciet zelf mee: dit is een publieke
 * marketingpagina, geen auth/CMS-scherm zoals /app, /studio, /login of
 * /checkin. Die andere door SiteShell uitgesloten routes missen de banner
 * bewust omdat ze geen publiek marketingverkeer krijgen. GA4 laadt sitebreed
 * (zie layout.tsx) met
 * Consent Mode v2 default "denied", dus zonder banner hier zou een
 * bezoeker die alleen deze pagina bezoekt nooit de kans krijgen om
 * toestemming te geven of te weigeren.
 */
export default function ProgrammaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      {children}
      <ProgrammaFooter />
      <ProgrammaCookieConsent />
    </div>
  );
}
