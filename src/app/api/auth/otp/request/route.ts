import { z } from "zod";
import { ok, parseBody, problemResponse } from "@/server/http";
import { getOtpProvider } from "@/server/auth";
import { audit } from "@/server/services";
import { normalizePhone } from "@/domain/otp";
import { badRequest, tooManyRequests, DomainError, problem } from "@/domain/errors";

export const dynamic = "force-dynamic";

const Body = z.object({ phone: z.string().min(9).max(20) }).strict();

export async function POST(req: Request) {
  try {
    const { phone: rawPhone } = await parseBody(req, Body);
    const phone = normalizePhone(rawPhone);
    if (!phone) throw badRequest("INVALID_PHONE", "Enter a valid Indonesian phone number, for example 0812 3456 7890.");
    const provider = getOtpProvider();
    const result = await provider.requestOtp(phone);
    if (!result.ok) {
      // Never log the phone in full or any code; audit with a generic detail.
      await audit("AUTH_OTP_FAILED", { status: "FAILURE", detail: `OTP request rejected: ${result.error}.` });
      if (result.error.startsWith("SIMULATED_PROVIDER_")) {
        // Integration Simulator fault injection (V2): the simulated vendor
        // timed out / was unavailable / answered garbage. Surfaced honestly
        // as a provider failure, never as a delivered code.
        throw new DomainError(problem(503, result.error, "OTP Provider Unavailable",
          "The simulated WhatsApp OTP provider did not complete the request (see Integration Simulator mode). No code was sent. Restore the provider to NORMAL mode to recover."));
      }
      throw tooManyRequests(result.error, result.error === "COOLDOWN"
        ? `Please wait ${result.retryAfterSeconds}s before requesting another code.`
        : "Too many OTP requests. Please try again later.");
    }
    await audit("AUTH_OTP_REQUESTED", { detail: "OTP requested via simulated WhatsApp provider (Mekari Qontak not connected)." });
    return ok({
      ok: true,
      provider: provider.name,
      simulated: true,
      demoCode: result.demoCode ?? null,
      demoNotice: result.demoCode ? "DEMO ONLY: this code is shown because no real WhatsApp provider is connected." : null,
      expiresInSeconds: result.expiresInSeconds,
      resendCooldownSeconds: 30,
    });
  } catch (err) {
    return problemResponse(err);
  }
}
