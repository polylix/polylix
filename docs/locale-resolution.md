# Locale Resolution & Fallback Guide

This guide explains how Polylix resolves application locales, text direction, and translation fallbacks. For normative rules, see [`spec/SPECIFICATION.md`](../spec/SPECIFICATION.md).

## Three Distinct Locale Concepts

1. **`requestedLocale`** — raw caller input (may be unnormalized, invalid, or unsupported).
2. **`resolvedLocale`** — canonical supported locale selected for the request.
3. **`sourceLocale`** — canonical locale whose catalog actually supplied a looked-up message.

## Locale Tag Profile

Polylix v0.1 intentionally adopts a strict subset of BCP 47 (RFC 5646): `language[-script][-region][-variant]*`, syntactic validation only, underscore-to-hyphen normalization, duplicate-variant rejection, and a versioned deprecated-language alias map (`aliasMapVersion: 1`). Extension (`-u-`) and private-use (`-x-`) subtags are rejected in v0.1.

## Candidate Chain Flow

```mermaid
flowchart LR
  Req["requestedLocale"] --> Norm["Normalize (Profile v0.1)"]
  Norm --> AppRes["Match supportedLocales (or defaultLocale)"]
  AppRes --> Exp["expandLocaleChain(resolvedLocale)"]
  Fb["fallbackLocales"] --> FbExp["expandLocaleChain(each fallback)"]
  Exp --> Chain["Deduplicated candidateChain"]
  FbExp --> Chain
  Chain --> Lookup["Lookup (namespace, path) — no cross-namespace fallback"]
```

Configured `fallbackLocales` are expanded directly and are **not** filtered through `supportedLocales`.

See [`spec/cases/locale-resolution.json`](../spec/cases/locale-resolution.json) and [`spec/cases/fallback.json`](../spec/cases/fallback.json).
