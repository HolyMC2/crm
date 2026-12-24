"""check_test_runs: what counts as a test, and when the table is red."""

import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location(
	"check_test_runs", Path(__file__).with_name("check_test_runs.py")
)
C = importlib.util.module_from_spec(spec)
spec.loader.exec_module(C)

CASE = "class TestX(IntegrationTestCase):\n\tdef test_one(self):\n\t\tpass\n"
FILES = {
	"ci.sh": "run the-suite\n",
	"app/tests/test_a.py": CASE,
	"app/tests/helpers.py": "class Base(IntegrationTestCase):\n\tdef make(self):\n\t\tpass\n",
	"app/billing.py": "def total():\n\treturn 1\n",
}
TABLE = {
	"advice": "Name it test_*.py.",
	"run": [{"name": "night", "files": ["app/**/test_*.py"], "started_by": "ci.sh", "text": "the-suite"}],
}


def problems(files, **table):
	return C.check(sorted(files), {**TABLE, **table}, lambda path: files.get(path, ""))[0]


class CheckTestRuns(unittest.TestCase):
	def test_a_covered_repo_is_green(self):
		self.assertEqual(problems(FILES), [])

	def test_a_module_no_run_covers_is_red_and_says_what_to_do(self):
		for path, text in {
			"app/tests/billing_cases.py": CASE,
			"other/test_b.py": CASE,
			"web/a.spec.js": "",
			"web/check.mjs": "const { chromium } = require('playwright')\n",
			"web/unit.mjs": "import test from 'node:test'\n",
		}.items():
			with self.subTest(path):
				found = problems({**FILES, path: text})
				self.assertEqual(len(found), 1, found)
				self.assertTrue(
					found[0].startswith(f"{path}: nobody runs this test. Name it test_*.py."), found
				)
				self.assertIn("scripts/ci/test_runs.toml", found[0])

	def test_the_list_takes_it_with_a_reason(self):
		files = {**FILES, "web/a.spec.js": ""}
		self.assertEqual(problems(files, out=[{"files": ["web/*"], "reason": "needs a till"}]), [])
		self.assertIn("has no reason", problems(files, out=[{"files": ["web/*"], "reason": " "}])[0])

	def test_a_stale_line_of_the_list_is_red(self):
		self.assertIn("matches no test file", problems(FILES, out=[{"files": ["gone/*"], "reason": "x"}])[0])
		both = problems(FILES, out=[{"files": ["app/tests/test_a.py"], "reason": "x"}])
		self.assertIn("a run has it and the list says nothing runs it", both[0])

	def test_a_file_named_like_a_test_that_holds_none_is_red(self):
		files = {**FILES, "app/tests/test_drill.py": "def run():\n\treturn 1\n"}
		self.assertIn("named like a test and holds none", problems(files)[0])
		self.assertEqual(problems(files, ignore=["app/tests/test_drill.py"]), [])
		self.assertEqual(
			problems(files, out=[{"files": ["app/tests/test_drill.py"], "reason": "by hand"}]), []
		)

	def test_a_job_that_names_its_files_covers_only_those(self):
		files = {
			**FILES,
			"ci.sh": "the-suite\nnode web/a.test.cjs\n",
			"web/a.test.cjs": "",
			"web/b.test.cjs": "",
		}
		run = {"name": "web", "files": ["web/*"], "started_by": "ci.sh", "text": "node {file}"}
		found = problems(files, run=[*TABLE["run"], run])
		self.assertEqual([line.split(":")[0] for line in found], ["web/b.test.cjs"])

	def test_a_run_nobody_starts_any_more_is_red(self):
		self.assertIn("is not started any more", problems({**FILES, "ci.sh": "nothing\n"})[0])


if __name__ == "__main__":
	unittest.main()
