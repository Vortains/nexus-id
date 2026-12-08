import { describe, expect, it } from "vitest";
import { claimsAreStale, marketingProcessingAllowed, transitionConsent } from "@/domain/consent";
import { decideProcessing, makeIdempotencyKey } from "@/domain/sync";
import type { ConsentPurpose, ConsentStatus } from "@/domain/types";

/**
 * Integration test of the consent-revocation pipeline composed from the same
 * domain functions the API routes call:
 * grant -> session snapshot -> revoke -> stale claims -> outbox events
 * (deduplicated) -> downstream processing -> marketing disabled.
 */
describe("consent revocation flow (spec section 8 scenario)", () => {
  it("runs the full scenario end to end", () => {
    // 1-2. User enables marketing consent; a session snapshot is taken.
    const grant = transitionConsent({ purpose: "MARKETING_COMMUNICATION", status: "NOT_SET", version: 1 }, "GRANT");
    expect(grant.to).toBe("GRANTED");
    const central: Record<ConsentPurpose, ConsentStatus> = {
      SSO_AUTHENTICATION: "GRANTED", PROFILE_LINKING: "GRANTED", MARKETING_COMMUNICATION: "GRANTED",
    };
    const snapshot = { ...central };

    // 3. User revokes marketing consent.
    const revoke = transitionConsent({ purpose: "MARKETING_COMMUNICATION", status: "GRANTED", version: 2 }, "REVOKE");
    expect(revoke.to).toBe("REVOKED");
    expect(revoke.emitSyncEvent).toBe(true);
    central.MARKETING_COMMUNICATION = "REVOKED";

    // 4-5. Central status is revoked; the session snapshot is now stale (JWT is not the truth).
    expect(claimsAreStale(snapshot, central)).toBe(true);

    // 6. Sync events are emitted once per target; a duplicate emission with the
    // same version produces the same idempotency keys and is dropped.
    const targets = ["DICBN_MARKETING", "DRAMAHITS"];
    const keys1 = targets.map((t) => makeIdempotencyKey(["CONSENT_REVOKED", "user-1", t, "MARKETING_COMMUNICATION", "3"]));
    const keys2 = targets.map((t) => makeIdempotencyKey(["CONSENT_REVOKED", "user-1", t, "MARKETING_COMMUNICATION", "3"]));
    expect(keys1).toEqual(keys2);

    // 7. Downstream processing succeeds and a second delivery of the same
    // event is recognised as a duplicate.
    const seen = new Set<string>();
    const first = decideProcessing(
      { idempotencyKey: keys1[0], status: "PENDING", attempts: 0 },
      { downstreamAvailable: true, seenKeys: seen },
    );
    expect(first.outcome).toBe("PROCESSED");
    seen.add(keys1[0]);
    const second = decideProcessing(
      { idempotencyKey: keys1[0], status: "PENDING", attempts: 0 },
      { downstreamAvailable: true, seenKeys: seen },
    );
    expect(second.outcome).toBe("DUPLICATE");

    // Marketing processing follows the new central status.
    expect(marketingProcessingAllowed({ consentStatus: central.MARKETING_COMMUNICATION, consentServiceAvailable: true })).toBe(false);
  });
});
