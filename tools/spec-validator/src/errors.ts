import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
// Module lives at <repoRoot>/tools/spec-validator/dist/errors.js
export const REPO_ROOT = path.resolve(MODULE_DIR, "../../..");
export const SPEC_DIR = path.join(REPO_ROOT, "spec");
export const SCHEMA_DIR = path.join(SPEC_DIR, "schema");
export const FIXTURES_DIR = path.join(SPEC_DIR, "fixtures");
export const CATALOGS_DIR = path.join(FIXTURES_DIR, "catalogs");
export const PAYLOADS_DIR = path.join(FIXTURES_DIR, "payloads");
export const CASES_DIR = path.join(SPEC_DIR, "cases");
export const SPEC_DOC = path.join(SPEC_DIR, "SPECIFICATION.md");

export const CATALOG_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/catalog.schema.json";
export const PAYLOAD_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/payload.schema.json";
export const CASE_FILE_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/case-file.schema.json";
export const REPORT_SCHEMA_ID = "https://polylix.dev/spec/0.1.0/conformance-report.schema.json";

export const ALLOWED_DIAGNOSTIC_KEYS = new Set([
  "code",
  "detail",
  "requestedLocale",
  "resolvedLocale",
  "namespace",
  "key",
  "placeholder",
]);

const SECTION_11_2_HEADING = "### 11.2 Canonical Error Codes";
const ERROR_CODE_RE = /^`([A-Z][A-Z0-9_]*)`$/;
const HEADER_SPEC_VERSION_RE = /^\s*-\s*\*\*Specification Version:\*\*\s*`([^`]+)`/m;
const HEADER_CLDR_VERSION_RE = /^\s*-\s*\*\*CLDR Baseline:\*\*\s*Unicode CLDR `([^`]+)`/m;
const HEADER_ALIAS_VERSION_RE = /^\s*-\s*\*\*Locale Alias Map Version:\*\*\s*`(\d+)`/m;

export interface SpecMetadata {
  specVersion: string;
  cldrVersion: string;
  aliasMapVersion: number;
}

export type JsonLoadResult =
  | { ok: true; value: unknown }
  | { ok: false };

export function rel(targetPath: string): string {
  const relative = path.relative(REPO_ROOT, path.resolve(targetPath));
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    return targetPath.replaceAll("\\", "/");
  }
  return relative.replaceAll("\\", "/");
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Check JSON value recursively for non-finite numbers (NaN, Infinity, -Infinity).
 * JSON.parse rejects NaN/Infinity tokens, but overflowing literals such as 1e309
 * parse to Infinity in IEEE 754 binary64.
 */
export function checkFiniteNumbers(value: unknown, pointer: string, label: string, errors: string[]): void {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      errors.push(`${label}:${pointer}: non-finite or overflowing numeric value (${String(value)})`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      checkFiniteNumbers(value[i], `${pointer === "/" ? "" : pointer}/${i}`, label, errors);
    }
    return;
  }
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      const escaped = k.replaceAll("~", "~0").replaceAll("/", "~1");
      checkFiniteNumbers(v, `${pointer === "/" ? "" : pointer}/${escaped}`, label, errors);
    }
  }
}

/**
 * Parse a JSON file, explicitly distinguishing valid JSON `null` from read/parse failures.
 */
export function loadJson(filePath: string, errors: string[]): JsonLoadResult {
  let raw: string;
  try {
    raw = readFileSync(filePath, "utf8");
  } catch (err) {
    errors.push(`${rel(filePath)}: failed to read file: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    errors.push(`${rel(filePath)}: invalid JSON: ${err instanceof Error ? err.message : String(err)}`);
    return { ok: false };
  }

  checkFiniteNumbers(parsed, "/", rel(filePath), errors);
  return { ok: true, value: parsed };
}

export function parseSpecMetadata(errors: string[]): SpecMetadata | null {
  if (!existsSync(SPEC_DOC)) {
    errors.push(`${rel(SPEC_DOC)}: file missing`);
    return null;
  }

  const text = readFileSync(SPEC_DOC, "utf8");
  const specMatch = HEADER_SPEC_VERSION_RE.exec(text);
  const cldrMatch = HEADER_CLDR_VERSION_RE.exec(text);
  const aliasMatch = HEADER_ALIAS_VERSION_RE.exec(text);

  let valid = true;
  const specVersion = specMatch?.[1];
  if (!specVersion || !/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(specVersion)) {
    errors.push(`${rel(SPEC_DOC)}: missing or malformed 'Specification Version' header (expected SemVer)`);
    valid = false;
  }

  const cldrVersion = cldrMatch?.[1]?.trim();
  if (!cldrVersion) {
    errors.push(`${rel(SPEC_DOC)}: missing or malformed 'CLDR Baseline' header`);
    valid = false;
  }

  const aliasRaw = aliasMatch?.[1];
  const aliasMapVersion = aliasRaw !== undefined ? Number.parseInt(aliasRaw, 10) : Number.NaN;
  if (!Number.isSafeInteger(aliasMapVersion) || aliasMapVersion < 1) {
    errors.push(`${rel(SPEC_DOC)}: missing or malformed 'Locale Alias Map Version' header (expected positive integer)`);
    valid = false;
  }

  if (!valid || !specVersion || !cldrVersion) {
    return null;
  }

  return { specVersion, cldrVersion, aliasMapVersion };
}

/**
 * Strictly parse the canonical error-code table in SPECIFICATION.md Section 11.2.
 */
export function extractCanonicalErrorCodes(errors: string[]): string[] | null {
  if (!existsSync(SPEC_DOC)) {
    errors.push(`${rel(SPEC_DOC)}: missing specification document`);
    return null;
  }

  const lines = readFileSync(SPEC_DOC, "utf8").split(/\r?\n/);
  const headingIdx = lines.indexOf(SECTION_11_2_HEADING);
  if (headingIdx === -1) {
    errors.push(`${rel(SPEC_DOC)}: heading '${SECTION_11_2_HEADING}' not found`);
    return null;
  }

  let idx = headingIdx + 1;
  while (idx < lines.length && lines[idx]!.trim() === "") {
    idx++;
  }

  if (idx >= lines.length || !lines[idx]!.trim().startsWith("|")) {
    errors.push(`${rel(SPEC_DOC)}:${idx + 1}: expected Markdown table under '${SECTION_11_2_HEADING}'`);
    return null;
  }

  const headerCols = splitTableRow(lines[idx]!);
  if (headerCols.length === 0 || headerCols[0] !== "Code") {
    errors.push(
      `${rel(SPEC_DOC)}:${idx + 1}: Section 11.2 table first column must be 'Code', got ${JSON.stringify(headerCols[0])}`,
    );
    return null;
  }

  idx++;
  if (idx >= lines.length || !lines[idx]!.trim().startsWith("|")) {
    errors.push(`${rel(SPEC_DOC)}:${idx + 1}: missing Markdown table separator row in Section 11.2`);
    return null;
  }

  const sepCols = splitTableRow(lines[idx]!);
  if (sepCols.length !== headerCols.length || !sepCols.every((col) => /^:?-{1,}:?$/.test(col))) {
    errors.push(`${rel(SPEC_DOC)}:${idx + 1}: malformed Markdown table separator row in Section 11.2`);
    return null;
  }

  idx++;
  const codes: string[] = [];
  const seen = new Set<string>();

  while (idx < lines.length) {
    const stripped = lines[idx]!.trim();
    if (stripped === "" || stripped.startsWith("#")) {
      break;
    }
    if (!stripped.startsWith("|")) {
      errors.push(`${rel(SPEC_DOC)}:${idx + 1}: malformed row inside Section 11.2 table: ${JSON.stringify(stripped)}`);
      return null;
    }

    const cols = splitTableRow(stripped);
    if (cols.length !== headerCols.length) {
      errors.push(
        `${rel(SPEC_DOC)}:${idx + 1}: expected ${headerCols.length} columns in Section 11.2 table, got ${cols.length}`,
      );
      return null;
    }

    const codeCell = cols[0]!;
    const match = ERROR_CODE_RE.exec(codeCell);
    if (!match?.[1]) {
      errors.push(
        `${rel(SPEC_DOC)}:${idx + 1}: first column must contain exactly one backticked error code, got ${JSON.stringify(codeCell)}`,
      );
      return null;
    }

    const code = match[1];
    if (seen.has(code)) {
      errors.push(`${rel(SPEC_DOC)}:${idx + 1}: duplicate error code '${code}' in Section 11.2 table`);
    }
    seen.add(code);
    codes.push(code);
    idx++;
  }

  if (codes.length === 0) {
    errors.push(`${rel(SPEC_DOC)}: Section 11.2 error-code table contains no data rows`);
    return null;
  }

  return codes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

export function checkErrorCodeParity(schemas: Map<string, Record<string, unknown>>, errors: string[]): void {
  const specCodes = extractCanonicalErrorCodes(errors);
  const caseSchema = schemas.get(CASE_FILE_SCHEMA_ID);
  if (specCodes === null || caseSchema === undefined) {
    return;
  }

  const defs = isRecord(caseSchema["$defs"]) ? caseSchema["$defs"] : undefined;
  const errorCodeDef = defs && isRecord(defs["errorCode"]) ? defs["errorCode"] : undefined;
  const schemaEnum = errorCodeDef?.["enum"];

  if (!Array.isArray(schemaEnum) || !schemaEnum.every((c): c is string => typeof c === "string")) {
    errors.push(`${rel(path.join(SCHEMA_DIR, "case-file.schema.json"))}: missing or invalid $defs.errorCode.enum`);
    return;
  }

  const specSet = new Set(specCodes);
  const schemaSet = new Set(schemaEnum);
  const onlySpec = [...specSet].filter((c) => !schemaSet.has(c)).sort();
  const onlySchema = [...schemaSet].filter((c) => !specSet.has(c)).sort();

  if (onlySpec.length > 0 || onlySchema.length > 0) {
    const parts: string[] = [];
    if (onlySpec.length > 0) {
      parts.push(`only in SPECIFICATION.md: [${onlySpec.join(", ")}]`);
    }
    if (onlySchema.length > 0) {
      parts.push(`only in case-file.schema.json: [${onlySchema.join(", ")}]`);
    }
    errors.push(
      `Error-code drift detected between SPECIFICATION.md §11.2 and case-file.schema.json (${parts.join("; ")})`,
    );
  }
}
