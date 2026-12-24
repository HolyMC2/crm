#!/usr/bin/env bash
# crm's CI on this workstation: the jobs of the GitHub workflows, on a clean clone of HEAD.
# devflow's land gate for crm runs it (repos.toml [repos.crm] ci_local); docs/CI.md «Local gate».
#
#   scripts/ci/local.sh [--fast | --native | --nightly]
#
#   (default)  fast tier, then the native tier when changed_scope.py says the change needs it
#   --fast     fast tier only
#   --native   fast tier, then every native job whatever the scope says
#   --nightly  --native against the last nightly that was green, and its verdict kept for later runs
#
# Fast tier, ~4 min: the Changed scope classification, the native runner self-tests, Undefined names
# (ruff), Frontend (yarn install --frozen-lockfile, ESLint, Oxlint, Production Build with its verify
# scripts, Unit Tests & Coverage), Pre-commit Checks (--all-files) and Semgrep Rules (diff-aware
# against the base).
# Native tier, its jobs side by side, each on its own disposable Docker stack through
# scripts/ci/run-integration.sh: Tests (fresh install), Upgrade base -> candidate and Shell APIs, on
# the image the shops run (CRM_CI_IMAGE=production: on it even before the nightly passed). It starts after the fast tier: beside it, on a busy
# workstation, the unit tests' 5 s timeouts ran out (2026-11-22). Every test runs once:
#   Tests       the whole suite in $CRM_CI_SHARDS shards, each on its own copy of the site
#               (parallel_tests.py), or the test modules the change can reach (reach.py): those that
#               ran a function it changed, by what each run records. A change that only edits
#               translations runs the test modules that name their text (changed_scope.py).
#   Shell APIs  its modules are part of that suite: the job runs alone only when Tests does not (a
#               change to the contracts registry).
#   Upgrade     migrates and verifies. Skipped when the change holds nothing migrate applies. Its own
#               run of the suite, on the upgraded site, is the nightly's and --native's: in the 67
#               native runs of 2026-12-11 to 12-23 no red was ever its alone.
# A test that skips on that site and is not on skipped_tests.toml is red.
# The installed site is kept by what an install applies (schema_key_for): only a change to that
# installs one again.
#
# --nightly (devflow-crm-nightly.timer, on doco-dev's head) catches what those skips missed. After the
# jobs it runs the tests of skipped_tests.toml on a full-retail lease of mainline. It
# writes its verdict to last-full.json in the cache folder; the runs after a red one print it.
# It runs on production's image, downloads it when a roll brought a new one, installs its sites and records
# what each module runs on them; green, the landings move to it.
#
# The base is $DEVFLOW_CI_BASE (devflow sets it to the merge base with doco-dev), else the merge
# base with origin/doco-dev. Committed code only: uncommitted changes are not in the clone.
# Logs stay in .ci-local/<sha>-<pid>/ (gitignored). The clones, venvs, node_modules and builds go to
# $CRM_CI_SCRATCH (default $TMPDIR, else /tmp: a tmpfs on the workstation, so a run writes its
# gigabytes to RAM, not the NVMe); .ci-local/<sha>-<pid>/trees links there; all removed when the run ends.
set -uo pipefail

usage() { sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
want=auto
nightly=""
case "${1:-}" in
	"") ;;
	--fast) want=never ;;
	--native) want=always ;;
	--nightly) want=always nightly=1 ;;
	*) usage ;;
esac

repo=$(git rev-parse --show-toplevel) || exit 2
cd "$repo"
sha=$(git rev-parse HEAD)
cache_root=${CRM_CI_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/muelle-ci-local/crm}
mkdir -p "$cache_root"
last_full="$cache_root/last-full.json"
tools=${DEVFLOW_TOOLS:-$HOME/.local/share/devflow}
# The image the shops run, every app in it but crm as they run it. devflow's gate_image.py names it: the
# newest the nightly passed on, or the one scripts/ci/image.json records while that is newer; the first lines
# say which, and why when it is not production's (docs/CI.md «The CI image is prod's»).
crm_image=$(git show "$sha:scripts/ci/image.json" | python3 scripts/ci/ci_image.py image /dev/stdin)
image_from=""
if [[ -n "${CRM_CI_IMAGE:-}" && "$CRM_CI_IMAGE" != production ]]; then
	crm_image=$CRM_CI_IMAGE
elif [ -f "$tools/gate_image.py" ]; then
	pick=(python3 "$tools/gate_image.py" pick crm --pin "$crm_image")
	landings=$("${pick[@]}" 2>/dev/null)
	if [ -n "$nightly" ]; then pick+=(--night); elif [ "${CRM_CI_IMAGE:-}" = production ]; then pick+=(--production); fi
	crm_image=$("${pick[@]}") || { echo "local ci: devflow's gate_image.py could not name an image" >&2; exit 2; }
	image_from=production
else
	echo "image: the one of scripts/ci/image.json (devflow's gate_image.py is not installed)" >&2
fi
if [ -n "$nightly" ]; then
	# The last green nightly, so the upgrade covers every lane landed since; the first time, a day back.
	base=$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["green"])' "$last_full" 2>/dev/null)
	git merge-base --is-ancestor "${base:-none}" HEAD 2>/dev/null ||
		base=$(git rev-list -1 --first-parent --before="24 hours ago" HEAD)
	if [ "$base" = "$sha" ]; then
		if [ "$crm_image" = "${landings:-$crm_image}" ]; then
			echo "local ci: nothing landed since the last green nightly (${sha:0:12})"
			exit 0
		fi
		base=$(git rev-parse HEAD^)  # production moved: the whole gate on its image, and the upgrade of the last lane
	fi
	DEVFLOW_CI_BASE=$base
fi
base=${DEVFLOW_CI_BASE:-$(git merge-base origin/doco-dev HEAD)} || { echo "local ci: no merge base with origin/doco-dev" >&2; exit 2; }
base=$(git rev-parse --verify "$base^{commit}") || exit 2
common=$(git rev-parse --path-format=absolute --git-common-dir)
# Pins come from the commit under test, not the working tree.
ruff_pin=$(git show "$sha:.github/workflows/server-tests.yml" | grep -o 'ruff==[0-9.]*' | head -1)
semgrep_pin=$(git show "$sha:.github/workflows/linters.yml" | grep -o 'semgrep==[0-9.]*' | head -1)
for v in crm_image ruff_pin semgrep_pin; do
	[ -n "${!v}" ] || { echo "local ci: could not read $v from the workflow files; the script and the workflows drifted apart" >&2; exit 2; }
done

work="$repo/.ci-local"
run="$work/${sha:0:12}-$$"
logs="$run/logs"
mkdir -p "$logs"
find "$work" -mindepth 1 -maxdepth 1 -type d -mtime +2 -exec rm -rf {} + 2>/dev/null
scratch_root=${CRM_CI_SCRATCH:-${TMPDIR:-/tmp}}
find "$cache_root" -mindepth 1 -maxdepth 1 -type d -name 'vitest-*' -mtime +30 -exec rm -rf {} + 2>/dev/null
find "$scratch_root" -mindepth 1 -maxdepth 1 -type d -name 'crm-ci-*' -user "$(id -u)" -mmin +360 \
	-exec rm -rf {} + 2>/dev/null
scratch=$(mktemp -d "$scratch_root/crm-ci-${sha:0:12}-XXXXXX") || { echo "local ci: cannot write $scratch_root" >&2; exit 2; }
mkdir -p "$scratch/trees" && ln -s "$scratch/trees" "$run/trees" || exit 2
failed=()
native_pids=()

keep_verdict() {  # the nightly's verdict: green is the last sha that passed, the next one's base
	python3 - "$last_full" "$sha" "$logs" "$1" "${failed[@]}" <<'PY'
import json, os, sys, time
path, sha, logs, rc, *failed = sys.argv[1:]
try:
	green = json.load(open(path)).get("green", "")
except (OSError, ValueError):
	green = ""
red = rc != "0"
verdict = {"sha": sha, "at": time.strftime("%Y-%m-%d %H:%M %Z"), "failed": failed if red else [],
	"red": red, "logs": logs, "green": green if red else sha}
with open(path + ".new", "w") as fh:
	json.dump(verdict, fh, indent=1)
os.replace(path + ".new", path)
PY
}

cleanup() {
	local rc=$?
	trap - EXIT INT TERM
	[ -n "$nightly" ] && [ "$rc" -le 1 ] && keep_verdict "$rc"
	[ "${#native_pids[@]}" -gt 0 ] && kill -TERM "${native_pids[@]}" 2>/dev/null
	wait 2>/dev/null
	rm -rf "$scratch" "$run/trees"
}
trap cleanup EXIT
trap 'exit 143' INT TERM

clone() {  # clone <dir> <rev>: a checkout of rev sharing this repo's objects
	git clone --quiet --shared --no-checkout "$common" "$1" && git -C "$1" checkout --quiet --detach "$2"
}

show_failure() {  # show_failure <log>
	echo "  --- last lines of $1"
	sed 's/\x1b\[[0-9;]*m//g' "$1" | tail -n 60 | sed 's/^/  | /'
}

step() {  # step <name> <command...>: run in the fast tree, log to logs/<name>.log
	step_in "$fast" "$@"
}

step_in() {  # step_in <tree> <name> <command...>
	local tree=$1 name=$2 t0=$SECONDS rc
	shift 2
	(cd "$tree" && "$@") > "$logs/$name.log" 2>&1
	rc=$?
	if [ "$rc" -eq 0 ]; then
		printf '  ok    %-20s %4ss\n' "$name" "$((SECONDS - t0))"
	else
		printf '  FAIL  %-20s %4ss rc=%s\n' "$name" "$((SECONDS - t0))" "$rc"
		show_failure "$logs/$name.log"
		failed+=("$name")
	fi
	return "$rc"
}

ensure_venv() {  # ensure_venv <pkg...>: cached Python 3.14 venv with pyyaml and requested packages
	local key venv
	key=$(printf '%s\n' "py314" "pyyaml" "$@" | sha256sum | cut -c1-16)
	venv="$cache_root/venv-$key"
	if [ ! -f "$venv/.ready" ]; then
		(
			flock 9
			if [ ! -f "$venv/.ready" ]; then
				rm -rf "$venv"
				uv venv --quiet --python 3.14 "$venv" && uv pip install --quiet --python "$venv/bin/python" pyyaml "$@" &&
					touch "$venv/.ready" || { rm -rf "$venv"; exit 2; }
			fi
		) 9>>"$cache_root/.venv.lock" || return 2
	fi
	printf '%s\n' "$venv"
}

ci_step() {  # ci_step <workflow> <step name> [packages...]: the step's run script, via devflow's ci_step.py
	local workflow=$1 name=$2 venv
	shift 2
	venv=$(ensure_venv "$@") || return 2
	PATH="$venv/bin:$PATH" VIRTUAL_ENV="$venv" PYTHONDONTWRITEBYTECODE=1 \
		"$venv/bin/python" "$tools/ci_step.py" ".github/workflows/$workflow" "$name"
}

echo "local ci: crm ${sha:0:12} against base ${base:0:12} (logs $logs)"
if [ -z "$nightly" ] && [ -f "$last_full" ]; then
	python3 - "$last_full" <<'PY' || true
import json, sys
v = json.load(open(sys.argv[1]))
if v["red"]:
	print(f"  note: the last nightly ({v['sha'][:12]}, {v['at']}) was RED: {' '.join(v['failed'])}; logs {v['logs']}")
PY
fi
fast="$run/trees/fast"
clone "$fast" "$sha" || exit 2

sites_of() {  # sites_of <image>: the folder of the sites kept for it, and of what the tests ran on them
	local id
	id=$(docker image inspect --format '{{.Id}}' "$1" 2>/dev/null | sed 's/^sha256://' | cut -c1-16)
	[ -n "$id" ] || return 1
	mkdir -p "$cache_root/sites-$id/reach"
	touch "$cache_root/sites-$id"
	echo "$cache_root/sites-$id"
}
step changed-scope python3 scripts/ci/changed_scope.py --base "$base" --github-output "$run/scope.out" \
	--reach "$(sites_of "$crm_image")/reach"
server=$(sed -n 's/^server=//p' "$run/scope.out" 2>/dev/null)
shell=$(sed -n 's/^shell=//p' "$run/scope.out" 2>/dev/null)
modules=$(sed -n 's/^modules=//p' "$run/scope.out" 2>/dev/null)
migration_suite=$(sed -n 's/^migration_suite=//p' "$run/scope.out" 2>/dev/null)
test_modules=$(sed -n 's/^test_modules=//p' "$run/scope.out" 2>/dev/null)
imports=$(sed -n 's/^imports=//p' "$run/scope.out" 2>/dev/null)
echo "  scope: $(sed -n 's/^reason=//p' "$run/scope.out" 2>/dev/null)"

need_front=true
if [ "$want" != always ] && [ "$base" != "$sha" ]; then
	if ! git diff --name-only "$base" "$sha" | grep -qE '^(frontend/|package\.json$|yarn\.lock$|scripts/ci/local\.sh$|\.github/workflows/frontend-tests\.yml$)'; then
		need_front=false
	fi
fi

# Cache frontend/node_modules by yarn.lock hash; hardlink (cp -al) into the clean clone so
# realpaths stay inside the clone (Vite server.fs.allow) with near-zero copy cost.
if [ "$need_front" = true ]; then
	lock_key=$(sha256sum "$fast/frontend/yarn.lock" | cut -c1-16)
	nm_cache="$cache_root/nm-$lock_key/node_modules"
	if [ ! -d "$nm_cache" ]; then
		step yarn-install ci_step frontend-tests.yml "Install dependencies"
		if [ -d "$fast/frontend/node_modules" ]; then
			(
				flock 9
				if [ ! -d "$nm_cache" ]; then
					mkdir -p "$(dirname "$nm_cache")"
					cp -a "$fast/frontend/node_modules" "$nm_cache.$$" && mv "$nm_cache.$$" "$nm_cache" || rm -rf "$nm_cache.$$"
				fi
			) 9>>"$cache_root/.nm.lock"
		fi
	else
		t0=$SECONDS
		if [ "$(stat -c %d "$nm_cache" 2>/dev/null)" = "$(stat -c %d "$fast/frontend" 2>/dev/null)" ]; then
			cp -al "$nm_cache" "$fast/frontend/node_modules"
		else
			cp -a --reflink=auto "$nm_cache" "$fast/frontend/node_modules"
		fi
		printf '  ok    %-20s %4ss\n' "yarn-install" "$((SECONDS - t0))"
	fi
fi

# Cache Semgrep rules permanently by the pinned SHAs in linters.yml (both frappe-semgrep-rules
# and semgrep-registry-rules are fetched at immutable commit SHAs).
sg_key=$(grep -E 'semgrep-rules\.git' "$fast/.github/workflows/linters.yml" | sha256sum | cut -c1-16)
sg_cache="$cache_root/sg-$sg_key"
if [ ! -d "$sg_cache/frappe-semgrep-rules/rules" ] || [ ! -d "$sg_cache/semgrep-registry-rules/python/lang/correctness" ]; then
	step semgrep-rules ci_step linters.yml "Download Semgrep rules"
	if [ -d "$fast/frappe-semgrep-rules/rules" ] && [ -d "$fast/semgrep-registry-rules/python/lang/correctness" ]; then
		(
			flock 9
			if [ ! -d "$sg_cache/frappe-semgrep-rules/rules" ]; then
				rm -rf "$sg_cache.$$" && mkdir -p "$sg_cache.$$" &&
					cp -a "$fast/frappe-semgrep-rules" "$sg_cache.$$/frappe-semgrep-rules" &&
					cp -a "$fast/semgrep-registry-rules" "$sg_cache.$$/semgrep-registry-rules" &&
					rm -rf "$sg_cache" && mv "$sg_cache.$$" "$sg_cache" || rm -rf "$sg_cache.$$"
			fi
		) 9>>"$cache_root/.sg.lock"
	fi
else
	ln -s "$sg_cache/frappe-semgrep-rules" "$fast/frappe-semgrep-rules"
	ln -s "$sg_cache/semgrep-registry-rules" "$fast/semgrep-registry-rules"
fi

# Pre-commit runs before build (which rewrites auto-imports.d.ts); skip duplicate eslint hook when eslint runs alongside.
precommit_args=(--show-diff-on-failure --color=never)
if [ "$want" != always ] && [ "$base" != "$sha" ] &&
	! git diff --name-only "$base" "$sha" | grep -qE '^(\.pre-commit-config\.yaml|pyproject\.toml|ruff\.toml)$'; then
	precommit_args+=(--from-ref "$base" --to-ref "$sha")
else
	precommit_args+=(--all-files)
fi
if [ "$need_front" = true ]; then
	precommit_skip="eslint"
else
	precommit_skip="eslint"
fi

declare -A fast_name fast_start
fast_pids=()
start_fast() {
	local name=$1 tree=$2
	shift 2
	(cd "$tree" && "$@") > "$logs/$name.log" 2>&1 &
	fast_pids+=($!)
	fast_name[$!]=$name
	fast_start[$!]=$SECONDS
}

# vitest keeps the modules it compiled (frontend/vitest.config.js), and their path is part of the key,
# so every run mounts its clone on the same folder, in a mount namespace of its own: two gates at once
# do not see each other's. Where the host allows no such namespace the tests run without the cache.
# A spec that fails here and passes alone, and that the change does not edit, was broken by the host's
# load: devflow's vitest_gate.py records it as a flake and the gate goes on. The nightly takes no excuse.
suite=(yarn test:run)
if [ -z "$nightly" ] && [ -f "$tools/vitest_gate.py" ]; then
	suite=(python3 "$tools/vitest_gate.py" --repo crm --base "$base" -- yarn test:run)
fi
unit_tests() {
	local kept="$cache_root/vitest-$lock_key"
	mkdir -p "$kept/tree" "$kept/modules" || return 2
	if ! unshare --user --map-root-user --mount true 2>/dev/null; then
		(cd frontend && "${suite[@]}")
		return
	fi
	find "$kept/modules" -type f -mtime +7 -delete
	# The process inside expands these.
	# shellcheck disable=SC2016
	CRM_VITEST_CACHE="$kept/modules" unshare --user --map-root-user --mount \
		bash -c 'mount --bind "$1" "$2" && cd "$2/frontend" && shift 2 && exec "$@"' _ "$PWD" "$kept/tree" "${suite[@]}"
}
semgrep_run() { SEMGREP_BASELINE_REF="$base" ci_step linters.yml "Run Semgrep rules" "$semgrep_pin"; }
start_fast ci-selftest "$fast" python3 -m unittest discover -s scripts/ci -p 'test_*.py'
start_fast performance-contract "$fast/scripts/performance" python3 -m unittest test_performance
start_fast test-runs "$fast" python3 scripts/ci/check_test_runs.py
start_fast undefined-names "$fast" ci_step server-tests.yml "Check for undefined names" "$ruff_pin"
start_fast pre-commit "$fast" env SKIP="$precommit_skip" uvx --quiet --from pre-commit==4.3.0 pre-commit run "${precommit_args[@]}"
start_fast semgrep "$fast" semgrep_run
start_fast slop "$fast" python3 scripts/ci/check_slop.py "$base"

if [ "$need_front" = true ]; then
	# Give build its own clone so its auto-imports.d.ts write never races with eslint/pre-commit.
	build_tree="$run/trees/build"
	clone "$build_tree" "$sha" || exit 2
	cp -al "$fast/frontend/node_modules" "$build_tree/frontend/node_modules" 2>/dev/null || ln -s "$fast/frontend/node_modules" "$build_tree/frontend/node_modules"
	run_eslint() {
		if [ "$want" != always ] && [ "$base" != "$sha" ] &&
			! git diff --name-only "$base" "$sha" | grep -qE '^frontend/(\.eslintrc.*|eslint\.config\..*|yarn\.lock|package\.json)$'; then
			mapfile -t changed_es < <(git diff --name-only --diff-filter=ACMR "$base" "$sha" -- 'frontend/src/*.js' 'frontend/src/*.ts' 'frontend/src/*.vue' 'frontend/src/**/*.js' 'frontend/src/**/*.ts' 'frontend/src/**/*.vue' | sed 's|^frontend/||')
			if [ "${#changed_es[@]}" -eq 0 ]; then
				echo "eslint: no frontend/src JS/TS/Vue files changed"
				return 0
			fi
			(cd frontend && npx eslint "${changed_es[@]}")
		else
			ci_step frontend-tests.yml "ESLint"
		fi
	}
	start_fast eslint "$fast" run_eslint
	start_fast oxlint "$fast" ci_step frontend-tests.yml "Oxlint"
	start_fast build "$build_tree" ci_step frontend-tests.yml "Build frontend"
	start_fast unit-tests "$fast" unit_tests
fi

left=("${fast_pids[@]}")
while [ "${#left[@]}" -gt 0 ]; do
	wait -n -p pid "${left[@]}"
	rc=$?
	mapfile -t left < <(printf '%s\n' "${left[@]}" | grep -vx "$pid")
	name=${fast_name[$pid]}
	if [ "$rc" -eq 0 ]; then
		printf '  ok    %-20s %4ss\n' "$name" "$((SECONDS - fast_start[$pid]))"
	else
		printf '  FAIL  %-20s %4ss rc=%s\n' "$name" "$((SECONDS - fast_start[$pid]))" "$rc"
		show_failure "$logs/$name.log"
		failed+=("$name")
	fi
done
rm -rf "$fast" "$run/trees/build"

if [ "${#failed[@]}" -gt 0 ]; then
	echo "local ci: RED, ${#failed[@]} fast check(s) failed: ${failed[*]} (the native tier did not run)"
	exit 1
fi

case "$want" in
	never) server=false; shell=false ;;
	always) server=true; shell=true; migration_suite=true; test_modules="" ;;
esac
if [ "$server" = true ] && [ "$shell" = true ]; then  # Tests runs every module on the same site, the shell's too
	shell=false
	if [ -n "$test_modules" ]; then test_modules=$(tr ' ' '\n' <<<"$test_modules $modules" | sort -u | paste -sd' '); fi
	echo "  fold  shell-apis           its $(wc -w <<<"$modules") module(s) run in tests, on the same image and site"
fi
if [ "$server" != true ] && [ "$shell" != true ]; then
	echo "local ci: green (fast tier; the change needs no native job)"
	exit 0
fi

# The native tier: the image, then run-integration.sh per job.
docker image inspect "$crm_image" >/dev/null 2>&1 || docker pull -q "$crm_image" >/dev/null || {
	echo "local ci: cannot pull $crm_image (docker login ghcr.io with a read:packages token)" >&2; exit 1; }

schema_key_for() {
	python3 - "$1" <<'PY'
import hashlib, subprocess, sys
rev = sys.argv[1]
lines = subprocess.run(["git", "ls-tree", "-r", rev], check=True, capture_output=True, text=True).stdout.splitlines()
h = hashlib.sha256()
for line in sorted(lines):
	meta, p = line.split("\t", 1)
	blob = meta.split()[2]
	if (
		p in {"crm/hooks.py", "crm/patches.txt", "crm/modules.txt", "pyproject.toml", "scripts/ci/site-setup.py", "scripts/ci/inside-container.sh"}
		or p.startswith(("crm/patches/", "crm/fixtures/", "crm/install"))
		or (p.startswith("crm/") and "/doctype/" in p and p.endswith(".json"))
	):
		h.update(f"{p}\0{blob}\0".encode())
print(h.hexdigest()[:16])
PY
}
crm_schema_key=$(schema_key_for "$sha")
crm_base_schema_key=$(schema_key_for "$base")
find "$cache_root" -mindepth 1 -maxdepth 1 -type d -name 'sites-*' -mtime +10 -exec rm -rf {} + 2>/dev/null
# The nightly records every module again: without one for four days, everything runs.
find "$cache_root"/sites-*/reach -type f -name '*.json' -mtime +3 -delete 2>/dev/null

declare -A job_name job_start
native() {  # native <job> <mode> [modules]: a clean tree, then CI's runner in it, in the background
	local job=$1 mode=$2 mods=${3:-} tree="$run/trees/$1" suite=false sites reach=""
	sites=$(sites_of "$crm_image")
	[ "$want" = always ] && suite=true
	# What each module runs is recorded on the site a landing uses, not on the upgraded one.
	[ "$mode" = migration ] || reach=/cache/reach
	{
		clone "$tree" "$sha" &&
			if [ "$mode" = migration ]; then clone "$tree/.ci-base/crm" "$base"; fi &&
			cd "$tree" &&
			CRM_CI_IMAGE=$crm_image CRM_CI_IMAGE_FROM=$image_from CRM_CI_MODE=$mode CRM_CI_MODULES=$mods GITHUB_RUN_ID="local-$job" \
				CRM_CI_MIGRATION_SUITE=$suite \
				CRM_CI_SHARDS=${CRM_CI_SHARDS:-6} \
				CRM_CI_SHELL_SHARDS=${CRM_CI_SHELL_SHARDS:-4} \
				CRM_CI_CACHE_DIR=$sites CRM_CI_REACH_DIR=$reach CRM_CI_IMPORTS=$imports \
				CRM_CI_SCHEMA_KEY=$crm_schema_key \
				CRM_CI_BASE_SCHEMA_KEY=$crm_base_schema_key \
				exec scripts/ci/run-integration.sh
	} > "$logs/$job.log" 2>&1 &
	native_pids+=($!)
	job_name[$!]=$job
	job_start[$!]=$SECONDS
}

if [ "$server" = true ]; then
	native tests tests "$test_modules" # server-tests.yml «Tests (supported Frappe 16 image)»
	if [ "$migration_suite" = false ]; then
		echo "  skip  migration            the change holds nothing migrate applies (the nightly upgrades)"
	else
		native migration migration # migration-test.yml «Upgrade base branch -> PR»
	fi
fi
if [ "$shell" = true ]; then
	native shell-apis shell "$modules"   # server-tests.yml «Shell APIs (ERPNext + doco image)»
fi
echo "  native: ${#native_pids[@]} job(s) side by side: ${job_name[*]}"
left=("${native_pids[@]}")
while [ "${#left[@]}" -gt 0 ]; do
	wait -n -p pid "${left[@]}"
	rc=$?
	mapfile -t left < <(printf '%s\n' "${left[@]}" | grep -vx "$pid")
	job=${job_name[$pid]}
	log="$logs/$job.log"
	summary=$(sed 's/\x1b\[[0-9;]*m//g' "$log" | awk '
		/^Ran [0-9]+ tests? in/ { tests += $2; runs++ }
		/^FAILED/ { failed++ }
		END { if (runs) printf "%d tests in %d run(s)%s", tests, runs, failed ? ", " failed " FAILED" : "" }')
	if [ "$rc" -eq 0 ]; then
		printf '  ok    %-20s %4ss %s\n' "$job" "$((SECONDS - job_start[$pid]))" "$summary"
	else
		printf '  FAIL  %-20s %4ss rc=%s %s\n' "$job" "$((SECONDS - job_start[$pid]))" "$rc" "$summary"
		# The tests that failed, by name: the last lines below may hold only what passed after them.
		sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -E '^ *(FAIL|ERROR):? +(test|setUp|tearDown)' | sort -u | head -n 40 | sed 's/^ */  | /'
		show_failure "$log"
		failed+=("$job")
	fi
done
native_pids=()
if [ -n "$nightly" ]; then
	if [ -n "$image_from" ]; then  # green, the landings move to this image; red, they say why not
		red=()
		for job in "${failed[@]}"; do
			case "$job" in tests | migration | shell-apis) red+=(--failed "$job") ;; esac
		done
		python3 "$tools/gate_image.py" keep crm "$crm_image" --sha "$sha" --logs "$logs" "${red[@]}" | sed 's/^/  /'
	fi
	clone "$run/trees/lease" "$sha"
	step_in "$run/trees/lease" skipped-tests lane test mainline --mainline --profile full-retail --sites 4 --ttl 1h -- \
		'env/bin/python apps/crm/scripts/ci/skipped_tests.py --sites "$SITES"'
fi

if [ "${#failed[@]}" -gt 0 ]; then
	echo "local ci: RED, native job(s) failed: ${failed[*]}"
	exit 1
fi
echo "local ci: green (fast tier and native jobs)"
