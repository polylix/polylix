# Pluralization Guide

This guide summarizes the rationale behind Polylix's `$plural` format and CLDR 46 baseline. For normative rules, see [`spec/SPECIFICATION.md`](../spec/SPECIFICATION.md).

## Why `$plural` Instead of ICU MessageFormat in v0.1

- **Predictable cross-language parity:** Explicit JSON objects validate natively against JSON Schema and avoid building/maintaining four separate recursive ICU parsers across PHP, Rust, Go, and JavaScript.
- **Unambiguous nesting:** The single reserved `"$plural"` wrapper distinguishes plural definitions from nested groups that happen to contain keys named `one` or `other`.
- **Small footprint:** No heavy parser runtime required in frontend bundles.

ICU MessageFormat can be reconsidered in a future ADR if `select`/gender or nested message formatting becomes a concrete requirement.

## CLDR 46 Baseline & Runtime Notes

Polylix v0.1 pins cardinal plural rules to **Unicode CLDR 46**. The specification defines CLDR 46 as authoritative—never a runtime's ambient ICU/OS version.

> **Note:** [`spec/cases/pluralization.json`](../spec/cases/pluralization.json) currently provides a minimal baseline subset (`en`, `fr`, `ar`, exact selectors, negatives, and decimals). Full generated CLDR 46 conformance vectors will be added in a follow-up conformance milestone.

| Runtime | Consideration |
|---|---|
| JavaScript (`Intl.PluralRules`) | Usually current CLDR; note JS `number` drops trailing zeros (`1.0 === 1`), so pass decimal strings for exact trailing-zero operands. |
| Rust (`icu_plurals`) | Supports exact operands via `PluralOperands::from_str`; pin data to CLDR 46. |
| Go (`golang.org/x/text/feature/plural`) | Ships CLDR 32 (lacks CLDR 38+ changes such as French `many` at `1000000`). `packages/go` must bundle/generate CLDR 46 rules where needed. |
| PHP (`ext-intl`) | Lacks a standalone `PluralRules` class and depends on host ICU version. `packages/php` may ship a pure-PHP CLDR 46 rule table. |

## Numeric Inputs & Decimal Strings

Use **decimal strings** (e.g. `"1.0"`, `"1.00"`, `"1.50"`) whenever trailing fractional zeros or integers outside `±(2^53 - 1)` matter. JSON floating-point numbers are treated as IEEE 754 binary64 and do not guarantee original lexical trailing zeros.
