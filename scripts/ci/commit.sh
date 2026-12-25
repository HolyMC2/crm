#!/usr/bin/env bash
# What only this repo knows to check before a commit exists: Semgrep on the lines it adds and the
# specs that read the source (look ratchets, translations, routes). devflow's commit gate runs it on
# a clean clone of the commit, beside pre-commit and check_slop.py; scripts/ci/local.sh runs the
# whole of both when the lane lands.
#
#   scripts/ci/commit.sh <base>
set -uo pipefail

base=${1:?usage: commit.sh <base>}
tools=${DEVFLOW_TOOLS:-$HOME/.local/share/devflow}
cache=${CRM_CI_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/muelle-ci-local/crm}
changed=$(git diff --name-only "$base" HEAD)
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT

semgrep_added() {
	[ -f "$tools/semgrep_added.py" ] || return 0
	local rules version
	rules=$cache/sg-$(grep -E 'semgrep-rules\.git' .github/workflows/linters.yml | sha256sum | cut -c1-16)
	version=$(grep -o 'semgrep==[0-9.]*' .github/workflows/linters.yml | head -1)
	python3 "$tools/semgrep_added.py" --base "$base" --version "${version#semgrep==}" \
		--config "$rules/frappe-semgrep-rules/rules" --config "$rules/semgrep-registry-rules/python/lang/correctness"
}

source_specs() {
	grep -qE '^(frontend/(src|tests/unit)/|crm/locale/)' <<<"$changed" || return 0
	local lock_key modules kept
	lock_key=$(sha256sum frontend/yarn.lock | cut -c1-16)
	modules=$cache/node_modules-$lock_key
	[ -d "$modules" ] || { echo "specs: no node_modules for this yarn.lock yet: the first land installs them"; return 0; }
	local -a specs=(
		tests/unit/guards.test.js
		tests/unit/muelleUi.test.js
		tests/unit/spanishCatalog.test.js
		tests/unit/translationCollisions.test.js
		tests/unit/nav.test.js
	)
	local -a cmd=(./node_modules/.bin/vitest run --no-color --reporter=dot --pool=threads --maxWorkers=3 "${specs[@]}")
	if unshare --user --map-root-user --mount true 2>/dev/null; then
		kept=$cache/vitest-$lock_key
		mkdir -p "$kept/tree" "$kept/modules"
		local made_nm=0 rc=0
		if [ ! -d frontend/node_modules ]; then
			mkdir -p frontend/node_modules
			made_nm=1
		fi
		# shellcheck disable=SC2016
		CRM_VITEST_CACHE="$kept/modules" unshare --user --map-root-user --mount \
			bash -c 'mount --bind "$1" "$2" && { [ "$3" -eq 0 ] || mount --bind "$4" "$2/frontend/node_modules"; } && cd "$2/frontend" && shift 4 && exec "$@"' \
			_ "$PWD" "$kept/tree" "$made_nm" "$modules" "${cmd[@]}" || rc=$?
		[ "$made_nm" -eq 1 ] && rmdir frontend/node_modules 2>/dev/null || true
		return "$rc"
	fi
	if [ ! -d frontend/node_modules ]; then
		cp -al "$modules" frontend/node_modules 2>/dev/null || {
			rm -rf frontend/node_modules
			ln -s "$modules" frontend/node_modules
		}
	fi
	(cd frontend && "${cmd[@]}")
}

semgrep_added >"$logs/semgrep" 2>&1 & first=$!
source_specs >"$logs/specs" 2>&1 & second=$!
red=0
wait "$first"; rc=$?
[ "$rc" -eq 1 ] && { cat "$logs/semgrep"; red=1; }
wait "$second" || { grep -vE '^\s*$|^·+$' "$logs/specs" | tail -n 45; red=1; }
exit "$red"
