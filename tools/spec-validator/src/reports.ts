import { REPORT_SCHEMA_ID, type SpecMetadata, isRecord, loadJson } from "./errors.js";
import { casePairKey } from "./cases.js";
import { type SchemaRegistry, validateAgainstSchema } from "./schemas.js";

/**
 * Validate a runner conformance report JSON file against conformance-report.schema.json
 * and cross-record semantic invariants. A valid report with failed > 0 succeeds (exit 0).
 */
export function validateReport(
  reportPath: string,
  registry: SchemaRegistry,
  knownCases: Set<string>,
  specMeta: SpecMetadata | null,
  errors: string[],
): void {
  const label = reportPath.replaceAll("\\", "/");
  const loaded = loadJson(reportPath, errors);
  if (!loaded.ok) {
    return;
  }

  if (!validateAgainstSchema(registry, REPORT_SCHEMA_ID, loaded.value, label, errors)) {
    return;
  }
  if (!isRecord(loaded.value)) {
    return;
  }

  const summary = loaded.value["summary"];
  const results = loaded.value["results"];
  const implementation = loaded.value["implementation"];
  if (!isRecord(summary) || !Array.isArray(results) || !isRecord(implementation)) {
    return;
  }

  if (specMeta !== null) {
    if (loaded.value["specVersion"] !== specMeta.specVersion) {
      errors.push(
        `${label}:/specVersion: expected ${JSON.stringify(specMeta.specVersion)}, got ${JSON.stringify(loaded.value["specVersion"])}`,
      );
    }
    if (implementation["cldrVersion"] !== specMeta.cldrVersion) {
      errors.push(
        `${label}:/implementation/cldrVersion: expected ${JSON.stringify(specMeta.cldrVersion)}, got ${JSON.stringify(implementation["cldrVersion"])}`,
      );
    }
  }

  const total = summary["total"] as number;
  const passed = summary["passed"] as number;
  const failed = summary["failed"] as number;
  const skipped = summary["skipped"] as number;

  if (passed + failed + skipped !== total) {
    errors.push(`${label}:/summary: passed (${passed}) + failed (${failed}) + skipped (${skipped}) != total (${total})`);
  }

  if (results.length !== total) {
    errors.push(`${label}:/results: expected ${total} result entries (summary.total), got ${results.length}`);
  }

  const actualCounts: Record<string, number> = { pass: 0, fail: 0, skip: 0 };
  const seenPairs = new Set<string>();

  for (let i = 0; i < results.length; i++) {
    const entry = results[i];
    if (!isRecord(entry)) {
      continue;
    }

    const entryLabel = `${label}:/results/${i}`;
    const suite = entry["suite"] as string;
    const id = entry["id"] as string;
    const status = entry["status"] as string;
    const durationMs = entry["durationMs"] as number;

    if (typeof durationMs !== "number" || !Number.isFinite(durationMs) || durationMs < 0) {
      errors.push(`${entryLabel}/durationMs: must be a finite number >= 0, got ${String(durationMs)}`);
    }

    const key = casePairKey(suite, id);
    if (seenPairs.has(key)) {
      errors.push(`${entryLabel}: duplicate result entry for (${suite}, ${id})`);
    }
    seenPairs.add(key);

    if (!knownCases.has(key)) {
      errors.push(`${entryLabel}: unknown case (${suite}, ${id}) not found in spec/cases/`);
    }

    actualCounts[status] = (actualCounts[status] ?? 0) + 1;
  }

  if (actualCounts["pass"] !== passed) {
    errors.push(`${label}:/summary/passed: expected ${actualCounts["pass"]} from results, got ${passed}`);
  }
  if (actualCounts["fail"] !== failed) {
    errors.push(`${label}:/summary/failed: expected ${actualCounts["fail"]} from results, got ${failed}`);
  }
  if (actualCounts["skip"] !== skipped) {
    errors.push(`${label}:/summary/skipped: expected ${actualCounts["skip"]} from results, got ${skipped}`);
  }
}
