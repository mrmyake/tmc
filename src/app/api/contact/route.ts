import { NextResponse } from "next/server";
import { addSubscriber, GROUPS } from "@/lib/mailerlite";
import { sendNotification } from "@/lib/ntfy";
import { isTestEmail } from "@/lib/test-email";
import { buildSignupNotification } from "@/lib/ntfy-signup";

export async function POST(request: Request) {
  try {
    const data = await request.json();

    if (!data.email || !data.name) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }

    // Stafmelding met naam, telefoon en e-mail (src/lib/ntfy-signup.ts).
    // Onderwerp en bericht zijn vrije tekst en blijven buiten de melding.
    const signup = buildSignupNotification({
      // COPY: confirm met Marlon
      what: "Contactbericht",
      name: data.name,
      phone: data.phone,
      email: data.email,
      // COPY: confirm met Marlon
      source: "contactformulier",
    });

    await Promise.all([
      addSubscriber({
        email: data.email,
        name: data.name,
        fields: {
          phone: data.phone || "",
          subject: data.subject || "",
          message: data.message || "",
        },
        groups: GROUPS.CONTACT ? [GROUPS.CONTACT] : [],
      }),
      sendNotification(
        signup.title,
        signup.message,
        "speech_balloon",
        { test: isTestEmail(data.email) },
      ),
    ]);

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[API /contact]", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
