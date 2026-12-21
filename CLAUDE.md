# CLAUDE.md — The Movement Club

Context document voor Claude Code sessies op het TMC project. Dekt de volledige website (design, pagina's, lead funnel, analytics, SEO, CMS). Analytics staat volledig in `spec-analytics.md`; hieronder alleen de meetgrens in het kort.

---

## Git-veiligheid

- Draai NOOIT een commando dat tracked files in de working tree overschrijft zonder eerst `git status` te lezen en de uitkomst te rapporteren. Dit geldt in elk geval voor `git checkout <ref> -- <pad>`, `git restore`, `git reset --hard` en `git clean`.
- Wissel van branch alleen vanaf een schone working tree. Is de tree vuil: `git stash push -u` met een beschrijvende message, wissel, en meld expliciet aan Ilja dat er een stash staat en hoe die terug te halen is. Nooit stilzwijgend overschrijven.
- Maak een nieuwe branch met `git checkout -b <naam>` vanaf de juiste base. Gebruik nooit `git checkout <branch> -- .` om een working tree te "synchroniseren"; dat is geen branch-wissel maar een destructieve overschrijving.
- Bij twijfel: stop en vraag. Verlies van niet-gecommit werk is nooit een acceptabele bijwerking van een voorbereidende stap.
- Geef bij `gh pr create` altijd expliciet `--head <branch>` mee zolang er parallelle sessies draaien. Zonder die vlag leidt `gh` de branch af uit de checkout waarin het commando toevallig draait, en dat is bij een worktree-workflow niet jouw branch.
- `.mcp.json` is gitignored en migreert dus niet mee naar een nieuwe git worktree. Een parallelle sessie start zonder MCP-servers tenzij het bestand handmatig wordt gekopieerd.
- Subagents krijgen nooit schrijfrechten tenzij de opdracht dat expliciet zegt. Een subagent draait nooit `git commit`, `git push`, `gh pr create` of `gh pr merge`, ook niet als hij denkt dat de wijziging klopt. Een read-only opdracht betekent lezen en rapporteren, niets anders. De hoofdsessie doet het committen en het openen van PR's, en alleen Ilja merget.

---

## Spec-ledger

- **Elk project met een eigen spec-bestand houdt daarin een ledger bij.** Dat zijn: `spec-membership-flow.md`, `spec-ledenomgeving.md`, `spec-facturatie.md`, `spec-trainingsprotocol.md`, `spec-akiles-access.md`, `spec-community-growth.md`, `spec-session-overrides.md`, `spec-vrij-trainen-slots.md`, `spec-last-minute-alerts.md`, `spec-weekcap-extra-les.md`, `spec-proefles-funnel.md`, `spec-locatiepaginas.md` en `spec-legacy-domains.md`.
- **Elke PR die gedrag, schema of data wijzigt voegt in dezelfde PR een ledger-regel toe** aan het bijbehorende spec-bestand. Geen losse opruim-PR achteraf.
- **De regel bevat vier dingen:** PR-nummer, datum, wat er gewijzigd is in één zin, en wat er bewust niet is aangeraakt. Dat laatste is geen bijzaak: het scheelt de volgende persoon een zoektocht naar werk dat nooit gedaan is.
- **Bold-lead formaat**, zoals de WS-ledger in `spec-membership-flow.md`.
- **Schrijf de regel in de PR zelf, niet na de merge.** Een ledger die achteraf wordt bijgewerkt, wordt niet bijgewerkt.
- **Identificeer op PR-nummer, niet op squash-hash.** Die hash bestaat nog niet op het moment van schrijven. De hash mag er later bij, het PR-nummer is de sleutel.

---

## Mockups

- **Losse HTML-mockups (visuele states, geen werkende code) staan in `mockups/`**, niet los in de repo-root. Bestandsnaam zonder `mockup-`-prefix (die zit al in de mapnaam), bijv. `mockups/akiles-toegang.html`.
- Een mockup op een eigen branch (bijv. `mockup/rooster-coverage-kleuren`) hoeft niet te verhuizen; deze regel geldt voor mockups die op `main` belanden.
- Verwijst een code-comment of spec-regel naar een mockupbestand, gebruik het huidige pad (`mockups/...`). Een ledger-regel die het oude root-pad beschrijft (het pad zoals het destijds was bij die PR) blijft ongewijzigd: dat is geschiedenis, geen actuele documentatie.

---

## Project Status

- **Domein:** themovementclub.nl
- **Productie:** https://www.themovementclub.nl
- **Hosting:** Vercel
- **Repo locatie:** `~/projects/tmc`
- **GA4 Measurement ID:** `G-2VFCDM4KRZ`
- **Sanity project:** `hn9lkvte` (dataset: `production`), studio op `/studio`
- **Supabase project:** `iljyitdazzhalblqetkx.supabase.co` (crowdfunding backers, forms, en vanaf april 2026 het ledensysteem)
- **Email tool:** MailerLite (`MAILERLITE_API_KEY` in env)

### Wat al gebouwd is (niet opnieuw bouwen)

- [x] Homepage (hero, filosofie, studio, trainer, aanbod, pricing, testimonials, locatie)
- [x] `/over` — verhaal, visie, studio galerij, cross-link naar hormoonprofiel.com
- [x] `/aanbod` — PT, Small Group, Mobility, Strength + FAQ
- [x] `/contact` — formulier, adres, routebeschrijving, WhatsApp
- [x] `/proefles` — aanmeldformulier, gratis & vrijblijvend
- [x] Navbar (transparant → solid on scroll) + Footer
- [x] Contact + proefles formulieren (via MailerLite + Resend)
- [x] Vercel deployment live
- [x] Sanity CMS geïnstalleerd (geregistreerde schemas: siteSettings, siteImages, openingHours, trainer, offering, faq, yogaStyle, yogaTeacher)

### Wat nog gebouwd moet worden

- [ ] **Lead magnet pagina's** (`/beweeg-beter`, `/mobility-reset`, `/mobility-check`)
- [ ] **Analytics event tracking** (custom events op formulieren en CTAs; zie `spec-analytics.md`)
- [ ] **Cookie consent banner** (AVG/GDPR, Consent Mode v2)
- [ ] **GA4 script integratie** via `@next/third-parties` (als nog niet actief)
- [ ] **MailerLite automations** (PDF → 7-dagen sequence → Mobility Check CTA)
- [ ] **PDF "Beweeg Beter" guide** (design + hosting in `/public/downloads/`)
- [ ] **Homepage lead magnet integratie** (slide-in popup + footer CTA)
- [x] **Structured data** (`ExerciseGym` met `@id` `https://www.themovementclub.nl/#business` in `src/lib/structuredData.ts`, geïnjecteerd door `layout.tsx`; `GymOrHealthClub` bestaat niet op schema.org)
- [ ] **Sitemap.xml + robots.txt** (check `next-sitemap`)
- [ ] **Open Graph tags per pagina**

### Placeholders die nog ingevuld moeten worden

| Placeholder | Locatie |
|---|---|
| Telefoonnummer `+31 6 00 00 00 00` | Footer, contact, structured data |
| KvK `00000000` | Footer |
| BTW `NL000000000B01` | Footer |
| WhatsApp `wa.me/31600000000` | Navbar CTA, contact, footer |
| Featurable widget ID | Google Reviews widget op homepage |
| Foto's | Alle `/public/images/` placeholders |

---

## Brand & Positionering

- **Naam:** The Movement Club
- **Locatie:** Industrieweg 14P, 1231 KH Loosdrecht
- **Head trainer:** Marlon (vrouw, oprichtster, ook achter hormoonprofiel.com)
- **Positionering:** Luxe, besloten, boutique, max 6 per groep
- **Pijlers:** Movement / Mobility / Strength
- **Doelgroep:** 30-55 jaar, bovengemiddeld inkomen, kwaliteitsgericht
- **Tone:** Warm, premium, zelfverzekerd. Geen sportschool-taal.

### Copy richtlijnen

- **Taal:** Nederlands primair, eventueel Engelse taglines
- **Vermijd:** "Kom nu!", "Aanbieding!", "Gainz", "No pain no gain"
- **Gebruik:** "Ontdek", "Ervaar", "Jouw traject", "Persoonlijk", "Op maat"
- **Lengte:** Kort en krachtig — liever één sterke zin dan een alinea
- **NAP consistent:** zelfde adres/telefoon op elke pagina (voor local SEO)

---

## Tech Stack

- **Framework:** Next.js 14+ (App Router, TypeScript)
- **Styling:** Tailwind CSS 4
- **Animaties:** Framer Motion
- **Hosting:** Vercel (auto-deploy via GitHub)
- **CMS:** Sanity (project `hn9lkvte`, studio op `/studio`)
- **Email:** MailerLite (forms + automations)
- **Forms backend:** Resend voor transactionele emails (indien van toepassing)
- **Analytics:** GA4 + Vercel Analytics
- **Taal:** Nederlands

### File Structure

```
~/projects/tmc/
  src/
    app/
      layout.tsx           -- GA4 + structured data + consent
      page.tsx             -- Homepage
      over/page.tsx
      aanbod/page.tsx
      contact/page.tsx
      proefles/page.tsx
      beweeg-beter/page.tsx     -- NIEUW
      mobility-reset/page.tsx   -- NIEUW
      mobility-check/page.tsx   -- NIEUW
      studio/[[...tool]]/page.tsx  -- Sanity Studio
      abonnement/page.tsx       -- configurator (publiek)
      api/
        contact/route.ts
        proefles/route.ts
        leads/route.ts        -- MailerLite subscribe endpoint
    components/
      ui/
      layout/         -- Navbar, Footer, CookieBanner
      blocks/         -- hero, sections
      forms/          -- ContactForm, ProeflesForm, LeadMagnetForm
    lib/
      constants.ts    -- Site-wide teksten, contactgegevens
      metadata.ts     -- SEO defaults
      analytics.ts    -- GA4 event helpers (zie Analytics sectie)
      sanity.ts       -- Sanity client
      mailerlite.ts   -- MailerLite API wrapper
    styles/
      globals.css
  public/
    downloads/
      beweeg-beter-guide.pdf
    images/
  sanity/
    schemas/
  CLAUDE.md          -- dit bestand
```

---

## Design System

### Kleurenpalet

De bron van waarheid is `src/app/tokens.css`; hieronder de kernwaarden.

- **Primair:** warm black `--ink-900` `#0E0C0B` (nooit `#000`)
- **Kaarten en secties:** `--ink-800` `#17140F`, verhoogd `--ink-700` `#1F1A14`
- **Tekst op donker:** Stone `--stone-100` `#F4EFE6`
- **Accent:** Champagne `--champagne` `#B9986A` (CTA's, highlights), ingedrukt `--champagne-deep` `#8A6E47`
- **Lichte vlakken:** `Section bg="stone"` (Stone als achtergrond, `--fg-on-light` als tekst)
- **Borders:** `--ink-500` `#3A342B`, op licht `--border-on-light`
- **Vormen:** kaarten 8px radius, controls 4px

### Typografie

- **Display/headings:** Fraunces (serif, premium), 400 en 500
- **Body:** Inter (400, 500, 600)
- **Techniek:** self-hosted via `next/font` in `src/app/layout.tsx`. De CSS-variabelen heten om historische redenen nog `--font-playfair` (Fraunces) en `--font-dm-sans` (Inter); in componenten `font-[family-name:var(--font-playfair)]` voor koppen.
- **Géén:** Roboto, Arial en andere generieke fonts

### Framer Motion patronen

- Page load: staggered fade-in van secties
- Hero: subtle letter-by-letter reveal op tagline
- Section entries: `whileInView` fade + translate-Y
- Cards: hover lift (`y: -4`, subtle shadow groei)
- CTA buttons: scale op hover (1.02), tap (0.98)
- Menu mobiel: slide-in vanuit rechts

### Responsive Breakpoints

```
sm:  640px   -- Mobiel landscape
md:  768px   -- Tablet
lg:  1024px  -- Desktop
xl:  1280px  -- Wide desktop
2xl: 1536px  -- Ultra-wide
```

### Referentie sites (voor inspiratie, niet kopiëren)

- equinox.com
- barrys.com
- thewell.com
- sohohouse.com

---

## Lead Magnet Funnel

De funnel (PDF "Beweeg Beter" guide, 7-Dagen Mobility Reset, Gratis Mobility Check) is op 2026-09-19 tijdelijk verwijderd in PR #189. Routes, API-endpoints en CTA's zijn weg; de MailerLite-groepen (`PDF_LEAD`, `MOBILITY_RESET`, `MOBILITY_CHECK`) en automations staan genoteerd in die PR-body voor als de funnel terugkomt.

---

## Email Automation (MailerLite)

### Lijsten/Tags

- `PDF Lead` — downloaded guide
- `Mobility Reset` — gestart met sequence
- `Mobility Check Lead` — aangevraagd
- `Proefles Lead` — aangevraagd
- `Contact Lead` — via contactformulier
- `Crowdfunding Backer` — betaalde crowdfunding tier (automatisch getagd via webhook)
- `Member` — bestaand lid (exclude van alle lead magnets)

### Automations

1. **PDF download** → tag "PDF Lead" → wacht 1 dag → start Mobility Reset sequence
2. **Mobility Reset dag 7** → CTA naar `/mobility-check`
3. **Mobility Reset dag 9 (geen klik)** → follow-up "Heb je vragen?"
4. **Mobility Check aanvraag** → email naar Marlon + auto-reply naar klant
5. **Mobility Check no-show na 7 dagen** → follow-up email
6. **Proefles aanvraag** → auto-reply + intern notificatie

**Env var:** `MAILERLITE_API_KEY` (al aanwezig in `.env.local`, terug te halen via `vercel env pull`)

---

## Analytics & Measurement

> **De meetgrens.** GA4 meet uitsluitend acquisitie op de publieke site, tot en met de conversie; productgedrag achter login gaat naar `tmc.events`. Elke nieuwe pagina, feature of uitbreiding wordt expliciet geëvalueerd op meting, en "niet meten" is een geldige uitkomst mits vastgelegd. Elke PR-body bevat daarom een regel die begint met `Analytics:` met één van drie uitkomsten: geen (plus reden), nieuw event (plus naam, parameters en een regel in het eventregister), of bestaand event ongewijzigd. De vier poorten, het volledige eventregister en de conversiebrug staan in `spec-analytics.md`.

### GA4 Script Setup

Gebruik `@next/third-parties/google` voor optimale performance:

```bash
npm install @next/third-parties
```

In `src/app/layout.tsx`:

```tsx
import { GoogleAnalytics } from '@next/third-parties/google'

export default function RootLayout({ children }) {
  return (
    <html lang="nl">
      <body>{children}</body>
      <GoogleAnalytics gaId="G-2VFCDM4KRZ" />
    </html>
  )
}
```

### Cookie Consent (AVG/GDPR + Consent Mode v2)

Verplicht voor NL sinds maart 2024. GA4 mag pas laden NÁ consent.

**Tool:** custom lightweight banner (geen Cookiebot nodig bij dit volume). Implementeer in `components/layout/CookieBanner.tsx`.

```tsx
// Default state voor consent (altijd, vóór banner keuze)
gtag('consent', 'default', {
  'analytics_storage': 'denied',
  'ad_storage': 'denied',
  'ad_user_data': 'denied',
  'ad_personalization': 'denied',
  'wait_for_update': 500
});

// Na acceptatie
gtag('consent', 'update', {
  'analytics_storage': 'granted'
});
```

Bewaar keuze in `localStorage` key `tmc-cookie-consent` (`'accepted'` | `'declined'`).

### Enhanced Measurement (GA4 Admin)

Activeer in GA4 → Admin → Data Streams → Web → Enhanced Measurement:

- [x] Page views
- [x] Scrolls (25/50/75/90%)
- [x] Outbound clicks
- [x] File downloads (vangt PDF download automatisch)

### Conversies markeren in GA4

Ga naar GA4 → Admin → Events → markeer als conversion:
- `generate_lead`
- `purchase`

### UTM Naming Convention

Gebruik consistent voor alle campagnes:

```
utm_source   = kanaal        (instagram, facebook, email, flyer, whatsapp, google)
utm_medium   = type          (social, email, print, cpc, referral)
utm_campaign = campagne naam (crowdfunding_launch, mobility_reset, beweeg_beter_ad)
utm_content  = variant       (story_v1, post_v2, bannerA)
```

Voorbeelden:
```
?utm_source=instagram&utm_medium=social&utm_campaign=crowdfunding_launch&utm_content=story_v1
?utm_source=mailerlite&utm_medium=email&utm_campaign=mobility_reset&utm_content=day7_cta
```

Bewaar UTM's in `sessionStorage` bij eerste pageview zodat ze later meegestuurd kunnen worden bij form submits (attribution over meerdere pageviews).

### KPI Framework (maandelijks rapporteren)

**Primair:**

| KPI | Doel | Bron |
|---|---|---|
| Mobility Check aanvragen | 10+/maand | `generate_lead` (mobility_check_booking) |
| PDF downloads | 50+/maand | `generate_lead` (pdf_beweeg_beter) |
| Mobility Reset opt-ins | 30+/maand | `generate_lead` (mobility_reset_optin) |
| Contactformulier submits | 5+/maand | `generate_lead` (contact_form) |
| Conversieratio bezoeker → lead | >5% | Berekend |

**Secundair:**

| KPI | Doel | Bron |
|---|---|---|
| Unieke bezoekers/maand | Groeiend | GA4 |
| Gem. sessieduur | >2 min | GA4 |
| Bounce rate homepage | <50% | GA4 |
| Pagina's per sessie | >2.5 | GA4 |
| `/mobility-check` conversieratio | >15% | GA4 funnel |
| `/beweeg-beter` conversieratio | >25% | GA4 funnel |
| Email open rate (Reset sequence) | >50% | MailerLite |
| Email click rate dag 7 CTA | >10% | MailerLite |

### Vercel Analytics (aanvullend)

Naast GA4, activeer Vercel Analytics voor:
- Core Web Vitals (LCP, CLS, INP)
- Real User Monitoring
- Geen cookie consent nodig (privacy-friendly)
- Gratis bij Vercel Hobby plan

Auto-enabled op Vercel; optioneel `@vercel/analytics` package voor custom events.

---

## SEO

### Meta tags (per pagina in `generateMetadata`)

```
Homepage:
  title: "The Movement Club | Boutique Gym & Personal Training Loosdrecht"
  description: "Persoonlijke begeleiding door trainer Marlon in een luxe, besloten studio. Movement, Mobility en Strength op maat."

Over:
  title: "Over Marlon | The Movement Club Loosdrecht"
  description: "Ontmoet Marlon, oprichtster en head trainer van The Movement Club. Haar visie op training en waarom klein, persoonlijk en besloten werkt."

Aanbod:
  title: "Trainingsaanbod | Personal Training & Small Group | The Movement Club"
  description: "Van personal training tot mobility sessions. Ontdek ons aanbod en vind de training die bij jou past."

Contact:
  title: "Contact | The Movement Club Loosdrecht"
  description: "Neem contact op met The Movement Club. Industrieweg 14P, Loosdrecht. Boek een proefles of stel je vraag."

Beweeg Beter:
  title: "Gratis Beweeg Beter Guide | The Movement Club"
  description: "Download 5 oefeningen voor betere mobiliteit. Direct toepasbaar, uitgelegd door trainer Marlon."

Mobility Reset:
  title: "7-Dagen Mobility Reset | The Movement Club"
  description: "7 dagen, 7 video's. Beweeg vrijer, sta sterker. Gratis email programma van Marlon."

Mobility Check:
  title: "Gratis Mobility Check | The Movement Club Loosdrecht"
  description: "20 minuten, 1-op-1 met Marlon. Ontdek waar jouw bewegingspatroon beter kan. Gratis en vrijblijvend."
```

### Structured Data (in `layout.tsx`)

```tsx
const structuredData = {
  "@context": "https://schema.org",
  "@type": "ExerciseGym",
  "@id": "https://www.themovementclub.nl/#business",
  "name": "The Movement Club",
  "description": "Boutique training studio in Loosdrecht. Personal training, small group sessions, mobility en strength.",
  "url": "https://www.themovementclub.nl",
  "telephone": "+31 6 00 00 00 00",
  "address": {
    "@type": "PostalAddress",
    "streetAddress": "Industrieweg 14P",
    "addressLocality": "Loosdrecht",
    "postalCode": "1231 KH",
    "addressCountry": "NL"
  },
  "geo": {
    "@type": "GeoCoordinates",
    "latitude": 52.2049,
    "longitude": 5.0822
  },
  "priceRange": "€€€",
  "image": "https://www.themovementclub.nl/og-image.jpg",
  "sameAs": [
    "https://www.instagram.com/themovementclub.nl"
  ]
};
```

### Sitemap + robots

```bash
npm install next-sitemap
```

`next-sitemap.config.js`:
```js
module.exports = {
  siteUrl: 'https://www.themovementclub.nl',
  generateRobotsTxt: true,
  exclude: ['/studio', '/studio/*', '/api/*'],
};
```

### Google Search Console

- Verifieer via DNS TXT record
- Koppel aan GA4 property
- Submit sitemap: `https://www.themovementclub.nl/sitemap.xml`
- Target zoektermen: "personal training loosdrecht", "gym loosdrecht", "sportschool loosdrecht", "mobility training loosdrecht", "personal trainer wijdemeren", "boutique gym loosdrecht", "small group training loosdrecht"

### Google Business Profile

- Bedrijfsnaam: The Movement Club
- Categorie: Gym / Personal Trainer
- Adres: Industrieweg 14P, Loosdrecht
- Openingstijden (synchroon met Sanity `openingHours`)
- Foto's van de studio
- Link naar website
- "Afspraak" URL: `/mobility-check`
- 1x/week posts (updates, content)

---

## Sanity CMS (beknopt, volledige spec in `the-movement-club-sanity-cms.md`)

Marlon beheert content via Sanity Studio op `themovementclub.nl/studio`. Login met Google.

**Geregistreerde schema's (`sanity/schemas/index.ts`):**
- `siteSettings` — site-wide teksten, contactgegevens
- `siteImages` — hero/studio/trainer foto's
- `openingHours` — openingstijden
- `trainer` — Marlon bio, foto, socials
- `offering` — aanbod items (PT, Small Group, Mobility, Strength)
- `faq` — FAQ items met `page` filter (opties in het schema: aanbod, mobility-check, algemeen; de site toont alleen `aanbod`)
- `yogaStyle`, `yogaTeacher` — yoga-minisite

Prijzen komen uit `tmc.catalogue` (Supabase), niet uit Sanity. De schema's en documenten van `pricingTier` en de crowdfunding-types zijn verwijderd (#277, #278); herstelpunt in `docs/archive/sanity-export-2026-10-07.json`. `testimonial` en `blogPost` zijn niet meer geregistreerd. Elk type in de desk structure van `sanity.config.ts` moet geregistreerd zijn: `scripts/check-sanity-structure.mjs` draait als `prebuild` en faalt de build anders.

**Render:** ISR (Incremental Static Regeneration), tijdgebaseerd via `export const revalidate` op de pagina (bijv. 60 seconden op `/yoga`). Er is geen revalidate-route of Sanity-webhook in de code; een publicatie in Sanity staat dus na de revalidate-periode live. Of er aan de Vercel- of Sanity-kant een webhook staat, valt niet uit de repo af te leiden.

**CORS origins** (sanity.io/manage):
- `https://www.themovementclub.nl` (credentials: allow)
- `https://themovementclub.nl` (credentials: allow)
- `http://localhost:3000` (credentials: allow)

---

## Environment Variables (`.env.local`)

```env
# MailerLite
MAILERLITE_API_KEY=xxx

# Sanity
NEXT_PUBLIC_SANITY_PROJECT_ID=hn9lkvte
NEXT_PUBLIC_SANITY_DATASET=production
SANITY_API_TOKEN=xxx   # alleen voor server-side schrijf-acties

# Site
NEXT_PUBLIC_SITE_URL=https://www.themovementclub.nl
NEXT_PUBLIC_GA_MEASUREMENT_ID=G-2VFCDM4KRZ

# (Crowdfunding module: verwijderd, zie #120)
# MOLLIE_API_KEY
# NEXT_PUBLIC_SUPABASE_URL
# SUPABASE_SERVICE_ROLE_KEY
```

Terug te halen uit Vercel:
```bash
vercel link
vercel env pull .env.local
```

---

## Implementatie Checklist voor Claude Code

**Analytics & tracking (prioriteit 1 — blokkeert niets, levert direct data):**
- [ ] Installeer `@next/third-parties`
- [ ] GA4 in `layout.tsx` via `<GoogleAnalytics gaId="G-2VFCDM4KRZ" />`
- [ ] Cookie consent banner met Consent Mode v2 default state
- [ ] `src/lib/analytics.ts` met alle helper functies
- [ ] Event tracking op alle formulieren (`form_start` + `generate_lead`)
- [ ] Event tracking op alle gold CTA buttons (`cta_click`)
- [ ] Event tracking op footer telefoon/WhatsApp/email links
- [ ] UTM parameters opslaan in `sessionStorage` bij eerste pageview

**Lead magnet pagina's:**
- [ ] `/beweeg-beter` landing + slide-in popup op homepage
- [ ] `/mobility-reset` opt-in pagina
- [ ] `/mobility-check` booking pagina
- [ ] MailerLite subscribe endpoint (`/api/leads`)
- [ ] Tags correct toekennen bij submit

**SEO:**
- [x] Structured data (`ExerciseGym` schema) in `layout.tsx`
- [ ] `next-sitemap` configureren
- [ ] Open Graph tags per pagina
- [ ] Canonical URLs
- [ ] Alt-text op alle afbeeldingen

**Polish:**
- [ ] Placeholders vervangen (telefoon, KvK, BTW, WhatsApp)
- [ ] Featurable widget ID instellen voor Google Reviews
- [ ] Lighthouse audit (LCP <2.5s, CLS <0.1, INP <200ms)
- [ ] Vercel Analytics activeren

---

## Navigation architecture

Role-scoped layouts onder `/app/*`. Zie `navigation-refactor-spec.md` voor de oorspronkelijke spec en `discovery-navigatie-structuur.md` voor de nav-cleanup discovery + besluiten (chore/nav-cleanup).

### Marketing (publiek)

Top-nav (`Navbar.tsx`) is gesplitst in twee visuele clusters, zelfde styling, alleen gescheiden door een verticale divider:
- **Content-cluster** (`NAV_LINKS` in `src/lib/constants.ts`): Aanbod (+dropdown), Rooster, Prijzen, Word lid (vaste link naar `/abonnement`; de Early Member-campagne is gesloten per 2026-11-01 en `/early-member` redirect permanent naar `/prijzen`), Over ons.
- **Actie-cluster**: "Inloggen" (secundair, target `/app`; geen client-side auth-check meer, `/app` redirect't zelf naar `/login` voor uitgelogde bezoekers) + "Gratis proefles" (primaire CTA, target `/proefles`; de proefles is sinds 2026-12-20 altijd gratis, de betaalde losse les staat op `/losse-les`).

"Home" staat niet meer in de top-nav (was een functieloos duplicaat van het logo) en "Contact" is verplaatst naar footer-only. Beide pagina's (`/`, `/contact`) bestaan gewoon en zijn bereikbaar via het logo resp. de footer. De footer (`Footer.tsx`) gebruikt een aparte, volledige lijst `FOOTER_NAV_LINKS` (Home + de content-cluster-items + Contact).

`/12-weken-programma` (eigen microsite, geen standaard Navbar/Footer) heeft een terugroute naar `/aanbod` in `ProgrammaTopbar.tsx`: de Aanbod-dropdown is het enige binnenkomstpunt via de site, er is geen losse sectie op `/aanbod` zelf. Die terugroute verdwijnt zodra de URL advertentie- of campagneparameters bevat (`hasAttribution`, PR #370): advertentieverkeer komt niet uit `/aanbod` en voor die bezoekers is de link een uitgang. Onder `sm` toont de link alleen het pijltje (tikvlak 44 bij 44 px). Het logo en alle intakelinks dragen de parameters mee via `withAttribution`. Op mobiel staat er na het eerste scherm een vaste intakeknop (`ProgrammaStickyCta`) die wijkt voor de cookiebanner (`data-cookie-banner` op `<html>`).

### Lid-app, trainer-app, admin

**Rollen (`profiles.role` — single string):**
- `member` — betalend lid
- `trainer` — trainer zonder admin-rechten
- `admin` — superset; heeft toegang tot admin-cockpit, trainer-views en rooster

Het schema ondersteunt geen role-arrays. "Trainer+member" combos zijn niet mogelijk; admins zijn per definitie superset.

**Default landing per rol (post-login redirect in `/auth/callback`):**
- `member` → `/app` (bare dashboard-landing; **niet** `/app/rooster`; dat was de oorspronkelijke spec, maar sinds de landing-flip van 2026-07-12 is de ledenlanding gewoon `/app`)
- `trainer` met `is_pt_available` op de eigen actieve trainers-rij → `/app/trainer/agenda` (sinds PT-agenda PR D, 2026-07-14; was `/app/trainer/sessies`)
- `trainer` zonder PT → `/app/trainer` (`TRAINER_HOME`, trainer-home met eigen lessen en uren; sinds fix/trainer-pt-scope, 2026-09-27). Zo'n trainer ziet geen enkele PT-ingang: `TrainerNav` toont Agenda en Boeken alleen bij PT (vlag `ptTrainer` via de outer layout en `AppChrome`), en `/app/trainer/agenda`, `/app/trainer/boeken` en `/app/trainer/klant/[id]` sturen hem naar `/app/trainer`. Server-side gate voor alles wat PT raakt: `requirePtTrainerOrAdmin(trainerId?)` (`src/lib/admin/require-pt-trainer-or-admin.ts`, spiegel van `tmc.is_pt_trainer_for`); `requireTrainerOrAdmin` blijft voor niet-PT-stafwerk (check-in, kiosk, room-control, eigen lessen, aanwezigheid).
- `admin` → `/app/trainer/agenda` (met trainer-kiezer) als er een actieve eigen `trainers`-rij bestaat (bv. Marlon), anders ongewijzigd `/app/admin`

Een expliciete interne `next`-param in de magic-link wordt gehonoreerd (m.u.v. bare `/app`, die vangen we op). Open-redirect geblokkeerd via `//`-prefix-check. De mapping en de `next`-validatie staan op één plek, `src/lib/auth/role-landing.ts` (`safeNextPath`, `resolveRoleLanding`, `postLoginTarget`), gebruikt door `verifyLoginOtp`, `/auth/callback` (PKCE), `/auth/confirm` (token_hash, trainer-invites), de implicit-fallback en `/login` met bestaande sessie. `/app` stuurt rol `trainer` door via `resolveRoleLanding` (agenda of trainer-home); admins en leden niet.

**Drie layouts, één auth-guard:**
- `src/app/app/layout.tsx` — outer: auth-guard + `ensureProfile`, berekent `eligibleForSchema`/`eligibleForPt` (zie hieronder) en geeft die + `firstName`/`role` door aan `AppChrome`.
- `src/app/app/AppChrome.tsx` — client-switcher: op basis van `usePathname()` rendert 'ie `MemberNav`, `TrainerNav`, of niets (voor admin — die heeft zijn eigen shell).
- `src/app/app/trainer/layout.tsx` — autorisatie-guard; redirect naar `/app` bij wrong role.
- `src/app/app/admin/layout.tsx` — autorisatie-guard; `AdminShell` met eigen sidebar + header.

**MemberNav (nav-cleanup, exact 5 vaste tabs, desktop + mobiele bottom-tab-bar):**
- Home (`/app`) · Rooster (`/app/rooster`) · Boekingen (`/app/boekingen`, paginatitel blijft "Mijn boekingen") · Producten (`/app/producten`) · **Meer**
- **Meer** (`MemberMoreMenu.tsx`, dropdown-paneel zelfde stijl als AvatarDropdown): Profiel (`/app/profiel`), Toegang (`/app/toegang`, alleen in de native app via `Capacitor.isNativePlatform()`; deurtoegang via Bluetooth, zie `spec-akiles-access.md`), Account en instellingen (`/app/abonnement`, `/app/facturen` blijft bereikbaar via een link op die pagina), Schema (`/app/schema`, conditioneel — zie hieronder), PT (`/app/pt`, conditioneel), Support (`/app/support`), en een externe link terug naar de marketingsite (opent `/` in een nieuw tabblad).
- "Vrij trainen" heeft bewust geen eigen tab meer — die ingang loopt via de bestaande link op `/app/rooster`.

**Schema-conditie (hersteld, was sinds een regressie onvoorwaardelijk zichtbaar):** "ooit protocol gehad EN nog lid". Berekend in `src/app/app/layout.tsx`: `everHadProgram` (een actieve `training_programs`-rij, óf minstens één `workout_sessions`-rij — nodig omdat RLS alleen de eigen `active`-rij leesbaar maakt, geen `archived`) `&& isActiveMember` (membership-rij met status `active`/`paused`).

**PT-conditie:** bewust minimaal gehouden op `isActiveMember` — puur een nav-ingang, geen nieuwe business-rule. Een fijnmaziger `hasPtCredits`-check bestaat al voor de dashboard-entitlements (`creditType()` in `src/app/app/producten/lib.ts`) en kan later toegepast worden op de nav zelf als dat gewenst is.

**Route → chrome mapping:**
- `/app/rooster`, `/app/boekingen`, `/app/abonnement`, `/app/facturen`, `/app/profiel`, `/app/toegang`, `/app/schema`, `/app/pt`, `/app/support`, `/app/producten` → `MemberNav`
- `/app/trainer/**` → `TrainerNav`
- `/app/admin/**` → `AdminSidebar` + `AdminHeader`; `AdminMobileBlock` op <lg

**Member-detailpagina (admin) en trainer-klantpagina (`spec-trainingsprotocol.md`):** `/app/admin/leden/[id]` heeft tabs Overzicht · Boekingen · Facturen · Schema · Historie · Health intake · Notities. Schema toont de versie-historie van het trainingsschema; Historie toont de trainingshistorie (per oefening met grafiek, per workout met inklapbare sessies), gedeeld met `/app/schema/geschiedenis` via `src/components/training-history/`. `/app/trainer/klant/[id]` (PT-agenda C4) toont dezelfde Historie-sectie onder het actieve schema, binnen de bestaande gating (`resolveTrainerScope` + `trainerHasClient`; admin mag elk profiel): de oorspronkelijke C4-regel "naam + contact + trainingsschema, niet meer" is sindsdien verruimd met trainingshistorie.

**Avatar-dropdown (`src/components/nav/AvatarDropdown.tsx`):**
- Altijd: "Mijn profiel" + "Uitloggen"
- Admin in admin-cockpit: "Schakel naar" → Trainer view / Member view
- Admin in trainer/member-view: "Schakel naar" → Admin cockpit (+ andere context)
- Trainer-only / member-only: geen switcher-sectie

**Component-locations (`src/components/nav/`):**
- `MemberNav.tsx`, `TrainerNav.tsx` — top-nav desktop + bottom-tab bar mobile
- `MemberMoreMenu.tsx` — "Meer"-overloopmenu voor MemberNav (desktop + mobiel)
- `AdminHeader.tsx`, `AdminMobileBlock.tsx`
- `AvatarDropdown.tsx` — role-aware context-switcher
- `PauzeRequestBell.tsx` — server-component met count van open pauze-verzoeken
- `MobileAccountActions.tsx` — mobiel op `/app/profiel` (bottom-tab bar heeft geen avatar-dropdown)

**Wat bewust NIET is gebouwd (spec §11 + reconciliatie):**
- `+ Nieuw` quick-actions dropdown in admin header — nieuwe server-actions vereist
- `Rapportage` sidebar item — nog geen pagina; spec zegt "don't add empty shell now"
- PT filter-chip op `/app/rooster` + merge met `pt_sessions` — data-model wijziging buiten nav-scope
- Middleware; alles via layout-redirects
- Fijnmazige `hasPtCredits`-conditie voor de "PT"-Meer-item — bewust uitgesteld, zie PT-conditie hierboven

**Admin sidebar items:** Dashboard · Rooster · Leden · Trainers (daily) — horizontale scheider — Pauzes · Aankondigingen · Instellingen (secondary) — Content↗ (opent `/studio` in nieuw tabblad). Ongewijzigd door de nav-cleanup.

---

## Gerelateerde documenten

- `spec-analytics.md`: de meetgrens, de vier poorten van de evaluatieplicht, het eventregister en de conversiebrug. Leidend voor alles wat met meting te maken heeft.
- `the-movement-club-sanity-cms.md` — volledige CMS migratie plan en onboarding voor Marlon.
- `navigation-refactor-spec.md` — refactor-spec voor member/trainer/admin role-scoped layouts.

---

*Houd dit document up-to-date bij elke grote wijziging. Gebruik als primary context in elke CC sessie op TMC.*
