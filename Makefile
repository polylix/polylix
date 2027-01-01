.PHONY: help check check-structure check-spec check-json

PYTHON := $(shell if [ -x .venv/bin/python3 ]; then printf '%s' .venv/bin/python3; else printf '%s' python3; fi)

help:
	@printf "Available targets:\n"
	@printf "  make check            Run all repository foundation and specification checks\n"
	@printf "  make check-structure  Run scripts/check-repo.sh\n"
	@printf "  make check-spec       Validate Draft 2020-12 schemas, fixtures, and conformance cases\n"
	@printf "  make check-json       Validate JSON files in the repository\n"

check: check-structure check-spec

check-structure:
	@./scripts/check-repo.sh

check-spec:
	@$(PYTHON) scripts/validate-spec.py

check-json:
	@set -e; \
	for f in $$(find . -not -path './.git/*' -not -path './node_modules/*' -not -path './vendor/*' -not -path './target/*' -type f -name '*.json' | sort); do \
		if command -v jq >/dev/null 2>&1; then \
			jq empty "$$f"; \
		else \
			python3 -m json.tool "$$f" >/dev/null; \
		fi; \
		printf "OK: %s\n" "$$f"; \
	done
