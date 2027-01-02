import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import {
  CATALOGS_DIR,
  CATALOG_SCHEMA_ID,
  PAYLOADS_DIR,
  PAYLOAD_SCHEMA_ID,
  isRecord,
  loadJson,
  rel,
} from "./errors.js";
import { type SchemaRegistry, validateAgainstSchema } from "./schemas.js";

const RTL_SCRIPTS = new Set([
  "Adlm", "Arab", "Armi", "Avst", "Chrs", "Cprt", "Elym", "Hatr",
  "Hebr", "Hung", "Khar", "Lydi", "Mand", "Mani", "Mend", "Merc",
  "Mero", "Narb", "Nbat", "Nkoo", "Orkh", "Palm", "Phli", "Phlp",
  "Phnx", "Prti", "Rohg", "Samr", "Sarb", "Sogd", "Sogo", "Syrc",
  "Thaa", "Yezi",
]);

const RTL_LANGUAGES = new Set([
  "ar", "arc", "dv", "fa", "he", "khw", "ks", "ku", "ps", "sd", "ug", "ur", "yi",
]);

const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  iw: "he",
  in: "id",
  ji: "yi",
  jw: "jv",
  mo: "ro",
};

const LOCALE_PATTERN =
  /^([a-z]{2,3})(?:-([A-Z][a-z]{3}))?(?:-([A-Z]{2}|[0-9]{3}))?((?:-(?:[a-z0-9]{5,8}|[0-9][a-z0-9]{3}))*)$/;

function collectJsonFiles(rootDir: string): string[] {
  if (!existsSync(rootDir)) {
    return [];
  }
  const results: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir).sort()) {
      const full = path.join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile() && entry.endsWith(".json")) {
        results.push(full);
      }
    }
  };
  walk(rootDir);
  return results.sort();
}

export function normalizeLocaleTag(tag: string): string {
  const parts = tag.replaceAll("_", "-").split("-");
  const lang = (parts[0] ?? "").toLowerCase();
  parts[0] = LANGUAGE_ALIASES[lang] ?? lang;
  return parts.join("-");
}

export function resolveDirection(
  canonicalTag: string,
  directionOverrides?: Readonly<Record<string, "ltr" | "rtl">>,
): "ltr" | "rtl" {
  const override = directionOverrides?.[canonicalTag];
  if (override === "ltr" || override === "rtl") {
    return override;
  }

  const match = LOCALE_PATTERN.exec(canonicalTag);
  if (!match) {
    return "ltr";
  }

  const language = match[1];
  const script = match[2];
  if (script !== undefined) {
    return RTL_SCRIPTS.has(script) ? "rtl" : "ltr";
  }
  return language !== undefined && RTL_LANGUAGES.has(language) ? "rtl" : "ltr";
}

export function validateCatalogFixtures(registry: SchemaRegistry, errors: string[]): number {
  const files = collectJsonFiles(CATALOGS_DIR);
  if (files.length === 0) {
    errors.push(`${rel(CATALOGS_DIR)}: no catalog fixtures found`);
    return 0;
  }

  for (const filePath of files) {
    const loaded = loadJson(filePath, errors);
    if (!loaded.ok) {
      continue;
    }
    validateAgainstSchema(registry, CATALOG_SCHEMA_ID, loaded.value, rel(filePath), errors);
  }
  return files.length;
}

/**
 * Validate payload semantic invariants from SPECIFICATION.md §3.5 and §4.2.
 *
 * Always checks structural consistency:
 * - Normalized `availableLocales[].code` uniqueness (DUPLICATE_LOCALE).
 * - If active `locale` appears in `availableLocales`, its direction matches top-level `direction`.
 *
 * Algorithmic direction checks against default script/language tables run ONLY when
 * `directionOverrides` is explicitly provided, because SPECIFICATION.md §4.1 allows
 * application-level overrides to take precedence over defaults.
 */
export function validatePayloadSemantics(
  data: Record<string, unknown>,
  label: string,
  errors: string[],
  directionOverrides?: Readonly<Record<string, "ltr" | "rtl">>,
): void {
  const available = data["availableLocales"];
  if (!Array.isArray(available)) {
    return;
  }

  const seenCodes = new Map<string, string>();
  for (let i = 0; i < available.length; i++) {
    const entry = available[i];
    if (!isRecord(entry)) {
      continue;
    }
    const code = entry["code"];
    const direction = entry["direction"];
    if (typeof code !== "string" || typeof direction !== "string") {
      continue;
    }

    const canonical = normalizeLocaleTag(code);
    if (seenCodes.has(canonical)) {
      errors.push(`${label}:/availableLocales/${i}/code: duplicate canonical locale '${canonical}' (DUPLICATE_LOCALE)`);
    }
    seenCodes.set(canonical, direction);

    if (directionOverrides !== undefined) {
      const expectedDir = resolveDirection(canonical, directionOverrides);
      if (direction !== expectedDir) {
        errors.push(
          `${label}:/availableLocales/${i}/direction: '${canonical}' has direction '${direction}', expected '${expectedDir}'`,
        );
      }
    }
  }

  const activeLocale = data["locale"];
  const activeDirection = data["direction"];
  if (typeof activeLocale === "string" && typeof activeDirection === "string") {
    const canonicalActive = normalizeLocaleTag(activeLocale);
    if (directionOverrides !== undefined) {
      const expectedActiveDir = resolveDirection(canonicalActive, directionOverrides);
      if (activeDirection !== expectedActiveDir) {
        errors.push(
          `${label}:/direction: '${canonicalActive}' has direction '${activeDirection}', expected '${expectedActiveDir}'`,
        );
      }
    }
    const entryDir = seenCodes.get(canonicalActive);
    if (entryDir !== undefined && entryDir !== activeDirection) {
      errors.push(
        `${label}:/direction: active locale '${canonicalActive}' direction '${activeDirection}' disagrees with availableLocales entry '${entryDir}'`,
      );
    }
  }
}

export function validatePayloadFixtures(registry: SchemaRegistry, errors: string[]): number {
  const files = collectJsonFiles(PAYLOADS_DIR);
  if (files.length === 0) {
    errors.push(`${rel(PAYLOADS_DIR)}: no payload fixtures found`);
    return 0;
  }

  for (const filePath of files) {
    const loaded = loadJson(filePath, errors);
    if (!loaded.ok) {
      continue;
    }
    if (validateAgainstSchema(registry, PAYLOAD_SCHEMA_ID, loaded.value, rel(filePath), errors)) {
      if (isRecord(loaded.value)) {
        validatePayloadSemantics(loaded.value, rel(filePath), errors);
      }
    }
  }
  return files.length;
}
