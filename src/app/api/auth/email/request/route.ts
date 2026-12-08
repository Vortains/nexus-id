import { z } from "zod";
import { ok, parseBody, problemResponse } from "@/server/http";
import { issueEmailVerificationToken } from "@/server/email-verification";

export const dynamic = "force-dynamic";

const Body = z.object({
  email: z.string().email().max(120),
}).strict();

/**
 * Step 1 of email sign-in (V4, F-07): request a single-use verification
 * token. Delivery is SIMULATED — no email is sent — but nothing is signed
 * in and no account is created at this step. In demo mode the token is
 * returned so the UI can show it under a DEMO ONLY label (the OTP pattern);
 * in production it would only ever travel through the mailbox.
 */
export async function POST(req: Request) {
  try {
    const body = await parseBody(req, Body);
    const issued = await issueEmailVerificationToken({ email: body.email, purpose: "SIGNIN" });
    return ok({
      simulated: true,
      expiresInSeconds: issued.expiresInSeconds,
      demoToken: issued.demoToken,
      message: "Verification link issued (delivery simulated). It is single-use and expires in 15 minutes.",
    });
  } catch (err) {
    return problemResponse(err);
  }
}
