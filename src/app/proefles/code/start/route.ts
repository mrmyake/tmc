import { NextResponse } from "next/server";
import { resolveQuizStart } from "@/lib/yoga-test/start";

// Dynamisch: de bestemming hangt af van de querystring. Nooit cachen.
export const dynamic = "force-dynamic";

/**
 * GET /proefles/code/start?quiz=yoga&les=<class_type_id>[&tijd=...]
 *
 * Oude startroute van de yoga-test (spec-yoga-test.md), nog in gebruik door
 * links in al verstuurde mails. Sinds het besluit van 2026-12-20 is de
 * proefles altijd gratis: deze route zet geen cookie meer en stuurt een
 * bekende quiz direct door naar /proefles met de les voorgeselecteerd
 * (src/lib/yoga-test/start.ts). De code staat nooit in de URL.
 */
export function GET(request: Request) {
  const url = new URL(request.url);
  const target = resolveQuizStart(url.searchParams);
  const response = NextResponse.redirect(new URL(target, url.origin), 303);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
