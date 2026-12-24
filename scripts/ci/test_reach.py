"""What a test module ran is recorded, and a change selects the modules it can reach (reach.py)."""

import json
import subprocess
import sys
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import changed_scope as scope
import reach

API = '''
import json
from crm.limits import MAX

LIMIT = MAX * 2


def total(rows):
	"""Sums."""
	return sum(rows)


def capped(rows):
	return min(total(rows), LIMIT)


def label(name):
	return f"<{name}>"


class Deal:
	color = "red"

	def save(self):
		return label("deal")
'''
FILES = {
	"crm/__init__.py": "",
	"crm/hooks.py": "app_name = 'crm'\n",
	"crm/limits.py": "MAX = 5\nMIN = 1\n",
	"crm/api.py": API,
	"crm/tests/__init__.py": "",
	"crm/tests/helpers.py": "def shop():\n\treturn 1\n",
	"crm/tests/test_total.py": "from crm.api import total\n",
	"crm/tests/test_capped.py": "from crm.tests.helpers import shop\n",
	"crm/tests/test_label.py": "X = 1\n",
	"crm/tests/test_child.py": "from crm.tests.test_label import X\n",
	"crm/tests/test_source.py": "Y = 1\n",
	"crm/tests/test_boot_gates.py": "",
	"crm/tests/test_permissions.py": "",
}


def record(*units, files=()):
	return {"units": [f"crm/api.py::{unit}" for unit in units], "files": list(files), "seconds": 1}


RECORDS = {
	"crm.tests.test_total": record("total"),
	"crm.tests.test_capped": record("total", "capped"),
	"crm.tests.test_label": record("label", "Deal.save"),
	"crm.tests.test_child": record(),
	"crm.tests.test_source": record(files=["crm/limits.py", "crm/pages"]),
	"crm.tests.test_boot_gates": record(),
	"crm.tests.test_permissions": record(),
}


class SelectionTests(unittest.TestCase):
	def setUp(self):
		self.addCleanup((directory := tempfile.TemporaryDirectory()).cleanup)
		self.root = Path(directory.name)
		for path, text in FILES.items():
			self.write(path, text)

	def write(self, path, text):
		(self.root / path).parent.mkdir(parents=True, exist_ok=True)
		(self.root / path).write_text(text)

	def pick(self, edits, *, records=RECORDS, everyone=()):
		"""The modules (without the smoke set) that run once `edits` {path: text or None} are made."""
		for path, text in edits.items():
			if text is None:
				(self.root / path).unlink()
			else:
				self.write(path, text)
		found = {module: ("sha", row, set(everyone)) for module, row in records.items()}
		picked, self.why = reach.select(
			reach.Tree(self.root), found, lambda sha: list(edits), lambda sha, path: FILES.get(path)
		)
		if picked is None:
			return None
		return [m.removeprefix("crm.tests.test_") for m in picked if m not in reach.SMOKE]

	def edit(self, before, after, path="crm/api.py"):
		self.assertIn(before, FILES[path])
		return {path: FILES[path].replace(before, after)}

	def test_a_changed_body_runs_the_modules_that_entered_it(self):
		self.assertEqual(self.pick(self.edit("sum(rows)", "sum(rows) + 1")), ["capped", "total"])

	def test_a_method_is_its_own_unit(self):
		self.assertEqual(self.pick(self.edit('label("deal")', 'label("x")')), ["label"])

	def test_a_function_that_is_gone_runs_the_modules_that_entered_it(self):
		self.assertEqual(self.pick(self.edit('def label(name):\n\treturn f"<{name}>"\n', "")), ["label"])

	def test_the_smoke_set_always_runs(self):
		self.pick({"crm/api.py": API + "\n\ndef fresh():\n\treturn 2\n"})
		self.assertIn("0 of", self.why)

	def test_a_new_function_reaches_nothing_by_itself(self):
		self.assertEqual(self.pick({"crm/api.py": API + "\n\ndef fresh():\n\treturn 2\n"}), [])

	def test_a_constant_reaches_what_stands_on_it_in_other_files(self):
		# limits.MAX -> api.LIMIT -> capped(); test_source reads limits.py itself.
		self.assertEqual(self.pick(self.edit("MAX = 5", "MAX = 6", "crm/limits.py")), ["capped", "source"])

	def test_a_new_signature_or_decorator_reaches_callers_and_the_tests_that_name_it(self):
		self.assertEqual(
			self.pick(self.edit("def total(rows):", "def total(rows, zero=0):")), ["capped", "total"]
		)
		self.setUp()
		self.assertEqual(self.pick(self.edit("def label(name):", "@json.loads\ndef label(name):")), ["label"])

	def test_a_name_that_changes_kind_reaches_what_names_it(self):
		self.assertEqual(
			self.pick(self.edit("def label(name):", "label = str\n\n\ndef other(name):")), ["label"]
		)

	def test_a_new_name_that_hides_a_builtin_reaches_what_uses_it(self):
		self.assertEqual(
			self.pick(self.edit("import json\n", "import json\nfrom crm.limits import sum\n")),
			["capped", "total"],
		)

	def test_a_class_whose_shape_changed_runs_everything(self):
		self.assertIsNone(self.pick(self.edit('color = "red"', 'color = "blue"')))
		self.setUp()
		self.assertIsNone(
			self.pick(self.edit("\tdef save(self):", "\tdef validate(self):\n\t\tpass\n\n\tdef save(self):"))
		)

	def test_a_test_file_runs_itself_and_those_that_import_from_it(self):
		self.assertEqual(self.pick({"crm/tests/test_label.py": "X = 2\n"}), ["child", "label"])
		self.setUp()
		self.assertEqual(self.pick({"crm/tests/helpers.py": "def shop():\n\treturn 2\n"}), ["capped"])

	def test_the_apps_code_under_a_tests_name_is_not_a_test(self):
		root = HERE.parents[1]
		named = [p.relative_to(root).as_posix() for p in (root / "crm").rglob("test_*.py")]
		empty = {p for p in named if "TestCase" not in (root / p).read_text(encoding="utf-8")}
		self.assertEqual(empty, set(reach.NOT_TESTS))
		path = reach.NOT_TESTS[0]
		self.write(path, "def send():\n\treturn 1\n")
		rows = {**RECORDS, "crm.tests.test_total": {"units": [f"{path}::send"], "files": [], "seconds": 1}}
		with patch.dict(FILES, {path: "def send():\n\treturn 1\n"}):
			self.assertEqual(self.pick({path: "def send():\n\treturn 2\n"}, records=rows), ["total"])

	def test_a_source_file_or_folder_a_test_reads(self):
		self.assertEqual(self.pick({"crm/limits.py": FILES["crm/limits.py"] + "NEW = 1\n"}), ["source"])
		self.setUp()
		self.assertEqual(self.pick({"crm/pages/new.py": "A = 1\n"}), ["source"])

	def test_a_module_without_a_record_runs(self):
		rows = {k: v for k, v in RECORDS.items() if k != "crm.tests.test_child"}
		self.assertEqual(self.pick({"crm/pages.py": "A = 1\n"}, records=rows), ["child"])

	def test_what_it_cannot_follow_runs_everything(self):
		for path in (
			"crm/hooks.py",
			"crm/patches/v1/x.py",
			"crm/install.py",
			"crm/deal.json",
			"scripts/ci/local.sh",
		):
			with self.subTest(path):
				self.assertIsNone(self.pick({path: "x = 1\n"}))
		self.setUp()
		self.assertIsNone(self.pick(self.edit("import json\n", "import json\nprint(1)\n")))
		self.assertIsNone(self.pick({"crm/api.py": "def broken(:\n"}))
		self.assertIsNone(self.pick({}, records={}))

	def test_what_runs_before_the_tests_runs_everything(self):
		self.assertIsNone(self.pick(self.edit("sum(rows)", "sum(rows) + 1"), everyone=["crm/api.py::total"]))
		self.setUp()
		self.assertIsNone(self.pick({"crm/limits.py": "MAX = 5\n"}, everyone=["crm/limits.py"]))


class RecordsTests(unittest.TestCase):
	def test_the_newest_record_of_a_commit_head_holds(self):
		with tempfile.TemporaryDirectory() as directory:
			folder = Path(directory) / "reach"
			for index, (sha, rows) in enumerate(
				[
					("old", {"a": record("total"), "b": record("total")}),
					("new", {"a": record("label")}),
					("elsewhere", {"b": record("label")}),
				]
			):
				(Path(directory) / "shard.json").write_text(json.dumps({"everyone": [], "modules": rows}))
				path = reach.keep([Path(directory) / "shard.json"], folder, sha)
				import os

				os.utime(path, (1000 + index, 1000 + index))
			found = reach.records(folder, lambda sha: sha != "elsewhere")
		self.assertEqual({m: sha for m, (sha, _, _) in found.items()}, {"a": "new", "b": "old"})

	def test_a_run_where_nothing_passed_leaves_no_record(self):
		with tempfile.TemporaryDirectory() as directory:
			(Path(directory) / "shard.json").write_text(json.dumps({"everyone": [], "modules": {}}))
			self.assertIsNone(reach.keep([Path(directory) / "shard.json"], Path(directory) / "reach", "sha"))


# A stand-in Frappe and app, in a process of its own: an audit hook stays until the process ends.
STUB = """
import sys, types, unittest
from pathlib import Path

root = Path(sys.argv[1])
sys.path[:0] = [str(root), sys.argv[2]]
frappe, testing, runner = (types.ModuleType(n) for n in ("frappe", "frappe.testing", "frappe.testing.runner"))
frappe.local = types.SimpleNamespace(db=1)
frappe.clear_cache = lambda: None

class TestRunner:
	def _prepare_category(self):
		import crm.app
		crm.app.prepared()

runner.TestRunner = TestRunner
sys.modules.update({"frappe": frappe, "frappe.testing": testing, "frappe.testing.runner": runner})
import json, reach

recorder = reach.Recorder(root)
reach.watch(recorder)
recorder.start()
suite = unittest.TestSuite()
for name in ("crm.tests.test_one", "crm.tests.test_two", "crm.tests.test_three"):
	suite.addTests(unittest.defaultTestLoader.loadTestsFromName(name))
TestRunner()._prepare_category()
sorted((root / "crm/tests").iterdir())  # as Frappe's discovery does
unittest.TextTestRunner(stream=open("/dev/null", "w")).run(suite)
print(json.dumps(recorder.result()))
"""
APP_FILES = {
	"crm/__init__.py": "",
	"crm/tests/__init__.py": "",
	"crm/app.py": """
		import functools
		import os

		def at_import():
			return len(os.listdir(os.path.dirname(__file__) + "/pages"))

		VALUE = at_import()

		def prepared():
			return 1

		def shared():
			return inner()

		def inner():
			return (lambda: 2)()

		@functools.cache
		def kept():
			return inner()

		_answers: dict[str, int] = {}

		def remembered():
			if "x" not in _answers:
				_answers["x"] = inner()
			return _answers["x"]
	""",
	"crm/pages/home.py": "",
	"crm/tests/test_one.py": """
		import unittest
		from pathlib import Path
		from crm import app

		SOURCE = Path(app.__file__).read_text()

		class One(unittest.TestCase):
			def test_shared(self):
				app.shared(), app.shared(), app.kept(), app.remembered()
	""",
	"crm/tests/test_two.py": """
		import unittest
		from crm import app

		class Two(unittest.TestCase):
			@classmethod
			def tearDownClass(cls):
				assert not FAIL_AT_THE_END

			def test_kept(self):
				self.assertEqual(app.kept(), 2)

		class Red(unittest.TestCase):
			def test_red(self):
				self.assertEqual(1, app.shared()) if FAIL else None

		FAIL = False
		FAIL_AT_THE_END = False
	""",
	"crm/tests/test_three.py": """
		import unittest
		from crm import app

		class Three(unittest.TestCase):
			def test_remembered(self):
				self.assertEqual(app.remembered(), 2)
	""",
}


class RecorderTests(unittest.TestCase):
	def run_app(self, red="NOTHING"):
		with tempfile.TemporaryDirectory() as directory:
			for path, text in APP_FILES.items():
				(Path(directory) / path).parent.mkdir(parents=True, exist_ok=True)
				text = textwrap.dedent(text)
				(Path(directory) / path).write_text(text.replace(f"{red} = False", f"{red} = True"))
			done = subprocess.run(
				[sys.executable, "-c", STUB, directory, str(HERE)],
				text=True,
				capture_output=True,
				check=False,
			)
		self.assertEqual(done.returncode, 0, done.stderr)
		return json.loads(done.stdout)

	def test_each_module_is_recorded_with_all_it_ran_even_what_another_ran_before(self):
		result = self.run_app()
		one, two, three = (result["modules"][f"crm.tests.test_{name}"] for name in ("one", "two", "three"))
		app = {unit.partition("::")[2] for unit in one["units"] if unit.startswith("crm/app.py")}
		self.assertEqual(app, {"shared", "inner", "kept", "remembered"})
		# A value kept in a cache by the first module is computed again under the second.
		self.assertIn("crm/app.py::kept", two["units"])
		self.assertIn("crm/app.py::inner", two["units"])
		self.assertNotIn("crm/app.py::shared", two["units"])
		# So is one that a module keeps in a dict of its own.
		self.assertIn("crm/app.py::inner", three["units"])
		self.assertEqual(one["files"], ["crm/app.py"])
		self.assertEqual(two["files"], [])

	def test_what_runs_before_the_tests_is_every_modules(self):
		units = self.run_app()["everyone"]
		self.assertIn("crm/app.py::prepared", units)
		# What an app module does while it loads, whoever loads it first.
		self.assertIn("crm/app.py::at_import", units)
		# A folder counts when the app's own code lists it.
		self.assertIn("crm/pages", units)
		self.assertNotIn("crm/tests", units)

	def test_a_module_that_failed_leaves_no_record(self):
		# Its class's teardown runs once the next module's turn has come.
		for red in ("FAIL", "FAIL_AT_THE_END"):
			with self.subTest(red):
				self.assertEqual(
					sorted(self.run_app(red)["modules"]), ["crm.tests.test_one", "crm.tests.test_three"]
				)


class ScopeTests(unittest.TestCase):
	def reached(self, changes, picked=("crm.tests.test_deals",)):
		answer = (list(picked) if picked is not None else None, "why")
		with (
			patch.object(scope.reach, "git_select", return_value=answer),
			patch.object(scope, "edited_translation_tests", return_value=["crm.tests.test_d12"]),
		):
			return scope.reached_tests(changes, "base", "folder", ["crm.tests.test_shell_boot"])[0]

	def test_edited_translations_and_the_registry_add_their_modules(self):
		self.assertEqual(self.reached([("crm/api/deals.py", 1, 1)]), ["crm.tests.test_deals"])
		self.assertEqual(
			self.reached([("crm/api/deals.py", 1, 1), ("crm/locale/es.po", 1, 1)]),
			["crm.tests.test_d12", "crm.tests.test_deals"],
		)
		self.assertEqual(
			self.reached([("crm/api/deals.py", 1, 1), ("crm/locale/es.po", 1, 0)]), ["crm.tests.test_deals"]
		)
		self.assertEqual(
			self.reached(
				[("crm/api/deals.py", 1, 1), ("frontend/src/vendor/muelle-shell/contracts/registry.ts", 1, 1)]
			),
			["crm.tests.test_deals", "crm.tests.test_shell_boot"],
		)

	def test_the_whole_suite_stays_whole(self):
		self.assertIsNone(self.reached([("crm/hooks.py", 1, 1)], picked=None))

	def test_only_the_paths_the_tests_can_notice_are_compared(self):
		paths = [
			"crm/api/deals.py",
			"frontend/src/a.vue",
			"docs/CI.md",
			"crm/locale/es.po",
			"scripts/ci/commit.sh",
			"crm/hooks.py",
		]
		self.assertEqual(scope.needs_tests(paths), ["crm/api/deals.py", "crm/hooks.py"])


if __name__ == "__main__":
	unittest.main()
