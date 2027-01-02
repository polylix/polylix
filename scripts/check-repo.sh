#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

errors=0

fail() {
  printf 'ERROR: %s\n' "$1" >&2
  errors=$((errors + 1))
}

required_files=(
  ".editorconfig"
  ".gitattributes"
  ".gitignore"
  ".github/PULL_REQUEST_TEMPLATE.md"
  ".github/ISSUE_TEMPLATE/bug_report.yml"
  ".github/ISSUE_TEMPLATE/feature_request.yml"
  ".github/workflows/repo-check.yml"
  "CONTRIBUTING.md"
  "LICENSE"
  "Makefile"
  "README.md"
  "SECURITY.md"
  "package.json"
  "docs/decisions/0001-monorepo.md"
  "docs/decisions/0002-shared-specification.md"
  "spec/RUNNER_CONTRACT.md"
  "spec/schema/case-file.schema.json"
  "spec/schema/conformance-report.schema.json"
  "tools/spec-validator/package.json"
  "tools/spec-validator/package-lock.json"
  "tools/spec-validator/tsconfig.json"
  "tools/spec-validator/src/index.ts"
)

for file in "${required_files[@]}"; do
  if [[ ! -s "$file" ]]; then
    fail "Required file missing or empty: $file"
  fi
done

# Guard against misplaced manifests across package directories
if [[ -e "packages/php/Cargo.toml" || -e "packages/php/go.mod" ]]; then
  fail "Misplaced non-PHP manifest found in packages/php/"
fi
if [[ -e "packages/rust/composer.json" || -e "packages/rust/go.mod" ]]; then
  fail "Misplaced non-Rust manifest found in packages/rust/"
fi
if [[ -e "packages/go/composer.json" || -e "packages/go/Cargo.toml" ]]; then
  fail "Misplaced non-Go manifest found in packages/go/"
fi

# Validate JSON files
validate_json() {
  local file="$1"
  if command -v jq >/dev/null 2>&1; then
    jq empty "$file" >/dev/null 2>&1 || fail "Invalid JSON: $file"
  elif command -v python3 >/dev/null 2>&1; then
    python3 -m json.tool "$file" >/dev/null 2>&1 || fail "Invalid JSON: $file"
  else
    fail "No JSON validator available (install jq or python3)"
  fi
}

while IFS= read -r -d '' json_file; do
  validate_json "$json_file"
done < <(find . -not -path './.git/*' -not -path '*/node_modules/*' -not -path '*/dist/*' -not -path './vendor/*' -not -path './target/*' -type f -name '*.json' -print0)

# Validate shell script syntax
while IFS= read -r -d '' sh_file; do
  bash -n "$sh_file" || fail "Shell syntax error: $sh_file"
done < <(find ./scripts -type f -name '*.sh' -print0)

if (( errors > 0 )); then
  printf 'Repository check failed with %d error(s).\n' "$errors" >&2
  exit 1
fi

printf 'Repository foundation checks passed.\n'
