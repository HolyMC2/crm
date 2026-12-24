"""Every test file of the repo is run by something, or is on test_runs.toml's list of those nobody runs."""

from __future__ import annotations

import argparse
import glob
import re
import subprocess
import sys
from pathlib import Path

import tomllib

HERE = Path(__file__).resolve().parent
# A test file has a test's name, or a TestCase that holds tests, or drives a browser or node's test runner.
NAMED = re.compile(r"(^|/)(test_[^/]*|[^/]*_test)\.py$|\.(spec|test)\.[cm]?[jt]sx?$|\.browser\.[cm]?js$")
SCRIPT = re.compile(r"\.[cm]?js$")
CASE = re.compile(r"^class \w+\([^)]*TestCase\b", re.M)
METHOD = re.compile(r"^\s+(?:async )?def test_", re.M)
HOLDS = re.compile(r"^\s*(?:async )?def test|^class Test|^Test\w+ = ", re.M)
DRIVES = re.compile(
	r"""(?:require\(|from )\s*['"](?:node:test|@?playwright(?:-core|/test)?)['"]|chromium\.launch\("""
)


def is_test(path: str, read) -> bool:
	"""Whether `path` holds tests, by its name or by what it says."""
	if NAMED.search(path):
		return True
	if path.endswith(".py"):
		text = read(path)
		return bool(CASE.search(text) and METHOD.search(text))
	return bool(SCRIPT.search(path) and DRIVES.search(read(path)))


def matcher(patterns: list[str]):
	"""A test for a path against shell patterns, where ** crosses folders."""
	rules = [re.compile(glob.translate(p, recursive=True, include_hidden=True)) for p in patterns]
	return lambda path: any(rule.match(path) for rule in rules)


def check(
	files: list[str], table: dict, read, where: str = "scripts/ci/test_runs.toml"
) -> tuple[list[str], dict]:
	"""What is wrong, one line each, and the files of every run and list by its name."""
	ignored = matcher(table.get("ignore", []))
	tests = [f for f in files if not ignored(f) and is_test(f, read)]
	empty = {f for f in tests if f.endswith(".py") and not HOLDS.search(read(f))}
	wrong, covered = [], {}
	for run in table.get("run", []):
		has, starter = matcher(run["files"]), read(run["started_by"])
		found = [f for f in tests if has(f) and f not in empty]
		if "{file}" in run["text"]:  # a job that names its files one by one
			found = [f for f in found if run["text"].replace("{file}", f) in starter]
		elif run["text"] not in starter:
			wrong.append(
				f"{where}: «{run['name']}» is not started any more: {run['started_by']} has no «{run['text']}»"
			)
		covered[run["name"]] = found
	reached = {f for found in covered.values() for f in found}
	listed: set[str] = set()
	for out in table.get("out", []):
		has = matcher(out["files"])
		found = [f for f in tests if has(f)]
		covered.setdefault("nothing: " + out["reason"], []).extend(found)
		if not out["reason"].strip():
			wrong.append(f"{where}: {out['files']} has no reason")
		if not found:
			wrong.append(f"{where}: {out['files']} matches no test file: take it off the list")
		for f in sorted(reached.intersection(found)):
			wrong.append(f"{f}: a run has it and the list says nothing runs it: take it off {where}")
		listed.update(found)
	for f in tests:
		if f in empty and f not in listed:
			wrong.append(
				f"{f}: named like a test and holds none. Rename it, or say in {where} what it is: [[out]] or ignore."
			)
		elif f not in reached and f not in listed:
			wrong.append(
				f"{f}: nobody runs this test. {table['advice']} "
				f"Or give it a [[run]] in {where}, or an [[out]] with the reason nothing runs it."
			)
	return wrong, covered


def main() -> int:
	args = argparse.ArgumentParser(
		description="Every test file is run by something, or is on the list with its reason."
	)
	args.add_argument("--list", action="store_true", help="name the files of each run and of the list")
	listing = args.parse_args().list
	root = Path(
		subprocess.check_output(["git", "-C", HERE, "rev-parse", "--show-toplevel"], text=True).strip()
	)
	files = subprocess.check_output(
		["git", "-C", root, "ls-files", "--cached", "--others", "--exclude-standard"], text=True
	).splitlines()

	def read(path: str) -> str:
		target = root / path
		return target.read_text(encoding="utf-8", errors="replace") if target.is_file() else ""

	table_path = HERE / "test_runs.toml"
	table = tomllib.loads(table_path.read_text(encoding="utf-8"))
	files = [f for f in dict.fromkeys(files) if (root / f).is_file()]
	wrong, covered = check(files, table, read, str(table_path.relative_to(root)))
	for name, found in covered.items():
		print(f"{len(found):5}  {name}")
		for f in found if listing else ():
			print(f"         {f}")
	for line in wrong:
		print(f"RED  {line}")
	print(f"test_runs: {'RED' if wrong else 'green'}, {len(wrong)} problem(s)")
	return 1 if wrong else 0


if __name__ == "__main__":
	sys.exit(main())
