# Contributing to Polylix

Thank you for your interest in contributing to Polylix. The project is in early development, and we value clear, small, well-scoped changes.

## Development Workflow

1. Fork or clone the repository and create a branch from `main`.
2. Make focused changes that stay within the scope of one issue or task.
3. Run repository checks locally (`make check`) before pushing.
4. Open a pull request using the provided PR template and link any relevant issue or ADR.

## Branch Naming

Use lowercase kebab-case with a short prefix:

- `feat/<short-description>` — new features or package capabilities
- `fix/<short-description>` — bug fixes
- `spec/<short-description>` — changes to the shared localization specification or fixtures
- `docs/<short-description>` — documentation and ADRs
- `chore/<short-description>` — tooling, CI, and repository maintenance

## Commit Conventions

Follow [Conventional Commits](https://www.conventionalcommits.org/):

- `feat: add ...`
- `fix: resolve ...`
- `spec: define ...`
- `docs: document ...`
- `chore: configure ...`

Keep commit subjects concise, imperative, and scoped to what changed.

## Pull Request Expectations

- Keep PRs small and easy to review.
- Explain **what** changed, **why**, and any trade-offs.
- Do not mix unrelated formatting sweeps, refactoring, or dependency updates with feature work.
- Include evidence of verification (commands run and their outcomes).

## Shared Specification Changes

The shared localization specification (planned under `spec/`) is the source of truth for all Polylix implementations.

When changing localization behavior:

1. Propose and update the specification and ADR (if architectural) first.
2. Add or update shared fixtures and conformance test cases.
3. Track implementation updates across affected ecosystems (PHP, Rust, Go, JavaScript).

Do not introduce ecosystem-specific behavioral divergence without an explicit decision record.

## Testing & Code Quality

- Install the isolated specification validator dependencies once (CI pins Node.js `22.24.0`; `engines.node` requires `>=22.0.0`):
  `npm --prefix tools/spec-validator ci`
- Run `make check` for repository foundation and shared specification conformance checks (`check-structure` and `check-spec`).
- Validate a conformance report with:
  `npm --prefix tools/spec-validator run validate:report -- report.json`
- Future runtime conformance runners (PHP, Rust, Go, and JavaScript/TypeScript) must follow [spec/RUNNER_CONTRACT.md](spec/RUNNER_CONTRACT.md) and emit reports conforming to [spec/schema/conformance-report.schema.json](spec/schema/conformance-report.schema.json).
- Once language packages are implemented, each package must pass its ecosystem formatter, linter/static analysis, and test suite.
- Follow the formatting conventions in `.editorconfig` and `.gitattributes`.
- Do not weaken linting, static analysis, or CI checks to make a change pass.
