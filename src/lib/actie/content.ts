import "server-only";

/**
 * Copy per actiepagina (spec-proefles-funnel.md). Server-only: de pagina
 * geeft deze teksten als props door. Hier staat nooit een proefcode; alleen
 * tmc.campaign_landings kent de koppeling slug naar code.
 *
 * Een slug die wel in de database staat maar hier geen eigen copy heeft,
 * krijgt de algemene tekst (GENERIC), zodat een nieuwe slug zonder deploy
 * werkt.
 */

export interface ActieBenefit {
  title: string;
  text: string;
}

export interface ActieContent {
  /** Naam van het aanbod; ook in de boekingsstap getoond in plaats van een code. */
  pill: string;
  h1: string;
  lead: string;
  benefits: [ActieBenefit, ActieBenefit, ActieBenefit];
  /** Kop boven de roosterpreview. */
  roosterTitle: string;
  /** Welke foto bovenaan: het portret van Marlon (standaard) of de yogaruimte. */
  photo: "portret" | "yogaruimte";
  /** Link onder de lijst naar de startroute zonder les. */
  allLessonsLink: string;
}

/** Foto van de yogaruimte (alleen google-yoga); staat in de repo, niet in Sanity. */
export const YOGARUIMTE_PHOTO = {
  src: "/images/actie/yogaruimte.jpg",
  // COPY: confirm met Marlon
  alt: "De yogaruimte van The Movement Club met matten, bolsters en meditatiekussens",
} as const;

// De Google-score is een vaste tekst, geen live widget (B13).
// COPY: confirm met Marlon
export const GOOGLE_SCORE = { score: "5.0", reviews: "25+ reviews" } as const;

// COPY: confirm met Marlon
export const ACTIE_SHARED = {
  cta: "Kies je gratis les",
  ctaSub: "Geen betaling, geen abonnement. Binnen een minuut geregeld.",
  whatsappHelp: "Vragen? App Marlon",
  whatsappAria: "App Marlon via WhatsApp",
  whatsappText: "Hoi Marlon, ik heb een vraag over de gratis proefles.",
  roosterLive: "live uit het rooster",
  // Rechts in een lesrij: "Gratis", of "Nog N" bij weinig gratis plekken.
  // Een rij vrij trainen kent geen aantal en toont "Gratis" of "Bijna vol".
  statusFree: "Gratis",
  statusFew: "Bijna vol",
  statusFewCount: (n: number) => `Nog ${n}`,
  vrijTrainenTrainer: "Marlon",
  vrijTrainenTitle: "Vrij trainen",
  vrijTrainenDuration: "60 min",
  roosterEmpty: "Het rooster voor de komende dagen volgt. Kies je les in de volgende stap.",
  smallPrint:
    "Gratis proefles voor nieuwe leden, één keer per persoon. Geldt voor groepslessen en vrij trainen, niet voor personal training.",
  privacy: "Privacyverklaring",
  terms: "Algemene voorwaarden",
} as const;

// COPY: confirm met Marlon
const GENERIC: ActieContent = {
  pill: "Gratis proefles",
  h1: "Je eerste les is gratis.",
  lead: "Een groepsles of een uur vrij trainen met Marlon erbij. Kleine groepen, echte coaching, tien minuten van Hilversum.",
  benefits: [
    { title: "Kleine groepen", text: "Maximaal 8 bij yoga, maximaal 12 bij kettlebell." },
    { title: "Coaching van Marlon", text: "Kettlebell Master en eigenaar van de studio." },
    { title: "Parkeren voor de deur", text: "Industrieweg 14P, Loosdrecht." },
  ],
  roosterTitle: "Kies je les",
  photo: "portret",
  allLessonsLink: "Alle lessen van de komende twee weken",
};

// COPY: confirm met Marlon
const BY_SLUG: Record<string, ActieContent> = {
  "google-kettlebell": {
    pill: "Gratis proefles kettlebell",
    h1: "Je eerste kettlebell-les is gratis.",
    lead: "Train in een groep van maximaal 12, onder begeleiding van Kettlebell Master Marlon. Je eerste les is gratis.",
    benefits: [
      {
        title: "Les van een Kettlebell Master",
        text: "Marlon let op je techniek vanaf je eerste swing.",
      },
      { title: "Maximaal 12 per groep", text: "Genoeg ruimte en aandacht voor iedereen." },
      {
        title: "Voor beginners en gevorderden",
        text: "Je start op jouw niveau, het gewicht volgt later.",
      },
    ],
    roosterTitle: "Kies je les",
    photo: "portret",
    allLessonsLink: "Alle lessen van de komende twee weken",
  },
  "google-yoga": {
    pill: "Gratis proefles yoga",
    h1: "Je eerste yogales is gratis.",
    lead: "Yin, Flow, Nidra en Pilates in groepen van maximaal 8. Matten liggen klaar.",
    benefits: [
      { title: "Maximaal 8 per les", text: "Persoonlijke aandacht, ook als je net begint." },
      { title: "Yin, Flow, Nidra en Restorative", text: "Kies de vorm die bij je past." },
      { title: "Matten liggen voor je klaar", text: "Neem alleen je eigen handdoek mee." },
    ],
    roosterTitle: "Kies je les",
    photo: "yogaruimte",
    allLessonsLink: "Alle yogalessen van de komende twee weken",
  },
  "google-merk": GENERIC,
  "meta-ig": GENERIC,
  "flyer-weekblad": GENERIC,
};

export function actieContent(slug: string): ActieContent {
  return Object.hasOwn(BY_SLUG, slug) ? BY_SLUG[slug] : GENERIC;
}
