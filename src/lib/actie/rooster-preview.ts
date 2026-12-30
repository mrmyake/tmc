import "server-only";
import { createAdminClient, isAdminConfigured } from "@/lib/supabase/admin";
import { getOpeningTrialSessionOptions } from "@/lib/opening-trial/sessions";
import { trialBookingMode } from "@/lib/mollie-mode";
import { addDaysIsoAmsterdam, todayIsoAmsterdam } from "@/lib/format-date";
import type { QuarterAvailability } from "@/lib/member/vrij-trainen-slots";
import type { ActiePillarFilter } from "./core";
import {
  firstName,
  mergePreviewItems,
  previewStatus,
  vrijTrainenPreviewItems,
  type PreviewItem,
} from "./rooster-core";

/** Zelfde horizon als de sessielijst en de slotkiezer van de boekingsstap. */
const HORIZON_DAYS = 14;

/** Groepslessen die de actiepagina's aanbieden (kids en senior horen er niet bij). */
const PREVIEW_CLASS_PILLARS = ["yoga_mobility", "kettlebell"];

async function classItems(pillar: "yoga_mobility" | "kettlebell" | null): Promise<PreviewItem[]> {
  // Dezelfde lijst als /proefles: gratis lessen van de komende twee weken
  // waar het openingsquotum nog niet vol is, met het aantal gratis plekken.
  // Zo toont de preview niets wat de bezoeker in de volgende stap niet kan
  // kiezen, en hetzelfde getal. Kids en senior horen niet bij de preview.
  const options = await getOpeningTrialSessionOptions(pillar);
  return options
    .filter((o) => PREVIEW_CLASS_PILLARS.includes(o.pillar))
    .map((o) => ({
      key: `class:${o.id}`,
      kind: "class" as const,
      startAt: o.startAt,
      endAt: o.endAt,
      title: o.className,
      status: previewStatus(o.spotsAvailable),
      sessionId: o.id,
      trainerFirstName: firstName(o.trainerName),
      freeSpots: o.spotsAvailable,
      dayIso: null,
    }));
}

async function vrijItems(now: Date): Promise<PreviewItem[]> {
  if (!isAdminConfigured()) return [];
  const admin = createAdminClient();
  const from = todayIsoAmsterdam(now);
  const to = addDaysIsoAmsterdam(from, HORIZON_DAYS - 1);
  // Alleen kwartieren binnen de aanwezigheid van Marlon
  // (tmc.trainer_presence_windows), met het maximum tegelijk al verrekend,
  // en het openingsquotum van 4 gratis proefgasten per kwartier: dezelfde
  // RPC en dezelfde is_test-modus als de slotkiezer op /proefles.
  const { data, error } = await admin.rpc("vrij_trainen_opening_availability", {
    p_from: from,
    p_to: to,
    p_is_test: trialBookingMode() === "test",
  });
  if (error) {
    console.error("[actie/rooster-preview] availability", error.code, error.message);
    return [];
  }
  type Row = {
    session_id: string;
    quarter_start: string;
    booked: number;
    available: number;
    blocked: boolean;
    opening_available?: number;
  };
  const bySession = new Map<string, QuarterAvailability[]>();
  for (const r of (data ?? []) as Row[]) {
    const list = bySession.get(r.session_id) ?? [];
    list.push({
      quarterStart: r.quarter_start,
      booked: r.booked,
      // Het kleinste van het gewone maximum en het openingsquotum, zoals
      // loadVisitorSlotPicker.
      available:
        typeof r.opening_available === "number"
          ? Math.min(r.available, r.opening_available)
          : r.available,
      blocked: r.blocked,
    });
    bySession.set(r.session_id, list);
  }
  const nowMs = now.getTime();
  return [...bySession.entries()].flatMap(([sessionId, quarters]) =>
    vrijTrainenPreviewItems(sessionId, quarters, nowMs),
  );
}

/**
 * De eerstvolgende sessies voor de roosterpreview van een actiepagina
 * (spec-proefles-funnel.md), binnen het pijlerfilter van de slug: een
 * groepspijler, vrij trainen, of alles (null). Bij alles hoogstens één rij
 * vrij trainen. Informatief; throwt nooit en geeft bij een fout een lege
 * lijst, zodat de pagina dan de preview weglaat.
 */
export async function getRoosterPreview(
  pillarFilter: ActiePillarFilter | null,
  limit = 4,
  now: Date = new Date(),
): Promise<PreviewItem[]> {
  try {
    if (pillarFilter === "vrij_trainen") {
      return mergePreviewItems([], await vrijItems(now), limit, null);
    }
    if (pillarFilter) {
      return mergePreviewItems(await classItems(pillarFilter), [], limit, null);
    }
    const [classes, vrij] = await Promise.all([classItems(null), vrijItems(now)]);
    return mergePreviewItems(classes, vrij, limit, 1);
  } catch (e) {
    console.error("[actie/rooster-preview] failed", e);
    return [];
  }
}
