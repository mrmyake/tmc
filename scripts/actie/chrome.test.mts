// /proefles met een geldige ?actie= verbergt de marketing-chrome met een
// stijlregel op [data-site-chrome]. Deze bronbestand-test bewaakt dat de drie
// chrome-elementen het attribuut dragen en dat de pagina de regel alleen bij
// een geldige landing meegeeft (niet in de noodrem-tak).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

test("Navbar, Footer en InfoOptInBanner dragen data-site-chrome op hun wortel", () => {
  assert.match(read("src/components/layout/Navbar.tsx"), /<header\s+data-site-chrome/);
  assert.match(read("src/components/layout/Footer.tsx"), /<footer data-site-chrome/);
  assert.match(read("src/components/blocks/InfoOptInBanner.tsx"), /<motion\.div\s+data-site-chrome/);
});

test("SiteShell rendert geen andere chrome die het attribuut mist", () => {
  const shell = read("src/components/layout/SiteShell.tsx");
  // De marketing-tak: Navbar, Footer, InfoOptInBanner, CookieConsent, UtmTracker.
  // Alleen deze drie horen verborgen te worden; een nieuw element hier moet bewust
  // een keuze krijgen en deze test aanpassen.
  const tak = shell.slice(shell.lastIndexOf("<Navbar />"));
  const used = [...tak.matchAll(/<([A-Z][A-Za-z]+)\b/g)].map((m) => m[1]);
  assert.deepEqual(
    [...new Set(used)].sort(),
    ["CookieConsent", "Footer", "InfoOptInBanner", "Navbar", "PageTransition", "UtmTracker"],
  );
});

test("/proefles geeft de verbergregel alleen mee bij een geldige landing, na de noodrem-tak", () => {
  const page = read("src/app/proefles/page.tsx");
  assert.match(page, /\[data-site-chrome\]\{display:none/);
  assert.match(page, /\{landing && <style>\{ACTIE_CHROME_CSS\}<\/style>\}/);
  const noodrem = page.indexOf("isOpeningPeriodActive(period)");
  const css = page.indexOf("<style>");
  assert.ok(noodrem > 0 && css > noodrem, "de stijlregel staat na de noodrem-controle");
  // De cookiemelding en de UtmTracker blijven staan: nooit onder het attribuut.
  assert.doesNotMatch(read("src/components/layout/CookieConsent.tsx"), /data-site-chrome/);
});
