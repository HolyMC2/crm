"""Run the tests a change touches, or every test (docs/TESTING.md).

  python3 scripts/test.py              the tests this checkout's change reaches: commits, staged,
                                       unstaged and new files against the merge base with mainline
  python3 scripts/test.py --all        every test the repo has
  python3 scripts/test.py --list       say what would run and why; run nothing
  python3 scripts/test.py --no-site    leave out the site tests (they take a lease)
  python3 scripts/test.py --base REF   compare with REF instead of the merge base

Three parts, in this order: the SPA's specs (vitest; `vitest related` adds every spec that
imports a changed file), the bench-free tests, then the site tests on a disposable `lane test`
site (never a lab site). A part the change does not reach is skipped and says so. The land gate is
scripts/ci/local.sh; this script is for working and does not replace it.
"""

from __future__ import annotations

import argparse
import fnmatch
import os
import re
import shlex
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOME = Path.home()

# --- crm
MAINLINE = "doco-dev"
APP_DIR = "crm"
FRONTEND = "frontend"
NODE_MODULES = ("frontend",)
SPECS = ("frontend/tests/*.test.js", "frontend/src/*.test.js")
SPECS_NOT = ()
# The route table imports every page lazily and most specs load it: `vitest related` on a leaf
# component picks about 89 of the 162 spec files and takes as long as the whole run (~60 s).
SPECS_BY_IMPORT = False
SPEC_SUPPORT = ("frontend/tests/setup.js", "frontend/tests/unit/helpers/*")
TYPECHECK = ()
PURE = (
	(
		"CI scripts (scripts/ci/test_ci.py)",
		("scripts/ci/*",),
		"python3 -m unittest discover -s scripts/ci -p test_*.py".split(),
	),
)
SITE_ALL = ("crm/hooks.py", "crm/install.py")


def prepare_frontend():
	return lambda: None


def site_modules() -> list[str]:
	return sorted(p for p in git("ls-files", "crm/*.py").split() if Path(p).name.startswith("test_"))


def site_command(modules: list[str]) -> list[str]:
	"""full-retail has doco: what needs crm alone (no doco) is proven by the gate's Tests job."""
	return ["--profile", "full-retail", "--sites", "2", "--", shard_command(modules)]


# --- the same in crm, posawesome, taller and scanner_kit from here on (dieta-front-8)

# A change to one of these reaches every spec: run them all.
VITEST_ALL = (
	f"{FRONTEND}/package.json",
	f"{FRONTEND}/vite.config.*",
	f"{FRONTEND}/vitest.config.*",
	f"{FRONTEND}/tsconfig*.json",
	"*yarn.lock",
	"*pnpm-lock.yaml",
	*SPEC_SUPPORT,
)
# A spec that walks a directory (readdirSync, globs) checks every file under it: it runs whenever
# a frontend file changes.
WALKS = re.compile(r"readdirSync|readdir\(|globSync|import\.meta\.glob|fast-glob|tinyglobby|walk\(")
# File names too common to say which file a spec reads: a spec must name their folder too.
COMMON_STEMS = {"index", "__init__", "utils", "types", "main", "api", "setup", "config", "constants", "store"}
# More than this share of the site modules reached: run them all, one lease either way.
SITE_ALL_SHARE = 0.6


def git(*args: str) -> str:
	return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def changed_files(base: str) -> list[str]:
	"""Paths that differ from base: commits, staged and unstaged edits, deletions and new files."""
	tracked = git("diff", "--name-only", base).split()
	new = git("ls-files", "--others", "--exclude-standard").split()
	return sorted(set(tracked) | set(new))


def matches(path: str, patterns) -> bool:
	return any(fnmatch.fnmatch(path, p) for p in patterns)


def read(path: str) -> str:
	try:
		return (ROOT / path).read_text(encoding="utf-8", errors="replace")
	except OSError:
		return ""


def exists(path: str) -> bool:
	return (ROOT / path).exists()


def dotted(path: str) -> str:
	parts = Path(path).with_suffix("").parts
	return ".".join(parts[:-1] if parts[-1] == "__init__" else parts)


# --- the SPA's specs


def is_spec(path: str) -> bool:
	return matches(path, SPECS) and not matches(path, SPECS_NOT)


def needle(path: str) -> str | None:
	"""What a spec that reads this file as text would contain: its name, with its folder when the
	name alone is common. None for docs."""
	p = Path(path)
	if not p.suffix or p.suffix == ".md":
		return None
	return f"{p.parent.name}/{p.name}" if p.stem in COMMON_STEMS else p.name


def select_specs(changed: list[str], specs: list[str], text=read, exists=exists):
	"""(sources for `vitest related`, specs to run whatever they import, why).

	Sources are the changed frontend files; the specs are the changed ones, the ones whose text
	names a changed file (they read it as text: es.po, a .vue they scan), and the directory
	walkers when a frontend file changed. (['*'], [], why) means every spec; ([], [], why) none."""
	if any(matches(p, VITEST_ALL) for p in changed):
		return ["*"], [], "a change to what every spec loads (config, setup, test helpers, dependencies)"
	front = [p for p in changed if p.startswith(f"{FRONTEND}/")]
	if front and not SPECS_BY_IMPORT:
		return (
			["*"],
			[],
			f"{len(front)} frontend file(s) changed; here most specs reach any file, so all of them run",
		)
	needles = {n for n in map(needle, changed) if n}
	direct = {p for p in front if is_spec(p) and exists(p)}
	named, walkers = set(), set()
	for spec in specs:
		body = text(spec)
		if any(n in body for n in needles):
			named.add(spec)
		if front and WALKS.search(body):
			walkers.add(spec)
	sources = [p for p in front if not is_spec(p) and exists(p)]
	picked = sorted(direct | named | walkers)
	if not sources and not picked:
		return [], [], "no frontend file changed and no spec names a changed file"
	why = (
		f"{len(sources)} changed frontend file(s) for vitest related, {len(direct)} changed spec(s), "
		f"{len(named - direct)} naming a changed file, {len(walkers - direct - named)} directory walker(s)"
	)
	return sources, picked, why


def link_frontend_modules() -> None:
	"""Link node_modules onto the workstation's install when this checkout has none. Each entry is
	its own link, so vitest's cache lands in this checkout, not in the install."""
	for rel in NODE_MODULES:
		src = HOME / "muelle-host" / ROOT.name / rel / "node_modules"
		dst = ROOT / rel / "node_modules"
		if dst.exists():
			continue
		if not src.is_dir():
			sys.exit(f"test.py: no {dst} and no install at {src} to link it to; install the frontend first")
		dst.mkdir(parents=True)
		for entry in src.iterdir():
			(dst / entry.name).symlink_to(entry)
		print(f"  linked {dst.relative_to(ROOT)} onto {src}")


def run_specs(sources: list[str], picked: list[str]) -> int:
	link_frontend_modules()
	cleanup = prepare_frontend()
	try:
		fe = ROOT / FRONTEND
		vitest = [str(fe / "node_modules" / ".bin" / "vitest")]
		if sources == ["*"]:
			rc = step([*vitest, "run"], cwd=fe)
		else:
			rel = [os.path.relpath(ROOT / p, fe) for p in sources + picked]
			rc = step([*vitest, "related", "--run", "--passWithNoTests", *rel], cwd=fe)
		if sources:
			for cmd in TYPECHECK:
				rc = step(cmd, cwd=fe) or rc
		return rc
	finally:
		cleanup()


# --- bench-free tests


def pure_parts(changed: list[str] | None):
	"""(name, command, runs?) per bench-free part. They take seconds, so a part runs whole."""
	return [
		(name, cmd, changed is None or any(matches(p, hits) for p in changed)) for name, hits, cmd in PURE
	]


# --- site tests


def select_site(changed: list[str], modules: list[str], text=read, exists=exists):
	"""(site test modules a change reaches, why): changed ones, the ones that import or patch a
	changed module (its dotted name, or `from <package> import <name>`), the test file beside a
	changed file and a changed DocType's own tests. All of them when the change reaches what every
	site test loads."""
	if any(matches(p, SITE_ALL) for p in changed):
		return list(modules), "a change to what every site test loads (hooks, install)"
	known = set(modules)
	server = [
		p for p in changed if p.startswith(f"{APP_DIR}/") and p.endswith((".py", ".json")) and p not in known
	]
	picked = {p for p in changed if p in known and exists(p)}
	for path in server:
		p = Path(path)
		picked |= known & {
			str(p.parent / f"test_{p.stem}.py"),
			str(p.parent / "tests" / f"test_{p.stem}.py"),
			str(p.parent.parent / "tests" / f"test_{p.stem}.py"),
		}
		if p.suffix == ".json":
			picked |= {m for m in modules if Path(m).parent == p.parent}
			continue
		name = dotted(path)
		package, _, leaf = name.rpartition(".")
		uses = re.compile(
			rf"{re.escape(name)}\b|from\s+{re.escape(package)}\s+import\s+[^\n]*\b{re.escape(leaf)}\b"
		)
		picked |= {m for m in modules if uses.search(text(m))}
	if not picked:
		return [], ("no site test module reaches the change" if server else "no server file changed")
	if len(picked) > SITE_ALL_SHARE * len(modules):
		return list(modules), f"{len(picked)} of {len(modules)} modules reached: all of them"
	return sorted(picked), f"{len(picked)} of {len(modules)} module(s); {len(server)} server file(s) changed"


def lane_slug() -> str | None:
	"""The lane of this checkout: ~/muelle-host/worktrees/<slug>/<repo>."""
	parts = ROOT.parts
	return parts[-2] if len(parts) >= 3 and parts[-3] == "worktrees" else None


def shard_command(dotted_modules: list[str], extra_config: tuple[str, ...] = ()) -> str:
	"""The command a lease runs: one `bench run-tests --module` per module, spread over its sites
	by devflow's gate_shards.py, as the site gates do. It refuses any site that is not a lease's."""
	configs = " ".join(f'"{kv}"' for kv in ("allow_tests true", *extra_config))
	return (
		'for s in ${SITES:-$SITE}; do [[ "$s" =~ ^t-[0-9a-f]{8}-[0-9a-f]{8}-[0-9a-f]{6}$ ]] || '
		'{ echo "test.py: $s is not a lease site" >&2; exit 2; }; '
		f'for kv in {configs}; do bench --site "$s" set-config $kv >/dev/null || exit 2; done; done; '
		'env/bin/python /opt/testsites/gate_shards.py --label TEST --set test.py --sites "${SITES:-$SITE}" '
		f"--timeout 900 -- {' '.join(shlex.quote(m) for m in dotted_modules)}"
	)


def run_site(modules: list[str]) -> int:
	cmd = site_command([dotted(m) for m in modules])
	slug = lane_slug()
	if slug is None:
		print(f"  not a lane worktree; from ~/muelle-host/worktrees/<slug>/{ROOT.name} this runs:")
		print("  lane test <slug> " + " ".join(shlex.quote(c) for c in cmd[:-1]) + " '<command>'")
		return 2
	return step(["lane", "test", slug, *cmd], cwd=ROOT, show=["lane", "test", slug, *cmd[:-1], "<command>"])


# --- running


def step(cmd: list[str], cwd: Path, show: list[str] | None = None) -> int:
	print("  $ " + " ".join(shlex.quote(c) for c in show or cmd), flush=True)
	return subprocess.run(cmd, cwd=cwd).returncode


def main(argv=None) -> int:
	ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
	ap.add_argument("--all", action="store_true", help="every test, whatever changed")
	ap.add_argument("--list", action="store_true", help="say what would run; run nothing")
	ap.add_argument("--no-site", action="store_true", help="leave out the site tests")
	ap.add_argument("--base", help=f"compare with this ref (default: the merge base with origin/{MAINLINE})")
	args = ap.parse_args(argv)
	if lane_slug() and not os.environ.get("TMPDIR", "").startswith(str(ROOT.parent)):
		os.environ["TMPDIR"] = str(ROOT.parent / ".scratch" / "tmp")  # the host's /tmp fills up
		Path(os.environ["TMPDIR"]).mkdir(parents=True, exist_ok=True)

	if args.all:
		changed = None
		sources, picked, why = ["*"], [], "--all"
		modules, site_why = site_modules(), "--all"
	else:
		base = args.base or git("merge-base", f"origin/{MAINLINE}", "HEAD").strip()
		changed = changed_files(base)
		print(f"test.py: {len(changed)} changed file(s) against {base[:12]}")
		specs = [p for p in git("ls-files", FRONTEND).split() if is_spec(p)]
		sources, picked, why = select_specs(changed, specs)
		modules, site_why = select_site(changed, site_modules())
	parts = pure_parts(changed)
	skip_site = " (left out: --no-site)" if args.no_site and modules else ""

	print(f"SPA specs: {why}")
	for p in sources if args.list and sources != ["*"] else ():
		print(f"  related: {p}")
	for p in picked if args.list else ():
		print(f"  spec:    {p}")
	print("Bench-free: " + ", ".join(f"{name} {'runs' if hit else 'not reached'}" for name, _, hit in parts))
	print(f"Site tests: {site_why}{skip_site}")
	for m in modules if args.list else ():
		print(f"  {dotted(m)}")
	if args.list:
		return 0

	rc = 0
	if sources or picked:
		rc = run_specs(sources, picked) or rc
	for name, cmd, hit in parts:
		if hit:
			print(f"- {name}")
			rc = step(cmd, cwd=ROOT) or rc
	if modules and not args.no_site:
		rc = run_site(modules) or rc
	print(f"test.py: {'green' if rc == 0 else 'RED'}")
	return 1 if rc else 0


if __name__ == "__main__":
	sys.exit(main())
