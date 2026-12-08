/**
 * V5 Phase 4 proof: log redaction scan.
 *
 * Drives a real demo journey against the running app (guest → WhatsApp
 * OTP request → OTP verify → authenticated reads), using a fixed
 * correlation ID, then scans a captured server log file for every
 * credential value that journey touched:
 *
 *   - the plaintext OTP code (returned once, demo-mode only, to THIS script)
 *   - the issued session token value and any `nexus-session=` cookie dump
 *   - the OTP / email HMAC secrets and the three OIDC client secrets
 *     (values read from this process's environment — never printed)
 *   - private-key material markers
 *
 * Usage: node --env-file=.env scripts/scan-logs.mjs <logfile>
 * Exit code 0 = clean; 1 = a forbidden value was found (the finding is
 * reported by CATEGORY, never by printing the value).
 */
import { readFileSync } from "fs";

const APP = process.env.NEXUS_APP_ORIGIN ?? "http://localhost:3100";
const logFile = process.argv[2];
if (!logFile) {
  console.error("usage: node --env-file=.env scripts/scan-logs.mjs <logfile>");
  process.exit(2);
}

const correlationId = `scan-${Date.now()}`;
const headers = { "content-type": "application/json", "x-correlation-id": correlationId };

// A fresh number per run so the journey does not collide with seed data.
const phone = `0812${String(Date.now()).slice(-8)}`;

async function call(path, opts = {}, cookie) {
  const res = await fetch(`${APP}${path}`, {
    method: opts.method ?? "GET",
    headers: { ...headers, ...(cookie ? { cookie } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* html or empty */ }
  return { res, json, setCookie: res.headers.get("set-cookie") ?? "" };
}

const otpReq = await call("/api/auth/otp/request", { method: "POST", body: { phone } });
if (!otpReq.json?.demoCode) {
  console.error(`scan-logs: OTP request did not return a demo code (status ${otpReq.res.status}); is the app running in demo mode?`);
  process.exit(2);
}
const otpCode = String(otpReq.json.demoCode);

const verify = await call("/api/auth/otp/verify", { method: "POST", body: { phone, code: otpCode } });
if (verify.res.status !== 200) {
  console.error(`scan-logs: OTP verify failed (status ${verify.res.status})`);
  process.exit(2);
}
const sessionCookiePair = verify.setCookie.split(";")[0]; // nexus-session=<token>
const sessionToken = sessionCookiePair.split("=").slice(1).join("=");

await call("/api/me/overview", {}, sessionCookiePair);
await call("/api/session", {}, sessionCookiePair);
await call("/api/auth/otp/request", { method: "POST", body: { phone } }); // second challenge; also exercises rate-limit paths

const log = readFileSync(logFile, "utf8");
const checks = [
  ["plaintext OTP code from the journey", otpCode],
  ["issued session token value", sessionToken],
  ["session cookie dump", "nexus-session="],
  ["OTP_HMAC_SECRET value", process.env.OTP_HMAC_SECRET],
  ["EMAIL_VERIFICATION_SECRET value", process.env.EMAIL_VERIFICATION_SECRET],
  ["DICBN_CLIENT_SECRET value", process.env.DICBN_CLIENT_SECRET],
  ["DRAMAHITS_CLIENT_SECRET value", process.env.DRAMAHITS_CLIENT_SECRET],
  ["PASARGAMES_CLIENT_SECRET value", process.env.PASARGAMES_CLIENT_SECRET],
  ["published DEV-ONLY OTP fallback", "nexus-id-dev-only-otp-hmac-secret"],
  ["private key material", "BEGIN PRIVATE KEY"],
  ["private key material (RSA)", "BEGIN RSA PRIVATE KEY"],
];

let failures = 0;
for (const [label, needle] of checks) {
  if (!needle) continue;
  const found = log.includes(needle);
  console.log(`scan-logs: ${found ? "FOUND (FAIL)" : "absent (ok)"} — ${label}`);
  if (found) failures += 1;
}
const correlationLines = log.split("\n").filter((l) => l.includes(correlationId)).length;
console.log(`scan-logs: ${correlationLines} log lines carry the journey correlation ID (${correlationId})`);
if (correlationLines === 0) {
  console.log("scan-logs: FAIL — correlation ID did not propagate into the app logs");
  failures += 1;
}
console.log(failures === 0 ? "scan-logs: PASS — no credential material in the scanned log" : `scan-logs: FAIL — ${failures} problem(s)`);
process.exit(failures === 0 ? 0 : 1);
