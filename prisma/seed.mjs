// Seed script: realistic Indonesian demo data for NEXUS-ID.
// Run with: node prisma/seed.mjs  (idempotent: clears demo tables first)
//
// V6 (Phase 3): this seed is DEMO DATA. It refuses to run under a strict
// profile (APP_ENV=staging|production) unless the operator sets the
// explicit break-glass variable NEXUS_ALLOW_DEMO_SEED=true — demo seed
// data must never reach a production database by accident. The client
// binding follows the shared rule (lib/prisma-client.mjs): the same
// seed populates SQLite (dev/test) or PostgreSQL (primary runtime).
import { createHash, randomBytes } from "node:crypto";
import { createPrismaClient } from "../lib/prisma-client.mjs";
import { isStrict, resolveProfile } from "../lib/env.mjs";

const profile = resolveProfile(process.env);
if (isStrict(profile) && process.env.NEXUS_ALLOW_DEMO_SEED !== "true") {
  console.error(
    `[seed] REFUSING to seed demo data under APP_ENV=${profile}. ` +
    "Demo seed data does not belong in a staging/production database. " +
    "If this is deliberate (e.g. a throwaway staging demo), set NEXUS_ALLOW_DEMO_SEED=true.",
  );
  process.exit(1);
}

const prisma = createPrismaClient();

const now = Date.now();
const hoursAgo = (h) => new Date(now - h * 3600_000);
const daysAgo = (d) => new Date(now - d * 24 * 3600_000);

// V2 hash chains (must mirror src/domain/hashchain.ts exactly).
const sha256Hex = (s) => createHash("sha256").update(s).digest("hex");
let auditSeq = 0; let auditPrev = "GENESIS";
function auditHash(fields) {
  const canonical = JSON.stringify([fields.seq, fields.eventType, fields.userId ?? "", fields.actor, fields.status, fields.detail, fields.createdAt.toISOString()]);
  return sha256Hex(`${fields.prevHash}|${canonical}`);
}
let histSeq = 0; let histPrev = "GENESIS";
function histHash(fields) {
  const canonical = JSON.stringify([fields.seq, fields.consentRecordId, fields.userId, fields.purpose, fields.fromStatus, fields.toStatus, fields.version, fields.actor, fields.createdAt.toISOString()]);
  return sha256Hex(`${fields.prevHash}|${canonical}`);
}

async function main() {
  await prisma.auditLog.deleteMany();
  await prisma.simulationCallLog.deleteMany();
  await prisma.integrationConfig.deleteMany();
  await prisma.syncEvent.deleteMany();
  await prisma.session.deleteMany();
  await prisma.watchlistItem.deleteMany();
  await prisma.consentHistory.deleteMany();
  await prisma.consentRecord.deleteMany();
  await prisma.serviceEntitlement.deleteMany();
  await prisma.customerRelationship.deleteMany();
  await prisma.identityProvider.deleteMany();
  await prisma.otpChallenge.deleteMany();
  await prisma.user.deleteMany();
  await prisma.downstreamService.deleteMany();

  const services = [
    ["DRAMAHITS", "DramaHits"],
    ["PASARGAMES", "PasarGames.id"],
    ["DICBN_MARKETING", "diCBN Marketing"],
    ["DICBN_TRANSACTIONS", "diCBN Transactions"],
  ];
  for (const [id, label] of services) {
    await prisma.downstreamService.create({ data: { id, label, available: true, lastConsentState: "IN_SYNC" } });
  }

  // V2: Integration Simulator configuration (all simulated, all NORMAL).
  const integrations = [
    ["WHATSAPP_OTP", "WhatsApp OTP provider (Mekari Qontak — simulated)"],
    ["FIREBASE_AUTH", "Firebase authentication adapter (simulated)"],
    ["CBN_VERIFICATION", "CBN subscription verification (simulated diCBN core)"],
    ["DICBN", "diCBN downstream delivery (simulated)"],
    ["DRAMAHITS", "DramaHits downstream delivery (simulated)"],
    ["PASARGAMES", "PasarGames.id downstream delivery (simulated)"],
  ];
  for (const [id, label] of integrations) {
    await prisma.integrationConfig.create({ data: { id, label, mode: "NORMAL" } });
  }
  const seedCalls = [
    ["WHATSAPP_OTP", "REQUEST_OTP", "corr-seed-wa-01", "SUCCESS", 190, "Request OTP delivery to a masked WhatsApp number (…810).", "Simulated vendor accepted the request (mock adapter response).", 22],
    ["CBN_VERIFICATION", "VERIFY_SUBSCRIPTION", "corr-seed-cbn-01", "SUCCESS", 205, "Verify subscription status for CBN customer CBN-88001234 (simulated diCBN core).", "Simulated vendor accepted the request (mock adapter response).", 9],
    ["DICBN", "DELIVER_EVENT", "evt-seed-dicbn-01", "SUCCESS", 175, "Deliver CONSENT_REVOKED event to DICBN_MARKETING (attempt 1).", "Simulated vendor accepted the request (mock adapter response).", 2],
  ];
  for (const [integrationId, operation, correlationId, outcome, durationMs, requestSummary, responseSummary, h] of seedCalls) {
    await prisma.simulationCallLog.create({
      data: { integrationId, operation, correlationId, mode: "NORMAL", outcome, durationMs, requestSummary, responseSummary, createdAt: hoursAgo(h) },
    });
  }

  const T1 = [
    ["WATCHLIST", "DramaHits watchlist and preferences", "DRAMAHITS", "PUBLIC_ACCOUNT"],
    ["GAME_UID_LINK", "PasarGames.id game UID association", "PASARGAMES", "PUBLIC_ACCOUNT"],
    ["TX_HISTORY", "Transaction history", "ECOSYSTEM", "PUBLIC_ACCOUNT"],
    ["LOYALTY", "Loyalty account", "ECOSYSTEM", "PUBLIC_ACCOUNT"],
  ];
  const T2 = [
    ["CROSS_PLATFORM_SSO", "Cross-platform SSO", "ECOSYSTEM", "CBN_SUBSCRIPTION"],
    ["DRAMAHITS_VIP", "DramaHits VIP entitlement", "DRAMAHITS", "CBN_SUBSCRIPTION"],
    ["PASARGAMES_EXCLUSIVE", "Exclusive PasarGames.id benefits", "PASARGAMES", "CBN_SUBSCRIPTION"],
    ["SPEED_BOOST_50", "diCBN Speed Boost +50 Mbps", "DICBN", "CBN_SUBSCRIPTION"],
  ];
  const BASE = [["BASIC_BROWSING", "Basic access to ecosystem services", "ECOSYSTEM", "GUEST_ACCESS"]];

  async function makeUser(u, providers, relationship, consents, sessionMethod) {
    const user = await prisma.user.create({
      data: {
        displayName: u.name,
        phone: u.phone ?? null,
        email: u.email ?? null,
        identityStatus: u.status,
        role: u.role ?? "USER",
        createdAt: daysAgo(u.createdDays),
        lastActivityAt: hoursAgo(u.lastHours),
      },
    });
    for (const [type, externalId, verified] of providers) {
      await prisma.identityProvider.create({ data: { userId: user.id, type, externalId, verified } });
    }
    if (relationship) {
      await prisma.customerRelationship.create({
        data: {
          userId: user.id,
          type: "CBN_FIBER",
          status: relationship.status,
          externalRef: relationship.ref,
          verifiedByServer: relationship.verified,
          verifiedAt: relationship.verified ? daysAgo(u.createdDays - 1) : null,
        },
      });
    }
    const tier = !providers.some((p) => p[0] === "WHATSAPP" || p[0] === "EMAIL")
      ? 0
      : relationship?.status === "ACTIVE" && relationship?.verified
        ? 2
        : 1;
    const ents = tier === 0 ? BASE : tier === 1 ? [...BASE, ...T1] : [...BASE, ...T1, ...T2];
    for (const [code, label, service, grantedBy] of ents) {
      await prisma.serviceEntitlement.create({ data: { userId: user.id, code, label, service, grantedBy } });
    }
    if (consents) {
      for (const [purpose, status, changedHours] of consents) {
        const rec = await prisma.consentRecord.create({
          data: { userId: user.id, purpose, status, version: status === "NOT_SET" ? 1 : 2, updatedAt: hoursAgo(changedHours) },
        });
        const hFields = {
          seq: ++histSeq, consentRecordId: rec.id, userId: user.id, purpose,
          fromStatus: "NOT_SET", toStatus: status, version: 2,
          actor: "USER", createdAt: hoursAgo(changedHours), prevHash: histPrev,
        };
        const entryHash = histHash(hFields);
        await prisma.consentHistory.create({ data: { ...hFields, entryHash } });
        histPrev = entryHash;
      }
    }
    if (sessionMethod) {
      const snapshot = {};
      if (consents) for (const [p, s] of consents) snapshot[p] = s;
      await prisma.session.create({
        data: {
          userId: user.id, authMethod: sessionMethod, claimsSnapshot: JSON.stringify(snapshot),
          userAgent: "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36",
          customTokenRef: `demo-custom-token-ref-${randomBytes(8).toString("hex")}`,
          idTokenRef: `demo-id-token-ref-${randomBytes(8).toString("hex")}`,
          createdAt: hoursAgo(3), expiresAt: new Date(now + 9 * 3600_000),
        },
      });
    }
    return user;
  }

  const G = [["SSO_AUTHENTICATION", "GRANTED", 5], ["PROFILE_LINKING", "GRANTED", 5], ["MARKETING_COMMUNICATION", "GRANTED", 5]];
  const GR = [["SSO_AUTHENTICATION", "GRANTED", 5], ["PROFILE_LINKING", "GRANTED", 5], ["MARKETING_COMMUNICATION", "REVOKED", 2]];
  const GN = [["SSO_AUTHENTICATION", "GRANTED", 5], ["PROFILE_LINKING", "NOT_SET", 5], ["MARKETING_COMMUNICATION", "NOT_SET", 5]];

  const guestA = await makeUser({ name: "Guest (Device A)", status: "ANONYMOUS", createdDays: 0, lastHours: 1 }, [["GUEST_DEVICE", "dev-9f31ac02", false]], null, null, "GUEST");
  await makeUser({ name: "Guest (Device B)", status: "ANONYMOUS", createdDays: 1, lastHours: 6 }, [["GUEST_DEVICE", "dev-51bd77e0", false]], null, null, "GUEST");
  const sari = await makeUser({ name: "Sari Wulandari", phone: "+6281234567810", status: "VERIFIED", createdDays: 21, lastHours: 2 }, [["WHATSAPP", "+6281234567810", true]], null, G, "WHATSAPP_OTP");
  await makeUser({ name: "Budi Santoso", phone: "+6281298765432", email: "budi.santoso@example.id", status: "VERIFIED", createdDays: 34, lastHours: 4 }, [["WHATSAPP", "+6281298765432", true], ["EMAIL", "budi.santoso@example.id", true]], null, GN, "EMAIL");
  const dewi = await makeUser({ name: "Dewi Anggraini", phone: "+6281311223344", email: "dewi.anggraini@example.id", status: "VERIFIED", createdDays: 58, lastHours: 1 }, [["WHATSAPP", "+6281311223344", true], ["EMAIL", "dewi.anggraini@example.id", true], ["CBN_ID", "CBN-88001234", true]], { status: "ACTIVE", ref: "CBN-88001234", verified: true }, G, "WHATSAPP_OTP");
  await makeUser({ name: "Andi Pratama", phone: "+6285223344556", status: "VERIFIED", createdDays: 47, lastHours: 9 }, [["WHATSAPP", "+6285223344556", true], ["CBN_ID", "CBN-88005678", true]], { status: "ACTIVE", ref: "CBN-88005678", verified: true }, GR, "CBN_ID");
  const rina = await makeUser({ name: "Rina Kartika", phone: "+6285699887766", email: "rina.kartika@example.id", status: "VERIFIED", createdDays: 15, lastHours: 3 }, [["WHATSAPP", "+6285699887766", true]], null, GR, "WHATSAPP_OTP");
  await makeUser({ name: "Joko Prasetyo", phone: "+6287788112233", status: "REGISTERED", createdDays: 8, lastHours: 12 }, [["WHATSAPP", "+6287788112233", true]], null, GN, "WHATSAPP_OTP");
  await makeUser({ name: "Putri Maharani", phone: "+6281987654321", email: "putri.maharani@example.id", status: "VERIFIED", createdDays: 63, lastHours: 26 }, [["WHATSAPP", "+6281987654321", true], ["CBN_ID", "CBN-88009900", true]], { status: "SUSPENDED", ref: "CBN-88009900", verified: true }, G, "EMAIL");
  await makeUser({ name: "Agus Salim", email: "agus.salim@example.id", status: "REGISTERED", createdDays: 5, lastHours: 30 }, [["EMAIL", "agus.salim@example.id", true]], null, GN, "EMAIL");
  await makeUser({ name: "Maya Kusuma", phone: "+6281334455667", status: "VERIFIED", createdDays: 71, lastHours: 5 }, [["WHATSAPP", "+6281334455667", true], ["CBN_ID", "CBN-88007711", true]], { status: "ACTIVE", ref: "CBN-88007711", verified: true }, G, "WHATSAPP_OTP");
  await makeUser({ name: "Fajar Nugroho", status: "ANONYMOUS", createdDays: 0, lastHours: 0 }, [["GUEST_DEVICE", "dev-0aa431bc", false]], null, null, null);
  // V2: seeded ADMIN account for the demo console. Its role lives on the
  // account record; the demo account switcher issues it a real session.
  await makeUser({ name: "Nadia Prameswari", email: "admin@nexus-id.demo", status: "VERIFIED", role: "ADMIN", createdDays: 90, lastHours: 1 }, [["EMAIL", "admin@nexus-id.demo", true]], null, G, "EMAIL");

  // V3: DramaHits watchlist content for registered users (access is gated by
  // the derived WATCHLIST entitlement; the rows themselves are user content).
  const watchlists = [
    [sari.id, ["Melodi Terakhir", "Kota Tanpa Nama"]],
    [dewi.id, ["Melodi Terakhir", "Senja di Pelabuhan", "Warisan"]],
    [rina.id, ["Kota Tanpa Nama"]],
  ];
  for (const [userId, titles] of watchlists) {
    for (const title of titles) {
      await prisma.watchlistItem.create({ data: { userId, title, service: "DRAMAHITS", createdAt: daysAgo(3) } });
    }
  }

  let keyN = 0;
  const key = (p) => `seed-${++keyN}-${p}`;
  const events = [
    [dewi.id, "CONSENT_UPDATED", "DRAMAHITS", "PROCESSED", 1, 10],
    [dewi.id, "TIER_CHANGED", "PASARGAMES", "PROCESSED", 1, 9],
    [rina.id, "CONSENT_REVOKED", "DICBN_MARKETING", "PROCESSED", 1, 2],
    [sari.id, "PROFILE_LINKED", "PASARGAMES", "PROCESSED", 1, 20],
    [dewi.id, "ENTITLEMENT_UPDATED", "DICBN_TRANSACTIONS", "PENDING", 1, 1],
    [rina.id, "CONSENT_REVOKED", "DRAMAHITS", "FAILED", 2, 0],
    [sari.id, "CONSENT_UPDATED", "DICBN_MARKETING", "DEAD_LETTER", 3, 30],
  ];
  for (const [userId, type, target, status, attempts, h] of events) {
    await prisma.syncEvent.create({
      data: {
        idempotencyKey: key(type), type, userId, targetService: target,
        payload: JSON.stringify({ source: "seed", purpose: type.includes("CONSENT") ? "MARKETING_COMMUNICATION" : undefined }),
        status, attempts, maxAttempts: 3,
        lastError: status === "DEAD_LETTER" ? "Downstream service unavailable after maximum retry attempts." : status === "FAILED" ? "Downstream timeout (simulated)." : null,
        createdAt: hoursAgo(h), processedAt: status === "PROCESSED" ? hoursAgo(h) : null,
        nextRetryAt: status === "FAILED" || status === "PENDING" ? new Date(now + 4000) : null,
      },
    });
  }

  const audits = [
    ["AUTH_GUEST", guestA.id, "USER", "SUCCESS", "Guest session created from pseudonymous device id.", 26],
    ["AUTH_OTP_VERIFIED", sari.id, "USER", "SUCCESS", "WhatsApp OTP verified via simulated provider.", 22],
    ["ACCOUNT_CREATED", sari.id, "SYSTEM", "SUCCESS", "Tier 1 public account created.", 22],
    ["CONSENT_UPDATED", dewi.id, "USER", "SUCCESS", "Marketing communication consent granted.", 10],
    ["ACCOUNT_LINKED", dewi.id, "USER", "SUCCESS", "CBN account linked after server-side subscription verification.", 9],
    ["TIER_TRANSITION", dewi.id, "SYSTEM", "SUCCESS", "Tier changed 1 -> 2 after verified CBN relationship became ACTIVE.", 9],
    ["CONSENT_REVOKED", rina.id, "USER", "SUCCESS", "Marketing communication consent revoked.", 2],
    ["SYNC_EVENT_PROCESSED", rina.id, "SYSTEM", "SUCCESS", "Consent revocation propagated to diCBN Marketing.", 2],
    ["SYNC_EVENT_DLQ", sari.id, "SYSTEM", "FAILURE", "Sync event exhausted retries and moved to DLQ.", 30],
    ["AUTH_OTP_FAILED", null, "USER", "FAILURE", "Invalid OTP attempt rejected (no code logged).", 7],
    ["ADMIN_ACTION", dewi.id, "ADMIN", "INFO", "Administrator inspected entitlements.", 4],
    ["SESSION_REVALIDATED", dewi.id, "USER", "SUCCESS", "Session claims revalidated against central consent records.", 1],
  ];
  // Audit rows are written oldest-first so the hash chain seq order matches
  // chronological order (the audits array above is newest-first).
  for (const [eventType, userId, actor, status, detail, h] of [...audits].reverse()) {
    const aFields = { seq: ++auditSeq, eventType, userId, actor, status, detail, createdAt: hoursAgo(h), prevHash: auditPrev };
    const entryHash = auditHash(aFields);
    await prisma.auditLog.create({ data: { ...aFields, entryHash } });
    auditPrev = entryHash;
  }

  console.log("Seed complete.");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
