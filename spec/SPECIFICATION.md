# Polylix Shared Localization Specification

- **Specification Version:** `0.1.0`
- **Payload Version:** `1`
- **CLDR Baseline:** Unicode CLDR `46` (cardinal plural rules)
- **Locale Alias Map Version:** `1`
- **Status:** Draft (pre-1.0)

This document is the single authoritative normative specification for all Polylix implementations across PHP, Rust, Go, and JavaScript/TypeScript.

The key words **MUST**, **MUST NOT**, **REQUIRED**, **SHALL**, **SHALL NOT**, **SHOULD**, **SHOULD NOT**, **RECOMMENDED**, **MAY**, and **OPTIONAL** in this document are to be interpreted as described in RFC 2119.

---

## 1. Scope & Non-Goals

Polylix defines a language-agnostic, framework-independent localization contract covering:

1. Translation catalog format (JSON).
2. Locale identification, normalization, and validation (`Polylix Locale Tag Profile v0.1`).
3. Text direction (`ltr` / `rtl`) resolution.
4. Deterministic locale resolution and translation fallback.
5. Translation lookup syntax and missing-key behavior.
6. Single-pass placeholder interpolation and escaping.
7. Exact decimal representation, IEEE 754 binary64 canonicalization, and CLDR 46 cardinal pluralization.
8. Backend-to-frontend shared payload contract.
9. Error codes, diagnostics, strict/lenient modes, and versioning.

**Out of scope for v0.1:** ICU MessageFormat, ordinal plural rules, `select`/gender formatting, date/time/currency formatting, HTML/XSS escaping, runtime locale persistence (cookies/sessions), caching, lazy loading, and framework bindings.

**Isolation requirement:** Implementations **MUST** scope resolved locale state, configuration, and catalogs per instance or request. Global mutable locale state **MUST NOT** be required for concurrent or SSR execution.

---

## 2. Translation Catalog Format

A logical catalog represents a single `(locale, namespace)` pair encoded as a UTF-8 JSON object conforming to [`schema/catalog.schema.json`](schema/catalog.schema.json).

### 2.1 Top-Level Fields

| Field | Type | Required | Description |
|---|---|---|---|
| `specVersion` | string | Yes | SemVer string identifying the specification version the catalog targets (e.g. `"0.1.0"`). |
| `locale` | string | Yes | Canonical locale identifier conforming to Section 3. |
| `namespace` | string | Yes | Namespace segment matching `^[A-Za-z0-9_-]+$`. |
| `messages` | object | Yes | Nested object tree containing string messages and `$plural` definitions. |

Locale-level `direction` **MUST NOT** appear in individual namespace catalogs. Direction is resolved at the locale level (Section 4) and transmitted in payloads (Section 9).

### 2.2 `messages` Tree Rules

- **Keys:** Every key segment inside `messages` **MUST** match `^[A-Za-z0-9_-]+$`. Empty keys, whitespace, dots (`.`), colons (`:`), and user keys starting with `$` are **invalid** (`INVALID_CATALOG`).
- **Values:** Each leaf or intermediate value **MUST** be one of:
  1. A UTF-8 JSON **string** (including the empty string `""`, which is a valid present translation).
  2. A **nested message object** (recommended maximum depth: 16 levels).
  3. A **`$plural` object** (Section 8).
- **Reserved keys:** Inside `messages`, the `$` prefix is reserved for specification constructs. Only `"$plural"` is defined in v0.1.
- **No mixed `$plural` objects:** An object containing `"$plural"` **MUST NOT** contain any sibling keys (`INVALID_PLURAL`).
- **Disallowed types:** `null`, numbers, booleans, and arrays inside `messages` are **invalid** (`INVALID_CATALOG`).

---

## 3. Locale Identification (`Polylix Locale Tag Profile v0.1`)

Polylix v0.1 defines a deliberate, deterministic subset of BCP 47 (RFC 5646). It does **not** claim full BCP 47 compliance.

### 3.1 Grammar

```text
locale   = language [ "-" script ] [ "-" region ] *( "-" variant )
language = 2*3ALPHA
script   = 4ALPHA
region   = 2ALPHA / 3DIGIT
variant  = 5*8ALPHANUM / (DIGIT 3ALPHANUM)
```

Where `ALPHA` is ASCII `A–Z`/`a–z` and `DIGIT` is ASCII `0–9`.

### 3.2 Accepted & Rejected Constructs

| Construct | v0.1 Behavior |
|---|---|
| 2- or 3-letter language (`en`, `fr`, `fil`, `ast`) | **Accepted** (lowercased) |
| 4-letter or 5–8-letter language subtags | **Rejected** (`INVALID_LOCALE`) |
| Extension subtags (`-u-...`, `-t-...`) | **Rejected** (`INVALID_LOCALE`) |
| Private-use subtags (`-x-...`, `x-...`) | **Rejected** (`INVALID_LOCALE`) |
| Irregular grandfathered tags (`i-klingon`) | **Rejected** (`INVALID_LOCALE`) |
| Duplicate `variant` subtags (e.g. `de-1996-1996`) | **Rejected** (`INVALID_LOCALE`) |
| Underscore separators (`pt_BR`, `zh_Hans_CN`) | **Normalized** to `-` |
| Empty string, whitespace, `/`, `\`, `..` | **Rejected** (`INVALID_LOCALE`) |

Validation in v0.1 is **syntactic only** (plus duplicate-variant rejection and the alias map below). Implementations are **not** required to embed the IANA Language Subtag Registry.

### 3.3 Canonical Normalization Pipeline

Every locale input (`requestedLocale`, `supportedLocales`, `fallbackLocales`, catalog `locale`, payload `locale`, `availableLocales[].code`, `translations` keys, and direction-override keys) **MUST** pass through the following steps in order:

1. Reject empty strings, any whitespace character, `/`, `\`, or `..` (`INVALID_LOCALE`).
2. Replace every `_` with `-`.
3. Validate against the grammar in Section 3.1 and reject duplicate `variant` subtags (`INVALID_LOCALE`).
4. Apply canonical casing:
   - `language`: lowercase (`fr`)
   - `script`: Titlecase (`Hans`)
   - `region`: UPPERCASE (`CA`, `419`)
   - `variant`: lowercase (`1996`)
5. Apply the versioned canonical language alias map (**`aliasMapVersion: 1`**) to the `language` subtag:
   - `iw` → `he`
   - `in` → `id`
   - `ji` → `yi`
   - `jw` → `jv`
   - `mo` → `ro`
   - *Note:* `tl` and `fil` are **not** aliased because both remain distinct valid codes.
6. Return the resulting canonical tag.

Any addition or removal in the alias map **MUST** increment `aliasMapVersion` and bump `specVersion`.

### 3.4 Valid Tag vs. Supported Locale

- A **valid locale tag** conforms to Section 3.1–3.3.
- A **supported application locale** is a canonical valid tag present in the application's configured `supportedLocales`.

Locale validation **MUST** remain strictly separate from translation fallback.

### 3.5 Alias & Duplicate Collisions

If normalization and alias mapping cause two entries to produce the same canonical tag:

| Location | Behavior |
|---|---|
| `supportedLocales` | **MUST** reject at load/config time with `DUPLICATE_LOCALE`. |
| `fallbackLocales` | **MUST** reject at load/config time with `DUPLICATE_LOCALE`. *(Overlaps introduced only after parent expansion via `expandLocaleChain` are allowed and deduplicated.)* |
| Payload `availableLocales` | **MUST** reject at load time with `INVALID_PAYLOAD` (detail code `DUPLICATE_LOCALE`). |
| Loaded catalogs for the same `(locale, namespace)` | **MUST** reject at load time with `DUPLICATE_LOCALE`. |

---

## 4. Text Direction Metadata

Allowed values: `"ltr"` or `"rtl"`.

### 4.1 Authoritative Resolution Algorithm

For any canonical locale tag, `direction` **MUST** be resolved in the following precedence order:

1. **Explicit application override** configured for that exact canonical locale tag.
   - Override keys **MUST** pass Section 3.3 normalization (`INVALID_LOCALE` otherwise).
   - Override values **MUST** be strictly `"ltr"` or `"rtl"` (`INVALID_DIRECTION` otherwise).
2. **Script subtag** (when present in the canonical locale tag):
   - RTL scripts → `"rtl"`: `Adlm`, `Arab`, `Armi`, `Avst`, `Chrs`, `Cprt`, `Elym`, `Hatr`, `Hebr`, `Hung`, `Khar`, `Lydi`, `Mand`, `Mani`, `Mend`, `Merc`, `Mero`, `Narb`, `Nbat`, `Nkoo`, `Orkh`, `Palm`, `Phli`, `Phlp`, `Phnx`, `Prti`, `Rohg`, `Samr`, `Sarb`, `Sogd`, `Sogo`, `Syrc`, `Thaa`, `Yezi`.
   - All other valid script subtags (e.g. `Latn`, `Cyrl`, `Grek`, `Hans`, `Hant`) → `"ltr"`.
3. **Default RTL language subtag** (when no script subtag is present):
   - `ar`, `arc`, `dv`, `fa`, `he`, `khw`, `ks`, `ku`, `ps`, `sd`, `ug`, `ur`, `yi` → `"rtl"`.
4. **Default:** `"ltr"`.

### 4.2 Payload Consistency Invariant

- Top-level payload `direction` **MUST** equal the resolved direction of top-level payload `locale`.
- Every `availableLocales[].direction` **MUST** be computed using the same algorithm in Section 4.1.
- If payload `locale` appears in `availableLocales`, its entry's `direction` **MUST** equal top-level payload `direction`; otherwise reject with `INVALID_PAYLOAD`.

---

## 5. Locale Resolution & Translation Fallback

Every lookup distinguishes three locale values:

1. **`requestedLocale`** — raw caller input (optional, may be unnormalized, invalid, or unsupported).
2. **`resolvedLocale`** — canonical supported application locale selected for the request.
3. **`sourceLocale`** — canonical locale whose catalog actually supplied the resolved translation value.

### 5.1 `expandLocaleChain(tag)`

Given a canonical locale tag, strip rightmost subtags down to `language`:

- `expandLocaleChain("zh-Hans-CN")` → `["zh-Hans-CN", "zh-Hans", "zh"]`
- `expandLocaleChain("fr-CA")` → `["fr-CA", "fr"]`
- `expandLocaleChain("en")` → `["en"]`

### 5.2 Application Locale Resolution

Inputs: `requestedLocale` (optional/`null`), `defaultLocale` (valid and **MUST** be present in `supportedLocales`), `supportedLocales` (non-empty list of unique canonical tags).

1. If `requestedLocale` is absent or `null`, return `defaultLocale`.
2. Normalize `requestedLocale` using Section 3.3. If invalid:
   - In `strict` mode: halt with `INVALID_LOCALE`.
   - In `lenient` mode: emit diagnostic `INVALID_LOCALE` and return `defaultLocale`.
3. For each `candidate` in `expandLocaleChain(normalized)`:
   - If `candidate` is in `supportedLocales`, return `candidate` as `resolvedLocale`.
4. Otherwise:
   - In `strict` mode: halt with `UNSUPPORTED_LOCALE`.
   - In `lenient` mode: emit diagnostic `UNSUPPORTED_LOCALE` and return `defaultLocale`.

### 5.3 Translation Lookup Candidate Chain

Inputs: `resolvedLocale`, `fallbackLocales` (ordered list of unique canonical tags).

```text
rawChain = concat(
  expandLocaleChain(resolvedLocale),
  for each fb in fallbackLocales: expandLocaleChain(fb)
)
candidateChain = deduplicateFirstOccurrence(rawChain)
```

Configured `fallbackLocales` are expanded directly via `expandLocaleChain` and **MUST NOT** be re-resolved or filtered through `supportedLocales`.

---

## 6. Translation Lookup

### 6.1 Lookup Key Syntax

- **Qualified:** `<namespace>:<path>` (e.g. `auth:login.title`).
- **Unqualified:** `<path>` (e.g. `login.title`), resolved against `defaultNamespace` (RECOMMENDED default: `"common"`).
- Both `<namespace>` and each dot-separated segment of `<path>` **MUST** match `^[A-Za-z0-9_-]+$`.
- Empty keys, whitespace, leading/trailing/consecutive dots, more than one `:`, or `$`-prefixed segments are invalid (`INVALID_KEY`).

### 6.2 Lookup Algorithm & `namespaceSeen`

For `(candidateChain, namespace, path)`:

1. Initialize `namespaceSeen = false`.
2. For each `candidate` in `candidateChain`:
   - If `namespace` exists in `candidate`:
     - Set `namespaceSeen = true`.
     - If `path` resolves to a valid leaf (string or `$plural`) in `(candidate, namespace)`, return `{ value, resolvedLocale, sourceLocale: candidate }`.
3. If not found in any candidate:
   - Error code is **`MISSING_NAMESPACE`** if `namespaceSeen == false`, else **`MISSING_KEY`**.
   - **A namespace loaded only for locales outside `candidateChain` MUST NOT set `namespaceSeen = true`.**
   - In `strict` mode: halt with that error code.
   - In `lenient` mode: emit diagnostic and return the canonical key string `<namespace>:<path>`.

**Empty strings:** A present translation whose value is `""` **MUST** be returned as-is and **MUST NOT** trigger fallback or missing-key diagnostics.

**No cross-namespace fallback:** A missing key in one namespace **MUST NOT** fall back to another namespace.

---

## 7. Numeric Representation

### 7.1 Canonical Decimal-String Grammar

```text
decimal = [ "-" ] ( "0" / ( NONZERO *DIGIT ) ) [ "." 1*DIGIT ]
NONZERO = "1".."9"
```

**Limits for decimal strings:**
- Maximum total length: **64 characters** (including optional `-` and `.`).
- Maximum integer digits: **38**.
- Maximum fractional digits (scale): **18**.

Strings violating the grammar (leading `+`, exponent notation, grouping separators, leading zero like `01`, bare dot like `1.` or `.5`, whitespace, `NaN`, `Infinity`) or exceeding any limit **MUST** be rejected with `INVALID_PLURAL_INPUT` (plural context) or `INVALID_PLACEHOLDER_VALUE` (interpolation context). Values **MUST NOT** be silently truncated or rounded.

### 7.2 Three Separate Decimal Representations

| Representation | Definition | Purpose |
|---|---|---|
| **Original (`raw`)** | Exact supplied `sign`, `intDigits`, `fracDigits` (trailing fractional zeros **preserved**) | **CLDR 46 cardinal operand calculation** (`n, i, v, w, f, t`) |
| **Normalized (`norm`)** | Derived from `raw`: strip trailing fractional zeros; normalize `-0` / `-0.0+` to `sign=+`, `intDigits="0"`, `fracDigits=""` | **Mathematical equality & exact `$plural` selector matching** (zero floating-point equality) |
| **Canonical output (`out`)** | For decimal strings: `raw` with `-0` / `-0.0+` normalized to `"0"`. For JSON numbers: `norm` in plain decimal notation (no exponent). | **`:count` auto-interpolation & numeric `:placeholder` output** |

**MUST NOT** normalize `raw` before CLDR 46 operand evaluation. Examples:

- `"1"` → `v=0, w=0, f=0, t=0` | `norm`: `1` | `out`: `"1"`
- `"1.0"` → `v=1, w=0, f=0, t=0` | `norm`: `1` | `out`: `"1.0"`
- `"1.00"` → `v=2, w=0, f=0, t=0` | `norm`: `1` | `out`: `"1.00"`
- `"1.50"` → `v=2, w=1, f=50, t=5` | `norm`: `1.5` | `out`: `"1.50"`
- `"-1.0"` → magnitude `v=1, w=0, f=0, t=0`, sign `-` | `norm`: `-1` | `out`: `"-1.0"`
- `"-0.0"` → `v=1, w=0, f=0, t=0` | `norm`: `0` | `out`: `"0"`

### 7.3 JSON Numeric Values (IEEE 754 binary64)

JSON parsers across languages do **not** guarantee preservation of the original lexical spelling of JSON numbers (such as `1.0`, `1.00`, `1e2`, or `-0.0`).

- **JSON integers within `±(2^53 - 1)` (`±9007199254740991`):** Treated as exact integers (`v=0, w=0, f=0, t=0`).
- **JSON floating-point numbers (IEEE 754 binary64):**
  1. Non-finite values (`NaN`, `+Infinity`, `-Infinity`) **MUST** be rejected.
  2. Negative zero (`-0.0`) **MUST** normalize to `"0"`.
  3. Convert using shortest-round-trip decimal conversion (shortest decimal numeral that parses back to the exact same IEEE 754 binary64 value, ties-to-even), represented as `sign`, integer digit string `digits` (no decimal point, no leading or trailing zeros), and base-10 integer exponent `exp` such that `value = sign × digits × 10^exp`.
  4. Expand into plain ASCII decimal notation using `position = len(digits) + exp`:
     - If `position <= 0`: emit `"0."` + `(-position)` ASCII `'0'`s + `digits` *(e.g., `1.23e-7` → `digits="123", exp=-9, position=-6` → `"0.000000123"`; `1.23e-5` → `digits="123", exp=-7, position=-4` → `"0.0000123"`)*.
     - Else if `position >= len(digits)`: emit `digits` + `(position - len(digits))` ASCII `'0'`s *(e.g., `1.23e5` → `digits="123", exp=3, position=6` → `"123000"`; `1e21` → `"1000000000000000000000"`)*.
     - Else (`0 < position < len(digits)`): emit `digits[0:position]` + `"."` + `digits[position:]` *(e.g., `1.23e1` → `digits="123", exp=-1, position=2` → `"12.3"`)*.
- **JSON integers outside `±(2^53 - 1)`:** Outside guaranteed v0.1 JSON-number range. Callers requiring exact integers outside that range or preserved trailing zeros (`"1.0"`, `"1.00"`) **MUST** pass a **decimal string**.

---

## 8. Pluralization (CLDR 46 Cardinal Rules)

### 8.1 `$plural` Structure

```json
{
  "$plural": {
    "=0": "No items",
    "=-1": "Minus one item",
    "one": ":count item",
    "other": ":count items"
  }
}
```

- **Allowed keys inside `$plural`:**
  - CLDR cardinal category names: `zero`, `one`, `two`, `few`, `many`, `other`.
  - Exact selectors: `=<decimal>` matching Section 7.1.
- **Required key:** `"other"` **MUST** be present (`INVALID_PLURAL` otherwise).
- **Values:** Every value **MUST** be a UTF-8 JSON string (`INVALID_PLURAL` otherwise).
- **Selector uniqueness:** Two exact selectors with equal `norm` inside the same `$plural` object (e.g. `=1` and `=1.0`, or `=0` and `=-0`) **MUST** be rejected at load time with `INVALID_PLURAL`.

### 8.2 Selection Algorithm

Given a `$plural` object, `sourceLocale`, and numeric input `count`:

1. Validate and parse `count` per Section 7 into `(raw, norm, out)`. On failure: `INVALID_PLURAL_INPUT`.
2. **Exact selector check:** If an exact selector `=<decimal>` exists whose `norm` equals `count.norm` (using exact digit comparison, not floating-point equality), select that template.
3. **CLDR 46 cardinal category check:** Compute the CLDR 46 cardinal plural category for `(sourceLocale, abs(count.raw))`.
   - If that category key exists in the `$plural` object, select it.
   - Otherwise, select `"other"` **within the same `$plural` object**. Implementations **MUST NOT** mix plural categories across fallback locales.
4. **Auto-interpolation:** If `count` is not explicitly provided in `params`, populate `params["count"] = count.out` before running interpolation (Section 9).

### 8.3 CLDR 46 Conformance Obligation

Unicode CLDR 46 cardinal rules are the **normative target**.

The current [`spec/cases/pluralization.json`](cases/pluralization.json) file provides a **minimal baseline subset** (covering `en`, `fr`, and `ar`, exact selectors, negative numbers, and decimal operands). It does **not** exhaustively verify all CLDR 46 locales, categories, or boundary conditions, and passing it alone **MUST NOT** be treated as proof of full CLDR 46 conformance.

Where a runtime ships older data (for example, `golang.org/x/text/feature/plural` on CLDR 32 or PHP builds without current ICU), that implementation **MUST** bundle or code-generate a CLDR 46 cardinal rule table directly from Unicode CLDR 46 data and verify it against generated CLDR 46 test vectors (planned as a follow-up conformance expansion).

---

## 9. Interpolation & Escaping

Placeholder syntax in v0.1 is `:name` only, where `name` matches `[A-Za-z][A-Za-z0-9_]*`.

### 9.1 Single-Pass Left-to-Right Scanner

Initialize `i = 0` and an empty output buffer. While `i < len(text)`:

1. **Backslash run:** If `text[i] == '\'`:
   - Count consecutive backslashes `k` starting at `i` (`text[i .. i+k]` are all `\`).
   - If `text[i+k]` is `:` **and** `text[i+k+1]` matches `[A-Za-z]`:
     - Emit `floor(k / 2)` literal `\` characters.
     - If `k` is **odd**: emit literal `:` and set `i = i + k + 1` *(escapes `:name`; `name` is emitted literally)*.
     - If `k` is **even**: set `i = i + k` *(leaves `:name` for step 3)*.
   - Otherwise *(including `\\::name`, `\\:123`, `C:\Users`, trailing `\`)*:
     - Emit all `k` literal `\` characters and set `i = i + k`.
2. **Literal double-colon:** Else if `text[i] == ':'` and `text[i+1] == ':'`:
   - Emit literal `"::"` and set `i = i + 2` *(the second colon is **not** inspected for placeholder recognition)*.
3. **Placeholder token:** Else if `text[i] == ':'` and `text[i+1]` matches `[A-Za-z]`:
   - Greedily consume `[A-Za-z][A-Za-z0-9_]*` as `name`.
   - Look up `params[name]` (replacement text is **never** re-scanned):
     - Absent or `null`: **`MISSING_PLACEHOLDER`**.
     - `""` (empty string): emit `""` (valid, no diagnostic).
     - String: emit verbatim.
     - Boolean: emit `"true"` or `"false"`.
     - Valid finite number or decimal string: emit `out` (Section 7).
     - Object, array, non-finite number, or invalid decimal string: **`INVALID_PLACEHOLDER_VALUE`**.
4. **Literal character:** Else emit `text[i]` and set `i = i + 1`.

In JSON catalog files, a literal backslash is encoded as `\\` (so decoded `\:name` is written `"\\:name"` and decoded `\\:name` is written `"\\\\:name"`).

### 9.2 Interpolation Error Behavior

- **`lenient` mode:** For `MISSING_PLACEHOLDER` or `INVALID_PLACEHOLDER_VALUE`, preserve the exact unresolved token (e.g. `:name`) in output, continue scanning, and emit a diagnostic.
- **`strict` mode:** Halt immediately and return/raise the first structured error. Do **not** return a partial or fallback string.

**HTML/XSS escaping** is out of scope; Polylix returns plain text.

---

## 10. Shared Backend-to-Frontend Payload Contract

The payload conforms to [`schema/payload.schema.json`](schema/payload.schema.json) and contains no framework-specific keys.

| Field | Type | Required | Description |
|---|---|---|---|
| `specVersion` | string | Yes | SemVer string matching the specification version. |
| `payloadVersion` | integer | Yes | Positive integer wire-envelope version (`1` in v0.1). |
| `locale` | string | Yes | Active canonical locale. |
| `fallbackLocales` | string[] | Yes | Unique canonical fallback locales in priority order. |
| `availableLocales` | object[] | Yes | Array of `{ "code": string, "direction": "ltr" \| "rtl" }` with unique canonical `code` values. Because JSON Schema `uniqueItems` compares whole objects rather than `code` alone, payload loaders **MUST** enforce uniqueness by normalized `code` during semantic validation (rejecting duplicates, even with different `direction` values, with `INVALID_PAYLOAD` / `DUPLICATE_LOCALE`). |
| `direction` | `"ltr" \| "rtl"` | Yes | Resolved direction of the active `locale` (Section 4.2). |
| `defaultNamespace` | string | Yes | Default namespace segment for unqualified lookup keys. |
| `translations` | object | Yes | Map of `canonicalLocale` → `namespace` → `messages` tree. |

---

## 11. Errors, Diagnostics & Modes

### 11.1 Execution Modes

- **`lenient` (default / production):** Never halts on runtime lookup, interpolation, or plural-input errors; returns the defined fallback value and emits structured diagnostics.
- **`strict` (development / CI / conformance):** Halts immediately on the first error and returns/raises the structured error without returning a fallback string.
- **Load-time validation errors** (`INVALID_CATALOG`, `INVALID_PAYLOAD`, `INVALID_PLURAL`, `INVALID_DIRECTION`, `DUPLICATE_LOCALE`, `UNSUPPORTED_VERSION`) **MUST** fail immediately regardless of mode.

### 11.2 Canonical Error Codes

| Code | Phase | Trigger |
|---|---|---|
| `INVALID_LOCALE` | Load / Runtime | Fails Section 3 profile or normalization |
| `UNSUPPORTED_LOCALE` | Runtime | Valid tag absent from `supportedLocales` |
| `DUPLICATE_LOCALE` | Load / Config | Canonical collision after normalization/aliasing |
| `INVALID_DIRECTION` | Config | Override value is not `"ltr"` or `"rtl"` |
| `INVALID_KEY` | Runtime | Malformed lookup key syntax |
| `MISSING_NAMESPACE` | Runtime | Namespace absent across entire `candidateChain` |
| `MISSING_KEY` | Runtime | Namespace seen in `candidateChain`, key absent in all |
| `MISSING_PLACEHOLDER` | Runtime | Placeholder absent or `null` |
| `INVALID_PLACEHOLDER_VALUE` | Runtime | Non-scalar, non-finite, or invalid decimal value |
| `INVALID_PLURAL` | Load | Missing `other`, sibling keys, bad/duplicate selector |
| `INVALID_PLURAL_INPUT` | Runtime | Invalid/non-finite/out-of-range plural `count` |
| `INVALID_CATALOG` | Load | Catalog fails schema or key-rule validation |
| `INVALID_PAYLOAD` | Load | Payload fails schema or direction/locale invariants |
| `UNSUPPORTED_VERSION` | Load | Incompatible `specVersion` or unknown `payloadVersion` |

### 11.3 Diagnostic / Error Shape

Implementations transport errors idiomatically (exception, `Result<T, E>`, `(value, error)`, callback), exposing at least:

```json
{
  "code": "MISSING_KEY",
  "message": "Translation key 'billing:invoice.total' not found.",
  "requestedLocale": "fr-CA",
  "resolvedLocale": "fr-CA",
  "namespace": "billing",
  "key": "invoice.total"
}
```

Optional contextual fields (`requestedLocale`, `resolvedLocale`, `namespace`, `key`, `placeholder`) are included when applicable.

---

## 12. Compatibility & Versioning

### 12.1 Independent Responsibilities

- **`specVersion` (SemVer `MAJOR.MINOR.PATCH`):** Governs localization semantics, locale profile, `aliasMapVersion`, numeric/CLDR rules, `$plural` semantics, interpolation, and error codes.
- **`payloadVersion` (positive integer):** Governs **only** the payload JSON wire envelope (field names, required/optional properties, nesting, types).

### 12.2 Compatibility Rules

Every implementation **MUST** declare:

- `SPEC_VERSION_RANGE` — explicit SemVer range with minimum and maximum bounds (e.g. `">=0.1.0 <0.2.0"` pre-1.0; `">=1.1.0 <1.4.0"` or `">=1.0.0 <2.0.0"` once stable).
- `SUPPORTED_PAYLOAD_VERSIONS` — explicit list of supported positive integers (e.g. `[1]`).
- `CLDR_VERSION` — `"46"`.

Rules:
- **Patch releases (`x.y.Z`):** **MUST NOT** introduce normative behavior changes. Allowed only for clarifications, editorial fixes without behavior change, and additional conformance cases. All patch releases within a compatible `MAJOR.MINOR` are behavior-compatible.
- **Stable major (`MAJOR >= 1`):** Compatible **iff** `artifact.specVersion` satisfies `SPEC_VERSION_RANGE`. Major mismatch, minor below minimum, or minor above maximum **MUST** be rejected with `UNSUPPORTED_VERSION`.
- **Pre-1.0 (`0.x.y`):** Each minor series (`0.1.x`, `0.2.x`, …) is an independent compatibility boundary. Default range is `>=0.MINOR.0 <0.(MINOR+1).0`.
- **`payloadVersion`:** **MUST** be an exact member of `SUPPORTED_PAYLOAD_VERSIONS`; otherwise reject with `UNSUPPORTED_VERSION`.

---

## 13. Conformance Suite

All implementations **MUST** verify behavior against the language-agnostic fixtures and test suites in this directory:

- `spec/schema/catalog.schema.json`
- `spec/schema/payload.schema.json`
- `spec/fixtures/catalogs/`
- `spec/fixtures/payloads/basic.json`
- `spec/cases/`:
  - `locale-resolution.json`
  - `direction.json`
  - `fallback.json`
  - `lookup.json`
  - `interpolation.json`
  - `numeric.json`
  - `pluralization.json`
  - `missing-keys.json`
  - `errors.json`
