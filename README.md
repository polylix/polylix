# Polylix

Polylix is a unified localization system designed to provide consistent localization behavior across **Laravel PHP**, **Laravel Rust**, **Laravel Go**, and JavaScript frontend frameworks (**React**, **Vue**, and **Svelte**).

> **Project Status: Early Development**
>
> Polylix is currently establishing its repository foundation and shared specification. No packages are released or production-ready yet.

## The Problem

Applications that span backend services and modern JavaScript frontends often end up with divergent localization behavior across languages—different fallback rules, interpolation semantics, pluralization results, and missing-key handling.

Polylix aims to eliminate that drift by defining **one shared localization specification** backed by language-agnostic fixtures and conformance tests that every ecosystem implementation follows.

## Planned Ecosystems

| Ecosystem | Location | Distribution (planned) | Status |
|---|---|---|---|
| **PHP (Laravel)** | `packages/php` | Composer / Packagist | Planned |
| **Rust** | `packages/rust` | crates.io | Scaffold only |
| **Go** | `packages/go` | Go modules | Scaffold only |
| **JavaScript / TypeScript** | `packages/javascript/*` | npm workspaces (React, Vue, Svelte) | Planned |

## Architecture Overview

Polylix uses a single development monorepo:

```text
Shared Specification & Conformance Fixtures (planned under spec/)
                        │
        ┌───────────────┼───────────────┬───────────────┐
        ▼               ▼               ▼               ▼
   packages/php   packages/rust   packages/go   packages/javascript/*
```

- **Architecture decisions** are recorded in [`docs/decisions/`](docs/decisions/).
- **Monorepo architecture:** [ADR 0001](docs/decisions/0001-monorepo.md).
- **Shared localization specification:** [ADR 0002](docs/decisions/0002-shared-specification.md).

## Planned Capabilities

- Consistent translation lookup and fallback behavior across backends and frontends.
- Shared interpolation and pluralization semantics defined by specification.
- Deterministic locale resolution and missing-key handling.
- Shared JSON fixtures and conformance test suites verified across all implementations.

*Exact contracts, payload schemas, and pluralization rules will be defined in the upcoming specification milestone.*

## Installation

Installation instructions are **coming soon**. Packages are not yet published to Packagist, crates.io, Go module proxies, or npm.

## Development

To run the repository foundation checks locally:

```sh
make check
```

## Contributing

Contributions are welcome once you have read [CONTRIBUTING.md](CONTRIBUTING.md). Please open an issue or review existing Architecture Decision Records before proposing major changes.

## Security

Please report security vulnerabilities responsibly as described in [SECURITY.md](SECURITY.md).

## License

Polylix is open-source software licensed under the [MIT License](LICENSE).
