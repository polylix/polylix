import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import {
  ALLOWED_DIAGNOSTIC_KEYS,
  CASES_DIR,
  CATALOGS_DIR,
  CASE_FILE_SCHEMA_ID,
  type SpecMetadata,
  isRecord,
  loadJson,
  rel,
} from "./errors.js";
import { type SchemaRegistry, validateAgainstSchema } from "./schemas.js";

export interface CaseValidationResult {
  caseCount: number;
  knownCases: Set<string>;
}

export function casePairKey(suite: string, id: string): string {
  return `${suite}\0${id}`;
}

function validateCatalogRefPath(entry: string, label: string, errors: string[]): void {
  if (entry.length === 0) {
    errors.push(`${label}: catalog reference must not be empty`);
    return;
  }
  if (entry.includes("\\")) {
    errors.push(`${label}: catalog reference must use POSIX forward slashes: ${JSON.stringify(entry)}`);
    return;
  }
  if (entry.startsWith("/")) {
    errors.push(`${label}: catalog reference must be relative, not absolute: ${JSON.stringify(entry)}`);
    return;
  }

  const parts = entry.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    errors.push(
      `${label}: catalog reference must be a normalized relative POSIX path without traversal or empty segments: ${JSON.stringify(entry)}`,
    );
    return;
  }

  const normalized = path.posix.normalize(entry);
  if (normalized !== entry) {
    errors.push(`${label}: catalog reference is not normalized: ${JSON.stringify(entry)}`);
    return;
  }

  const target = path.join(CATALOGS_DIR, ...parts);
  if (!existsSync(target)) {
    errors.push(`${label}: referenced catalog fixture does not exist: spec/fixtures/catalogs/${entry}`);
    return;
  }

  const catalogsRootReal = realpathSync(CATALOGS_DIR);
  const resolved = realpathSync(target);
  const inside = path.relative(catalogsRootReal, resolved);
  if (inside.startsWith("..") || path.isAbsolute(inside)) {
    errors.push(
      `${label}: catalog reference resolves outside spec/fixtures/catalogs/ (symlink escape): ${JSON.stringify(entry)}`,
    );
    return;
  }

  if (!statSync(resolved).isFile()) {
    errors.push(`${label}: referenced catalog fixture is not a regular file: ${JSON.stringify(entry)}`);
  }
}

function validateErrorsSuiteCase(caseObj: Record<string, unknown>, caseLabel: string, errors: string[]): void {
  const ctx = isRecord(caseObj["context"]) ? caseObj["context"] : {};
  const inp = isRecord(caseObj["input"]) ? caseObj["input"] : {};

  const kindCount =
    (Object.hasOwn(inp, "catalog") ? 1 : 0) +
    (Object.hasOwn(inp, "payload") ? 1 : 0) +
    (Object.hasOwn(inp, "specVersion") ? 1 : 0) +
    (Object.hasOwn(inp, "payloadVersion") ? 1 : 0);

  if (kindCount !== 1) {
    errors.push(
      `${caseLabel}/input: errors suite case must specify exactly one of 'catalog', 'payload', 'specVersion', or 'payloadVersion'`,
    );
    return;
  }

  if (Object.hasOwn(inp, "catalog") || Object.hasOwn(inp, "payload")) {
    if (!Object.hasOwn(ctx, "mode")) {
      errors.push(`${caseLabel}/context: catalog/payload error case must specify 'mode'`);
    }
    if (!Object.hasOwn(caseObj, "expectedError")) {
      errors.push(`${caseLabel}: catalog/payload error case must specify 'expectedError'`);
    }
  } else if (Object.hasOwn(inp, "specVersion")) {
    if (!Object.hasOwn(ctx, "specVersionRange")) {
      errors.push(`${caseLabel}/context: specVersion compatibility case must specify 'specVersionRange'`);
    }
  } else if (Object.hasOwn(inp, "payloadVersion")) {
    if (!Object.hasOwn(ctx, "supportedPayloadVersions")) {
      errors.push(`${caseLabel}/context: payloadVersion compatibility case must specify 'supportedPayloadVersions'`);
    }
  }
}

export function validateCaseFiles(
  registry: SchemaRegistry,
  specMeta: SpecMetadata | null,
  errors: string[],
): CaseValidationResult {
  const knownCases = new Set<string>();
  const seenIds = new Map<string, string>();
  let caseCount = 0;

  if (!existsSync(CASES_DIR)) {
    errors.push(`${rel(CASES_DIR)}: conformance cases directory missing`);
    return { caseCount, knownCases };
  }

  const files = readdirSync(CASES_DIR)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => path.join(CASES_DIR, name));

  if (files.length === 0) {
    errors.push(`${rel(CASES_DIR)}: no conformance case files found`);
    return { caseCount, knownCases };
  }

  for (const filePath of files) {
    const label = rel(filePath);
    const loaded = loadJson(filePath, errors);
    if (!loaded.ok) {
      continue;
    }

    if (!validateAgainstSchema(registry, CASE_FILE_SCHEMA_ID, loaded.value, label, errors)) {
      continue;
    }
    if (!isRecord(loaded.value)) {
      continue;
    }

    const suite = loaded.value["suite"];
    const stem = path.basename(filePath, ".json");
    if (typeof suite !== "string" || stem !== suite) {
      errors.push(`${label}:/suite: filename stem '${stem}' does not match suite '${String(suite)}'`);
      continue;
    }

    if (specMeta !== null) {
      if (loaded.value["specVersion"] !== specMeta.specVersion) {
        errors.push(
          `${label}:/specVersion: expected ${JSON.stringify(specMeta.specVersion)}, got ${JSON.stringify(loaded.value["specVersion"])}`,
        );
      }

      if (suite === "locale-resolution" && loaded.value["aliasMapVersion"] !== specMeta.aliasMapVersion) {
        errors.push(
          `${label}:/aliasMapVersion: expected ${specMeta.aliasMapVersion}, got ${String(loaded.value["aliasMapVersion"])}`,
        );
      }

      if (suite === "pluralization" && loaded.value["cldrVersion"] !== specMeta.cldrVersion) {
        errors.push(
          `${label}:/cldrVersion: expected ${JSON.stringify(specMeta.cldrVersion)}, got ${JSON.stringify(loaded.value["cldrVersion"])}`,
        );
      }
    }

    const cases = loaded.value["cases"];
    if (!Array.isArray(cases)) {
      continue;
    }

    for (let i = 0; i < cases.length; i++) {
      const caseObj = cases[i];
      if (!isRecord(caseObj)) {
        continue;
      }

      const caseLabel = `${label}:/cases/${i}`;
      const caseId = caseObj["id"];
      if (typeof caseId !== "string") {
        continue;
      }

      caseCount++;
      const existing = seenIds.get(caseId);
      if (existing !== undefined) {
        errors.push(`${caseLabel}/id: duplicate case ID '${caseId}' (already defined in ${existing})`);
      } else {
        seenIds.set(caseId, `${label}:${caseId}`);
      }

      knownCases.add(casePairKey(suite, caseId));

      const catalogs = caseObj["catalogs"];
      if (Array.isArray(catalogs)) {
        for (let c = 0; c < catalogs.length; c++) {
          const catRef = catalogs[c];
          if (typeof catRef === "string") {
            validateCatalogRefPath(catRef, `${caseLabel}/catalogs/${c}`, errors);
          }
        }
      }

      const expectedError = caseObj["expectedError"];
      if (isRecord(expectedError)) {
        const extra = Object.keys(expectedError).filter((k) => !ALLOWED_DIAGNOSTIC_KEYS.has(k)).sort();
        if (extra.length > 0) {
          errors.push(`${caseLabel}/expectedError: unexpected fields: [${extra.join(", ")}]`);
        }
      }

      const expected = caseObj["expected"];
      if (isRecord(expected) && Array.isArray(expected["diagnostics"])) {
        const diagnostics = expected["diagnostics"];
        for (let d = 0; d < diagnostics.length; d++) {
          const diag = diagnostics[d];
          if (isRecord(diag)) {
            const extra = Object.keys(diag).filter((k) => !ALLOWED_DIAGNOSTIC_KEYS.has(k)).sort();
            if (extra.length > 0) {
              errors.push(`${caseLabel}/expected/diagnostics/${d}: unexpected fields: [${extra.join(", ")}]`);
            }
          }
        }
      }

      if (suite === "numeric") {
        const inp = caseObj["input"];
        if (isRecord(inp) && Object.hasOwn(inp, "jsonNumber")) {
          const num = inp["jsonNumber"];
          if (typeof num !== "number" || !Number.isFinite(num)) {
            errors.push(`${caseLabel}/input/jsonNumber: must be a finite IEEE 754 binary64 number`);
          } else if (caseId === "num-float-negative-zero" && !Object.is(num, -0)) {
            errors.push(`${caseLabel}/input/jsonNumber: expected negative zero (-0.0) preserving IEEE 754 sign bit`);
          }
        }
      }

      if (suite === "errors") {
        validateErrorsSuiteCase(caseObj, caseLabel, errors);
      }
    }
  }

  return { caseCount, knownCases };
}
