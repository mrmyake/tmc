/**
 * GA4-events, uitsluitend acquisitie op de publieke site.
 *
 * De meetgrens: GA4 meet hoe iemand de site vindt, wat 'm overtuigt en of
 * 'ie converteert. Daar houdt het op. Productgedrag achter login (boeken,
 * annuleren, pauzeren, profiel, intake, roosternavigatie) gaat naar
 * `tmc.events`, server-side, al gekoppeld aan een `profile_id`, en niet
 * afhankelijk van cookie-consent. Zie `spec-analytics.md` en de
 * routelijst in `src/components/layout/SiteShell.tsx`.
 *
 * Voeg hier dus geen helper toe die alleen achter login vuurt. Hoort het
 * event bij productgedrag, dan hoort het in `tmc.events` via `emitEvent()`.
 *
 * Bedragen gaan uitsluitend server-side mee, via het Measurement Protocol,
 * nooit client-side. De browser kent de autoritatieve prijs niet (die komt
 * uit `tmc.create_order` en `tmc.catalogue`) en is bovendien manipuleerbaar.
 * De twee server-events zijn `purchase` (`src/lib/orders/ga-purchase.ts`) en
 * `trial_booked` (`src/lib/trial-bookings/ga-trial-booked.ts`); de
 * client-events hier dragen bewust geen `value`. Enige uitzondering is de
 * vaste leadwaarde van `programma_intake`. Het volledige eventplan staat in
 * `spec-conversiemeting.md`.
 */

import { hasConsent } from "@/lib/consent";

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * GA4 e-commerce item. Bewust zonder `price`/`quantity`/`currency`: de
 * configurator-events dragen géén bedragen, de enige autoritatieve prijs
 * komt server-side uit tmc.create_order (zie ConfigureStage/PayStage).
 */
type AnalyticsItem = {
  item_id: string;
  item_name: string;
  item_category: string;
};

type EventParams = {
  event_category?: string;
  event_label?: string;
  value?: number;
  items?: AnalyticsItem[];
  [key: string]: string | number | boolean | AnalyticsItem[] | undefined;
};

/** Module-privaat: alle call-sites gaan via de getypeerde helpers hieronder. */
const trackEvent = (eventName: string, params?: EventParams) => {
  if (typeof window === "undefined" || !window.gtag) return;
  // Productroute of native app: ga-disable staat aan (AnalyticsGate), dus
  // een stille no-op, ook als gtag.js na een soft nav nog geladen is.
  if ((window as unknown as Record<string, unknown>)["ga-disable-G-2VFCDM4KRZ"]) return;
  window.gtag("event", eventName, params);
};

/**
 * De vier lead-formulieren (spec-conversiemeting.md). Aanroepen pas na een
 * 2xx van de bijbehorende API, nooit bij de submit zelf: een mislukte
 * aanvraag is geen lead. Geen value en geen currency.
 *
 * "yoga_waitlist" staat er alleen nog voor YogaWaitlistForm, dat nergens
 * meer gemount is (dode code, zie "Bewust niet" in de spec).
 */
export type LeadType =
  | "terugbelverzoek"
  | "contact_form"
  | "overstap"
  | "yoga_quiz"
  | "yoga_waitlist";

export const trackLead = (leadType: LeadType) => {
  trackEvent("generate_lead", { lead_type: leadType });
};

/**
 * Aanmelding voor de nieuwsbrief of tips, pas na een 2xx. location is de
 * plek: de banner op de marketingpagina's of het mailblok van de yoga-test
 * (alleen als de tips-opt-in is aangevinkt). Geen key event, geen value.
 */
export const trackNewsletterSignup = (location: "banner" | "yoga_quiz") => {
  trackEvent("newsletter_signup", { location });
};

/**
 * Intake-aanvraag 12 weken programma (Google Ads-landing). Eigen event, bewust
 * geen generate_lead, zodat de proefles-conversies schoon blijven. Aanroepen
 * pas na een 2xx van /api/leads/programma-intake. Uitzondering op de regel
 * "bedragen alleen server-side": dit is een vaste leadwaarde voor Google Ads
 * (geen omzet, geen prijs), zie spec-analytics.md.
 */
export const trackProgrammaIntake = () => {
  trackEvent("programma_intake", {
    value: 240,
    currency: "EUR",
    lead_type: "programma_intake",
  });
};

/**
 * Geslaagde kennismaking hormoonprofiel (formulier op hormoonprofiel.com en de
 * sectie /hormoonprofiel). Eigen event, bewust geen generate_lead, zodat de
 * proefles-conversies schoon blijven. Pas na een 2xx van
 * /api/leads/hormoonprofiel, en alleen na toestemming in de cookiebanner
 * (hasConsent), strenger dan Consent Mode. Geen persoonsgegevens en geen
 * bedrag. Geen cross-domain koppeling: op hormoonprofiel.com is dit een
 * aparte first-party sessie in dezelfde property.
 */
export const trackKennismakingHormoonprofiel = (siteMode: "standalone" | "section") => {
  try {
    if (!hasConsent()) return;
  } catch {
    // localStorage geblokkeerd (privemodus): zonder bevestigde toestemming niet sturen.
    return;
  }
  trackEvent("kennismaking_hormoonprofiel", {
    lead_type: "hormoonprofiel",
    site_mode: siteMode,
  });
};

export const trackCTA = (buttonText: string, page: string) => {
  trackEvent("cta_click", {
    event_category: "engagement",
    event_label: buttonText,
    page_location: page,
  });
};

export type ContactMethod = "whatsapp" | "phone" | "email";

/**
 * Klik op een publieke tel:-, mailto:- of wa.me-link. De enige call-site is
 * `TrackedContactLink` (`src/components/ui/TrackedLink.tsx`); een nieuwe
 * contactlink gaat via die component, niet via een losse aanroep hier.
 * Buiten de gemeten paden (bijvoorbeeld /app/support) is dit een stille
 * no-op: `ga-disable` staat daar aan.
 */
export const trackContactClick = (method: ContactMethod) => {
  trackEvent("contact_click", { method });
};

export const trackFormStart = (formName: string) => {
  trackEvent("form_start", {
    event_category: "engagement",
    event_label: formName,
  });
};

// ---- Yoga-quiz (/welke-yoga-past-bij-jou) ----

/**
 * De vier quiz-events sturen uitsluitend na toestemming in de cookiebanner
 * (hasConsent), strenger dan Consent Mode, dat bij "denied" nog cookieloze
 * pings toelaat. Ze hangen alle vier aan een klik of submit, nooit aan een
 * mount. Geen bedragen, geen persoonsgegevens: de parameters zijn de
 * uitkomstsleutel (v, p, ym, y, r, n) en een boolean.
 */
function trackQuizEvent(eventName: string, params: EventParams): void {
  try {
    if (!hasConsent()) return;
  } catch {
    // localStorage geblokkeerd (privemodus): zonder bevestigde toestemming niet sturen.
    return;
  }
  trackEvent(eventName, { event_category: "yoga_test", ...params });
}

/** Klik op "Start de test". */
export const trackYogaTestStart = (): void => {
  trackQuizEvent("yoga_test_start", {});
};

/** Laatste vraag beantwoord; result is de uitkomstsleutel. */
export const trackYogaTestComplete = (result: string): void => {
  trackQuizEvent("yoga_test_complete", { result });
};

/** Klik op een boekknop op de uitslag; target is "gratis" of "bellen" (tot 2026-12-20 ook "code" en "betaald"). */
export const trackYogaTestBookClick = (result: string, target: string): void => {
  trackQuizEvent("yoga_test_book_click", { result, target });
};

/** Submit van het mailblok; opt_in is of de tips-aanmelding is aangevinkt. */
export const trackYogaTestEmailSubmit = (result: string, optIn: boolean): void => {
  trackQuizEvent("yoga_test_email_submit", { result, opt_in: optIn });
};

// ---- Abonnement-configurator (/abonnement) ----

/**
 * Stap-weergave in de stage-machine ("configure" | "identify" | "pay").
 * Vult het gat dat de configurator tot nu toe volledig stil maakte tussen
 * pagina-load en `payment_start`.
 */
export const trackConfiguratorStageView = (stage: string): void => {
  trackEvent("configurator_stage_view", {
    event_category: "configurator",
    stage,
  });
};

/**
 * Eén expliciete configuratie-keuze: kaartselectie, de plus-30 vrij-trainen-
 * swap, de verlengde-toegang-addon of de 12/24-maanden-looptijd.
 *
 * `itemId` is de tmc.catalogue-slug van de rij die daadwerkelijk gefactureerd
 * wordt, gelezen uit de bestaande catalogus-resolutie, nooit zelf afgeleid.
 * Bevat bewust geen bedragen.
 */
export const trackConfiguratorSelect = (params: {
  itemId: string;
  family: string;
  frequency: string;
  commitmentMonths: number;
  addonVrijTrainen: boolean;
  addonExtendedAccess: boolean;
}): void => {
  trackEvent("configurator_select", {
    event_category: "configurator",
    item_id: params.itemId,
    family: params.family,
    frequency: params.frequency,
    commitment_months: params.commitmentMonths,
    addon_vrij_trainen: params.addonVrijTrainen,
    addon_extended_access: params.addonExtendedAccess,
  });
};

/**
 * Vervangt de oude `cta_click("Ga verder")`, die de gekozen variant niet
 * bevatte. Geen `value`/`currency`: dit event draagt bewust geen bedrag, dus
 * GA4 rapporteert hier €0 omzet; de omzet komt server-side mee op `purchase`.
 */
export const trackBeginCheckout = (params: {
  itemId: string;
  itemName: string;
  family: string;
}): void => {
  trackEvent("begin_checkout", {
    event_category: "configurator",
    items: [
      {
        item_id: params.itemId,
        item_name: params.itemName,
        item_category: params.family,
      },
    ],
  });
};

/**
 * Een checkout-poging die server-side geweigerd is: `create_order` gaf
 * {ok:false} (bv. `existing_membership`, `existing_open_order`, de EM/24m-
 * conflictgate), of de flow strandde vóór Mollie. Zonder dit event is die
 * uitval niet eens als uitval zichtbaar, GA4 ziet dan alleen een
 * `begin_checkout` zonder `payment_start`, precies zoals bij iemand die uit
 * eigen beweging afhaakt.
 *
 * `reason` is de machine-leesbare code uit createOrderAndCheckout, nooit de
 * Nederlandse foutcopy die de gebruiker ziet.
 */
export const trackCheckoutRejected = (params: {
  itemId: string;
  reason: string;
}): void => {
  trackEvent("checkout_rejected", {
    event_category: "configurator",
    item_id: params.itemId,
    reason: params.reason,
  });
};

// ---- Betaling (configurators) ----

/**
 * Klik op "Betaal nu" op /abonnement of /kopen: een intentiesignaal aan het
 * begin van de checkout. Zonder bedrag; de omzet komt uitsluitend
 * server-side mee op `purchase`.
 */
export const trackPaymentStart = (params: {
  context: "first_membership" | "upgrade" | "pt_package" | "ten_ride_card";
  planVariant?: string;
}): void => {
  trackEvent("payment_start", {
    event_category: "payment",
    context: params.context,
    plan_variant: params.planVariant,
  });
};
