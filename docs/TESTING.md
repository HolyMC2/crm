# Testing crm

Three kinds of test: the SPA's specs (vitest, no bench), the CI scripts' own tests (no bench), and
the server tests, which need a site. The land gate is `scripts/ci/local.sh` ([CI.md](CI.md) «Local
gate»): its fast tier runs every spec on every land; its native tier runs every server test on a
fresh install when `changed_scope.py` says the change reaches the server.

## Run what my change touches

```sh
python3 scripts/test.py            # from the lane worktree; --list says what it would run
```

It compares the checkout (commits, edits and new files) with its merge base on `origin/doco-dev`
and runs:

- **specs**: every spec when a frontend file changed (about 60 s). The route table imports every
  page lazily and most specs load it, so `vitest related` on a leaf component still picks about 89
  of the 162 files and takes as long as the whole run. A change outside `frontend/` runs the specs
  that name the changed file (they read it as text: `crm/locale/es.po` wakes the 35 that read it,
  `spanishCatalog.test.js` and `guards.test.js` among them);
- **CI scripts**: `scripts/ci/test_ci.py` when `scripts/ci/` changed;
- **server tests**: the `crm/**/test_*.py` modules that import or patch a changed module, the test
  beside a changed file and a changed DocType's own tests, on a disposable `full-retail` lease
  (`lane test`, two sites, one module per process). `--no-site` leaves them out. The lease has doco
  installed; what must hold on crm alone is the native tier's job.

Without a lane worktree's `frontend/node_modules`, it links the lab tree's install (each entry its
own link, so nothing is written there). One file or one surface by hand:

```sh
cd frontend && node_modules/.bin/vitest run tests/unit/cuenta.test.js -t cuentaExtras
lane test <slug> --profile full-retail -- bench --site {site} run-tests --module crm.tests.test_outbox
```

## Run everything

```sh
python3 scripts/test.py --all      # every spec, the CI scripts' tests, every server module on a lease
bash scripts/ci/local.sh --native  # the whole gate on a clean clone: lint, build, specs, then every native job
```

`land` runs `scripts/ci/local.sh` itself; do not run it by hand before a land. The Playwright specs
in `e2e/` run only in GitHub's `ui-tests.yml`; `scripts/performance/test_performance.py` runs by hand
(its README).

What «Compartir › Muelle» does needs a real worker, a real POST and a lost signal, so it has a browser
test of its own, by hand after a build. It needs no site (`tests/browser/server.mjs` is one in memory),
only Chromium and ffmpeg:

```sh
cd frontend && yarn build && node tests/browser/compartir.mjs   # CHROMIUM=/path when Playwright has none
SHOTS=/some/folder node tests/browser/compartir.mjs shots       # its screens at 305, 412 and 1280
```

## Where the tests live

| Kind | Where | One file per |
|---|---|---|
| SPA specs | `frontend/tests/unit/<surface>.test.js` (and `src/**/*.test.js`) | surface: each former file is a `describe` under its old name, so `-t <old name>` runs it |
| source-text rules | `tests/unit/guards.test.js`, `muelleUi.test.js`, `spanishCatalog.test.js` | rule family (AGENTS.md «Rules and what enforces them») |
| server tests | `crm/tests/test_<surface>.py`, a DocType's `test_<doctype>.py` | surface: add a class, not a module; the SPA's entry gates are one table in `test_boot_gates.py` |
| CI scripts | `scripts/ci/test_ci.py` | the CI tooling |

A spec waits for what it needs (`vi.waitFor`, 10 s by default in `tests/setup.js`) or moves a fake
clock (`vi.useFakeTimers`, `vi.advanceTimersByTimeAsync`); never a fixed sleep.

## Flakes

`devflow flakes --repo crm` lists every land that went red and then green on the same code, with
the failing test ids; the land owner's queue carries them. Fix the cause in the lane that meets it
(a wait for a condition instead of a clock, isolated state, no order dependence). `devflow flakes
quarantine` skips only pytest ids and runners that read `$DEVFLOW_QUARANTINE`; crm's vitest and
Frappe runner read neither, so a quarantine does not take a crm test out of the gate.
