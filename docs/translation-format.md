# Translation Format Guide

This guide gives a practical overview of Polylix JSON catalogs and interpolation syntax. For normative rules, see [`spec/SPECIFICATION.md`](../spec/SPECIFICATION.md).

## Catalog Layout

Each catalog file represents one `(locale, namespace)` pair and conforms to [`spec/schema/catalog.schema.json`](../spec/schema/catalog.schema.json). Locale-level text direction is **not** stored in namespace catalogs; it lives at the locale/payload level to avoid conflicting values across namespaces.

See sample catalogs under [`spec/fixtures/catalogs/`](../spec/fixtures/catalogs/).

## Nested Keys & Lookup

Objects inside `messages` map 1:1 to dot-separated lookup paths (`auth:login.title` → `messages.auth.login.title`). Literal dots, colons, and `$`-prefixed user keys are disallowed.

An empty string (`""`) is treated as a present translation and stops fallback.

## Placeholders & Escaping

Polylix v0.1 uses `:name` placeholders scanned in a single left-to-right pass (replacement values are never re-scanned).

| Goal | Decoded Template | JSON String | Output (`name = "Ada"`) |
|---|---|---|---|
| Interpolate | `Hello, :name!` | `"Hello, :name!"` | `Hello, Ada!` |
| Literal placeholder | `Use \:name` | `"Use \\:name"` | `Use :name` |
| Backslash + interpolate | `Path \\:name` | `"Path \\\\:name"` | `Path \Ada` |
| Scope operator | `std::vec` | `"std::vec"` | `std::vec` |
| Literal `::` + token | `:::name` | `":::name"` | `::Ada` |

See [`spec/cases/interpolation.json`](../spec/cases/interpolation.json) for the full escaping matrix.
