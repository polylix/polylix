import { checkErrorCodeParity, parseSpecMetadata } from "./errors.js";
import { loadAndCheckSchemas } from "./schemas.js";
import { validateCatalogFixtures, validatePayloadFixtures } from "./fixtures.js";
import { validateCaseFiles } from "./cases.js";
import { validateReport } from "./reports.js";

function parseArgs(argv: string[]): { reportPath?: string } {
  let reportPath: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--validate-report") {
      const next = argv[i + 1];
      if (next === undefined || next.length === 0) {
        console.error("ERROR: --validate-report requires a file path argument.");
        process.exit(2);
      }
      reportPath = next;
      i++;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node dist/index.js [--validate-report <path>]");
      process.exit(0);
    } else {
      console.error(`ERROR: Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return { reportPath };
}

function main(): number {
  const { reportPath } = parseArgs(process.argv.slice(2));
  const errors: string[] = [];

  const registry = loadAndCheckSchemas(errors);
  const specMeta = parseSpecMetadata(errors);
  checkErrorCodeParity(registry.schemas, errors);

  const catalogCount = validateCatalogFixtures(registry, errors);
  const payloadCount = validatePayloadFixtures(registry, errors);
  const { caseCount, knownCases } = validateCaseFiles(registry, specMeta, errors);

  if (reportPath !== undefined) {
    validateReport(reportPath, registry, knownCases, specMeta, errors);
  }

  if (errors.length > 0) {
    for (const error of errors) {
      console.error(`ERROR: ${error}`);
    }
    console.error(`Specification validation failed with ${errors.length} error(s).`);
    return 1;
  }

  let summary =
    `Specification checks passed: ${registry.schemas.size} schemas, ` +
    `${catalogCount} catalogs, ${payloadCount} payloads, ${caseCount} cases.`;
  if (reportPath !== undefined) {
    summary += ` Report validated: ${reportPath.replaceAll("\\", "/")}.`;
  }
  console.log(summary);
  return 0;
}

process.exit(main());
