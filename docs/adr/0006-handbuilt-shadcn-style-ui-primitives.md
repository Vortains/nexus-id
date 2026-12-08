# ADR-0006: Hand-built shadcn-style UI primitives

## Status

Accepted

## Context

The prototype needs a consistent, accessible, professional-looking UI across six sections (dashboard, auth, consent, accounts, sync, audit, architecture), styled with Tailwind CSS 3 and a semantic navy/accent design-token palette. Options included adopting a full component library, copying in a third-party primitive set as a dependency, or building a small set of primitives in the shadcn style directly in the repository.

A full library would impose its own design language and bundle weight, and would make the UI layer harder to explain in a competition setting. The prototype needs only a handful of primitives — but it needs them to be consistent, themeable via the project's own tokens, and accessible (for example a switch that correctly exposes `role=switch`).

## Decision

**Hand-build shadcn-style UI primitives in `src/components/ui`**, styled with Tailwind CSS 3 and the project's semantic navy/accent design tokens. The set comprises:

- `button`, `card`, `input`, `select`, `switch` (with `role=switch`), `badge`, and shared `states` (loading / empty / error presentation).

Primitives are owned source code in this repository, composed by the section pages in `src/app`.

## Consequences

**Positive**

- Full control over look and behaviour: every primitive uses the project's own design tokens, so the navy/accent identity is exact and consistent across all six sections.
- No component-library dependency to install, version, or work around; the UI layer stays small and readable for judges reviewing the code.
- Accessibility details are deliberate and visible in the source (semantic roles such as `role=switch`, labelled controls, consistent focus/disabled states).
- Primitives can evolve with the prototype's needs without upstream API constraints.

**Negative / trade-offs**

- The team owns the maintenance: edge cases a mature library has already solved (complex select behaviour, focus trapping, etc.) must be handled by hand if they are ever needed.
- The primitive set is intentionally minimal; a production product would likely re-evaluate adopting a maintained library or expanding this set with the same rigour.
- Consistency depends on contributors using these primitives rather than ad-hoc markup — a convention, not a technical guarantee.
