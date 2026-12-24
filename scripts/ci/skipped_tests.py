"""The tests that skip on the Tests job's site: skipped_tests.toml names each with its reason, and the nightly runs on a lease those another site can run."""

from __future__ import annotations

import argparse
import fnmatch
import json
import os
import re
import subprocess
import sys
import unittest
from pathlib import Path

import tomllib

HERE = Path(__file__).resolve().parent
LIST = HERE / "skipped_tests.toml"
WHERE = "scripts/ci/skipped_tests.toml"


def load(path: Path = LIST) -> dict:
	return tomllib.loads(path.read_text(encoding="utf-8"))


def entry_of(test: str, table: dict) -> tuple[str, dict] | None:
	"""The list («lease» or «nowhere») and the line that name `test`."""
	for kind in ("lease", "nowhere"):
		for entry in table.get(kind, []):
			if any(fnmatch.fnmatchcase(test, pattern) for pattern in entry["tests"]):
				return kind, entry
	return None


def name_of(test) -> str:
	"""`module.Class.method`; a class whose setUpClass skips is `module.Class.setUpClass`."""
	whole_class = re.fullmatch(r"(\w+) \((.+)\)", test.id())
	return f"{whole_class[2]}.{whole_class[1]}" if whole_class else test.id()


class Watch:
	"""Every skip of this process with its reason, whichever runner reports it."""

	def __init__(self):
		self.skips: dict[str, str] = {}
		inner = unittest.TestResult.addSkip
		seen = self.skips

		def add_skip(result, test, reason):
			if type(result) is unittest.TestResult:  # a test that runs another inside itself, to look at it
				return inner(result, test, reason)
			row = getattr(test, "test_case", None)  # a subTest that skips: its test, with the row it is
			seen[name_of(row or test)] = f"{reason} {test._subDescription()}" if row else str(reason)
			return inner(result, test, reason)

		unittest.TestResult.addSkip = add_skip

	def write(self, path: Path) -> None:
		path.write_text(json.dumps(self.skips, indent=1, sort_keys=True))


def unlisted(skips: dict[str, str], table: dict) -> list[str]:
	"""One line for each test that skipped and is on no list."""
	advice = f"make the test bring what it needs, or name it in {WHERE} with the reason, under [[lease]] when a full-retail site can run it"
	return [
		f"{test} skipped («{reason}») and nothing else runs it: {advice}"
		for test, reason in sorted(skips.items())
		if entry_of(test, table) is None
	]


def stale(skips: dict[str, str], table: dict) -> list[str]:
	"""The listed patterns no test of a whole run skipped under."""
	entries = [*table.get("lease", []), *table.get("nowhere", [])]
	return [p for entry in entries for p in entry["tests"] if not fnmatch.filter(skips, p)]


def read_skips(logs: Path) -> dict[str, str]:
	found: dict[str, str] = {}
	for path in sorted(logs.glob("test-skips-*.json")):
		found.update(json.loads(path.read_text()))
	return found


def _flat(suite):
	for item in suite:
		if isinstance(item, unittest.TestSuite):
			yield from _flat(item)
		else:
			yield item


def run_site(site: str, modules: list[str], patterns: list[str], proofs: list[str], out: str) -> int:
	"""On one lease site, only the listed tests of `modules`, with Frappe's own runner."""
	import frappe
	from frappe.commands.testing import main

	whole = unittest.TestLoader.loadTestsFromModule
	ran: list[str] = []

	def listed(loader, module, **kwargs):
		tests = [
			t
			for t in _flat(whole(loader, module, **kwargs))
			if any(fnmatch.fnmatchcase(t.id(), p) for p in patterns)
		]
		ran.extend(t.id() for t in tests)
		return unittest.TestSuite(tests)

	broken = [
		p for p in proofs if subprocess.run(["bench", "--site", site, "execute", p], cwd="..").returncode
	]
	unittest.TestLoader.loadTestsFromModule = listed
	watch, code = Watch(), 0
	frappe.init(site)
	try:
		main(site=site, app="crm", module=modules)
	except SystemExit as exc:
		code = exc.code if isinstance(exc.code, int) else 1
	Path(out).write_text(json.dumps({"ran": ran, "skips": watch.skips}, indent=1, sort_keys=True))
	for proof in broken:
		print(f"{proof} failed", flush=True)
	return code or bool(broken)


def run_lease(sites: list[str], table: dict, only: str | None) -> int:
	"""The [[lease]] tests over `sites`, side by side; red when one fails, skips here too, or is gone."""
	patterns = [p for entry in table.get("lease", []) for p in entry["tests"]]
	if only:
		patterns = [p for p in patterns if fnmatch.fnmatchcase(p, only)]
	modules = sorted({module_of(p) for p in patterns})
	bench = Path(os.environ.get("BENCH", "/home/frappe/frappe-bench"))
	runs = []
	for index, site in enumerate(sites):
		mine = modules[index :: len(sites)]
		if not mine:
			continue
		out, log = f"/tmp/skipped-{index}.json", f"/tmp/skipped-{index}.log"
		# As on the Tests job's site, nobody works the queue: a worker's write would race a test's own.
		for key, value in (("allow_tests", "true"), ("bench_id", "skipped-tests")):
			subprocess.run(["bench", "--site", site, "set-config", key, value], cwd=bench, check=True)
		command = [str(bench / "env/bin/python"), str(Path(__file__).resolve()), "--site", site, "--out", out]
		command += [
			"--patterns",
			*patterns,
			"--modules",
			*mine,
			"--proofs",
			*table.get("proofs", [])[index :: len(sites)],
		]
		with open(log, "w") as sink:  # nosemgrep: frappe-security-file-traversal
			runs.append(
				(
					site,
					out,
					log,
					subprocess.Popen(command, cwd=bench / "sites", stdout=sink, stderr=subprocess.STDOUT),
				)
			)
	red, ran, skips = [], [], {}
	for site, out, log, process in runs:
		code = process.wait()
		print(f"::group::{site}\n{Path(log).read_text(errors='replace')}\n::endgroup::", flush=True)
		if code:
			red.append(f"{site}: rc={code}")
		if Path(out).exists():
			facts = json.loads(Path(out).read_text())
			ran += facts["ran"]
			skips.update(facts["skips"])
	red += [f"{p} matches no test: take it off {WHERE}" for p in patterns if not fnmatch.filter(ran, p)]
	red += [
		f"{test} skips on the lease too («{why}»): it belongs under [[nowhere]]"
		for test, why in sorted(skips.items())
	]
	for line in red:
		print(f"skipped-tests: RED: {line}")
	print(
		f"skipped-tests: {'RED' if red else 'green'}: {len(ran)} test(s) of {len(modules)} module(s), {len(skips)} skipped here too"
	)
	return 1 if red else 0


def module_of(pattern: str) -> str:
	"""The module of `module.Class.method`, wherever the pattern has its star."""
	parts = pattern.split(".")
	return ".".join(
		parts[: next(i for i, part in enumerate(parts) if part.startswith("test_") and part != "tests") + 1]
	)


def main_() -> int:
	args = argparse.ArgumentParser()
	args.add_argument("--sites", help="run the [[lease]] tests on these lease sites (space-separated)")
	args.add_argument("--only", help="with --sites: only the lines that match this pattern")
	args.add_argument("--site", help=argparse.SUPPRESS)
	args.add_argument("--out", help=argparse.SUPPRESS)
	args.add_argument("--modules", nargs="+", help=argparse.SUPPRESS)
	args.add_argument("--patterns", nargs="+", help=argparse.SUPPRESS)
	args.add_argument("--proofs", nargs="*", default=[], help=argparse.SUPPRESS)
	a = args.parse_args()
	if a.site:
		return run_site(a.site, a.modules, a.patterns, a.proofs, a.out)
	if not a.sites:
		args.error("--sites is required")
	return run_lease(a.sites.split(), load(), a.only)


if __name__ == "__main__":
	sys.exit(main_())
