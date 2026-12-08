# Load testing report (V5, 2026-12-08)

> **Sandbox numbers do NOT indicate production capacity.** Everything
> below ran on the development sandbox: 1.5 shared CPUs, all five
> processes plus the load generator on one host, SQLite as the app
> database. The value of this report is the SHAPE of the results —
> which paths are cheap, which serialize, and where the first ceiling
> is — not the absolute throughput.

## Method

scripts/load-test.mjs (Node fetch, no new dependencies) against the
topology started by scripts/run-all.mjs (production build, development
profile). Bounds: ≤ 10 concurrent requests per scenario, 1,980
requests total per run. Two full runs were executed; the table shows
the SECOND run (the first run's consent-read scenario was misconfigured
— it omitted the `?userId=` parameter the endpoint requires by design,
F-02, and correctly received 100% 404s; the script was fixed and the
run repeated). Resource snapshot after run 2: load average 2.06
(1 min), app process RSS ≈ 52 MB.

## Results (run 2)

| Scenario | Req | Conc | Throughput | p50 | p95 | p99 | Errors |
|---|---|---|---|---|---|---|---|
| OIDC discovery | 300 | 10 | 1,393.9 req/s | 4 ms | 28 ms | 58 ms | 0% |
| OIDC JWKS | 300 | 10 | 2,648.3 req/s | 2 ms | 6 ms | 45 ms | 0% |
| App health | 300 | 10 | 276.1 req/s | 27 ms | 75 ms | 99 ms | 0% |
| Session validation (`GET /api/me/overview`) | 300 | 10 | 193.5 req/s | 45 ms | 79 ms | 89 ms | 0% |
| Ecosystem entitlements (`GET /api/me/ecosystem`) | 200 | 10 | 235.9 req/s | 35 ms | 70 ms | 82 ms | 0% |
| Consent read (`GET /api/consent?userId=…`) | 200 | 10 | 187.7 req/s | 51 ms | 96 ms | 113 ms | 0% |
| Admin dashboard (`GET /api/dashboard`) | 200 | 10 | 36.7 req/s | 283 ms | 309 ms | 357 ms | 0% |
| OTP request (write) | 120 | 5 | 5.6 req/s | 486 ms | 3,485 ms | 5,373 ms | 2.5% |
| Consent write toggle (write) | 60 | 5 | 4.7 req/s | 558 ms | 5,032 ms | 5,049 ms | 6.7% |

NOT loaded: the full authorization-code token exchange (each exchange
needs a browser-driven login to mint a code). Discovery + JWKS — the
hot read paths of every federated login — were loaded instead, plus
the app-side session validation that follows a login. This is stated
plainly rather than implying end-to-end login load coverage.

## Findings

1. **Reads are healthy; writes hit the SQLite ceiling fast.** Every
   read scenario: 0% errors, p95 ≤ 357 ms even for the aggregate
   dashboard query. Both write scenarios show multi-second p95 tails
   and real errors at only 5 concurrent writers. Every write error in
   the server log is the same root cause — Prisma SQLite connector
   timeouts (`Operations timed out … The database failed to respond`)
   on `consentRecord.upsert`, `auditLog.create`, and
   `simulationCallLog.create`: SQLite admits one writer at a time, and
   the hash-chain append pattern (read tip → append) serializes
   further. This is the measured version of the ADR-0011 rationale:
   **PostgreSQL is the production write path**; its concurrency suite
   (24 parallel chain appends, 12 parallel consent writes, 0 losses)
   passes 6/6, while the SQLite runtime is a demo convenience with a
   low write ceiling. Recorded as finding V5-M9 in the audit addendum
   (docs/security-review.md V5 addendum covers the security angle;
   severity Medium, availability).
2. **Admin dashboard is the most expensive read** (p50 283 ms): it
   aggregates counts and chain verification over the whole dataset per
   request. Fine for a demo admin console; a production deployment
   would cache or paginate it.
3. No errors, hangs, or process deaths in any read path; the app,
   provider, and clients all stayed up through both runs, and the
   topology shut down cleanly afterwards.

## Reproducing

```bash
npm run db:setup && npm run build
node scripts/run-all.mjs &      # wait for "Topology READY"
node scripts/load-test.mjs      # prints LOAD lines + a JSON summary
npm run db:setup                # re-seed afterwards: the run creates
                                # OTP challenges, a user, and consent toggles
```

---

## V6 re-run — PostgreSQL-primary topology (2026-12-08)

The identical script (`scripts/load-test.mjs`), scenarios, request
counts, and concurrency were re-run against the V6 topology:
PostgreSQL as the app + IdP database (ADR-0013), the durable OIDC
adapter (ADR-0014), production build, orchestrated processes on the
same sandbox (1.5 shared CPUs). Two runs were made; run 2 (after the
F-13 outbox fix) is reported, mirroring the V5 methodology. Run 1
differed only in the consent-write row (1.7% errors — the F-13 race,
fixed and re-measured) and noise-level read numbers.

| Scenario | Req | Conc | V5 SQLite p95 | V6 PG p95 | V5 err | V6 err | V5 rps | V6 rps |
|---|---|---|---|---|---|---|---|---|
| OIDC discovery | 300 | 10 | 28 ms | 49 ms | 0% | 0% | 1,393.9 | 1,250.3 |
| OIDC JWKS | 300 | 10 | 6 ms | 5 ms | 0% | 0% | 2,648.3 | 2,892.2 |
| App health | 300 | 10 | 75 ms | 73 ms | 0% | 0% | 276.1 | 266.6 |
| Session validation | 300 | 10 | 79 ms | 90 ms | 0% | 0% | 193.5 | 168.8 |
| Ecosystem entitlements | 200 | 10 | 70 ms | 95 ms | 0% | 0% | 235.9 | 152.6 |
| Consent read | 200 | 10 | 96 ms | 76 ms | 0% | 0% | 187.7 | 194.2 |
| Admin dashboard | 200 | 10 | 309 ms | 392 ms | 0% | 0% | 36.7 | 34.5 |
| **OTP request (write)** | 120 | 5 | **3,485 ms** | **63 ms** | **2.5%** | **0%** | 5.6 | **130.1** |
| **Consent write toggle** | 60 | 5 | **5,032 ms** | **134 ms** | **6.7%** | **0%** | 4.7 | **61.5** |

### Interpretation (measured, not extrapolated)

1. **Finding V5-M9 is closed by measurement.** The SQLite
   single-writer ceiling is gone on the write paths: OTP writes are
   ~55× faster at p95 with ~23× the throughput, consent writes ~38×
   faster at p95 with ~13× the throughput, and both error rates went
   to zero. This is the direct consequence of PostgreSQL MVCC
   replacing file-lock serialization — the reason Phase 1 made PG the
   primary runtime.
2. **Reads are a wash.** Discovery/JWKS/health/consent-read are within
   sandbox noise of the SQLite numbers; session validation, ecosystem,
   and the admin dashboard read slightly slower at p95 (a network
   round-trip per query replaces an in-process file read, and the
   dashboard remains the most expensive read in both versions — it is
   query-bound, not storage-bound). No read regression changes any
   capacity conclusion at this scale.
3. **Resource usage**: same order as V5 (app RSS ≈ 52 MB class);
   PostgreSQL adds its own process footprint (shared buffers +
   per-connection backends), which is the accepted cost of the
   concurrency headroom.
4. The durable OIDC adapter's per-operation database round-trips do
   not measurably change discovery/JWKS (those paths do not read
   payloads); token-endpoint load was not part of the V5 scenario set
   and was not added — the comparison stays identical-parameter by
   design.

### Reliability results (V6, same topology)

- **Provider process restart**: SIGKILL of the running IdP under a
  completed authorization flow → restarted process → refresh rotation
  succeeded, replay of the pre-kill token rejected, family revoked
  (5/5 checks, process-level; the instance-level equivalents are in
  the durability suite).
- **Database restart**: PG stopped → app `/api/ready` 503
  (`database: error`), `/api/health` stayed 200 → PG started → both
  app and IdP readiness recovered to 200 with no process restarts
  (the IdP pool needed a few seconds to re-establish).
- **Connection-pool exhaustion**: app instance with
  `connection_limit=2`, 24 concurrent admin-dashboard requests at
  12-way concurrency → all 200 (Prisma queues internally; latency
  absorbs pressure), instance healthy afterwards.
- **Graceful shutdown**: orchestrator SIGTERM → all five children
  exit 0, ports released.
- **Failure-injection suite** (V5's, unchanged): 10/10 PASS on a
  clean-port run (one earlier FAIL was traced to port contamination
  by a still-running reliability-test IdP, not to app behavior).
