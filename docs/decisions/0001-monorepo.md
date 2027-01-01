# ADR 0001: Monorepo Architecture

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Polylix aims to provide consistent localization behavior across multiple ecosystems: Laravel PHP, Laravel Rust, Laravel Go, and JavaScript frontend frameworks (React, Vue, and Svelte).

Maintaining separate repositories from day one makes it harder to keep the shared specification, fixtures, documentation, and cross-ecosystem design decisions synchronized during early development.

## Decision

Polylix uses a single development monorepo (`polylix/polylix`) containing:

- Language packages under `packages/php`, `packages/rust`, `packages/go`, and `packages/javascript/*`.
- Architecture Decision Records under `docs/decisions/`.
- The shared localization specification and conformance fixtures (planned under `spec/`).
- Repository-level tooling, scripts, and GitHub Actions workflows.

## Benefits

- **Atomic changes:** Specification updates, fixtures, and documentation can evolve together in a single pull request.
- **No fixture drift:** Every ecosystem reads from the same canonical fixtures without duplicating or vendoring them across repositories.
- **Unified governance:** One issue tracker, PR workflow, contribution guide, and CI baseline.

## Trade-offs

- Repository size and CI surface area will grow as ecosystems are implemented, requiring path-filtered workflows later.
- Publishing workflows differ per ecosystem and must account for subdirectory layouts.

## Package Distribution Strategy

Source code remains in this monorepo. Independent ecosystem releases are planned as follows:

- **PHP:** Composer / Packagist. *(Constraint to validate: Packagist typically expects a package repository root or read-only subtree split mirror.)*
- **Rust:** crates.io from `packages/rust`. *(Note: rename placeholder crate name `rust` before publication.)*
- **Go:** Go modules using module path `github.com/polylix/polylix/packages/go` with subdirectory release tags (`packages/go/vX.Y.Z`).
- **JavaScript:** npm workspaces under `packages/javascript/*` publishing scoped packages independently (e.g., core, react, vue, svelte).

Split repositories, release automation, and publishing workflows are intentionally deferred until packages are ready for release.
