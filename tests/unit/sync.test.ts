import { describe, expect, it } from "vitest";
import { backoffDelaySeconds, decideProcessing, makeIdempotencyKey, replayEvent } from "@/domain/sync";

const ev = (over: Partial<{ idempotencyKey: string; status: never; attempts: number }> = {}) => ({
  idempotencyKey: "key-1", status: "PENDING" as never, attempts: 0, ...over,
});

describe("idempotency", () => {
  it("same inputs produce the same idempotency key", () => {
    expect(makeIdempotencyKey(["CONSENT_REVOKED", "user1", "DRAMAHITS", "MARKETING_COMMUNICATION", "3"]))
      .toBe(makeIdempotencyKey(["CONSENT_REVOKED", "user1", "DRAMAHITS", "MARKETING_COMMUNICATION", "3"]));
  });
  it("different consent versions produce different keys", () => {
    expect(makeIdempotencyKey(["A", "3"])).not.toBe(makeIdempotencyKey(["A", "4"]));
  });
  it("an already-processed event is a duplicate and is never re-applied", () => {
    const r = decideProcessing(ev({ status: "PROCESSED" as never, attempts: 1 }), { downstreamAvailable: true, seenKeys: new Set() });
    expect(r.outcome).toBe("DUPLICATE");
  });
  it("an event whose key was already seen is a duplicate", () => {
    const r = decideProcessing(ev(), { downstreamAvailable: true, seenKeys: new Set(["key-1"]) });
    expect(r.outcome).toBe("DUPLICATE");
  });
});

describe("processing and retries", () => {
  it("succeeds when the downstream service is available", () => {
    const r = decideProcessing(ev(), { downstreamAvailable: true, seenKeys: new Set() });
    expect(r.outcome).toBe("PROCESSED");
  });
  it("schedules a retry with backoff while attempts remain", () => {
    const r = decideProcessing(ev({ attempts: 0 }), { downstreamAvailable: false, seenKeys: new Set() });
    expect(r.outcome).toBe("RETRY_SCHEDULED");
    if (r.outcome === "RETRY_SCHEDULED") expect(r.nextRetryInSeconds).toBeGreaterThan(0);
  });
  it("moves to DLQ when attempts are exhausted (retry exhaustion)", () => {
    const r = decideProcessing(ev({ attempts: 2 }), { downstreamAvailable: false, seenKeys: new Set(), failureReason: "down" });
    expect(r.outcome).toBe("DEAD_LETTER");
    if (r.outcome === "DEAD_LETTER") expect(r.reason).toBe("down");
  });
  it("backoff grows exponentially with the attempt number", () => {
    expect(backoffDelaySeconds(2)).toBeGreaterThan(backoffDelaySeconds(1));
    expect(backoffDelaySeconds(3)).toBeGreaterThan(backoffDelaySeconds(2));
  });
  it("DLQ events refuse normal processing and must be replayed explicitly", () => {
    const r = decideProcessing(ev({ status: "DEAD_LETTER" as never, attempts: 3 }), { downstreamAvailable: true, seenKeys: new Set() });
    expect(r.outcome).toBe("DEAD_LETTER");
  });
  it("replay resets a DLQ event to PENDING with zero attempts", () => {
    const replayed = replayEvent(ev({ status: "DEAD_LETTER" as never, attempts: 3 }));
    expect(replayed.status).toBe("PENDING");
    expect(replayed.attempts).toBe(0);
  });
  it("replay of a non-DLQ event is a no-op", () => {
    const same = replayEvent(ev({ status: "PENDING" as never, attempts: 1 }));
    expect(same.attempts).toBe(1);
  });
});
