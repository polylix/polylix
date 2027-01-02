import { readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { Ajv2020, type ValidateFunction } from "ajv/dist/2020.js";
import { SCHEMA_DIR, isRecord, loadJson, rel } from "./errors.js";

export interface SchemaRegistry {
  ajv: Ajv2020;
  schemas: Map<string, Record<string, unknown>>;
  validators: Map<string, ValidateFunction>;
}

/**
 * Create an offline Ajv Draft 2020-12 instance that refuses any external schema fetch.
 */
function createOfflineAjv(): Ajv2020 {
  return new Ajv2020({
    strict: true,
    strictRequired: false,
    strictTypes: false,
    allErrors: true,
    allowUnionTypes: true,
    validateSchema: true,
    loadSchema: async (uri: string) => {
      throw new Error(`Offline validator refused to fetch unknown schema URI: ${uri}`);
    },
  });
}

export function loadAndCheckSchemas(errors: string[]): SchemaRegistry {
  const ajv = createOfflineAjv();
  const schemas = new Map<string, Record<string, unknown>>();
  const validators = new Map<string, ValidateFunction>();

  if (!existsSync(SCHEMA_DIR)) {
    errors.push(`${rel(SCHEMA_DIR)}: schema directory missing`);
    return { ajv, schemas, validators };
  }

  const files = readdirSync(SCHEMA_DIR)
    .filter((name) => name.endsWith(".schema.json"))
    .sort()
    .map((name) => path.join(SCHEMA_DIR, name));

  if (files.length === 0) {
    errors.push(`${rel(SCHEMA_DIR)}: no *.schema.json files found`);
    return { ajv, schemas, validators };
  }

  // First pass: validate each schema against Draft 2020-12 meta-schema and register by $id.
  for (const filePath of files) {
    const loaded = loadJson(filePath, errors);
    if (!loaded.ok) {
      continue;
    }
    if (!isRecord(loaded.value)) {
      errors.push(`${rel(filePath)}: schema root must be a JSON object`);
      continue;
    }

    const schema = loaded.value;
    const schemaId = schema["$id"];
    if (typeof schemaId !== "string" || schemaId.length === 0) {
      errors.push(`${rel(filePath)}: missing non-empty '$id'`);
      continue;
    }

    const validMeta = ajv.validateSchema(schema);
    if (!validMeta) {
      for (const err of ajv.errors ?? []) {
        errors.push(`${rel(filePath)}:${err.instancePath || "/"}: invalid Draft 2020-12 schema: ${err.message ?? "unknown error"}`);
      }
      continue;
    }

    try {
      ajv.addSchema(schema, schemaId);
      schemas.set(schemaId, schema);
    } catch (err) {
      errors.push(`${rel(filePath)}: failed to register schema '${schemaId}': ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // Second pass: compile every registered schema offline so any missing/external $ref fails loudly.
  for (const [schemaId] of schemas) {
    try {
      const validate = ajv.getSchema(schemaId);
      if (validate === undefined) {
        errors.push(`${schemaId}: schema registered but could not be compiled`);
        continue;
      }
      validators.set(schemaId, validate);
    } catch (err) {
      errors.push(`${schemaId}: offline schema compilation failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { ajv, schemas, validators };
}

export function validateAgainstSchema(
  registry: SchemaRegistry,
  schemaId: string,
  instance: unknown,
  label: string,
  errors: string[],
): boolean {
  const validate = registry.validators.get(schemaId);
  if (validate === undefined) {
    errors.push(`${label}: required schema not compiled or missing: ${schemaId}`);
    return false;
  }

  const ok = validate(instance);
  if (ok) {
    return true;
  }

  for (const err of validate.errors ?? []) {
    const pointer = err.instancePath || "/";
    errors.push(`${label}:${pointer}: ${err.message ?? "validation failed"}`);
  }
  return false;
}
