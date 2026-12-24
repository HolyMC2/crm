"""skipped_tests: which skips a run may have, and that the list names real tests."""

import json
import re
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import skipped_tests as S

ROOT = HERE.parents[1]
TABLE = {
	"lease": [{"tests": ["crm.a.test_a.TestA.test_one"], "reason": "x"}],
	"nowhere": [{"tests": ["crm.a.test_b.TestB.*"], "reason": "y"}],
}


class SkippedTests(unittest.TestCase):
	def test_a_skip_that_is_not_listed_is_red_and_says_why_it_skipped(self):
		skips = {
			"crm.a.test_a.TestA.test_one": "no taller",
			"crm.a.test_b.TestB.test_any": "no key",
			"crm.a.test_a.TestA.test_two": "site has no tile",
		}
		found = S.unlisted(skips, TABLE)
		self.assertEqual(len(found), 1, found)
		self.assertIn(
			"crm.a.test_a.TestA.test_two skipped («site has no tile») and nothing else runs it", found[0]
		)
		self.assertIn(S.WHERE, found[0])

	def test_a_listed_test_that_skips_no_more_is_named(self):
		self.assertEqual(
			S.stale({"crm.a.test_b.TestB.test_any": "no key"}, TABLE), ["crm.a.test_a.TestA.test_one"]
		)

	def test_a_skip_is_kept_with_its_reason_whole_classes_too(self):
		inner = unittest.TestResult.addSkip
		self.addCleanup(setattr, unittest.TestResult, "addSkip", inner)
		watch = S.Watch()

		class Whole(unittest.TestCase):
			@classmethod
			def setUpClass(cls):
				raise unittest.SkipTest("no app")

			def test_x(self):
				pass

		class One(unittest.TestCase):
			def test_x(self):
				with self.subTest("second row"):
					self.skipTest("no row")

		load = unittest.defaultTestLoader.loadTestsFromTestCase
		runners = type("RunnersResult", (unittest.TestResult,), {})
		unittest.TestSuite([load(Whole), load(One)]).run(runners())
		load(type("Inner", (One,), {})).run(unittest.TestResult())
		self.assertEqual(
			sorted(name.split(">.")[-1] for name in watch.skips), ["Whole.setUpClass", "One.test_x"][::-1]
		)
		self.assertIn("no row [second row]", watch.skips.values())
		with tempfile.TemporaryDirectory() as folder:
			watch.write(Path(folder) / "test-skips-1.json")
			(Path(folder) / "test-skips-2.json").write_text(json.dumps({"b": "two"}))
			self.assertEqual(len(S.read_skips(Path(folder))), 3)

	def test_the_list_names_real_tests_with_a_reason(self):
		table = S.load()
		for entry in [*table["lease"], *table["nowhere"]]:
			self.assertTrue(entry["reason"].strip(), entry)
			for pattern in entry["tests"]:
				module, cls, test = S.module_of(pattern), *pattern.rsplit(".", 2)[1:]
				text = (ROOT / (module.replace(".", "/") + ".py")).read_text(encoding="utf-8")
				if cls != "*" and not cls.startswith("test_"):
					self.assertRegex(text, rf"(?m)^class {re.escape(cls)}\(", pattern)
				if not test.endswith("*"):
					self.assertIn(f"def {test}(", text, pattern)


if __name__ == "__main__":
	unittest.main()
