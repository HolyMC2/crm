#!/usr/bin/env bash
set -euo pipefail
# This container has only disposable volumes, on an internal network.
site=crm-integration.localhost
mode="${CRM_CI_MODE:-tests}"
case "$mode" in
  tests | shell) source_root=/candidate ;;
  migration) source_root=/candidate/.ci-base/crm ;;
  *) echo "Unknown CRM CI mode: $mode" >&2; exit 2 ;;
esac

# Each phase's start time, so a slow run shows where its minutes went.
phase() { echo "ci phase: $1 at $(date +%T)"; }

copy_crm() {
  test -f "$1/pyproject.toml" && test -f "$1/crm/hooks.py"
  env/bin/python /candidate/scripts/ci/check-environment.py "$1/pyproject.toml"
  rm -rf apps/crm/crm
  cp -a "$1/crm" apps/crm/crm
  cp "$1/pyproject.toml" apps/crm/pyproject.toml
}
copy_crm "$source_root"
# The contracts registry tests read the frontend copy: the change's, not the one the image baked.
registry=frontend/src/vendor/muelle-shell/contracts/registry.ts
if [ -f "/candidate/$registry" ]; then
  mkdir -p "apps/crm/$(dirname "$registry")"
  cp "/candidate/$registry" "apps/crm/$registry"
fi
if [ "$mode" = shell ]; then
  # Shell APIs job: only CRM_CI_MODULES run.
  read -r -a shell_modules <<< "${CRM_CI_MODULES:-}"
  if [ "${#shell_modules[@]}" -eq 0 ]; then
    echo "CRM_CI_MODULES is empty: the Shell APIs job has nothing to run" >&2
    exit 2
  fi
fi
# Companion apps are checked out at pinned commits by the shared workflow action.
shopt -s nullglob
for companion in /candidate/.ci-companions/*/; do
  app="$(basename "$companion")"
  test -d "apps/$app/$app" && test -d "$companion$app"
  rm -rf "apps/$app/$app"
  cp -a "$companion$app" "apps/$app/$app"
  echo "companion overlay: $app"
done
shopt -u nullglob
# The image's compiled catalogs (sites/assets/locale/*/LC_MESSAGES/<app>.mo) belong to the
# image's app copies; recompile them from the overlaid sources so the candidate's own
# es.po entries are the ones the site translates with.
compile_catalogs() {
  bench compile-po-to-mo --app crm --force
  for companion in /candidate/.ci-companions/*/; do
    app="$(basename "$companion")"
    test -d "apps/$app/$app/locale" || continue
    bench compile-po-to-mo --app "$app" --force
  done
}
phase install
compile_catalogs
if [ -f sites/common_site_config.json ]; then
  python3 - <<'PY'
import json
path = "sites/common_site_config.json"
with open(path, encoding="utf-8") as fh:
    cfg = json.load(fh)
cfg.update(
    db_host="database",
    redis_cache="redis://redis:6379/0",
    redis_queue="redis://redis:6379/1",
    redis_socketio="redis://redis:6379/2",
)
with open(path, "w", encoding="utf-8") as fh:
    json.dump(cfg, fh, indent=1, sort_keys=True)
PY
else
  bench set-config -g db_host database
  bench set-config -g redis_cache redis://redis:6379/0
  bench set-config -g redis_queue redis://redis:6379/1
  bench set-config -g redis_socketio redis://redis:6379/2
fi

restore_snapshot() {
  local dump=$1 meta=$2
  mkdir -p "sites/$site/public/files" "sites/$site/private/files" "sites/$site/private/backups" "sites/$site/locks" "sites/$site/logs"
  env/bin/python - "$site" "$dump" "$meta" <<'PY'
import concurrent.futures, json, re, secrets, subprocess, sys
from pathlib import Path

site, dump_path, meta_path = sys.argv[1:4]
meta = json.loads(Path(meta_path).read_text(encoding="utf-8"))
db_name = "_" + secrets.token_hex(8)
db_pw = secrets.token_hex(16)
base = ["mariadb", "--host", "database", "--port", "3306", "--user", "root"]
env = {"MYSQL_PWD": "integration-only", "PATH": "/usr/local/bin:/usr/bin:/bin"}
subprocess.run(
    [*base, "-e",
     f"DROP DATABASE IF EXISTS `{db_name}`;"
     f"CREATE DATABASE `{db_name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
     f"CREATE USER IF NOT EXISTS '{db_name}'@'%' IDENTIFIED BY '{db_pw}';"
     f"GRANT ALL PRIVILEGES ON `{db_name}`.* TO '{db_name}'@'%'; FLUSH PRIVILEGES;"],
    env=env, check=True,
)
raw = Path(dump_path).read_bytes()
head, *sections = re.split(rb"(?m)^(?=--\n-- (?:Table|Sequence) structure for )", raw)
seqs = [s for s in sections if s.startswith(b"--\n-- Sequence")]
tabs = sorted((s for s in sections if not s.startswith(b"--\n-- Sequence")), key=len, reverse=True)
if seqs:
    subprocess.run([*base, db_name], input=head + b"".join(seqs), env=env, check=True)
chunks = [[] for _ in range(8)]
for t in tabs:
    min(chunks, key=lambda c: sum(map(len, c))).append(t)
with concurrent.futures.ThreadPoolExecutor(8) as pool:
    for fut in [pool.submit(subprocess.run, [*base, db_name], input=head + b"".join(c), env=env, check=True) for c in chunks if c]:
        fut.result()
cfg = {
    "db_name": db_name,
    "db_user": db_name,
    "db_password": db_pw,
    "db_type": "mariadb",
    "mute_emails": True,
}
if meta.get("encryption_key"):
    cfg["encryption_key"] = meta["encryption_key"]
Path(f"sites/{site}/site_config.json").write_text(json.dumps(cfg, indent=1, sort_keys=True), encoding="utf-8")
PY
}

save_snapshot() {
  local dump=$1 meta=$2
  [[ -d /cache && -w /cache ]] || return 0
  env/bin/python - "$site" "$dump" "$meta" <<'PY'
import json, os, subprocess, sys
from pathlib import Path

site, dump_path, meta_path = sys.argv[1:4]
cfg = json.loads(Path(f"sites/{site}/site_config.json").read_text(encoding="utf-8"))
env = {"MYSQL_PWD": "integration-only", "PATH": "/usr/local/bin:/usr/bin:/bin"}
sql = subprocess.run(
    ["mariadb-dump", "--host", "database", "--port", "3306", "--user", "root",
     "--single-transaction", "--routines", "--triggers", "--events", cfg["db_name"]],
    env=env, check=True, capture_output=True,
).stdout
tmp_d, tmp_m = f"{dump_path}.{os.getpid()}", f"{meta_path}.{os.getpid()}"
Path(tmp_d).write_bytes(sql)
Path(tmp_m).write_text(json.dumps({"encryption_key": cfg.get("encryption_key", "")}, indent=1), encoding="utf-8")
os.replace(tmp_d, dump_path)
os.replace(tmp_m, meta_path)
PY
}

install_fresh_site() {
  bench new-site "$site" --db-root-password integration-only --admin-password integration-only --no-mariadb-socket
  bench --site "$site" set-config mute_emails true
  for app in payments erpnext frappe_whatsapp crm doco scanner_kit posawesome doco_meta_catalog doco_marketing taller mercado mercadopago_connector; do
    bench --site "$site" install-app "$app"
  done
  # CRM's fixture records are USD; no live FX service belongs in native CI.
  bench --site "$site" execute frappe.db.set_single_value --args '["FCRM Settings", "currency", "USD"]'
  bench --site "$site" execute frappe.defaults.set_global_default --args '["currency", "USD"]'
}

# Tests and Shell APIs start from the same site: installed, then set up as an initialized tenant.
setup_done=0
if [ "$mode" != migration ] && [ -n "${CRM_CI_SCHEMA_KEY:-}" ] && [ -s "/cache/tests-full-${CRM_CI_SCHEMA_KEY}.sql" ] && [ -s "/cache/tests-full-${CRM_CI_SCHEMA_KEY}.meta.json" ]; then
  restore_snapshot "/cache/tests-full-${CRM_CI_SCHEMA_KEY}.sql" "/cache/tests-full-${CRM_CI_SCHEMA_KEY}.meta.json"
  bench --site "$site" set-config allow_tests true
  bench --site "$site" clear-cache
  setup_done=1
  echo "snapshot hit: tests-full-${CRM_CI_SCHEMA_KEY}"
elif [ "$mode" = migration ] && [ -n "${CRM_CI_BASE_SCHEMA_KEY:-}" ] && [ -s "/cache/base-${CRM_CI_BASE_SCHEMA_KEY}.sql" ] && [ -s "/cache/base-${CRM_CI_BASE_SCHEMA_KEY}.meta.json" ]; then
  restore_snapshot "/cache/base-${CRM_CI_BASE_SCHEMA_KEY}.sql" "/cache/base-${CRM_CI_BASE_SCHEMA_KEY}.meta.json"
  bench --site "$site" clear-cache
  echo "snapshot hit: base-${CRM_CI_BASE_SCHEMA_KEY}"
else
  install_fresh_site
  # The site just installed is the base of the next change's upgrade, whichever job installed it.
  installed_key=${CRM_CI_SCHEMA_KEY:-}
  if [ "$mode" = migration ]; then installed_key=${CRM_CI_BASE_SCHEMA_KEY:-}; fi
  if [ -n "$installed_key" ]; then
    save_snapshot "/cache/base-$installed_key.sql" "/cache/base-$installed_key.meta.json"
  fi
fi

if [ "$mode" = migration ]; then
  phase migrate
  # The helper exists only in the disposable app copy, never in shipped CRM.
  cp /candidate/scripts/ci/migration-probe.py apps/crm/crm/_ci_migration.py
  bench --site "$site" execute crm._ci_migration.seed
  cp "sites/$site/private/crm-ci-migration.json" /results/migration-baseline.json
  copy_crm /candidate
  compile_catalogs
  cp /candidate/scripts/ci/migration-probe.py apps/crm/crm/_ci_migration.py
  bench --site "$site" execute crm._ci_migration.guard
  bench --site "$site" migrate 2>&1 | tee /results/migrate.log
  bench --site "$site" execute crm._ci_migration.verify
  rm apps/crm/crm/_ci_migration.py
  if [ "${CRM_CI_MIGRATION_SUITE:-true}" = false ]; then
    # The Tests job runs the suite on a fresh install of the same candidate; on the upgraded site the
    # nightly runs it (local.sh).
    echo "migration: upgraded and verified; the suite runs in the Tests job (migration_suite=false)"
    phase done
    exit 0
  fi
fi

if [ "$setup_done" = 0 ]; then
  phase setup
  bench --site "$site" set-config allow_tests true
  # Initialized-tenant setup, committed before run-tests takes its baseline. Like the
  # migration probe, the helper exists only in the disposable app copy.
  cp /candidate/scripts/ci/site-setup.py apps/crm/crm/_ci_setup.py
  for step in erp_fields native_fixture_graph storefront_schema; do
    bench --site "$site" execute "crm._ci_setup.$step"
  done
  rm apps/crm/crm/_ci_setup.py
  if [ "$mode" != migration ] && [ -n "${CRM_CI_SCHEMA_KEY:-}" ]; then
    save_snapshot "/cache/tests-full-${CRM_CI_SCHEMA_KEY}.sql" "/cache/tests-full-${CRM_CI_SCHEMA_KEY}.meta.json"
  fi
fi
phase tests
if [ "${CRM_CI_COVERAGE:-false}" = true ]; then
  env/bin/python -m pip install --no-index --no-deps --require-hashes \
    --find-links /candidate/.ci-tools -r /candidate/scripts/ci/coverage-requirements.txt
  bench --site "$site" run-tests --app crm --coverage
  test -s sites/coverage.xml
  cp sites/coverage.xml /results/coverage.xml
elif [ "$mode" = shell ]; then
  if [ "${CRM_CI_SHELL_SHARDS:-1}" -gt 1 ] && [ "${#shell_modules[@]}" -gt 1 ]; then
    env/bin/python /candidate/scripts/ci/parallel_tests.py --site "$site" --shards "$CRM_CI_SHELL_SHARDS" --modules "${shell_modules[@]}"
  else
    for module in "${shell_modules[@]}"; do
      bench --site "$site" run-tests --app crm --module "$module"
    done
  fi
else
  # The whole suite, or the modules changed_scope.py picked, in CRM_CI_SHARDS shards, each on its own
  # copy of this site (parallel_tests.py).
  read -r -a picked <<< "${CRM_CI_MODULES:-}"
  env/bin/python /candidate/scripts/ci/parallel_tests.py --site "$site" ${picked[@]:+--modules "${picked[@]}"}
fi
phase done
