# NEXUS-ID — Pitch Deck V2 Speaker Notes

**Companion to `competition/pitch-deck-v2.pptx`** (9 slides, 16:9).
Same deck as `pitch-deck.pptx`, updated for Prototype V2 (2026-12-08).
The V1 file is untouched; this file only documents what changed and the
speaker notes for the changed slides. For slides 2, 3, 4, and 8, and for the
full jury-Q&A bank, use `competition/pitch-deck-notes.md` unchanged — except
where the V2 corrections below apply.

Ground rule, unchanged: **never claim production readiness, never present a
simulated integration as real, and quote no business figures** — none exist.

## What changed from V1 to V2

| Slide | Change | Source |
|---|---|---|
| 1 | Badge: 60/60 · 3/3 E2E → **80/80 · 4/4 E2E** (34/34 API checks unchanged). Title screenshot swapped to the V2 Overview capture (13 users incl. admin, live observability widgets). | `competition/v2-addendum.md`, `docs/testing.md` |
| 5 | Portal: 7 pages → **8 pages** (new Integration Simulator page). | V2 validation report, `docs/testing.md` |
| 6 | Footer: Playwright 3/3 → **4/4**. All four screenshots swapped to V2 captures (auth session panel, accounts, consent, sync). | `docs/testing.md`, `docs/screenshots-v2/` |
| 7 | Numbers: **80/80** Vitest, **4/4** Playwright E2E. Third bullet now proves the V2 security story: a forged role header is rejected 401. Notes add the V2 security line (F-01/F-02/F-03/F-05/F-06 closed). | `competition/v2-addendum.md` |
| 9 | Phase 1 numbers updated (80/80 · 4/4). **Phase 2 is now marked DONE** — every finding reworded from plan to completed state. Footer: "Phase 2 is done; Phase 3 (real vendor integration) is the gap." | `competition/v2-addendum.md` |

No other slide text changed. No number in this deck is estimated: 80/80
(Vitest, 9 files, also passed on a second consecutive run), 4/4 Playwright
(incl. the new V2 authorization test), 34/34 live API checks from the V1
audit run, still valid for Rules 3–6 behavior.

## Slide 1 — NEXUS-ID (Title)

**Say (~40 s):** Same opening as V1, plus one line: "Since the first
version of this deck, we closed the biggest security gap ourselves — the
demo role header is gone, replaced by real server-issued sessions. The
numbers on this slide are from the upgraded build, not the first one."
Be upfront from the first slide: this is a competition prototype, vendor
integrations are simulated and labeled as such in the product, and
everything inside NEXUS-ID's own boundary — domain rules, consent
registry, sync pipeline — runs for real and is test-verified.

## Slide 5 — System Architecture

**Say (~60 s):** Walk left to right as in V1, then add: "The portal is now
eight pages — the eighth is an Integration Simulator, where each simulated
integration can be put into timeout, unavailable, or invalid-response mode.
The fault modes genuinely change behavior: an OTP request fails, a CBN
check fails closed, a downstream delivery retries into the DLQ. Everything
stays labeled SIMULATED." Then point at the amber tags before being asked,
as in V1.

## Slide 6 — User Journey

**Say (~60 s):** Narrate as in V1. One new detail visible in the first
screenshot: the Authentication Portal now shows a live session panel with
an expiry countdown, and sign-out revokes the session server-side. All four
screenshots are unedited captures of the running V2 prototype.

## Slide 7 — Technical Validation

**Say (~55 s):** Present the numbers plainly, then state their boundary
before the jury asks. 80/80 unit and integration tests, 4/4 Playwright
browser tests, 34/34 live API scenario checks, clean typecheck, lint, and
production build. Three behaviors prove the design: consent fails closed
against central truth (`DISABLED_FAIL_CLOSED` while a snapshot still said
GRANTED); duplicate sync delivery is a no-op and replay is admin-gated;
Tier 2 cannot be forged from the client (a submitted `verifiedByServer` is
rejected with 422, **a forged role header is rejected with 401**). New in
V2: the actor comes from a server-issued session, cross-account consent
changes are rejected 403, and audit tampering is detected by hash-chain
verification. Then the amber box: this is automated evidence about
NEXUS-ID's own behavior — **no production integration evidence exists, and
we claim none.**

**Transition → Slide 8:** "If the design holds in production, what should
the business expect? Carefully worded — the next slide is hypotheses, not
results."

## Slide 9 — Implementation Roadmap

**Say (~60 s):** "Phase 1 is done and verified — and so is Phase 2. The
security hardening we listed as future work in the first version of this
deck is now built and test-verified: F-01 is closed, real authenticated
sessions replaced the self-asserted `x-nexus-role` header; F-02 consent
ownership, F-03 authenticated admin reads, F-05 enforced session expiry,
and F-06 a hash-chained append-only audit log closed with it. None of it
required redesigning the domain layer — the seams already existed. What
remains is Phase 3: swapping the simulated vendors for the real systems
behind the same adapters, plus PostgreSQL. Phase 4 rolls out in stages,
starting with a pilot that measures the Slide 8 hypotheses. **Closing
line:** 'Demo-ready today; production after Phase 3. We would rather show
you the gap than hide it.'"

## Corrections to the V1 notes that also apply here

The V1 notes' jury-Q&A section says "in the demo build the consent
endpoints do not yet authenticate the caller (F-02)" and "the actor role is
a demo header" — both are now **out of date**. In V2, consent endpoints
enforce owner-or-admin authorization, and the actor role comes from a
server-issued session. If the jury asks from the V1 evidence documents,
answer from the V2 state and point to `competition/v2-addendum.md`.

## Verification of this file

Built by editing a copy of `pitch-deck.pptx` (V1 file untouched) with
python-pptx: text replacements only, formatting preserved, screenshots
swapped by image part. Rendered and visually inspected in LibreOffice
(slides 1, 6, 7, 9 checked — no overflow, no clipped text). Same caveat as
V1: **not yet opened in genuine Microsoft PowerPoint**; spacing there can
only be roomier, so overflow risk is minimal, but a real PowerPoint open
before presenting is still recommended.
