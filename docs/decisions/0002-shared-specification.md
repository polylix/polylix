# ADR 0002: Shared Localization Specification

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Implementing localization engines independently in PHP, Rust, Go, and JavaScript risks subtle behavioral drift—for example in locale fallback order, placeholder interpolation, pluralization rules, and missing-key handling.

Relying only on prose documentation or per-language conventions invites inconsistent interpretations across runtimes.

## Decision

Polylix will maintain a single, language-agnostic localization specification backed by machine-readable schemas and shared conformance test fixtures (planned under `spec/`).

All ecosystem implementations (PHP, Rust, Go, and JavaScript) must conform to this shared specification.

## Rationale

- **Single source of truth:** Behavior is defined once rather than re-derived independently in each language.
- **Shared JSON fixtures and conformance cases:** Every implementation can run the exact same inputs and assert identical outputs.
- **Predictable cross-stack UX:** Backend and frontend applications agree on resolved strings and error/fallback behavior.

## Change Propagation

When localization behavior changes:

1. Update the specification (and add an ADR if the change is architectural).
2. Add or update shared fixtures and conformance test cases.
3. Implement and verify the change across each affected ecosystem package.

Specific technical contracts—such as catalog/payload schemas, pluralization rules, and locale resolution algorithms—are intentionally deferred to the dedicated specification milestone.
