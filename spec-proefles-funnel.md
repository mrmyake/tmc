# Spec: proefles-funnel

Opdracht van Ilja en Marlon, 16-11-2026. De proefles-funnel wordt gesplitst in een organische `/proefles` met één hoofdactie en aparte actiepagina's `/actie/[slug]` voor advertenties en flyers.

## Doel

GA4, 1 oktober tot 15 november 2026: 226 gebruikers op `/proefles`, gemiddeld 20 seconden; 47 openden `/proefles/boeken`, 28 `/proefles/code`, 27 haalden de bedankpagina. De pagina toonde drie gelijke kaarten (betaald boeken, "Ik heb een code" met de campagnecode openbaar zichtbaar, "Liever gebeld worden"). Gevolg: bijna niemand betaalde, en per campagne was niet te zien wat werkt.

Twee doelen:

1. Organisch verkeer krijgt één duidelijke hoofdactie: de betaalde proefles.
2. Campagneverkeer krijgt een eigen landingspagina per bron, met een gratis aanbod dat server-side aan de slug hangt, zodat de bron bij de boeking meetbaar is.

## Herzien op 20-12-2026: proefles altijd gratis

Besluit van Ilja, 20-12-2026 (PR #372; volledige beschrijving in `spec-community-growth.md` par. 1 "Proefles altijd gratis"). Wat hieronder staat over de betaalde hoofdactie en over de code achter de slug is daarmee vervangen:

- **Besluit 1 vervalt.** De organische `/proefles` heeft als hoofdactie de gratis proefles, zonder prijs. De betaalde variant heet losse les en staat op `/losse-les`.
- **Besluit 2 is versmald.** De actiepagina's blijven (noindex, een aanbod per slug, de slug gaat mee met de boeking), maar er hangt geen code meer aan de klik: `/actie/[slug]/start` valideert de slug en stuurt naar `/proefles?actie=<slug>`. Er wordt geen cookie gezet. De slug komt via `tmc.book_opening_trial(p_campaign_slug)` in `trial_bookings.action_page`. Daardoor werkt de link ook in een andere browser of in de in-app-browser van Instagram.
- **Pijlerfilter.** `campaign_landings.pillar_filter` versmalt op `/proefles` alleen de weergave: `yoga_mobility` en `kettlebell` tonen alleen die lessen zonder tabs, `vrij_trainen` alleen de slotkiezer. Is er binnen het filter geen gratis plek meer, dan toont de pagina alles.
- **`trial_code_id` op `campaign_landings`** blijft bestaan (kolom is verplicht) maar bepaalt niet meer of de actiepagina werkt; `active` en `valid_through` wel. MOVENOW blijft ongewijzigd en is alleen nog met de hand in te voeren op `/proefles/code`.
- **dataLayer.** De haakjes blijven: `proefles_cta_click`, `proefles_callback_open`, `proefles_code_submit`, `proefles_booked`.

## Besluiten van 16-11-2026

Dit vervangt het besluit van 30-09-2026 over drie gelijkwaardige kaarten op `/proefles` (`spec-community-growth.md` par. 1).

1. **Organische `/proefles`.** Eén hoofdactie "Boek je proefles" met de prijs. Daaronder klein "Liever eerst bellen?" en een invulveld "Heb je een code?". Nergens op de site staat een code.
2. **Actiepagina's `/actie/[slug]`.** Noindex, niet in de sitemap, alleen het woordmerk, één aanbod per slug. De code hangt server-side aan de slug en komt nooit in HTML, URL, cookie of client-bundle. De slug gaat mee met de boeking.
3. **Reikwijdte van de campagnecode.** Geldt voor groepslessen en vrij trainen, niet voor personal training. De code van de yoga-quiz hoort bij de quiz en krijgt geen actie-slug.

Buiten scope: GA4-eventdefinities en consent (aparte chat). Wel dataLayer-haakjes.

## Beslissingen bij de bouw (B1 t/m B16)

- **B1. Code nooit bij de bezoeker.** Geen code in een cookie, URL, HTML, prop of client-bundle. `tmc_actie` (ondertekende slug, 24 uur, httpOnly, sameSite lax, secure) is het enige cookie van de actieflow. `/proefles/code` en de boekingsactie zoeken de code server-side op via de slug. In de actieflow toont de boekingsstap de aanbodnaam uit de slug-content, nooit de code.
- **B2. Geen nieuwe kolom.** De bron staat in de bestaande `tmc.trial_bookings.action_page`, met een foreign key naar `tmc.campaign_landings(slug)`. `tmc.redeem_trial_code` schrijft de gevalideerde slug.
- **B3. Eén code voor alle slugs.** Alle vijf de slugs hangen aan dezelfde campagnecode. De tweede campagnecode wordt niet in een migratie aangeraakt; Ilja scherpt die zelf aan in de admin.
- **B4. "Bijna vol"** bij 2 of minder vrije plekken, met hergebruik van `FEW_SPOTS_THRESHOLD`. Geen aparte limiet voor proefplekken.
- **B5. GA4-scope.** `/actie` gaat in de allowlist van `src/lib/analytics-scope.ts`.
- **B6. Yoga-quiz uitgezonderd.** De code van de quiz blijft zichtbaar op de uitslag en in de uitslagmail. `/proefles/code/start` en de `?code=`-voorinvulling blijven ongewijzigd.
- **B7. Haakjes.** Geen event op mount (`proefles_view` vervalt; de `page_view` met het pad volstaat). De overige haakjes lopen via één helper `pushDataLayer(event, params)` (`src/lib/data-layer.ts`), die niets doet als `window.dataLayer` ontbreekt. Niet gekoppeld aan gtag; dat doet de analytics-chat.
- **B8. Seed.** Hard falen als `tmc.trial_codes` rijen heeft maar de campagnecode ontbreekt; overslaan op een lege database, zodat de shadow-replay blijft werken.
- **B9. Pijler-whitelist.** Het lespad van `tmc.redeem_trial_code` krijgt per scope precies de pijlers die `pillarsForScope` in TypeScript teruggeeft. Beide plekken dragen een comment dat ze gelijk moeten blijven.
- **B10. Uitrol.** De app gaat live voor de `db push`. De aanroep met `p_campaign_slug` valt terug op de oude signatuur zolang de functie nog niet bestaat, met een server-warning (de slug wordt dan niet opgeslagen). Na de `db push` gaat de fallback er in een opvolg-PR uit. **Afgerond op 16-11-2026:** de migratie is gepusht en de fallback is verwijderd (zie de ledger).
- **B11. Attributie.** De actiepagina en `/actie/[slug]/start` geven gclid, gbraid, wbraid, fbclid, `utm_*` en `lp` door via de bestaande `resolveAttribution` en `withAttribution`.
- **B12. Canonical.** De actiepagina zet een eigen canonical naar zichzelf, naast `robots { index: false, follow: false }`.
- **B13. Google-score.** Een vaste tekst (5.0, 25+ reviews), gemarkeerd als COPY. Geen Featurable-widget op de actiepagina. Op `/proefles` staat dezelfde tekst als constante in `ProeflesChoice.tsx`.
- **B14. Foto.** `trainer.photo` uit Sanity via `next/image` en `urlFor`, met `object-position: center 25%`. Geen eigen crop-assets; is een uitsnede slecht, dan zet Marlon een hotspot in Sanity.
- **B15. Rate limiting op `/actie/[slug]/start`.** Zoals de quizroute niet op de teller voor foute codes (de bezoeker voert geen code in), wel de slotcheck per IP.
- **B16. Prijs.** Geen nieuwe catalogusrij. De kaart op `/proefles` toont de prijs van `drop_in` uit `tmc.catalogue`, via dezelfde helper als het betaalpad (`dropInSlugForPillar`). De proefles is eenmalig: er staat geen periode bij.

## Slugs

| Slug | Bron | Pijlerfilter | Aanbod |
|---|---|---|---|
| `google-kettlebell` | google | kettlebell | Gratis proefles kettlebell |
| `google-yoga` | google | yoga_mobility | Gratis proefles yoga |
| `google-merk` | google | geen (alles) | Gratis proefles |
| `meta-ig` | meta | geen (alles) | Gratis proefles |
| `flyer-weekblad` | flyer | geen (alles) | Gratis proefles |

De koppeling slug naar code staat alleen in `tmc.campaign_landings` (PR 2). De code zelf staat in geen enkel bestand van de site.

## dataLayer-haakjes

Helper: `pushDataLayer(event, params)` in `src/lib/data-layer.ts`. Nooit een code of persoonsgegevens in de params.

| Haakje | Params | Waar |
|---|---|---|
| `proefles_cta_click` | `variant`: `actie` (knop in de pagina), `actie_les` (tik op een lesrij van de preview, sinds PR #375) of `actie_sticky` (vaste balk); altijd met `slug`. De variant `organic` bestaat niet meer: `/proefles` heeft geen hoofdknop sinds #372 | Knoppen en lesrijen op `/actie/[slug]`. De link "Alle lessen van de komende twee weken" vuurt bewust niets |
| `proefles_code_submit` | `result`: `valid` of `invalid` | Geen call-site meer: het invulveld "Heb je een code?" is verwijderd in #372. Het haakje blijft als type in `data-layer.ts` |
| `proefles_callback_open` | geen | Link "Marlon belt je terug" op `/proefles` |
| `actie_whatsapp_click` | `slug` | WhatsApp-link onder de knop en de WhatsApp-knop in de vaste balk op `/actie/[slug]` |
| `proefles_booked` | `variant`: `actie` als de boeking een `action_page` heeft, anders `organic`; `slug`; `source`: `paid`, `code` of `opening` | `/proefles/boeken/bedankt`, eenmalig per boeking en alleen bij status `paid` |

## Actieflow (PR #352)

1. `/actie/[slug]` (`src/app/actie/[slug]/page.tsx`): zoekt de slug op in `tmc.campaign_landings` (`src/lib/actie/lookup.ts`, server-only, service role). Onbekend, inactief of verlopen, of een ingetrokken, uitgeputte of verlopen code: 307 naar `/proefles`. Copy per slug in `src/lib/actie/content.ts` (server-only, zonder code). Geen navbar of footer (`isActie` in `SiteShell.tsx`); het eigen layout mount de cookiebanner.
2. Knop "Kies je gratis les" naar `GET /actie/[slug]/start`: zoekt de slug opnieuw op, doet de slotcheck per IP (B15), zet het cookie `tmc_actie` met alleen de ondertekende slug, wist een eerder proefcode-cookie en stuurt met 303 door naar `/proefles/code`, met de attributieparameters.
3. `/proefles/code` leest `tmc_actie` (`src/lib/actie/resolve.ts`), zoekt de code server-side op en toont de boekingsstap met de aanbodnaam. Het pijlerfilter van de slug versmalt de lijst (`displayScopeFor`); bij een filter geen keuzestap en geen tabs. Een zelf ingevoerde code (proefcode-cookie) gaat voor op de actie.
4. `startTrialBooking` (mode `code`) haalt de code via dezelfde weg op en geeft de slug als `p_campaign_slug` aan `tmc.redeem_trial_code`. De RPC schrijft de slug alleen in `action_page` als hij actief en niet verlopen is en bij de ingewisselde code hoort; anders null, de boeking gaat door. Na een geslaagde boeking zijn beide cookies gewist.

**Wat waar wordt afgedwongen.** Of de les gratis is beslist alleen `tmc.redeem_trial_code` op de code. Het cookie bewijst alleen dat de browser via een actiepagina kwam; het pijlerfilter is alleen weergave. De pijler-whitelist op het les-pad van de RPC is gelijk aan `pillarsForScope` (`src/lib/trial-codes/scope.ts`); `scripts/actie/core.test.mts` bewaakt de TypeScript-kant.

**Roosterpreview.** `getRoosterPreview(pillarFilter, 4)` (`src/lib/actie/rooster-preview.ts`): groepslessen uit dezelfde lijst als de boekingsstap (yoga & mobility en kettlebell), vrij trainen uit `tmc.vrij_trainen_visitor_availability` (alleen binnen `tmc.trainer_presence_windows`), één rij per aanwezigheidsblok. Bij "alles" hoogstens één rij vrij trainen. Informatief, geen knoppen.

**Actiepagina en /proefles: aanbod in het eerste scherm (PR #375, 2026-12-30).** Gemeten op productie (21 t/m 30 december, yoga-advertenties): 212 bezoeken aan `/actie/google-yoga`, 1 gratis boeking; op 390 bij 700 px dekte de cookiemelding kop, lead en knop af.

- *Mobiele volgorde van `/actie/[slug]` (alle slugs, een sjabloon):* woordmerk, foto (132 px hoog, met de Google-score), pill, kop, lead, lijst "Kies je les" met de eerste vier lessen, link "Alle lessen van de komende twee weken" (yoga: "Alle yogalessen ..."), knop met subregel en WhatsApp-link, drie voordelen, kleine lettertjes, footer. Een lesrij is een gewone `<a>` naar `/actie/[slug]/start` met de gekozen les. Bij een lege preview staat `roosterEmpty` met de knop direct onder de lead. Vaste balk: alleen zichtbaar als lijst en knop uit beeld zijn en de cookiemelding dicht is (`data-cookie-banner` op `<html>`).
- *Preview is quota-aware:* de lesrijen komen uit `getOpeningTrialSessionOptions` (zelfde lijst en zelfde aantal als `/proefles`; kids en senior blijven eruit). Rechts staat "Nog N" bij 2 of minder gratis plekken (`CLASS_FEW_FREE_SPOTS`), anders "Gratis". Vrij trainen gebruikt `vrij_trainen_opening_availability` (kleinste van het gewone maximum en het openingsquotum, zoals `loadVisitorSlotPicker`) en toont "Gratis" of "Bijna vol" (`previewStatus`).
- *Gekozen rij doorgeven:* `/actie/[slug]/start` accepteert `sessie=<class_sessions.id>` (alleen een uuid) of `soort=vrij&dag=<YYYY-MM-DD>` (alleen die waarde, dag binnen vandaag t/m vandaag + 13); alles anders valt stil weg (`pickedRowQuery` in `src/lib/actie/core.ts`). `/proefles` zet `sessie` voorop (voor `les` en `tijd` van de yoga-test) als het id in de lijst met gratis lessen staat; anders de gewone lijst, zonder melding. Een voorgeselecteerde les betekent: formulier direct open.
- *`/proefles` met een geldige `?actie=`:* kaal. `page.tsx` geeft server-side `[data-site-chrome]{display:none !important}` mee; `Navbar`, `Footer` en `InfoOptInBanner` dragen het attribuut (bewaakt door `scripts/actie/chrome.test.mts`). Cookiemelding en `UtmTracker` blijven. Alleen het woordmerk (zonder link), de pill van de slug, de kop ("Nog één stap." met voorgeselecteerde les, anders "Kies je les."), geen inleiding, en onder alles de links Privacyverklaring en Algemene voorwaarden. Een ongeldige of verlopen slug en de noodrem-tak houden de gewone chrome. Zonder `?actie=` is `/proefles` ongewijzigd.
- *Cookiemelding onder 640 px:* een zin ("Mogen we je bezoek meten? ..."), links Privacy en Zelf kiezen, twee even brede knoppen van minimaal 44 px; dichte toestand hoogstens 150 px. Zelf kiezen opent het bestaande uitgebreide paneel. Keuzes, `tmc_cookie_consent` en consentlogica zijn ongewijzigd; vanaf 640 px verandert er niets.
- *Foto:* `google-yoga` toont `public/images/actie/yogaruimte.jpg` (1200 bij 1600, object-position center 34% op mobiel: bij 48% werd de plant afgesneden); ontbreekt het bestand dan valt de pagina terug op het portret (`onError`). Andere slugs houden het portret.

**Uitrol PR #352 (uitgevoerd op 16-11-2026).** Merge `933bf28`, productiedeploy groen, `supabase migration list` toonde alleen `20261117090000` als lokaal-niet-remote, daarna `supabase db push`. Gecontroleerd met SELECTs: vijf rijen in `tmc.campaign_landings` op de campagnecode met de juiste bron en het juiste pijlerfilter, `tmc.redeem_trial_code` met `p_campaign_slug` (een overload, body byte-gelijk aan het repobestand), EXECUTE alleen voor `postgres` en `service_role`, de foreign key op `trial_bookings.action_page` en de versie in de migratiegeschiedenis. Controleboeking via de preview-deployment (testmodus) op `/actie/meta-ig`: `is_test = true`, `action_page = meta-ig`, attributie aanwezig, daarna geannuleerd; het gebruik van de code ging van 3 naar 4 en na de annulering terug naar 3. Rooktest op productie zonder boeking: de drie gecontroleerde slugs geven 200 met noindex en zonder navbar, een onbekende slug een 307 naar `/proefles`, en de startroute zet alleen `tmc_actie`.

**Nieuwe slug toevoegen.** Een rij in `tmc.campaign_landings` (slug, `trial_code_id`, bron, optioneel pijlerfilter en einddatum). Zonder eigen copy in `content.ts` krijgt de slug de algemene tekst.

## Wat Marlon moet bevestigen

De copy van PR #351 (`ProeflesChoice.tsx`, de teruglink in `ProeflesContent.tsx`) is op 16-11-2026 door Marlon bevestigd op de preview. Nog open voor PR #352: alle teksten in `src/lib/actie/content.ts`, plus de nieuwe regels in `src/app/proefles/_components/CodeInfoBanner.tsx` (eyebrow "Gratis proefles" en de zin boven de lijst in de actieflow) en de twee voetregels in `TrialBookingList.tsx` en `VisitorSlotPicker.tsx`. Sanity-content hoeft niet te wijzigen: in de gepubliceerde documenten staat geen code (controle 16-11-2026).

## Ledger

- **PR #351 (2026-11-16, organische `/proefles`)**: GEMERGED 2026-11-16, merge `ee1f70f`, branch `feat/proefles-organisch`, `github.com/mrmyake/tmc/pull/351`. Copy door Marlon bevestigd op de preview. De drie gelijke kaarten zijn vervangen door één hoofdkaart "Boek je proefles" met de prijs van `drop_in` uit `tmc.catalogue`, daaronder de regel "Liever eerst bellen?" (opent het bestaande terugbelformulier, `?kaart=bellen` werkt nog) en het invulveld "Heb je een code?" (zelfde server action `checkTrialCode`, inclusief IP-slot en ondertekend cookie; daarna naar `/proefles/code`). Blok "Zo werkt het", portret van Marlon op desktop. De aangeprezen campagnecode is van de site: `src/lib/trial-codes/promoted.ts` en `lookupPromotedTrialCode` zijn verwijderd, en de ntfy-melding van een codeboeking noemt de code niet meer. Nieuwe helper `pushDataLayer` met de haakjes `proefles_cta_click`, `proefles_code_submit`, `proefles_callback_open` en `proefles_booked`. Geen migratie. **Bewust niet aangeraakt:** `/proefles/boeken`, `/proefles/code` (op een comment na), `/proefles/gratis`, `/proefles/code/start`, de `?code=`-voorinvulling en de yoga-quiz (B6); de bestaande GA4-events `cta_click` ("Boek direct", "Liever gebeld worden"), `form_start` en `generate_lead` (het `cta_click`-label "Ik heb een proefcode" vervalt met de kaart); `/api/proefles` (nog zonder rate limiting); de actiepagina's, `tmc.campaign_landings` en `action_page` (PR 2).
- **PR #352 (2026-11-16, actiepagina's en bronmeting)**: GEMERGED 2026-11-16, merge `933bf28`, branch `feat/actie-landings`, `github.com/mrmyake/tmc/pull/352`. Migratie `20261117090000` gepusht op 2026-11-16 (`supabase db push`). Migratie `20261117090000_campaign_landings.sql`: tabel `tmc.campaign_landings` (RLS zonder policies, alleen service role), foreign key van `trial_bookings.action_page` naar `campaign_landings(slug)`, seed van de vijf slugs op de campagnecode (overgeslagen op een lege database), en `tmc.redeem_trial_code` met `p_campaign_slug` en een pijler-whitelist op het les-pad (drop en create vanaf de live definitie, alleen `service_role`). Nieuwe routes `/actie/[slug]` en `/actie/[slug]/start`; cookie `tmc_actie` met alleen de ondertekende slug; `/proefles/code` en `startTrialBooking` zoeken de code server-side op via de slug; de boekingsstap toont de aanbodnaam en bij een pijlerfilter alleen die pijler, zonder tabs. Roosterpreview, vaste balk met WhatsApp op mobiel, haakjes `proefles_cta_click` (`actie`, `actie_sticky`) en `actie_whatsapp_click`. `/actie` in de GA4-scope; `trial_booked` stuurt `action_page` nu mee. Tests: `npm run test:actie`. **Bewust niet aangeraakt:** de tweede campagnecode (Ilja scherpt die zelf aan in de admin); `book_opening_trial` en het betaalde pad (schrijven geen `action_page`); de yoga-quiz, `/proefles/code/start` en de `?code=`-voorinvulling (B6); `robots.ts` en `sitemap.ts`; de koppeling van de haakjes aan gtag (analytics-chat); migratie `20260907120000`, waarvan de tijdgebonden zelftest sinds 2026-11-01 een replay op een lege database laat falen (los ticket). Uitrol: zie "Uitrol PR #352" hierboven.
- **PR #353 (2026-11-16, fallback uit B10 verwijderd)**: GEMERGED 2026-11-16, merge `9ead1b2`, branch `chore/actie-fallback-verwijderen`, `github.com/mrmyake/tmc/pull/353`. Productiedeploy groen; rooktest zonder boeking groen (actiepagina's 200, startroute zet alleen `tmc_actie`, boekingsstap toont alleen kettlebell) en geen waarschuwingen of fouten in de Vercel-logs sinds de deploy. `startTrialBooking` roept `tmc.redeem_trial_code` nu altijd aan met `p_campaign_slug` (de slug of null); de terugval op de oude signatuur bij PGRST202, de bijbehorende server-warning en de TODO zijn weg. Geen migratie, geen gedragswijziging nu de functie live is. Deze PR legt ook de merge-hash van #352 en de uitrol van 16-11-2026 vast. **Bewust niet aangeraakt:** de migratie en de RPC zelf; de actiepagina's en hun copy; de testrij van de controleboeking (`is_test = true`, geannuleerd, `action_page = meta-ig`) blijft staan als bewijs van de uitrol; de koppeling van de dataLayer-haakjes aan gtag (analytics-chat); het ticket voor de zelftest in `20260907120000`.
- **PR #367 (2026-12-07, ntfy-aanmeldmeldingen met gegevens)**: branch `feat/ntfy-aanmelding-gegevens`, geen migratie. De stafmelding van een proefles draagt weer naam, les, tijd, telefoon, e-mail en de bron (`actie/<slug>` uit `campaignSlug` of `trial_bookings.action_page`, anders `proeflespagina`). De proefcode zelf blijft buiten de melding: codes staan nergens leesbaar, de code staat bij de boeking in de admin. Bewust niet aangeraakt: de RPC's, de cookies en de bronmeting; details in `spec-community-growth.md` bij PR #205.
- **PR #372 (2026-12-20, proefles altijd gratis)**: branch `feat/proefles-altijd-gratis`, `github.com/mrmyake/tmc/pull/372`, merge-hash `48e2d50` (gemerged 2026-12-21). De actieroute zet geen cookie meer en stuurt naar `/proefles?actie=<slug>`; de slug gaat via de nieuwe parameter `p_campaign_slug` van `tmc.book_opening_trial` naar `action_page` (migratie `20261220120000`). `lookupActiveLanding` leest de landing los van de code. Bewust niet aangeraakt: de tabel `campaign_landings` en zijn vijf rijen, de inhoud van de actiepagina's (`content.ts`), het cookie-pad van de codeflow voor wie een code met de hand invoert, en de dataLayer-haakjes.
- **PR #375 (2026-12-30, aanbod in het eerste scherm)**: branch `feat/actie-eerste-scherm`, `github.com/mrmyake/tmc/pull/375`, merge-hash `8a75e5a` (gemerged 2026-12-30), geen migratie. Productiecontrole op 390 bij 700 px zonder boeking is groen voor een uitgelogde bezoeker; voor een ingelogde bezoeker met open cookiemelding staat de knop "Gratis boeken" deels onder de melding, door de balk "Je bent ingelogd"; bewust niet gerepareerd (besluit Ilja, 2026-12-30), omdat een ingelogde bezoeker al lid is en geen gratis proefles krijgt. Cookiemelding compact onder 640 px; mobiele volgorde van `/actie/[slug]` met de lijst "Kies je les" (preview quota-aware, "Nog N" bij 2 of minder); `sessie`, `soort` en `dag` door de startroute naar `/proefles`; kale `/proefles` bij een geldige `?actie=`; nieuwe copy in `content.ts` (h1 per slug, `roosterTitle` "Kies je les"); dataLayer-variant `actie_les`; haakjestabel bijgewerkt naar de code. **Bewust niet aangeraakt:** `tmc.book_opening_trial` en alle migraties; de koppeling van de haakjes aan GA4 (analytics-chat); de boekingsactie, het formulier, de weigerschermen en de terugbeloptie; `/proefles` zonder `?actie=`; `/proefles/code` en de yoga-test (`les` en `tijd` blijven werken); de link "Alle lessen" vuurt geen event.
