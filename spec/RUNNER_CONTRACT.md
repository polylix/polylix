# Polylix Conformance Runner Contract

> **Precedence:** [`spec/SPECIFICATION.md`](SPECIFICATION.md) is authoritative for all localization behavior. This document defines how implementations discover, execute, compare, and report conformance test cases. If this document and the specification conflict, `spec/SPECIFICATION.md` takes precedence.

This contract applies to conformance runners for Polylix implementations in:

- PHP (`packages/php`)
- Rust (`packages/rust`)
- Go (`packages/go`)
- JavaScript/TypeScript *(future implementation location; not yet created in this repository)*

---

## 1. Suite Discovery & Filtering

- Runners discover all `*.json` files under `spec/cases/` sorted lexicographically by filename.
- Each file's `suite` field matches its filename stem (for example, `fallback.json` has `"suite": "fallback"`).
- Runners SHOULD support filtering by:
  - `--suite <name>` — execute only the matching suite.
  - `--case <id>` — execute only the matching case ID.
- Any `catalogs` entry on a case is a normalized relative POSIX path resolved under `spec/fixtures/catalogs/`.

---

## 2. Execution Semantics & Isolation

- Every case MUST execute in an **isolated** instance with no shared global mutable locale state (`spec/SPECIFICATION.md` §1).
- Apply `context.mode` (`"lenient"` or `"strict"`) when present.
- Load-time validation errors (`INVALID_CATALOG`, `INVALID_PAYLOAD`, `INVALID_PLURAL`, `INVALID_DIRECTION`, `DUPLICATE_LOCALE`, `UNSUPPORTED_VERSION`) MUST fail immediately regardless of `context.mode` (`spec/SPECIFICATION.md` §11.1).
- A runner MUST NOT mutate committed files under `spec/`.

---

## 3. JSON Number Fidelity (`input.jsonNumber`)

Cases in `spec/cases/numeric.json` test IEEE 754 binary64 values including `-0.0`, very small exponents (`1e-7`, `1.23e-7`), and large exponents (`1e21`).

Runners MUST distinguish three separate representations:

1. **JSON lexical representation** — the raw source token in the JSON file (for example, `-0.0`, `1e-7`, `1.23e5`).
2. **Parsed IEEE 754 binary64 value** — the runtime's parsed floating-point value, **preserving the sign bit** so `-0.0` is distinguishable from `+0.0` where required by the specification.
3. **Canonical decimal representation** — the plain ASCII decimal output defined by `spec/SPECIFICATION.md` §7.

This contract does **not** mandate a specific JSON parsing library. Implementations are free to use any parser that yields equivalent observable behavior.

---

## 4. Assertion Rules

Each case defines **exactly one** of `expected` or `expectedError`.

### 4.1 `expected`

- Scalar fields (`value`, `resolvedLocale`, `sourceLocale`, `direction`, `norm`, `out`, `compatible`) MUST match with exact equality.
- Array/object fields (`candidateChain`, `operands`) MUST match with exact equality (preserving order for `candidateChain`).
- `expected.diagnostics`, when present, is compared using the diagnostic matching rule in Section 4.3.

### 4.2 `expectedError`

- The implementation MUST return/raise an error and MUST NOT return a fallback string.
- Every field specified in `expectedError` (`code`, and when present `detail`, `requestedLocale`, `resolvedLocale`, `namespace`, `key`, `placeholder`) MUST match the emitted error.
- Additional implementation-specific fields (such as human-readable `message`) are permitted.

### 4.3 Diagnostic Matching

When `expected.diagnostics` is present:

- Array order is significant **only** where `spec/SPECIFICATION.md` states that order is significant; otherwise matching is unordered.
- Each expected diagnostic MUST match **exactly one** actual diagnostic (one-to-one bijection).
- Every field specified in the expected diagnostic MUST equal the corresponding field in the matched actual diagnostic.
- Additional implementation-specific fields (such as `message`) are permitted on actual diagnostics.
- Missing, duplicated, or unexpected extra diagnostics MUST fail the case.

### 4.4 CLDR 46 Scope Reminder

Per `spec/SPECIFICATION.md` §8.3, `spec/cases/pluralization.json` is a minimal baseline subset. Passing it alone MUST NOT be reported as proof of full Unicode CLDR 46 cardinal plural conformance.

---

## 5. Conformance Report Format

Runners emit a UTF-8 JSON report conforming to [`spec/schema/conformance-report.schema.json`](schema/conformance-report.schema.json).

### 5.1 Example Report

```json
{
  "specVersion": "0.1.0",
  "implementation": {
    "language": "php",
    "package": "polylix/polylix",
    "version": "0.1.0",
    "specVersionRange": ">=0.1.0 <0.2.0",
    "supportedPayloadVersions": [1],
    "cldrVersion": "46"
  },
  "summary": {
    "total": 2,
    "passed": 1,
    "failed": 1,
    "skipped": 0
  },
  "results": [
    {
      "suite": "lookup",
      "id": "lookup-qualified-nested",
      "status": "pass",
      "durationMs": 0.4
    },
    {
      "suite": "pluralization",
      "id": "plural-fr-million-many-cldr46",
      "status": "fail",
      "message": "Expected \"1000000 d'éléments\", got \"1000000 éléments\"",
      "expected": { "value": "1000000 d'éléments" },
      "actual": { "value": "1000000 éléments" }
    }
  ]
}
```

### 5.2 Per-Status Required Fields

| Status | Required Fields | Optional Fields |
|---|---|---|
| `pass` | `suite`, `id`, `status`, `durationMs` | `message`, `expected`, `actual` |
| `fail` | `suite`, `id`, `status`, `durationMs`, `message` | `expected`, `actual` |
| `skip` | `suite`, `id`, `status`, `durationMs`, `message` | `expected`, `actual` |

`expected` and `actual` remain optional on failures because some failures occur before an assertion produces comparable values.

### 5.3 Summary & Consistency Invariants

- `summary.total` is the number of cases included in **this run after filtering** (`--suite` / `--case`), not the total number of cases available in the repository.
- `summary.passed + summary.failed + summary.skipped == summary.total`.
- `len(results) == summary.total`.
- Each count in `summary` equals the exact count of results with that `status`.
- `(suite, id)` pairs are unique within `results`.
- Every `(suite, id)` corresponds to a real case in `spec/cases/`.
- Every `durationMs` is a finite number `>= 0`.
- Skipped cases MUST be reported with `"status": "skip"` and MUST NEVER be counted as `"pass"`.

### 5.4 Report Validity vs. Runner Exit Code

- A report with `failed > 0` can still be a **valid conformance report**; `npm --prefix tools/spec-validator run validate:report -- <path>` exits `0` as long as schema and semantic invariants hold.
- The **runner itself** MUST exit `0` only when `summary.failed == 0` and no unexpected runner error occurred, and non-zero otherwise.
