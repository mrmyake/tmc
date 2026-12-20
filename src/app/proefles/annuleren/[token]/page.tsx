import type { Metadata } from "next";
import { getTrialBookingByToken } from "@/lib/actions/trial-booking";
import { formatWeekdayDate, formatTimeRange } from "@/lib/format-date";
import { lateCancelWarning } from "@/lib/trial-self-cancel";
import { CancelTrialBookingButton } from "./CancelTrialBookingButton";

export const metadata: Metadata = {
  // COPY: confirm met Marlon
  title: "Boeking annuleren | The Movement Club",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CancelTrialBookingPage(props: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await props.params;
  const summary = await getTrialBookingByToken(token);

  if (!summary) {
    return (
      <section className="min-h-[60vh] flex items-center py-24">
        <div className="max-w-lg mx-auto text-center px-6">
          <span className="tmc-eyebrow tmc-eyebrow--accent block mb-4">
            Niet gevonden
          </span>
          {/* COPY: confirm with Marlon */}
          <p className="text-text-muted">
            Deze annuleerlink is ongeldig. Neem contact op als je toch je
            boeking wilt wijzigen.
          </p>
        </div>
      </section>
    );
  }

  // Een betaalde boeking heet sinds 2026-12-20 een losse les; de proefles is
  // altijd gratis (prijs 0: code of gratis proefles).
  // COPY: confirm met Marlon
  const paid = summary.pricePaidCents > 0;
  const noun = paid ? "losse les" : "proefles";

  return (
    <section className="min-h-[60vh] flex items-center py-24">
      <div className="max-w-lg mx-auto text-center px-6">
        <span className="tmc-eyebrow tmc-eyebrow--accent block mb-4">
          {/* COPY: confirm met Marlon */}
          {summary.status === "cancelled" ? "Al geannuleerd" : paid ? "Losse les" : "Proefles"}
        </span>
        <h1 className="font-[family-name:var(--font-playfair)] text-3xl md:text-4xl text-text mb-6 leading-[1.05] tracking-[-0.02em]">
          {/* COPY: confirm with Marlon */}
          {summary.sessionClassName} op{" "}
          {formatWeekdayDate(new Date(summary.sessionStartAt))}
        </h1>
        <p className="text-text-muted mb-8">
          {formatTimeRange(
            new Date(summary.sessionStartAt),
            new Date(summary.sessionEndAt),
          )}
        </p>

        {summary.status === "cancelled" ? (
          <div>
            <p className="text-text-muted">
              {/* COPY: confirm with Marlon */}
              Deze {noun} is al geannuleerd.
            </p>
            {summary.codeStillUsable && (
              <p className="text-text-muted text-sm mt-3">
                {/* COPY: confirm met Marlon */}
                Je code is weer te gebruiken voor een andere les.
              </p>
            )}
          </div>
        ) : summary.canCancel ? (
          <>
          {summary.freeAfterReschedule && (
            <p className="text-text-muted text-sm mb-6">
              {/* COPY: confirm met Marlon */}
              Deze les heeft een nieuwe tijd. Tot de start annuleer je kosteloos
              {summary.pricePaidCents > 0
                ? " en krijg je het volledige bedrag terug."
                : "."}
            </p>
          )}
          <CancelTrialBookingButton
            token={token}
            paid={paid}
            warning={lateCancelWarning({
              withinWindow: summary.withinWindow,
              pricePaidCents: summary.pricePaidCents,
              windowHours: summary.cancellationWindowHours,
            })}
          />
          </>
        ) : (
          <p className="text-text-muted text-sm">
            {/* COPY: confirm met Marlon */}
            Deze {noun} is al begonnen of niet meer te annuleren. Neem
            contact op met de studio als er iets tussenkomt.
          </p>
        )}
      </div>
    </section>
  );
}
