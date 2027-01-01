#!/usr/bin/env python3
"""Offline validator for Polylix Draft 2020-12 schemas, fixtures, cases, and reports.

Repository root is always resolved relative to this script (__file__), so invocation
is independent of the caller's current working directory.
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path, PurePosixPath
from typing import Any

try:
    from jsonschema import Draft202012Validator
    from jsonschema.exceptions import SchemaError, _WrappedReferencingError
    from referencing import Registry, Resource
    from referencing.exceptions import Unresolvable, Unretrievable
    from referencing.jsonschema import DRAFT202012
except ImportError as exc:
    missing = exc.name or "jsonschema/referencing"
    print(
        f"ERROR: Missing required validation dependency '{missing}'.\n"
        "Install pinned dependencies into a virtual environment:\n"
        "  python3 -m venv .venv && "
        ".venv/bin/pip install --require-hashes --only-binary=:all: -r scripts/requirements-spec.txt",
        file=sys.stderr,
    )
    sys.exit(2)


REPO_ROOT = Path(__file__).resolve().parent.parent
SPEC_DIR = REPO_ROOT / "spec"
SCHEMA_DIR = SPEC_DIR / "schema"
FIXTURES_DIR = SPEC_DIR / "fixtures"
CATALOGS_DIR = FIXTURES_DIR / "catalogs"
PAYLOADS_DIR = FIXTURES_DIR / "payloads"
CASES_DIR = SPEC_DIR / "cases"
SPEC_DOC = SPEC_DIR / "SPECIFICATION.md"

CATALOG_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/catalog.schema.json"
PAYLOAD_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/payload.schema.json"
CASE_FILE_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/case-file.schema.json"
REPORT_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/conformance-report.schema.json"

# Canonical RTL tables from SPECIFICATION.md Section 4.1 (for payload invariant checks).
RTL_SCRIPTS = frozenset({
    "Adlm", "Arab", "Armi", "Avst", "Chrs", "Cprt", "Elym", "Hatr",
    "Hebr", "Hung", "Khar", "Lydi", "Mand", "Mani", "Mend", "Merc",
    "Mero", "Narb", "Nbat", "Nkoo", "Orkh", "Palm", "Phli", "Phlp",
    "Phnx", "Prti", "Rohg", "Samr", "Sarb", "Sogd", "Sogo", "Syrc",
    "Thaa", "Yezi",
})
RTL_LANGUAGES = frozenset({
    "ar", "arc", "dv", "fa", "he", "khw", "ks", "ku", "ps", "sd", "ug", "ur", "yi",
})
LANGUAGE_ALIASES = {
    "iw": "he",
    "in": "id",
    "ji": "yi",
    "jw": "jv",
    "mo": "ro",
}

LOCALE_PATTERN = re.compile(
    r"^([a-z]{2,3})(?:-([A-Z][a-z]{3}))?(?:-([A-Z]{2}|[0-9]{3}))?((?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*)$"
)
ERROR_CODE_RE = re.compile(r"^`([A-Z][A-Z0-9_]*)`$")
SECTION_11_2_HEADING = "### 11.2 Canonical Error Codes"
HEADER_SPEC_VERSION_RE = re.compile(r"^\s*-\s*\*\*Specification Version:\*\*\s*`([^`]+)`", re.MULTILINE)
HEADER_CLDR_VERSION_RE = re.compile(r"^\s*-\s*\*\*CLDR Baseline:\*\*\s*Unicode CLDR `([^`]+)`", re.MULTILINE)
HEADER_ALIAS_VERSION_RE = re.compile(r"^\s*-\s*\*\*Locale Alias Map Version:\*\*\s*`(\d+)`", re.MULTILINE)

ALLOWED_DIAGNOSTIC_KEYS = frozenset({
    "code", "detail", "requestedLocale", "resolvedLocale", "namespace", "key", "placeholder",
})


def _deny_remote_retrieve(uri: str) -> Resource[Any]:
    raise Unretrievable(f"Offline validator refused to fetch unknown schema URI: {uri}")


def format_pointer(path: Any) -> str:
    parts = [str(p).replace("~", "~0").replace("/", "~1") for p in path]
    return "/" + "/".join(parts) if parts else "/"


def normalize_locale_basic(tag: str) -> str:
    """Normalize a valid canonical locale tag per SPECIFICATION.md Section 3.3."""
    normalized = tag.replace("_", "-")
    parts = normalized.split("-")
    parts[0] = LANGUAGE_ALIASES.get(parts[0].lower(), parts[0].lower())
    return "-".join(parts)


def resolve_direction(canonical_tag: str) -> str:
    match = LOCALE_PATTERN.match(canonical_tag)
    if not match:
        return "ltr"
    language, script = match.group(1), match.group(2)
    if script is not None:
        return "rtl" if script in RTL_SCRIPTS else "ltr"
    return "rtl" if language in RTL_LANGUAGES else "ltr"


def load_json(path: Path, errors: list[str]) -> Any | None:
    try:
        with path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, json.JSONDecodeError) as exc:
        errors.append(f"{rel(path)}: {exc}")
        return None


def rel(path: Path) -> str:
    try:
        return path.resolve().relative_to(REPO_ROOT).as_posix()
    except ValueError:
        return path.as_posix()


def load_and_check_schemas(errors: list[str]) -> tuple[dict[str, dict[str, Any]], Registry[Any]]:
    schemas: dict[str, dict[str, Any]] = {}
    registry: Registry[Any] = Registry(retrieve=_deny_remote_retrieve)

    schema_files = sorted(SCHEMA_DIR.glob("*.schema.json"))
    if not schema_files:
        errors.append(f"{rel(SCHEMA_DIR)}: no *.schema.json files found")
        return schemas, registry

    for schema_path in schema_files:
        data = load_json(schema_path, errors)
        if not isinstance(data, dict):
            if data is not None:
                errors.append(f"{rel(schema_path)}: schema root must be a JSON object")
            continue

        schema_id = data.get("$id")
        if not isinstance(schema_id, str) or not schema_id:
            errors.append(f"{rel(schema_path)}: missing non-empty '$id'")
            continue

        try:
            Draft202012Validator.check_schema(data)
        except SchemaError as exc:
            errors.append(f"{rel(schema_path)}:{format_pointer(exc.absolute_path)}: invalid Draft 2020-12 schema: {exc.message}")
            continue

        resource = Resource.from_contents(data, default_specification=DRAFT202012)
        registry = registry.with_resource(schema_id, resource)
        schemas[schema_id] = data

    return schemas, registry


def validate_against_schema(
    instance: Any,
    schema_id: str,
    schemas: dict[str, dict[str, Any]],
    registry: Registry[Any],
    label: str,
    errors: list[str],
) -> bool:
    schema = schemas.get(schema_id)
    if schema is None:
        errors.append(f"{label}: required schema not loaded: {schema_id}")
        return False

    validator = Draft202012Validator(schema, registry=registry)
    failed = False
    try:
        for err in sorted(validator.iter_errors(instance), key=lambda e: list(e.absolute_path)):
            failed = True
            errors.append(f"{label}:{format_pointer(err.absolute_path)}: {err.message}")
    except (Unretrievable, Unresolvable, _WrappedReferencingError) as exc:
        failed = True
        errors.append(f"{label}: {exc}")
    return not failed


def parse_spec_metadata(errors: list[str]) -> dict[str, Any]:
    meta: dict[str, Any] = {}
    if not SPEC_DOC.is_file():
        errors.append(f"{rel(SPEC_DOC)}: file missing")
        return meta

    text = SPEC_DOC.read_text(encoding="utf-8")
    if match := HEADER_SPEC_VERSION_RE.search(text):
        meta["specVersion"] = match.group(1)
    if match := HEADER_CLDR_VERSION_RE.search(text):
        meta["cldrVersion"] = match.group(1)
    if match := HEADER_ALIAS_VERSION_RE.search(text):
        meta["aliasMapVersion"] = int(match.group(1))
    return meta


def extract_canonical_error_codes(errors: list[str]) -> list[str] | None:
    """Strictly parse the canonical error-code table in SPECIFICATION.md Section 11.2."""
    if not SPEC_DOC.is_file():
        errors.append(f"{rel(SPEC_DOC)}: missing specification document")
        return None

    lines = SPEC_DOC.read_text(encoding="utf-8").splitlines()
    try:
        heading_idx = lines.index(SECTION_11_2_HEADING)
    except ValueError:
        errors.append(f"{rel(SPEC_DOC)}: heading '{SECTION_11_2_HEADING}' not found")
        return None

    # Locate the first markdown table after heading_idx before the next heading.
    idx = heading_idx + 1
    while idx < len(lines) and not lines[idx].strip():
        idx += 1

    if idx >= len(lines) or not lines[idx].strip().startswith("|"):
        errors.append(f"{rel(SPEC_DOC)}:{idx + 1}: expected Markdown table under '{SECTION_11_2_HEADING}'")
        return None

    header_line = lines[idx].strip()
    header_cols = [c.strip() for c in header_line.strip("|").split("|")]
    if not header_cols or header_cols[0] != "Code":
        errors.append(
            f"{rel(SPEC_DOC)}:{idx + 1}: Section 11.2 table first column must be 'Code', got {header_cols[0]!r}"
        )
        return None

    idx += 1
    if idx >= len(lines) or not lines[idx].strip().startswith("|"):
        errors.append(f"{rel(SPEC_DOC)}:{idx + 1}: missing Markdown table separator row in Section 11.2")
        return None

    sep_cols = [c.strip() for c in lines[idx].strip().strip("|").split("|")]
    if len(sep_cols) != len(header_cols) or not all(re.fullmatch(r":?-+:?", col) for col in sep_cols):
        errors.append(f"{rel(SPEC_DOC)}:{idx + 1}: malformed Markdown table separator row in Section 11.2")
        return None

    idx += 1
    codes: list[str] = []
    seen: set[str] = set()
    while idx < len(lines):
        stripped = lines[idx].strip()
        if not stripped:
            break
        if stripped.startswith("#"):
            break
        if not stripped.startswith("|"):
            errors.append(f"{rel(SPEC_DOC)}:{idx + 1}: malformed row inside Section 11.2 table: {stripped!r}")
            return None

        cols = [c.strip() for c in stripped.strip("|").split("|")]
        if len(cols) != len(header_cols):
            errors.append(
                f"{rel(SPEC_DOC)}:{idx + 1}: expected {len(header_cols)} columns in Section 11.2 table, got {len(cols)}"
            )
            return None

        code_cell = cols[0]
        match = ERROR_CODE_RE.fullmatch(code_cell)
        if not match:
            errors.append(
                f"{rel(SPEC_DOC)}:{idx + 1}: first column must contain exactly one backticked error code, got {code_cell!r}"
            )
            return None

        code = match.group(1)
        if code in seen:
            errors.append(f"{rel(SPEC_DOC)}:{idx + 1}: duplicate error code '{code}' in Section 11.2 table")
        seen.add(code)
        codes.append(code)
        idx += 1

    if not codes:
        errors.append(f"{rel(SPEC_DOC)}: Section 11.2 error-code table contains no data rows")
        return None

    return codes


def check_error_code_parity(schemas: dict[str, dict[str, Any]], errors: list[str]) -> None:
    spec_codes = extract_canonical_error_codes(errors)
    case_schema = schemas.get(CASE_FILE_SCHEMA_ID)
    if spec_codes is None or case_schema is None:
        return

    schema_enum = case_schema.get("$defs", {}).get("errorCode", {}).get("enum")
    if not isinstance(schema_enum, list) or not all(isinstance(c, str) for c in schema_enum):
        errors.append(f"{rel(SCHEMA_DIR / 'case-file.schema.json')}: missing or invalid $defs.errorCode.enum")
        return

    spec_set = set(spec_codes)
    schema_set = set(schema_enum)
    if spec_set != schema_set:
        only_spec = sorted(spec_set - schema_set)
        only_schema = sorted(schema_set - spec_set)
        parts = []
        if only_spec:
            parts.append(f"only in SPECIFICATION.md: {only_spec}")
        if only_schema:
            parts.append(f"only in case-file.schema.json: {only_schema}")
        errors.append(f"Error-code drift detected between SPECIFICATION.md §11.2 and case-file.schema.json ({'; '.join(parts)})")


def validate_catalog_fixtures(
    schemas: dict[str, dict[str, Any]],
    registry: Registry[Any],
    errors: list[str],
) -> int:
    catalog_files = sorted(CATALOGS_DIR.rglob("*.json"))
    if not catalog_files:
        errors.append(f"{rel(CATALOGS_DIR)}: no catalog fixtures found")
        return 0

    for path in catalog_files:
        data = load_json(path, errors)
        if data is None:
            continue
        validate_against_schema(data, CATALOG_SCHEMA_ID, schemas, registry, rel(path), errors)
    return len(catalog_files)


def validate_payload_semantics(data: dict[str, Any], label: str, errors: list[str]) -> None:
    available = data.get("availableLocales")
    if not isinstance(available, list):
        return

    seen_codes: dict[str, str] = {}
    for idx, entry in enumerate(available):
        if not isinstance(entry, dict):
            continue
        code = entry.get("code")
        direction = entry.get("direction")
        if not isinstance(code, str) or not isinstance(direction, str):
            continue

        canonical = normalize_locale_basic(code)
        if canonical in seen_codes:
            errors.append(
                f"{label}:/availableLocales/{idx}/code: duplicate canonical locale '{canonical}' (DUPLICATE_LOCALE)"
            )
        seen_codes[canonical] = direction

        expected_dir = resolve_direction(canonical)
        if direction != expected_dir:
            errors.append(
                f"{label}:/availableLocales/{idx}/direction: '{canonical}' has direction '{direction}', expected '{expected_dir}'"
            )

    active_locale = data.get("locale")
    active_dir = data.get("direction")
    if isinstance(active_locale, str) and isinstance(active_dir, str):
        canonical_active = normalize_locale_basic(active_locale)
        expected_active_dir = resolve_direction(canonical_active)
        if active_dir != expected_active_dir:
            errors.append(
                f"{label}:/direction: '{canonical_active}' has direction '{active_dir}', expected '{expected_active_dir}'"
            )
        if canonical_active in seen_codes and seen_codes[canonical_active] != active_dir:
            errors.append(
                f"{label}:/direction: active locale '{canonical_active}' direction '{active_dir}' disagrees with availableLocales entry '{seen_codes[canonical_active]}'"
            )


def validate_payload_fixtures(
    schemas: dict[str, dict[str, Any]],
    registry: Registry[Any],
    errors: list[str],
) -> int:
    payload_files = sorted(PAYLOADS_DIR.rglob("*.json"))
    if not payload_files:
        errors.append(f"{rel(PAYLOADS_DIR)}: no payload fixtures found")
        return 0

    for path in payload_files:
        data = load_json(path, errors)
        if data is None:
            continue
        if validate_against_schema(data, PAYLOAD_SCHEMA_ID, schemas, registry, rel(path), errors):
            validate_payload_semantics(data, rel(path), errors)
    return len(payload_files)


def validate_catalog_ref_path(entry: str, label: str, errors: list[str]) -> None:
    if not entry:
        errors.append(f"{label}: catalog reference must not be empty")
        return
    if "\\" in entry:
        errors.append(f"{label}: catalog reference must use POSIX forward slashes: {entry!r}")
        return
    if entry.startswith("/"):
        errors.append(f"{label}: catalog reference must be relative, not absolute: {entry!r}")
        return

    parts = entry.split("/")
    if any(part in ("", ".", "..") for part in parts):
        errors.append(f"{label}: catalog reference must be a normalized relative POSIX path without traversal or empty segments: {entry!r}")
        return

    posix_rel = PurePosixPath(entry)
    if posix_rel.is_absolute() or str(posix_rel) != entry:
        errors.append(f"{label}: catalog reference is not normalized: {entry!r}")
        return

    catalogs_root = CATALOGS_DIR.resolve()
    target = CATALOGS_DIR.joinpath(*parts)
    if not target.exists():
        errors.append(f"{label}: referenced catalog fixture does not exist: spec/fixtures/catalogs/{entry}")
        return

    resolved = target.resolve()
    try:
        resolved.relative_to(catalogs_root)
    except ValueError:
        errors.append(f"{label}: catalog reference resolves outside spec/fixtures/catalogs/ (symlink escape): {entry!r}")
        return

    if not resolved.is_file():
        errors.append(f"{label}: referenced catalog fixture is not a regular file: {entry!r}")


def validate_case_files(
    schemas: dict[str, dict[str, Any]],
    registry: Registry[Any],
    spec_meta: dict[str, Any],
    errors: list[str],
) -> tuple[int, set[tuple[str, str]]]:
    case_files = sorted(CASES_DIR.glob("*.json"))
    if not case_files:
        errors.append(f"{rel(CASES_DIR)}: no conformance case files found")
        return 0, set()

    seen_ids: dict[str, str] = {}
    known_cases: set[tuple[str, str]] = set()
    total_cases = 0

    for path in case_files:
        label = rel(path)
        data = load_json(path, errors)
        if data is None:
            continue

        if not validate_against_schema(data, CASE_FILE_SCHEMA_ID, schemas, registry, label, errors):
            continue

        suite = data["suite"]
        if path.stem != suite:
            errors.append(f"{label}:/suite: filename stem '{path.stem}' does not match suite '{suite}'")

        if suite == "locale-resolution" and "aliasMapVersion" in spec_meta:
            if data.get("aliasMapVersion") != spec_meta["aliasMapVersion"]:
                errors.append(
                    f"{label}:/aliasMapVersion: expected {spec_meta['aliasMapVersion']}, got {data.get('aliasMapVersion')}"
                )

        if suite == "pluralization" and "cldrVersion" in spec_meta:
            if data.get("cldrVersion") != spec_meta["cldrVersion"]:
                errors.append(
                    f"{label}:/cldrVersion: expected {spec_meta['cldrVersion']!r}, got {data.get('cldrVersion')!r}"
                )

        for idx, case in enumerate(data["cases"]):
            case_label = f"{label}:/cases/{idx}"
            case_id = case["id"]
            total_cases += 1

            if case_id in seen_ids:
                errors.append(
                    f"{case_label}/id: duplicate case ID '{case_id}' (already defined in {seen_ids[case_id]})"
                )
            else:
                seen_ids[case_id] = f"{label}:{case_id}"

            known_cases.add((suite, case_id))

            for cat_idx, cat_ref in enumerate(case.get("catalogs", [])):
                validate_catalog_ref_path(cat_ref, f"{case_label}/catalogs/{cat_idx}", errors)

            if "expectedError" in case:
                extra = set(case["expectedError"].keys()) - ALLOWED_DIAGNOSTIC_KEYS
                if extra:
                    errors.append(f"{case_label}/expectedError: unexpected fields: {sorted(extra)}")

            if "expected" in case and isinstance(case["expected"].get("diagnostics"), list):
                for d_idx, diag in enumerate(case["expected"]["diagnostics"]):
                    if isinstance(diag, dict):
                        extra = set(diag.keys()) - ALLOWED_DIAGNOSTIC_KEYS
                        if extra:
                            errors.append(f"{case_label}/expected/diagnostics/{d_idx}: unexpected fields: {sorted(extra)}")

            if suite == "errors":
                validate_errors_suite_case(case, case_label, errors)

    return total_cases, known_cases


def validate_errors_suite_case(case: dict[str, Any], case_label: str, errors: list[str]) -> None:
    ctx = case["context"]
    inp = case["input"]
    kind_flags = [
        "catalog" in inp,
        "payload" in inp,
        "specVersion" in inp,
        "payloadVersion" in inp,
    ]
    if sum(kind_flags) != 1:
        errors.append(
            f"{case_label}/input: errors suite case must specify exactly one of 'catalog', 'payload', 'specVersion', or 'payloadVersion'"
        )
        return

    if "catalog" in inp or "payload" in inp:
        if "mode" not in ctx:
            errors.append(f"{case_label}/context: catalog/payload error case must specify 'mode'")
        if "expectedError" not in case:
            errors.append(f"{case_label}: catalog/payload error case must specify 'expectedError'")
    elif "specVersion" in inp:
        if "specVersionRange" not in ctx:
            errors.append(f"{case_label}/context: specVersion compatibility case must specify 'specVersionRange'")
    elif "payloadVersion" in inp:
        if "supportedPayloadVersions" not in ctx:
            errors.append(f"{case_label}/context: payloadVersion compatibility case must specify 'supportedPayloadVersions'")


def validate_report(
    report_path: Path,
    schemas: dict[str, dict[str, Any]],
    registry: Registry[Any],
    known_cases: set[tuple[str, str]],
    errors: list[str],
) -> None:
    label = report_path.as_posix()
    data = load_json(report_path, errors)
    if data is None:
        return

    if not validate_against_schema(data, REPORT_SCHEMA_ID, schemas, registry, label, errors):
        return

    summary = data["summary"]
    results = data["results"]

    total = summary["total"]
    passed = summary["passed"]
    failed = summary["failed"]
    skipped = summary["skipped"]

    if passed + failed + skipped != total:
        errors.append(
            f"{label}:/summary: passed ({passed}) + failed ({failed}) + skipped ({skipped}) != total ({total})"
        )

    if len(results) != total:
        errors.append(f"{label}:/results: expected {total} result entries (summary.total), got {len(results)}")

    actual_counts = {"pass": 0, "fail": 0, "skip": 0}
    seen_pairs: set[tuple[str, str]] = set()

    for idx, entry in enumerate(results):
        entry_label = f"{label}:/results/{idx}"
        pair = (entry["suite"], entry["id"])
        status = entry["status"]
        duration = entry["durationMs"]

        if isinstance(duration, (int, float)) and (not math.isfinite(duration) or duration < 0):
            errors.append(f"{entry_label}/durationMs: must be a finite number >= 0, got {duration!r}")

        if pair in seen_pairs:
            errors.append(f"{entry_label}: duplicate result entry for ({pair[0]}, {pair[1]})")
        seen_pairs.add(pair)

        if pair not in known_cases:
            errors.append(f"{entry_label}: unknown case ({pair[0]}, {pair[1]}) not found in spec/cases/")

        actual_counts[status] += 1

    if actual_counts["pass"] != passed:
        errors.append(f"{label}:/summary/passed: expected {actual_counts['pass']} from results, got {passed}")
    if actual_counts["fail"] != failed:
        errors.append(f"{label}:/summary/failed: expected {actual_counts['fail']} from results, got {failed}")
    if actual_counts["skip"] != skipped:
        errors.append(f"{label}:/summary/skipped: expected {actual_counts['skip']} from results, got {skipped}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate Polylix Draft 2020-12 schemas, fixtures, conformance cases, and optional conformance reports."
    )
    parser.add_argument(
        "--validate-report",
        type=Path,
        metavar="PATH",
        help="Validate a conformance report JSON file against conformance-report.schema.json and semantic invariants.",
    )
    args = parser.parse_args(argv)

    errors: list[str] = []
    schemas, registry = load_and_check_schemas(errors)
    spec_meta = parse_spec_metadata(errors)
    check_error_code_parity(schemas, errors)

    catalog_count = validate_catalog_fixtures(schemas, registry, errors)
    payload_count = validate_payload_fixtures(schemas, registry, errors)
    case_count, known_cases = validate_case_files(schemas, registry, spec_meta, errors)

    if args.validate_report is not None:
        validate_report(args.validate_report, schemas, registry, known_cases, errors)

    if errors:
        for error in errors:
            print(f"ERROR: {error}", file=sys.stderr)
        print(f"Specification validation failed with {len(errors)} error(s).", file=sys.stderr)
        return 1

    summary = (
        f"Specification checks passed: {len(schemas)} schemas, "
        f"{catalog_count} catalogs, {payload_count} payloads, {case_count} cases."
    )
    if args.validate_report is not None:
        summary += f" Report validated: {args.validate_report.as_posix()}."
    print(summary)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
