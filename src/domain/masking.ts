/** PII masking applied server-side before data reaches admin interfaces or logs. */

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  if (phone.startsWith("dev-")) return phone; // pseudonymous guest device id, not PII
  const visibleTail = phone.slice(-3);
  return `${phone.slice(0, 3)} ****-****-*${visibleTail}`;
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const head = local.slice(0, 2);
  return `${head}***@${domain}`;
}

/** Guest accounts use pseudonymous device identifiers, never real device data. */
export function guestDeviceId(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return `dev-${h.toString(16).padStart(8, "0")}`;
}
