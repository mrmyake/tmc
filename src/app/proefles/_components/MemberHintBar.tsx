import Link from "next/link";

/**
 * Hint voor een ingelogde bezoeker op /proefles en /losse-les (besluit
 * 2026-12-20): leden boeken in de app, niet via de bezoekersflow. Een hint,
 * geen blokkade: de pagina eronder blijft gewoon werken.
 */
export function MemberHintBar() {
  return (
    <p className="mb-8 border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-text">
      {/* COPY: confirm met Marlon */}
      Je bent ingelogd, boek je les in de app.{" "}
      <Link href="/app/rooster" className="text-accent underline underline-offset-4 hover:no-underline">
        {/* COPY: confirm met Marlon */}
        Naar het rooster
      </Link>
    </p>
  );
}
