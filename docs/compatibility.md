# Compatibility & Versioning Guide

This guide describes how Polylix versions its specification and payload contracts. For normative rules, see [`spec/SPECIFICATION.md`](../spec/SPECIFICATION.md).

## Two Independent Versions

- **`specVersion`** (SemVer string, currently `0.1.0`) versions localization **semantics**: locale profile, alias map, fallback, lookup, interpolation, numeric rules, CLDR baseline, `$plural`, and error codes.
- **`payloadVersion`** (positive integer, currently `1`) versions **only** the JSON wire envelope of backend-to-frontend payloads.

## Implementation Declarations

Every Polylix ecosystem package declares:

- `SPEC_VERSION_RANGE` — explicit SemVer range (e.g. `>=0.1.0 <0.2.0`).
- `SUPPORTED_PAYLOAD_VERSIONS` — supported wire versions (e.g. `[1]`).
- `CLDR_VERSION` — `"46"`.

Patch releases (`x.y.Z`) never introduce normative behavior changes. Consumers reject artifacts outside their declared `SPEC_VERSION_RANGE` or with an unknown `payloadVersion` using `UNSUPPORTED_VERSION`.
