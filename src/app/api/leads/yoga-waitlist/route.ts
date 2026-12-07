import { NextResponse } from "next/server";
import { addSubscriber, GROUPS } from "@/lib/mailerlite";
import { sendNotification } from "@/lib/ntfy";
import { isTestEmail } from "@/lib/test-email";
import { buildSignupNotification } from "@/lib/ntfy-signup";
import { utmToMailerliteFields, type UtmParams } from "@/lib/utm";

interface LeadPayload {
  name?: string;
  email?: string;
  utm?: UtmParams;
  signupPath?: string;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as LeadPayload;
    const { name, email, utm = {}, signupPath } = body;

    if (!name || !email) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }

    // Stafmelding met naam, e-mail en bron (src/lib/ntfy-signup.ts).
    const signup = buildSignupNotification({
      // COPY: confirm met Marlon
      what: "Yoga-wachtlijst",
      name,
      email,
      source: signupPath,
    });

    await Promise.all([
      addSubscriber({
        email,
        name,
        fields: utmToMailerliteFields(utm, signupPath),
        groups: GROUPS.YOGA_WAITLIST ? [GROUPS.YOGA_WAITLIST] : [],
      }),
      sendNotification(
        signup.title,
        signup.message,
        "calendar",
        { test: isTestEmail(email) },
      ),
    ]);

    return NextResponse.json({ success: true });
  } catch (e) {
    console.error("[API /leads/yoga-waitlist]", e);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
