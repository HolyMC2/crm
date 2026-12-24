# CRM CI

The frontend depends on `frappe-ui` from npm (1.0.2), with no git submodule and no
patch on it (`docs/FRAPPE_UI_1.md` records the migration). The pieces of
frappe's `@framework/ui` package that crm uses (telemetry, onboarding, the signup
and trial banners) are vendored under `frontend/src/framework-ui/`; its
`SOURCE.json` records the upstream commit and every local change, and
`frontend/tests/unit/crmOnboarding.test.js` covers the ported onboarding
behaviour. A frappe-ui bump therefore needs no lifecycle script; the build runs
`scripts/verify-vendor.mjs` for the byte-checked `src/vendor/` packages only.

This fork ships inside `ghcr.io/holymc2/doco-bench`, published by Muelle's
source-locked image pipeline. Its active `pyproject.toml` Bench constraint is
`frappe >=16.0.0-dev,<=17.0.0-dev`; Frappe 15 is outside that declaration.
The README compatibility table describes upstream `main` and `develop` branches,
not this fork's `doco-dev` deployment. Native CI validates the supported,
source-locked Frappe 16 multi-app image. It does not claim a Frappe 17 result.

All native jobs use the same environment through
`.github/actions/setup-native-environment/action.yml` on one immutable Muelle digest,
`ghcr.io/holymc2/doco-bench@sha256:<64 hex characters>` (see «The CI image is prod's»).
That action also owns the immutable `frappe_whatsapp` companion revision, currently
`54ce6d84c1fdebea481f57a0d7ccb82470f53c23`, the one the image bakes. Bump it with the
release source lock.
The runner checks the image's Frappe and installed Python dependencies against
both tested CRM revisions; incompatible images fail rather than silently testing
with stale dependencies. Update the approved image when requirements change.

The runner mounts the checkout read-only and copies CRM into a disposable
container. MariaDB 11.8 and Redis 6.2 use an internal Docker network, with no
production volumes, host ports, Docker socket, tenant credentials or outgoing
integrations. `GITHUB_TOKEN` needs read-only package pull access. Only synthetic
logs, revision IDs, migration snapshots and coverage reports leave the container
through `.ci-results`. Cleanup runs even if installation, migration or tests fail.

The image includes the complete app graph: Payments, ERPNext, Frappe WhatsApp,
CRM, Doco, Scanner Kit, POS Awesome, Doco Meta Catalog, Doco Marketing, Taller,
Mercado and the Mercado Pago connector (CRM's commerce broker drives its native
order payments).
Payments owns Payment Gateway; Doco Marketing owns Social Shop. Email is muted
before app setup. Native tests use USD fixtures without calling a live FX service.

## Local gate

GitHub has refused every Actions run on HolyMC2/crm since 2026-11-06 («Actions has
been disabled for this repository»), so devflow's land gate for crm is
`scripts/ci/local.sh` on the workstation (`[repos.crm] ci_local` in Muelle's
`scripts/devflow/repos.toml`), with no GitHub required checks. The workflow files
stay the source of truth: the script runs their steps through devflow's
`ci_step.py` where a step has a `run` script, and reads `SHELL_CI_IMAGE`, the
ruff pin and the `frappe_whatsapp` companion revision from them, and `CRM_CI_IMAGE`
from `scripts/ci/image.json`, all at the commit under test.

The clones, venvs, `node_modules` and builds of a run live in `$CRM_CI_SCRATCH` (default `$TMPDIR`,
else `/tmp`, a tmpfs on the workstation), linked as `.ci-local/<sha>-<pid>/trees`: a run writes its
gigabytes to RAM instead of the NVMe, and only its logs stay on disk.

It tests the committed `HEAD` in a clean clone (`.ci-local/`, gitignored) against
`$DEVFLOW_CI_BASE`, else the merge base with `origin/doco-dev`:

- **At commit**, before any land: devflow's commit gate runs pre-commit, `check_slop.py` and
  `scripts/ci/commit.sh` (Semgrep on the added lines, the specs that read the source) on what a lane
  commits. A spec the change does not edit, that fails in the whole suite and passes alone, is
  recorded in `devflow flakes` and does not stop the land; the nightly takes no such excuse.
- **Fast tier**, every change, about 4 minutes: Changed scope, the native runner
  self-tests, Undefined names (ruff), `yarn install --frozen-lockfile`, Pre-commit
  Checks on all files, ESLint, Oxlint, Production Build with its verify scripts,
  Unit Tests & Coverage and diff-aware Semgrep Rules. Every check runs and every
  red one is listed; a red fast tier skips the native tier. (Run beside the native
  tier on a busy workstation, the unit tests' 5 s timeouts ran out: it stays after.)
- **Native tier**, when `changed_scope.py` says Server or Shell APIs is needed. Every
  test runs once, each job on its own disposable Docker stack (MariaDB datadir and tmpdir
  in RAM) through `scripts/ci/run-integration.sh`. **Tests** runs the test modules the
  change can reach, or the whole suite («Test selection»), on the kept site of a fresh
  install. **Shell APIs** is part of Tests while both name one image; it runs alone for a
  change to the contracts registry only. **Upgrade** migrates base to candidate and
  verifies the probe when the change holds something migrate applies; the suite on the
  upgraded site is the nightly's and `--native`'s. The installed site is kept in
  `~/.cache/muelle-ci-local/crm/sites-<image>-<companion>/` by what an install applies,
  and is installed again only when that changes.
  `scripts/ci/parallel_tests.py` copies the ready site inside the same MariaDB and deals
  the modules to at most `CRM_CI_SHARDS` shards by the seconds each took the last time.
  `ci phase: <name> at <time>` lines in each job's log show where its minutes went.

`scripts/ci/local.sh --fast` runs the fast tier alone and `--native` forces every
native job. Run it under `heavy`. A failure prints the end of the job's log; the
full logs stay in `.ci-local/<sha>-<pid>/logs/`. Semantic Commits is not part of
the gate; it was never a required check.

## The CI image is prod's

`scripts/ci/image.json` records the image every native job runs on: the prod tenant image
of the last roll that moved frappe, erpnext or their source patches (today roll-20261203n's
`vall-lanes-20261203-d140f1f183e9`, frappe 16.60.2 at `2df0425571eb`, erpnext 16.53.0 at
`9cd11b19575b`), with the frappe and erpnext commits it bakes and the frappe and erpnext
source patches it applies (`patches`, each `{file, sha256}` as in Muelle's
`build/source-lock.json`). Two places name it and move together: the record and
`SHELL_CI_IMAGE` in `server-tests.yml`. `local.sh` and the workflows' Tests, upgrade and
release backend jobs read the record itself (`python3 scripts/ci/ci_image.py image`), and
`scripts/ci/test_ci.py` holds `SHELL_CI_IMAGE` equal to it and refuses any other digest
or a `vars.CRM_CI_IMAGE` in a workflow. The repository variable `CRM_CI_IMAGE` is no longer
read; `CRM_CI_IMAGE` set in the environment still overrides the image for a local run.

Two checks keep the record honest. Inside every native job, `check-environment.py`
compares the record's frappe and erpnext with the image's own
`.muelle/source-manifest.json`, and its patches with the image's
`.muelle/source-patches.json`, and refuses another image, so an override cannot test
another Frappe in silence. At every Muelle bake, and at the land of a muelle lane that
changes the source lock, `ci_framework_pins.py` compares the record with
`build/source-lock.json` and refuses when crm's CI image no longer bakes the frappe, erpnext
and patches prod ships. When a roll moves them, the pins lane lists crm's image in Muelle's
`build/ci-pin-exceptions.json` (the new image exists only after the bake); after the roll,
move the record to that roll's image, re-audit the migration metadata (below) on it, and
drop crm's line from the exceptions.

## Initialized ERP test fixture

Before taking the migration baseline, the disposable base site creates the
canonical `All Item Groups` root through the native Item Group controller if the
tree is empty. An unexpected root or a rootless existing tree fails setup; no
existing group is renamed or reparented. The snapshot records the root and every
existing group's identity, parent and `is_group`, and verifies their preservation
before the full CRM test suite starts. No post-migration repair occurs. The preserved lead has a fixed historical
creation timestamp (`2000-01-01 00:00:00`): normal native insertion runs first,
then the framework database setter dates the synthetic baseline record. The
persisted value is reloaded and checked before the snapshot and after migration. This keeps historical upgrade data outside the current
month's dashboard test fixtures without deleting it or changing their expected
counts.

This follows the pinned
[ERPNext 4048fb70 setup fixture](https://github.com/frappe/erpnext/blob/4048fb70e14d1843956fcdabb7c3cca75a1cbcdd/erpnext/setup/setup_wizard/operations/install_fixtures.py).
Its test bootstrap uses the existing tree root for presets but hardcodes
`All Item Groups` for test children. On an otherwise uninitialized site,
[Taller f79e80f9](https://github.com/HolyMC2/taller/blob/f79e80f99c81e9dd3705ae1644968a620e563c67/taller/install.py)
creates its trade-in group without a parent during `after_migrate`, leaving a
root incompatible with those ERPNext test records. Preparing the canonical base
fixture models an initialized ERP tenant and keeps the upgrade assertion intact.

## Audited migration metadata

The synthetic migration fixture permits at most one deletion of each of two exact
metadata identities, only when the same record is back after the migrate with its
audited fields:

- doco's `Appointment-customer_email-reqd` Property Setter (Appointment's
  `customer_email` optional). `doco.citas.schema.ensure` runs on every migrate and
  sets the property again through Frappe's `make_property_setter`, whose
  `Property Setter.validate` deletes the row it replaces. Before and after: a
  DocField setter on `Appointment.customer_email`, `reqd` = `0`.
- taller's `Taller` Workspace. Frappe re-imports taller's workspace file over the
  row taller's `workspace_sync` saved at install, and `Workspace.keep_copy_for_restore`
  keeps that edited row as a Deleted Document for the workspace restore page; the
  imported row stays, and `workspace_sync` reconciles it in `after_migrate`. Before
  and after: module `Repair`, public, not hidden, title `Taller`.

No other deletion is accepted, including CRM records, DocTypes, similarly named
metadata or repeated deletion of an allowed identity. The existing app, DocType
and CRM data/link/write checks remain mandatory. These are synthetic CI records,
not a claim about live tenant data preservation. Deleted Document contents are
never copied into artifacts; only the row ID, deleted DocType and record name.

CRM cron changes may also remove generated `Scheduled Job Type` rows. The migration
probe snapshots their names and methods before upgrading and accepts deletions only
for `crm.api.outbox.recover_intents`, `crm.integrations.webhooks.recover`,
`crm.inbox.snooze.wake_due`, and `crm.inbox.waiting.alert_overdue`; after migration,
none of those legacy methods may remain registered. Their Frappe-generated names
vary, so the allowlist is by the snapshotted method, not by a name pattern.

The audited image is the one `scripts/ci/image.json` records,
`ghcr.io/holymc2/doco-bench@sha256:38a1b630c00fb83933fd7523af732c05e6288207159466a68d49df307ef8d1cb`,
from [Muelle source lock d140f1f1](https://github.com/HolyMC2/muelle/blob/d140f1f183e908cf00724dd72c90408a5788a9bd/build/source-lock.json).
Its owning sources are Frappe 2df04255 (`model/sync.py`, `modules/import_file.py`,
`custom/doctype/property_setter/property_setter.py`, `desk/doctype/workspace/workspace.py`),
doco 28466f41 (`citas/schema.py`) and taller ef45f5f1 (`repair/workspace_sync.py` and
its `repair/workspace/taller/taller.json`). The probe checks their SHA-256
fingerprints and records the matching revision evidence in the baseline. An image
update changing those files requires re-auditing this narrow metadata contract; a
version label alone cannot waive it. To re-audit, run the upgrade job on the new image
and read its `Migration deletion audit:` line and `.ci-results/migration-deletions.json`.

The previous audited image (Muelle source lock 64893b89, frappe 16.35) deleted and
recreated Scanner Kit's `Escáner` and the Mercado Pago connector's `MercadoPago`
workspaces, Mercado's four number cards and price chart, and Frappe's old
`Frappe Framework` desktop icon. On this image those workspaces ship as module files,
Mercado converges its cards in place and an Apps-mode site keeps no icon rows, so none
of them is deleted and none is accepted.

## Mandatory standalone conversation cohort

The Muelle roadmap runner (a GitHub workflow, idle since the local gate) explicitly executes
`crm.tests.standalone_conversations` on its isolated Frappe+CRM-only site. Its
three native tests check private conversation schema, rejection of absent
channel adapters, and rejection of forged service records. Every test first
requires exactly those two installed and available apps and verifies that the
optional companion packages cannot be imported. Installed-app or importability
mismatches fail; they never skip or substitute mocked absence.

The module intentionally lacks the `test_` discovery prefix because provider
absence cannot be tested on the full-app site. Full-app discovery retains all
20 account-backed tests in `crm.tests.test_conversations`, including their
existing inheritance into the 55-case OutboxBridge suite. Release evidence needs
both cohorts; a full-app result alone does not prove standalone operation. The
same strict log guard rejects skipped or empty standalone results. Relocating
the three tests does not waive them or establish native passing evidence.

## Fast path and the Shell APIs job

Decided in Shell SPEC §6.4 A6 (2026-10-18): shell APIs stay in crm, so crm CI must
test them against the doco services they read, and frontend-only lanes must not wait
for the native suite.

- **Changed scope.** Server and Migration start with a `Changed scope` job that runs
  `scripts/ci/changed_scope.py` on the diff between the candidate and its merge base
  with `doco-dev` (a PR uses its base SHA; Migration uses `base_ref`). It skips the
  native suite and the upgrade only when every changed path is on the fast path:
  `frontend/**`, `docs/**`, `*.md`, `crm/locale/*.pot`, and `crm/locale/*.po` diffs
  that only add lines. Server tests assert Spanish text, so a changed or removed
  translation needs Server; see «Edited translations» below.
  Python, hooks, patches, doctypes, fixtures, `crm/public`, `crm/www`, `pyproject.toml`
  and CI files always run Server and Migration. A run on `doco-dev` itself, an unknown
  base or a git failure runs everything.
- **Edited translations.** When edited translations are all that needs Server, `Tests` runs
  only the modules that can notice (`translation_tests`): those with a string that names
  a changed entry (its message, its old or its new translation) and those that read a
  catalog. For a message the server never sends, only the whole text counts. A
  translation whose `{0}` or `%s` are not its message's, or any error, runs everything.
  In the week to 2026-12-22, 10 of the gate's 46 native runs were edited translations,
  and each ran the 56 modules and an upgrade.
- **Test selection** (`scripts/ci/reach.py`, in the local gate). Every run of `Tests` records,
  for each test module, the crm functions it entered and the crm files it read, with the
  commit; a module that failed leaves no record. A landing compares each module with the
  commit it last passed on and runs those that entered a function whose body changed, stand on
  a constant, an import or a signature that was redefined, read a changed file or have no
  record, plus a small smoke set (`SMOKE`). Every changed module is imported first. It runs
  everything for hooks, patches, fixtures, install code, DocType JSON, any other file that is
  not Python, a class that changed its bases, fields or methods, code that runs at import or
  before the tests, and the CI itself. The records are in the `reach/` folder beside the kept
  sites, for four days. On the 57 landings from 2026-12-11 to 12-23 that needed the server it
  runs everything in 19 and 108 s of tests out of 1,165 in the median of the others; the reds
  among them stay red.
  The caches are emptied before each module, so a test that needs what another one left in a
  cache fails: give it its own clock, time zone or records. What a landing can miss, and the
  nightly runs: a new or changed test that breaks its neighbours in the shard, and a function
  a module only enters at another hour of the day.
- **No upgrade without something to apply.** The local gate skips `Migration` when the
  change holds nothing migrate applies: no JSON, patch, `hooks.py`, `modules.txt` or
  module the migrate hooks reach (`migration_suite=false`). That upgrade ran the base's
  own code: 33 runs that week, none red. The GitHub workflow still upgrades then, without
  the suite.
- **Nightly.** `scripts/ci/local.sh --nightly` (`devflow-crm-nightly.timer`, 04:10) runs every
  job on doco-dev's head whatever changed, and upgrades from the last nightly that was
  green, so it covers what the two skips above miss. Its verdict is in
  `~/.cache/muelle-ci-local/crm/last-full.json`; every run after a red one prints it, and
  whoever lands next reads it and opens a lane for it.
- **What runs each test.** `scripts/ci/test_runs.toml` says it for every test file, and names
  those nothing runs, with the reason. `check_test_runs.py` holds it in the fast tier: a test file
  no run covers is red, with the line that says where to add it. A new `test_*.py` under `crm/`
  and a new `*.test.js` under `frontend/` need no line.
- **Tests that skip.** `scripts/ci/skipped_tests.toml` names the ones that skip on the Tests job's
  site. A skip that is not there is red, at its landing and at night. Make the test bring what it
  needs; when it needs an app that site lacks, list it under `[[lease]]`: the nightly runs those on a
  `full-retail` lease of mainline, where a skip is red. `[[nowhere]]` is for the rest, with why. By
  hand: `lane test <slug> --profile full-retail --sites 4 --
  'env/bin/python apps/crm/scripts/ci/skipped_tests.py --sites "$SITES"'`.
- **Gates.** Each of the two workflows ends with an always-run job, `Server gate` and
  `Migration gate`; they are the required checks in devflow's `repos.toml`.
  `scripts/ci/gate.py` passes a job that the change did not need only when it was
  skipped, and fails a needed job that did not succeed, a failed `Changed scope`, or a
  failed `Undefined names (ruff)`. A cancelled run skips its gate, so devflow
  re-dispatches it instead of reading red. The workflows have no `paths` filter: a
  workflow that never starts leaves no check to read.
- **What a frontend-only lane still runs.** Linters (pre-commit on all files,
  Semgrep), Frontend (ESLint, Oxlint, production build with
  `verify-pwa-build.mjs` and the `verify-bundle-budget.mjs` CSS/route budgets, unit
  tests), `Undefined names (ruff)`, both gates, and devflow's local jargon guard.
- **Format locally the way CI does.** `pre-commit run --files <paths>` from the repo
  root runs the exact pinned hooks (Prettier 3.2.5, ESLint, Oxlint, ruff). In
  `frontend/`, `yarn format` / `yarn format:check` use the same Prettier, which
  `package.json` pins exactly. `tests/unit/palette.test.js` fails when that pin and
  the hook's drift apart, and `.prettierignore` skips `src/vendor/` like the hook.
  Never `npx prettier` in a checkout without `node_modules`: npx fetches the newest
  Prettier, whose layout CI rejects.
- **Shell APIs (ERPNext + doco image).** A third Server job, in parallel with the
  native suite, runs when the diff touches `crm/api/shell*`, `crm/api/documentos*`,
  `crm/tests/test_shell*`, `crm/tests/test_documentos*`, the shell contracts registry,
  `scripts/ci/**`, `server-tests.yml` or the native setup action, or a test module
  with a line starting `# ci: shell-apis` (that marker also adds the module to the
  job). It runs `CRM_CI_MODE=shell`: the same install as Server (ERPNext, doco and the
  rest of the app graph), the shell contracts registry copied next to CRM, then only
  those modules. It uses `SHELL_CI_IMAGE` in `server-tests.yml`, today the same prod
  tenant image as `CRM_CI_IMAGE` («The CI image is prod's»). Until 2026-12-05 it was a
  newer `doco-bench` release digest than `CRM_CI_IMAGE`: the audited Server image predated
  the doco services the shell boots from, so 40 shell tests skipped there (run
  39161222934). The job summary counts passed, failed and skipped tests. doco is
  private and crm is public: the job cannot clone doco's mainline without a read
  token, and the self-hosted runner never serves public repositories. Marco chose
  (2026-10-18) the image only, with no token: `SHELL_CI_IMAGE` moves with
  `scripts/ci/image.json` to the prod tenant image.
- **The Shell APIs job gates.** Since roll-20261020 (`SHELL_CI_IMAGE` on the
  `vall-lanes-20261020-edc87cea3b4a` digest) the image carries doco `6e8b250`,
  so the 55 `Employee.leave_approver` errors of all-lanes-20261014
  (run 39166087010) are gone. A red job fails the Server gate like Server does.
  Until then it ran with `continue-on-error`, which reports `needs.shell.result`
  as `success`, so the gate never saw a red job. `gate.py` still accepts
  `:advisory` for a job that needs that mode.
- **Seams a lane adds to doco.** A crm lane that calls a doco seam its own doco
  lane adds cannot run those tests on any release image until the next release.
  Its tests skip there and name the missing seams in the skip reason, so the job
  summary lists them (`crm.tests.test_importar` on the pinned shell image). They fail
  where the seams exist and the code still cannot load them. Prove them with
  `lane test` on the lane's own doco before landing.

## Gates

- **Server** installs the candidate and executes the complete discoverable
  full-app native CRM suite with coverage. No full-app tests are excluded; the
  three mandatory standalone tests run in the separate cohort described above.
  The pinned, hash-checked
  coverage wheel is downloaded on the runner and installed offline in the test
  container; the image does not need developer-only packages. A missing coverage
  XML fails the job. Every successful run publishes a coverage artifact. The
  existing narrow undefined-name gate remains separate and runs on every change.
  Fast-path lanes skip the suite (see above).
- **Migration** checks out the actual PR base SHA from this fork, installs that
  CRM revision and its native dependencies, and persists an organization, lead
  and linked activity. It replaces CRM with the candidate, checks both cached
  and rebuilt module maps for orphan risks, then runs native `bench migrate`.
  Afterwards it verifies installed apps, all original DocTypes, record values
  and links, and a write through the upgraded controller. It also rejects
  unexpected Deleted Document entries and runs the complete candidate CRM suite.
  The full native and migration logs, both revision IDs, pre-upgrade baseline,
  individual deletion identities and available metadata postconditions are retained even on
  verification failure. Artifact collection is restricted to `.ci-results/`; its
  hidden directory is explicitly included, not other hidden checkout files.
  Manual dispatch requires a distinct `base_ref` (default `doco-dev`); comparing
  a revision with itself fails instead of masquerading as an upgrade. Fast-path
  lanes skip the upgrade (see above).
- **Frontend** runs the existing full lint, production build and unit test gates.
  `yarn test:coverage` creates `frontend/coverage/lcov.info`; that artifact is
  collected on every successful test run and its absence is an error.
- **Linters** retains all-file pre-commit and Semgrep checks. Commitlint checks
  PR base through head. Manual dispatch uses the merge base with `base_ref`
  (default `origin/doco-dev`), or the latest commit when dispatched on the base
  itself; it never receives empty PR-only refs.
- **CRM release CI** runs frontend tests/build and the same complete native
  environment for reviewed release branches, tags and manual dispatch.

Codecov publication retains its existing `develop` branch condition; coverage
collection and retained artifacts are independent of publication credentials.

Runner failure handling can be verified without a site or Docker:

```bash
python3 -m unittest discover -s scripts/ci -p 'test_*.py' -v
```

Record the exact CRM revision, CI run URLs, approved base image digest and final
Muelle image digest in the release receipt. An older green run or image build
alone does not prove that the current source passed.
