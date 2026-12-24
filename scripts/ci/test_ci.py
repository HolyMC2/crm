"""Fast-path classification and gate verdicts (SHELL-D10), without Docker or a site."""

import contextlib
import copy
import importlib.util
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import types
import unittest
from datetime import date, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest import mock
from unittest.mock import Mock, patch

SCRIPTS = Path(__file__).resolve().parent


def load(name):
	spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
	module = importlib.util.module_from_spec(spec)
	spec.loader.exec_module(module)
	return module


scope = load("changed_scope")

gate = load("gate")


class ClassifyTests(unittest.TestCase):
	def test_frontend_only_skips_server_and_shell(self):
		server, shell, _ = scope.classify(
			[("frontend/src/pages/Hoy.vue", 4, 2), ("frontend/tests/unit/hoy.test.js", 9, 0)]
		)
		self.assertEqual((server, shell), (False, False))

	def test_docs_markdown_and_added_translations_stay_on_the_fast_path(self):
		server, _, reason = scope.classify(
			[
				("docs/CI.md", 3, 3),
				("README.md", 1, 1),
				("crm/locale/es.po", 12, 0),
				("crm/locale/main.pot", 4, 4),
				("frontend/src/App.vue", 1, 1),
			]
		)
		self.assertFalse(server)
		self.assertIn("fast path", reason)

	def test_a_changed_translation_needs_server(self):
		# test_pipeline and test_documentos assert Spanish msgstr values; TranslationTests say which modules run.
		server, _, _ = scope.classify([("frontend/src/App.vue", 1, 1), ("crm/locale/es.po", 1, 1)])
		self.assertTrue(server)

	def test_python_hooks_patches_doctypes_and_ci_run_the_full_suite(self):
		for path in (
			"crm/api/deals.py",
			"crm/hooks.py",
			"crm/patches.txt",
			"crm/patches/v1_0/fix.py",
			"crm/fcrm/doctype/crm_deal/crm_deal.json",
			"pyproject.toml",
			".github/workflows/migration-test.yml",
			"scripts/ci/inside-container.sh",
			"crm/public/js/desk.js",
			"crm/www/crm.html",
		):
			with self.subTest(path=path):
				server, _, _ = scope.classify([("frontend/src/App.vue", 1, 0), (path, 1, 0)])
				self.assertTrue(server)

	def test_what_the_container_does_not_take_needs_no_server(self):
		for path in (
			".jargon-allow",
			".pre-commit-config.yaml",
			"e2e/tests/convert.spec.ts",
			"package.json",
			".github/workflows/linters.yml",
			"scripts/ci/check_test_runs.py",
			"scripts/ci/test_runs.toml",
		):
			with self.subTest(path=path):
				self.assertEqual(scope.classify([(path, 1, 1)])[:2], (False, False))
				self.assertEqual(scope.needs_tests([path, "crm/api/deals.py"]), ["crm/api/deals.py"])

	def test_the_container_takes_only_the_native_paths(self):
		script = (ROOT / "scripts/ci/inside-container.sh").read_text(encoding="utf-8")
		script = "\n".join(line for line in script.splitlines() if not line.lstrip().startswith("#"))
		# The commit is mounted at /candidate; .ci-base and .ci-tools are the run's own folders.
		taken = set(re.findall(r"/candidate/([\w./$-]+)", script)) - {"$registry"}
		taken |= set(re.findall(r"^registry=(\S+)", script, re.M))
		copied = re.search(r"^copy_crm\(\) \{.*?^\}", script, re.M | re.S).group(0)
		taken |= {
			f"{name}/x" if name == "crm" else name
			for name in re.findall(r'cp (?:-a )?"\$1/([\w.]+)"', copied)
		}
		self.assertIn("crm/x", taken)
		self.assertIn("pyproject.toml", taken)
		own = {path for path in taken if path.startswith((".ci-base", ".ci-tools"))}
		self.assertEqual({path for path in taken - own if not scope.matches(path, scope.NATIVE_PATHS)}, set())
		mounts = (ROOT / "scripts/ci/integration-compose.yml").read_text(encoding="utf-8")
		self.assertEqual(re.findall(r"^\s+- \.\.\S*", mounts, re.M), ["      - ../..:/candidate:ro"])

	def test_the_upgrade_suite_runs_only_when_migrate_has_something_to_apply(self):
		reached = {"crm/install.py", "crm/pipeline/services/configuration.py"}
		for path in (
			"crm/fcrm/doctype/crm_deal/crm_deal.json",
			"crm/patches.txt",
			"crm/modules.txt",
			"crm/patches/v1_0/x.py",
			"crm/hooks.py",
			"crm/install.py",
			"crm/pipeline/services/configuration.py",
			"scripts/ci/inside-container.sh",
			"scripts/ci/migration-probe.py",
		):
			self.assertTrue(scope.migration_suite([(path, 1, 0)], True, reached), path)
		for path in (
			"crm/api/hoy.py",
			"crm/api/shell.py",
			"crm/business_settings.py",
			"crm/tests/test_hoy_boot.py",
			"crm/locale/es.po",
			"scripts/ci/whitelist_permissions.json",
			"scripts/ci/server_translations_baseline.json",
			"scripts/ci/check_slop.py",
			"scripts/ci/test_ci.py",
		):
			self.assertFalse(scope.migration_suite([(path, 1, 1)], True, reached), path)
		self.assertFalse(scope.migration_suite([("crm/hooks.py", 1, 0)], False, reached))

	def test_this_checkout_reaches_the_migrate_hooks_and_what_they_import(self):
		reached = scope.migrate_modules()
		for expected in (
			"crm/install.py",
			"crm/permissions/framework.py",
			"crm/api/deal_queues.py",
			"crm/api/list_tokens.py",
			"crm/pipeline/services/configuration.py",
			"crm/pipeline/services/migration.py",
			"crm/shell_dictionary.py",
		):
			self.assertIn(expected, reached)
		for unrelated in (
			"crm/hooks.py",
			"crm/api/shell.py",
			"crm/business_settings.py",
			"crm/api/doc.py",
			"crm/api/documentos.py",
			"crm/api/conversations.py",
			"crm/demo/api.py",
		):
			self.assertNotIn(unrelated, reached)
		self.assertLess(len(reached), 30)

	def test_migrate_modules_follows_used_symbols_and_ignores_unused_top_level_imports(self):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			(root / "crm/api").mkdir(parents=True)
			(root / "crm/hooks.py").write_text('after_migrate = ["crm.api.hook.run"]\n', encoding="utf-8")
			(root / "crm/api/hook.py").write_text(
				"from typing import TYPE_CHECKING\n"
				"from crm.api.unused import untouched\n"
				"from crm.api.constants import USED_CONST\n"
				"if TYPE_CHECKING:\n"
				"\tfrom crm.api.type_only import OnlyType\n"
				"LOCAL_DATA = [USED_CONST]\n"
				"def run():\n"
				"\tfrom crm.api.called import do_work\n"
				"\treturn do_work(LOCAL_DATA)\n",
				encoding="utf-8",
			)
			(root / "crm/api/unused.py").write_text("def untouched():\n\treturn 1\n", encoding="utf-8")
			(root / "crm/api/type_only.py").write_text("class OnlyType:\n\tpass\n", encoding="utf-8")
			(root / "crm/api/constants.py").write_text("USED_CONST = 'ok'\n", encoding="utf-8")
			(root / "crm/api/called.py").write_text("def do_work(x):\n\treturn x\n", encoding="utf-8")
			reached = scope.migrate_modules(root)
			self.assertEqual(reached, {"crm/api/hook.py", "crm/api/constants.py", "crm/api/called.py"})

	def test_static_ci_files_stay_on_fast_path_and_never_trigger_shell_or_migration_suite(self):
		for path in (
			"scripts/ci/whitelist_permissions.json",
			"scripts/ci/server_translations_baseline.json",
			"scripts/ci/check_slop.py",
			"scripts/ci/commit.sh",
			"scripts/ci/test_ci.py",
		):
			with self.subTest(path=path):
				self.assertEqual(scope.classify([(path, 1, 0)])[:2], (False, False))
		server, shell, _ = scope.classify(
			[
				("crm/api/shell.py", 10, 0),
				("crm/business_settings.py", 5, 0),
				("scripts/ci/whitelist_permissions.json", 1, 0),
			]
		)
		self.assertEqual((server, shell), (True, True))
		self.assertFalse(
			scope.migration_suite(
				[
					("crm/api/shell.py", 10, 0),
					("crm/business_settings.py", 5, 0),
					("scripts/ci/whitelist_permissions.json", 1, 0),
				],
				server,
				scope.migrate_modules(),
			)
		)

	def test_shell_api_paths_start_the_shell_job(self):
		for path in (
			"crm/api/shell.py",
			"crm/api/documentos.py",
			"crm/api/documentos/records.py",
			"crm/tests/test_shell_boot.py",
			"crm/tests/test_documentos_list.py",
			".github/workflows/server-tests.yml",
			"scripts/ci/changed_scope.py",
		):
			with self.subTest(path=path):
				self.assertTrue(scope.classify([(path, 1, 0)])[1])

	def test_registry_change_runs_shell_job_but_not_server(self):
		server, shell, _ = scope.classify([("frontend/src/vendor/muelle-shell/contracts/registry.ts", 2, 1)])
		self.assertEqual((server, shell), (False, True))

	def test_a_marked_test_module_starts_the_shell_job(self):
		path = "crm/tests/test_hoy_boot.py"
		self.assertFalse(scope.classify([(path, 1, 0)])[1])
		self.assertTrue(scope.classify([(path, 1, 0)], marked={path})[1])

	def test_other_python_does_not_start_the_shell_job(self):
		self.assertFalse(scope.classify([("crm/api/deals.py", 1, 0)])[1])

	def test_nothing_known_runs_everything(self):
		self.assertEqual(scope.classify([])[:2], (True, True))


class TranslationTests(unittest.TestCase):
	def picked(self, **entries):
		"""The test modules an app of five picks when these messages' translations changed."""
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			for path, text in {
				"crm/api/deals.py": 'LABELS = ["Lost deal"]\nfrappe.throw(_("Deal {0} was not found."))\n',
				"crm/fcrm/doctype/crm_deal/crm_deal.json": '{"label": "On hold"}',
				"crm/tests/helper.py": 'WORDS = "Trato perdido"\n',
				"crm/tests/test_catalog.py": 'PO = "locale/es.po"\n',
				"crm/tests/test_deals.py": 'self.assertIn("no se encontró", text)\n',
				"crm/tests/test_helped.py": "from crm.tests.helper import WORDS\n",
				"crm/tests/test_hold.py": 'self.assertEqual(label, "En pausa")\n',
				"crm/tests/test_other.py": 'x = "Guardar los cambios de hoy"\n',
			}.items():
				(root / path).parent.mkdir(parents=True, exist_ok=True)
				(root / path).write_text(text, encoding="utf-8")
			found = scope.translation_tests({k: set(v) for k, v in entries["of"].items()}, root)
			return [m.removeprefix("crm.tests.test_") for m in found]

	def test_the_modules_that_name_the_text_run_and_the_catalog_s_readers_always(self):
		for message, translations, expected in (
			("Deal {0} was not found.", ["El trato {0} no se encontró."], ["catalog", "deals"]),
			("Lost deal", ["Trato perdido", "Trato que se fue"], ["catalog", "helped"]),
			("On hold", ["En pausa"], ["catalog", "hold"]),
			# The server never sends it: a test that says part of the words is about something else.
			("Save today's changes", ["Guardar los cambios"], ["catalog", "other"]),
			("Save changes for {0}", ["Guardar los cambios de {0}"], ["catalog"]),
		):
			with self.subTest(message=message):
				self.assertEqual(self.picked(of={message: translations}), expected)

	def test_an_entry_counts_when_added_edited_or_removed(self):
		before = {(None, "a"): "uno", (None, "b"): "dos", (None, "c"): "tres"}
		after = {(None, "a"): "uno", (None, "b"): "DOS", ("menu", "d"): "cuatro"}
		self.assertEqual(
			scope.changed_entries(before, after), {"b": {"dos", "DOS"}, "c": {"tres"}, "d": {"cuatro"}}
		)

	def test_a_translation_that_loses_a_placeholder_runs_everything(self):
		self.assertIsNone(
			scope.changed_entries({(None, "{0} deals"): "{0} tratos"}, {(None, "{0} deals"): "tratos"})
		)
		self.assertIsNotNone(
			scope.changed_entries({(None, "{0} of {1}"): "{0} de {1}"}, {(None, "{0} of {1}"): "{1}: {0}"})
		)


class ShellModulesTests(unittest.TestCase):
	def test_named_and_marked_modules_are_selected(self):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			tests = root / "crm/tests"
			tests.mkdir(parents=True)
			(tests / "test_shell_boot.py").write_text("")
			(tests / "test_documentos_list.py").write_text("")
			(tests / "test_hoy_boot.py").write_text(f"import x\n{scope.SHELL_MARKER}\n")
			(tests / "test_deals.py").write_text(f"x = '{scope.SHELL_MARKER}'\n")
			self.assertEqual(
				scope.shell_modules(root),
				["crm.tests.test_documentos_list", "crm.tests.test_hoy_boot", "crm.tests.test_shell_boot"],
			)

	def test_this_checkout_selects_the_shell_boot_tests(self):
		self.assertIn("crm.tests.test_shell_boot", scope.shell_modules())


class GitTests(unittest.TestCase):
	def git(self, root, *args):
		subprocess.run(["git", *args], cwd=root, check=True, capture_output=True)

	def run_scope(self, root, base):
		output = Path(root) / "out.txt"
		script = Path(root) / "scripts/ci/changed_scope.py"
		script.parent.mkdir(parents=True, exist_ok=True)
		script.write_text((SCRIPTS / "changed_scope.py").read_text())
		for helper in ("check_server_translations.py", "reach.py"):
			shutil.copy(SCRIPTS / helper, script.parent)
		subprocess.run(
			["python3", str(script), "--base", base, "--github-output", str(output)],
			check=True,
			capture_output=True,
			env={**os.environ, "GITHUB_OUTPUT": ""},
		)
		return dict(line.split("=", 1) for line in output.read_text().splitlines())

	def repository(self, directory):
		root = Path(directory)
		self.git(root, "init", "-q", "-b", "doco-dev")
		self.git(root, "config", "user.email", "ci@example.com")
		self.git(root, "config", "user.name", "ci")
		(root / "crm/tests").mkdir(parents=True)
		(root / "crm/tests/test_shell_boot.py").write_text("")
		(root / "crm/locale").mkdir(parents=True)
		(root / "crm/locale/es.po").write_text('msgid "a"\nmsgstr "b"\n')
		(root / "frontend").mkdir()
		(root / "frontend/App.vue").write_text("<template/>\n")
		self.git(root, "add", ".")
		self.git(root, "commit", "-qm", "base")
		self.git(root, "checkout", "-qb", "lane/x")
		return root

	def test_frontend_lane_against_its_merge_base(self):
		with tempfile.TemporaryDirectory() as directory:
			root = self.repository(directory)
			(root / "frontend/App.vue").write_text("<template><b/></template>\n")
			with open(root / "crm/locale/es.po", "a") as catalog:
				catalog.write('msgid "c"\nmsgstr "d"\n')
			self.git(root, "commit", "-qam", "frontend")
			# Mainline moving on with Python must not count against the lane.
			self.git(root, "checkout", "-q", "doco-dev")
			(root / "crm/api.py").write_text("x = 1\n")
			self.git(root, "add", ".")
			self.git(root, "commit", "-qm", "mainline")
			self.git(root, "checkout", "-q", "lane/x")
			outputs = self.run_scope(root, "doco-dev")
			self.assertEqual((outputs["server"], outputs["shell"]), ("false", "false"))
			self.assertEqual(outputs["modules"], "crm.tests.test_shell_boot")

	def test_a_lane_that_only_edits_translations_runs_the_tests_that_name_them(self):
		with tempfile.TemporaryDirectory() as directory:
			root = self.repository(directory)
			(root / "crm/hooks.py").write_text("after_migrate = []\n")
			(root / "crm/tests/test_words.py").write_text('assert text == "b"\n')
			self.git(root, "add", ".")
			self.git(root, "commit", "-qm", "a test that names it")
			self.git(root, "branch", "-f", "doco-dev")
			catalog = root / "crm/locale/es.po"
			catalog.write_text('msgid "a"\nmsgstr "c"\n')
			self.git(root, "commit", "-qam", "edit")
			outputs = self.run_scope(root, "doco-dev")
			self.assertEqual(
				(outputs["server"], outputs["migration_suite"], outputs["test_modules"]),
				("true", "false", "crm.tests.test_words"),
			)
			(root / "crm/api.py").write_text("x = 1\n")
			self.git(root, "add", ".")
			self.git(root, "commit", "-qm", "and code")
			outputs = self.run_scope(root, "doco-dev")
			self.assertEqual((outputs["server"], outputs["test_modules"]), ("true", ""))

	def test_mainline_itself_and_unknown_base_run_everything(self):
		with tempfile.TemporaryDirectory() as directory:
			root = self.repository(directory)
			self.git(root, "checkout", "-q", "doco-dev")
			self.assertEqual(self.run_scope(root, "doco-dev")["server"], "true")
			outputs = self.run_scope(root, "no-such-branch")
			self.assertEqual((outputs["server"], outputs["shell"]), ("true", "true"))


class LeadAdsGraphVersionTests(unittest.TestCase):
	"""Here because these tests run on every land, with or without a change that reaches the server."""

	def _pinned(self):
		source = "crm/lead_syncing/doctype/lead_sync_source/facebook.py"
		text = (SCRIPTS.parents[1] / source).read_text(encoding="utf-8")
		return re.search(r'^FB_GRAPH_API_VERSION = "(v\d+\.\d+)"$', text, re.M)[1]

	def test_the_version_has_at_least_90_days_left(self):
		# Lead ads are Marketing API, which retires a version about a year after its release:
		# https://developers.facebook.com/documentation/ads-commerce/marketing-api/marketing-api-changelog
		known_ends = {
			"v23.0": date(2026, 6, 9),
			"v24.0": date(2026, 11, 10),
			"v25.0": date(2027, 2, 23),
			# Meta has not dated these two: a year after their release, as the ones above lasted.
			"v26.0": date(2027, 7, 29),
			"v27.0": date(2027, 11, 4),
		}
		version = self._pinned()
		ends = known_ends.get(version, date.min)
		self.assertGreaterEqual(
			ends - date.today(),
			timedelta(days=90),
			f"Meta stops answering {version} for lead ads around {ends}. Read the changelog linked above, "
			"correct the table with the date Meta gives and move FB_GRAPH_API_VERSION to the newest version "
			"whose lead ads changes the sync tolerates.",
		)


class GateTests(unittest.TestCase):
	def test_path_skipped_jobs_pass(self):
		ok, _ = gate.verdict(["changes=success", "test=skipped:false", "shell=skipped:false", "ruff=success"])
		self.assertTrue(ok)

	def test_needed_jobs_must_succeed(self):
		for spec in ("test=skipped:true", "test=failure:true", "test=cancelled:true", "test=:true"):
			with self.subTest(spec=spec):
				self.assertFalse(gate.verdict(["changes=success", spec])[0])

	def test_unknown_scope_fails_closed(self):
		# changes failed: its outputs are empty and the real jobs were skipped.
		self.assertFalse(gate.verdict(["changes=failure", "test=skipped:"])[0])
		self.assertFalse(gate.verdict(["test=skipped:"])[0])

	def test_a_failed_skippable_job_still_fails(self):
		self.assertFalse(gate.verdict(["test=failure:false"])[0])

	def test_an_advisory_job_is_reported_but_never_fails_the_gate(self):
		ok, lines = gate.verdict(["changes=success", "shell=failure:true:advisory"])
		self.assertTrue(ok)
		self.assertTrue(lines[1].startswith("warn shell: failure"))
		self.assertTrue(gate.verdict(["shell=skipped:false:advisory"])[0])
		self.assertFalse(gate.verdict(["changes=failure", "shell=success:true:advisory"])[0])

	def test_no_jobs_is_not_green(self):
		self.assertFalse(gate.verdict([])[0])


SCRIPTS_CI_IMAGE = Path(__file__).resolve().parent

ROOT = SCRIPTS_CI_IMAGE.parents[1]

spec = importlib.util.spec_from_file_location("ci_image", SCRIPTS_CI_IMAGE / "ci_image.py")

ci_image = importlib.util.module_from_spec(spec)

spec.loader.exec_module(ci_image)

FRAPPE = "a" * 40

ERPNEXT = "b" * 40

IMAGE = "ghcr.io/holymc2/doco-bench@sha256:" + "c" * 64

PATCHES = [
	{"file": "frappe/0001-a.patch", "sha256": "1" * 64},
	{"file": "erpnext/0001-b.patch", "sha256": "2" * 64},
]

RECORD = {"image": IMAGE, "frappe": FRAPPE, "erpnext": ERPNEXT, "patches": PATCHES}


def manifest(bench, patches=PATCHES, **commits):
	(bench / ".muelle").mkdir(parents=True)
	(bench / ci_image.MANIFEST).write_text(
		json.dumps({"apps": [{"name": name, "commit": commit} for name, commit in commits.items()]})
	)
	if patches is not None:
		receipt = [
			{"app": p["file"].split("/")[0], "base_commit": "0" * 40, "files": [], **p} for p in patches
		]
		(bench / ci_image.PATCH_RECEIPT).write_text(json.dumps({"schema_version": 1, "patches": receipt}))


class RecordTests(unittest.TestCase):
	def test_the_committed_record_names_an_image_and_its_framework_commits(self):
		record = ci_image.load()
		self.assertRegex(record["image"], ci_image.IMAGE)
		self.assertRegex(record["frappe"], ci_image.COMMIT)
		self.assertRegex(record["erpnext"], ci_image.COMMIT)
		self.assertTrue(ci_image.patch_hashes(record["patches"], "frappe"))

	def test_every_native_job_runs_the_recorded_image(self):
		record = ci_image.load()
		workflow = (ROOT / ".github/workflows/server-tests.yml").read_text()
		shell = re.findall(r"^\s*SHELL_CI_IMAGE:\s*(\S+)", workflow, re.M)
		self.assertEqual(shell, [record["image"]])
		# local.sh reads the record; a digest of its own would drift from it.
		local = (SCRIPTS_CI_IMAGE / "local.sh").read_text()
		self.assertNotRegex(local, r"doco-bench@sha256:[0-9a-f]{64}")
		self.assertIn("scripts/ci/image.json", local)

	def test_the_workflows_read_the_image_from_the_record_not_a_repository_variable(self):
		for path in sorted((ROOT / ".github").rglob("*.yml")):
			text = path.read_text()
			with self.subTest(path=path.name):
				self.assertNotIn("vars.CRM_CI_IMAGE", text)
				# The only digest a workflow may name is the record's (SHELL_CI_IMAGE).
				self.assertNotRegex(
					text, r"doco-bench@sha256:(?!" + ci_image.load()["image"][-64:] + ")[0-9a-f]{64}"
				)
				native = re.findall(
					r"^\s*CRM_CI_IMAGE:\s*(\S.*)$|setup-native-environment\n\s*with:\n\s*image:\s*(\S.*)$",
					text,
					re.M,
				)
				for job_image in ("".join(found).strip() for found in native):
					self.assertIn(
						job_image,
						(
							"${{ steps.image.outputs.image }}",
							"${{ env.SHELL_CI_IMAGE }}",
							"${{ inputs.image }}",
						),
					)
				if "steps.image.outputs.image" in text:
					self.assertIn("python3 scripts/ci/ci_image.py image", text)

	def test_the_cli_prints_the_image_for_local_sh(self):
		record = json.dumps(RECORD)
		result = subprocess.run(
			[sys.executable, str(SCRIPTS_CI_IMAGE / "ci_image.py"), "image", "/dev/stdin"],
			input=record,
			capture_output=True,
			text=True,
		)
		self.assertEqual((result.returncode, result.stdout.strip()), (0, IMAGE), result.stderr)

	def test_a_tag_a_short_commit_a_missing_framework_or_bad_patches_are_refused(self):
		cases = [
			{**RECORD, "image": "ghcr.io/holymc2/doco-bench:vall-lanes-x"},
			{**RECORD, "frappe": FRAPPE[:12]},
			{"image": IMAGE, "frappe": FRAPPE, "patches": PATCHES},
			{"image": IMAGE, "frappe": FRAPPE, "erpnext": ERPNEXT},
			{**RECORD, "patches": [{"file": "posawesome/0001-c.patch", "sha256": "3" * 64}]},
			{**RECORD, "patches": [{"file": "frappe/0001-a.patch", "sha256": "1" * 12}]},
			[],
		]
		for record in cases:
			with self.subTest(record=record), tempfile.TemporaryDirectory() as directory:
				path = Path(directory) / "image.json"
				path.write_text(json.dumps(record))
				with self.assertRaises(ValueError):
					ci_image.load(path)


class ImageFrameworkTests(unittest.TestCase):
	def mismatches(self, **image):
		with tempfile.TemporaryDirectory() as directory:
			manifest(Path(directory), **image)
			return ci_image.framework_mismatches(
				RECORD, ci_image.baked_commits(directory), ci_image.applied_patches(directory)
			)

	def test_an_image_baking_the_recorded_commits_and_patches_passes(self):
		other_app = [*PATCHES, {"file": "posawesome/0001-c.patch", "sha256": "3" * 64}]
		self.assertEqual(self.mismatches(frappe=FRAPPE, erpnext=ERPNEXT, crm="d" * 40), [])
		self.assertEqual(self.mismatches(patches=other_app, frappe=FRAPPE, erpnext=ERPNEXT), [])

	def test_an_image_with_another_frappe_or_no_erpnext_is_named(self):
		problems = self.mismatches(frappe="e" * 40)
		self.assertEqual(len(problems), 2)
		self.assertIn("frappe: the image bakes " + "e" * 40, problems[0])
		self.assertIn("erpnext: the image bakes no recorded commit", problems[1])

	def test_an_image_applying_other_patches_is_named(self):
		extra = [*PATCHES, {"file": "frappe/0002-d.patch", "sha256": "4" * 64}]
		problems = self.mismatches(patches=extra, frappe=FRAPPE, erpnext=ERPNEXT)
		self.assertEqual(
			problems,
			["frappe: the image applies 2 source patch(es), not the 1 scripts/ci/image.json records"],
		)
		problems = self.mismatches(patches=PATCHES[:1], frappe=FRAPPE, erpnext=ERPNEXT)
		self.assertEqual(
			problems,
			["erpnext: the image applies 0 source patch(es), not the 1 scripts/ci/image.json records"],
		)

	def test_an_image_without_a_source_manifest_or_patch_receipt_is_refused(self):
		with tempfile.TemporaryDirectory() as directory, self.assertRaises(ValueError):
			ci_image.baked_commits(directory)
		with tempfile.TemporaryDirectory() as directory:
			manifest(Path(directory), patches=None, frappe=FRAPPE, erpnext=ERPNEXT)
			with self.assertRaises(ValueError):
				ci_image.applied_patches(directory)


class MetadataDeletionTests(unittest.TestCase):
	@classmethod
	def setUpClass(cls):
		frappe_stub = types.ModuleType("frappe")
		frappe_stub.db = Mock()
		frappe_stub.get_doc = Mock()
		frappe_stub.get_all = Mock()
		frappe_stub.get_app_path = Mock(return_value="/synthetic/frappe")
		cache = types.ModuleType("frappe.cache_manager")
		cache.clear_controller_cache = Mock()
		base = types.ModuleType("frappe.model.base_document")
		base.get_controller = Mock()
		spec = importlib.util.spec_from_file_location(
			"migration_probe", Path(__file__).with_name("migration-probe.py")
		)
		cls.probe = importlib.util.module_from_spec(spec)
		with patch.dict(
			sys.modules,
			{"frappe": frappe_stub, "frappe.cache_manager": cache, "frappe.model.base_document": base},
		):
			spec.loader.exec_module(cls.probe)

	def setUp(self):
		self.before = {f"{doctype}:{name}": True for doctype, name in self.probe._REPLACEMENTS}
		self.after = dict(self.before)
		self.rows = [
			{"deleted_doctype": doctype, "deleted_name": name} for doctype, name in self.probe._REPLACEMENTS
		]
		self.scheduled_jobs = {}

	def validate(self):
		self.probe._validate_deletions(self.rows, self.before, self.after, self.scheduled_jobs)

	def test_migration_seed_preserves_native_historical_creation(self):
		for returned_creation in [self.probe._LEGACY_CREATION, "2026-09-23 00:00:00"]:
			with (
				self.subTest(returned_creation=returned_creation),
				tempfile.TemporaryDirectory() as directory,
			):
				organization = types.SimpleNamespace(name="CI Organization")
				organization.insert = lambda: organization
				lead = types.SimpleNamespace(name="CI Lead", status="Lead", creation=returned_creation)
				lead.insert = lambda: lead
				lead.reload = Mock()
				lead.add_comment = Mock(return_value=types.SimpleNamespace(name="CI Comment"))
				self.probe.frappe.get_doc.side_effect = [organization, lead]
				self.probe.frappe.get_doc.reset_mock()
				self.probe.frappe.db.set_value.reset_mock()
				snapshot_path = Path(directory) / "baseline.json"
				with (
					patch.object(self.probe, "_seed_erp_root"),
					patch.object(self.probe, "_snapshot_path", return_value=snapshot_path),
					patch.object(self.probe, "_owner_sources", return_value={}),
					patch.object(self.probe, "_metadata_state", return_value={}),
					patch.object(self.probe, "_item_groups", return_value=[]),
					patch.object(self.probe.frappe, "get_all", return_value=[]),
					patch.object(
						self.probe.frappe, "get_installed_apps", return_value=["frappe", "crm"], create=True
					),
				):
					if returned_creation == self.probe._LEGACY_CREATION:
						self.probe.seed()
						self.assertEqual(
							json.loads(snapshot_path.read_text())["lead_creation"], returned_creation
						)
					else:
						with self.assertRaisesRegex(AssertionError, "Historical fixture date"):
							self.probe.seed()
						self.assertFalse(snapshot_path.exists())
				self.assertNotIn("creation", self.probe.frappe.get_doc.call_args_list[1].args[0])
				self.probe.frappe.db.set_value.assert_called_once_with(
					"CRM Lead", "CI Lead", "creation", self.probe._LEGACY_CREATION, update_modified=False
				)
				lead.reload.assert_called_once()

	def test_empty_base_creates_canonical_native_root(self):
		self.probe.frappe.get_doc.reset_mock(side_effect=True)
		self.probe.frappe.get_doc.return_value = types.SimpleNamespace(
			is_group=1, parent_item_group="", insert=Mock()
		)
		with patch.object(self.probe, "_item_groups", return_value=[]):
			self.probe._seed_erp_root()
		self.probe.frappe.get_doc.assert_any_call(
			{
				"doctype": "Item Group",
				"item_group_name": "All Item Groups",
				"is_group": 1,
				"parent_item_group": "",
			}
		)
		self.probe.frappe.get_doc.return_value.insert.assert_called_once()

	def test_existing_canonical_root_is_not_rewritten(self):
		self.probe.frappe.get_doc.reset_mock(side_effect=True)
		self.probe.frappe.get_doc.return_value = types.SimpleNamespace(
			is_group=1, parent_item_group="", insert=Mock()
		)
		with patch.object(
			self.probe,
			"_item_groups",
			return_value=[{"name": "All Item Groups", "parent_item_group": "", "is_group": 1}],
		):
			self.probe._seed_erp_root()
		self.probe.frappe.get_doc.return_value.insert.assert_not_called()

	def test_conflicting_or_rootless_base_is_not_repaired(self):
		for name, parent in [("Equipos Seminuevos", ""), ("Orphan", "Missing")]:
			with (
				self.subTest(name=name),
				patch.object(
					self.probe,
					"_item_groups",
					return_value=[{"name": name, "parent_item_group": parent, "is_group": 0}],
				),
			):
				with self.assertRaises(AssertionError):
					self.probe._seed_erp_root()

	def test_root_and_existing_children_must_survive_unchanged(self):
		before = [
			{"name": "All Item Groups", "parent_item_group": "", "is_group": 1},
			{"name": "Existing child", "parent_item_group": "All Item Groups", "is_group": 0},
		]
		self.probe._validate_item_groups(
			before,
			[*before, {"name": "New companion group", "parent_item_group": "All Item Groups", "is_group": 0}],
		)
		for altered in [
			[*before, {"name": "Unexpected root", "parent_item_group": "", "is_group": 1}],
			before[1:],
			[before[0]],
			[{**before[0], "is_group": 0}, before[1]],
			[before[0], {**before[1], "parent_item_group": "Elsewhere"}],
		]:
			with self.subTest(altered=altered), self.assertRaises(AssertionError):
				self.probe._validate_item_groups(before, altered)

	def test_each_audited_replacement_once_passes(self):
		self.assertEqual(
			set(self.probe._REPLACEMENTS),
			{("Property Setter", "Appointment-customer_email-reqd"), ("Workspace", "Taller")},
		)
		self.validate()

	def test_no_deletions_pass(self):
		self.rows = []
		self.validate()

	def test_business_records_and_other_metadata_are_never_allowed(self):
		for doctype, name in [
			("CRM Lead", "migration"),
			("DocType", "CRM Lead"),
			("Property Setter", "Appointment-customer_email-hidden"),
			("Workspace", "Mercado"),
			# Deleted and recreated by the previous audited image, no longer by this one.
			("Workspace", "Escáner"),
			("Number Card", "Mercado: Conteos activos"),
			("Desktop Icon", "Frappe Framework"),
			("Scheduled Job Type", "random-generated-name"),
		]:
			with (
				self.subTest(doctype=doctype, name=name),
				self.assertRaisesRegex(AssertionError, "Unexpected"),
			):
				self.probe._validate_deletions(
					[{"deleted_doctype": doctype, "deleted_name": name}], self.before, self.after
				)

	def test_only_snapshotted_legacy_crm_schedule_methods_may_be_removed(self):
		identity = ("Scheduled Job Type", "random-generated-name")
		row = {"deleted_doctype": identity[0], "deleted_name": identity[1]}
		self.scheduled_jobs[identity[1]] = {"method": "crm.api.outbox.recover_intents"}
		self.probe._validate_deletions([row], self.before, self.after, self.scheduled_jobs)
		for method in (
			"crm.some.other_job",
			"crm.api.outbox.retry_intent",
			"crm.api.event.trigger_offset_event_notifications",
		):
			with (
				self.subTest(method=method),
				self.assertRaisesRegex(AssertionError, "Unexpected scheduled job"),
			):
				self.scheduled_jobs[identity[1]] = {"method": method}
				self.probe._validate_deletions([row], self.before, self.after, self.scheduled_jobs)

	def test_duplicate_deletion_is_rejected(self):
		self.rows.append(self.rows[0])
		with self.assertRaisesRegex(AssertionError, "Repeated"):
			self.validate()

	def test_every_replacement_must_match_before_and_after(self):
		for key in [f"{doctype}:{name}" for doctype, name in self.probe._REPLACEMENTS]:
			for stage in ["before", "after"]:
				with self.subTest(key=key, stage=stage):
					getattr(self, stage)[key] = False
					with self.assertRaises(AssertionError):
						self.validate()
					getattr(self, stage)[key] = True

	def test_metadata_reader_checks_each_audited_field_and_a_missing_replacement(self):
		class Document(dict):
			__getattr__ = dict.get

		docs = {
			identity: Document(copy.deepcopy(fields)) for identity, fields in self.probe._REPLACEMENTS.items()
		}
		self.probe.frappe.db.exists.side_effect = lambda *identity: identity in docs
		self.probe.frappe.get_doc.side_effect = lambda *identity: docs[identity]
		state = self.probe._metadata_state()
		self.assertTrue(all(state.values()))
		self.probe._validate_deletions(self.rows, self.before, state)
		setter = ("Property Setter", "Appointment-customer_email-reqd")
		docs[setter]["value"] = "1"
		with self.assertRaisesRegex(AssertionError, "replacement"):
			self.probe._validate_deletions(self.rows, self.before, self.probe._metadata_state())
		docs[setter]["value"] = "0"
		workspace = ("Workspace", "Taller")
		docs[workspace]["is_hidden"] = 1
		with self.assertRaisesRegex(AssertionError, "replacement"):
			self.probe._validate_deletions(self.rows, self.before, self.probe._metadata_state())
		del docs[workspace]
		with self.assertRaisesRegex(AssertionError, "replacement"):
			self.probe._validate_deletions(self.rows, self.before, self.probe._metadata_state())


SPEC = importlib.util.spec_from_file_location(
	"parallel_tests", Path(__file__).resolve().parent / "parallel_tests.py"
)

pt = importlib.util.module_from_spec(SPEC)

SPEC.loader.exec_module(pt)


class ParallelTestsTests(unittest.TestCase):
	def test_a_shard_child_needs_no_site_flag(self):
		child = ["crm-shard-2.localhost", "/results/test-shard-2.txt", ""]
		self.assertEqual(pt.parse_args(["--run-shard", *child]).run_shard, child)

	def test_the_parent_needs_a_site(self):
		with self.assertRaises(SystemExit):
			pt.parse_args([])
		self.assertEqual(pt.parse_args(["--site", "s", "--shards", "3"]).shards, 3)

	def test_every_module_lands_on_exactly_one_shard_in_discovery_order(self):
		modules = [f"crm.tests.test_{i}" for i in range(10)]
		weights = {m: (i % 4) + 1 for i, m in enumerate(modules)}
		shards = pt.partition(modules, weights, 3)
		self.assertEqual(sorted(m for shard in shards for m in shard), sorted(modules))
		for shard in shards:
			self.assertEqual(shard, sorted(shard, key=modules.index))
		loads = [sum(weights[m] for m in shard) for shard in shards]
		self.assertLessEqual(max(loads) - min(loads), max(weights.values()))

	def test_more_shards_than_modules_leaves_no_empty_shard(self):
		self.assertEqual(
			pt.partition(["crm.tests.test_a"], {"crm.tests.test_a": 2}, 3), [["crm.tests.test_a"]]
		)

	def test_a_module_weighs_what_it_took_the_last_time(self):
		with tempfile.TemporaryDirectory() as folder:
			for age, (name, seconds) in enumerate([("new", 7.5), ("old", 90)]):
				path = Path(folder) / f"{name}.json"
				path.write_text(json.dumps({"modules": {"crm.tests.test_a": {"seconds": seconds}}}))
				os.utime(path, (1000 - age, 1000 - age))
			(Path(folder) / "broken.json").write_text("{")
			self.assertEqual(pt.measured(Path(folder)), {"crm.tests.test_a": 7.5})
		self.assertEqual(pt.measured(None), {})

	def test_an_unmeasured_module_weighs_its_test_methods_plus_one(self):
		with tempfile.TemporaryDirectory() as folder:
			path = Path(folder) / "test_x.py"
			path.write_text(
				"class T:\n\tdef test_a(self):\n\t\tpass\n\tdef test_b(self):\n\t\tpass\n\tdef helper(self):\n\t\tpass\n"
			)
			self.assertEqual(pt.weight(path), 3 * pt.SECONDS_PER_TEST)
			self.assertEqual(pt.weight(Path(folder) / "missing.py"), pt.SECONDS_PER_TEST)


# A stand-in frappe whose test runner records what each shard child was asked to run.
FAKE_TESTING = """
import json, os
def main(site=None, app=None, module=None):
	import frappe
	assert frappe.site == site, "frappe.init(site) must come before main()"
	with open(os.environ["FAKE_RUNS"], "a") as fh:
		fh.write(json.dumps({"cwd": os.path.basename(os.getcwd()), "site": site, "app": app, "module": module}) + "\\n")
	if site == os.environ.get("FAKE_RED_SITE"):
		raise SystemExit(1)
"""


class ShardRunTests(unittest.TestCase):
	"""The parent and its shard children for real, with frappe and the database copy stood in."""

	def run_parent(self, red_site="", imports="", seconds=20):
		with tempfile.TemporaryDirectory() as folder:
			root = Path(folder)
			fake = root / "fake/frappe/commands"
			fake.mkdir(parents=True)
			(root / "fake/frappe/__init__.py").write_text(
				"site = None\n\ndef init(name):\n\tglobal site\n\tsite = name\n"
				"\ndef connect():\n\tpass\n\ndef destroy():\n\tpass\n"
			)
			(fake / "__init__.py").write_text("")
			(fake / "testing.py").write_text(FAKE_TESTING)
			bench = root / "bench"
			(bench / "sites").mkdir(parents=True)
			runs = root / "runs.jsonl"
			env = {
				"PYTHONPATH": str(root / "fake"),
				"FAKE_RUNS": str(runs),
				"FAKE_RED_SITE": red_site,
				"CRM_CI_IMPORTS": imports,
			}
			modules = [f"crm.tests.test_{i}" for i in range(5)]
			out = io.StringIO()
			with (
				mock.patch.dict(os.environ, env),
				mock.patch.dict(sys.modules),
				mock.patch.object(sys, "path", [str(root / "fake"), *sys.path]),
				mock.patch.object(pt, "discover", return_value=(modules, root)),
				mock.patch.object(pt, "copy_site"),
				mock.patch.object(pt, "measured", return_value=dict.fromkeys(modules, seconds)),
				mock.patch.object(
					sys,
					"argv",
					["parallel_tests.py", "--site", "s1", "--shards", "3", "--logs", str(root / "logs")],
				),
				contextlib.redirect_stdout(out),
				contextlib.chdir(bench),
			):
				try:
					pt.main_()
					code = 0
				except SystemExit as exc:
					code = exc.code
			calls = [json.loads(line) for line in runs.read_text().splitlines()] if runs.exists() else []
			return code, calls, out.getvalue()

	def test_each_child_runs_its_modules_on_its_own_site_from_sites(self):
		code, calls, output = self.run_parent()
		self.assertEqual(code, 0, output)
		self.assertEqual({c["site"] for c in calls}, {"s1", "crm-shard-2.localhost", "crm-shard-3.localhost"})
		self.assertEqual({c["cwd"] for c in calls}, {"sites"})
		self.assertEqual(
			sorted(m for c in calls for m in c["module"]), [f"crm.tests.test_{i}" for i in range(5)]
		)
		self.assertTrue(all(c["app"] == "crm" for c in calls))

	def test_a_few_seconds_of_tests_share_one_site(self):
		_code, calls, _output = self.run_parent(seconds=1)
		self.assertEqual([c["site"] for c in calls], ["s1"])

	def test_a_changed_module_that_does_not_load_starts_no_test(self):
		with self.assertRaises(ModuleNotFoundError):
			self.run_parent(imports="json crm_module_that_is_gone")
		self.assertEqual(self.run_parent(imports="json")[0], 0)

	def test_a_red_shard_fails_the_run(self):
		code, calls, _output = self.run_parent(red_site="crm-shard-2.localhost")
		self.assertEqual(len(calls), 3)
		self.assertIn("shard(s) 2 failed", str(code))


SCRIPTS_RUNNER = Path(__file__).resolve().parent


class NativeRunnerTests(unittest.TestCase):
	def run_runner(
		self, mode="tests", *, failure="", coverage=False, omit_coverage=False, modules="", suite="true"
	):
		with tempfile.TemporaryDirectory() as directory:
			root = Path(directory)
			candidate = root / "candidate"
			results = root / "results"
			bench = root / "bench"
			for path in (results, bench / "env/bin", bench / "apps/crm", candidate / "scripts/ci"):
				path.mkdir(parents=True)
			for path, revision in ((candidate, "head"), (candidate / ".ci-base/crm", "base")):
				(path / "crm").mkdir(parents=True)
				(path / "crm/hooks.py").write_text("")
				(path / "crm/revision.txt").write_text(revision)
				(path / "pyproject.toml").write_text("")
			(candidate / "scripts/ci/migration-probe.py").write_text("")
			(candidate / "scripts/ci/site-setup.py").write_text("")
			registry = candidate / "frontend/src/vendor/muelle-shell/contracts/registry.ts"
			registry.parent.mkdir(parents=True)
			registry.write_text("export const SHELL_MODULES = []")
			python = bench / "env/bin/python"
			# Logs the sharded suite only; the environment check it also runs passes silently.
			python.write_text(
				"#!/usr/bin/env bash\n"
				'case "$*" in *parallel_tests.py*) printf \'python|%s\\n\' "${*#*/scripts/ci/}" >> "$COMMAND_LOG" ;; esac\n'
				'if [ -n "$FAIL_COMMAND" ] && [[ "$*" == *"$FAIL_COMMAND"* ]]; then exit 17; fi\n'
			)
			python.chmod(0o755)
			stub = root / "bench-command"
			stub.mkdir()
			command = stub / "bench"
			command.write_text(
				"""#!/usr/bin/env bash
set -eu
printf '%s|%s\n' "$(cat apps/crm/crm/revision.txt)" "$*" >> "$COMMAND_LOG"
if [ -n "$FAIL_COMMAND" ] && [[ "$*" == *"$FAIL_COMMAND"* ]]; then
  exit 17
fi
mkdir -p sites/crm-integration.localhost/private
printf '{}\n' > sites/crm-integration.localhost/private/crm-ci-migration.json
if [[ "$*" == *"--coverage"* ]] && [ "$OMIT_COVERAGE" = false ]; then
  printf '<coverage/>\n' > sites/coverage.xml
fi
"""
			)
			command.chmod(0o755)
			script = root / "inside-container.sh"
			script.write_text(
				(SCRIPTS_RUNNER / "inside-container.sh")
				.read_text()
				.replace("/candidate", str(candidate))
				.replace("/results", str(results))
			)
			log = root / "commands.log"
			result = subprocess.run(
				["bash", str(script)],
				cwd=bench,
				env={
					**os.environ,
					"PATH": f"{stub}:{os.environ['PATH']}",
					"CRM_CI_MODE": mode,
					"CRM_CI_COVERAGE": str(coverage).lower(),
					"FAIL_COMMAND": failure,
					"COMMAND_LOG": str(log),
					"OMIT_COVERAGE": str(omit_coverage).lower(),
					"CRM_CI_MODULES": modules,
					"CRM_CI_MIGRATION_SUITE": suite,
				},
				text=True,
				capture_output=True,
			)
			self.registry_copied = (
				bench / "apps/crm/frontend/src/vendor/muelle-shell/contracts/registry.ts"
			).exists()
			return (
				result,
				log.read_text().splitlines() if log.exists() else [],
				{path.name for path in results.iterdir()},
			)

	def test_fresh_install_runs_entire_suite_and_copies_coverage(self):
		result, commands, artifacts = self.run_runner(coverage=True)
		self.assertEqual(result.returncode, 0, result.stderr)
		self.assertIn("head|--site crm-integration.localhost run-tests --app crm --coverage", commands)
		self.assertIn("coverage.xml", artifacts)
		self.assertFalse(any("migrate" in command for command in commands))
		stages = [
			"head|--site crm-integration.localhost set-config allow_tests true",
			"head|--site crm-integration.localhost execute crm._ci_setup.erp_fields",
			"head|--site crm-integration.localhost execute crm._ci_setup.native_fixture_graph",
			"head|--site crm-integration.localhost execute crm._ci_setup.storefront_schema",
			"head|--site crm-integration.localhost run-tests --app crm --coverage",
		]
		positions = [commands.index(stage) for stage in stages]
		self.assertEqual(positions, sorted(positions))

	def test_fresh_install_without_coverage_runs_the_suite_in_shards(self):
		result, commands, _ = self.run_runner()
		self.assertEqual(result.returncode, 0, result.stderr)
		self.assertEqual(commands[-1], "python|parallel_tests.py --site crm-integration.localhost")
		self.assertFalse(any("run-tests" in command for command in commands))
		self.assertIn("ci phase: tests at", result.stdout)

	def test_the_suite_reads_the_changes_own_contracts_registry(self):
		self.run_runner()
		self.assertTrue(self.registry_copied)

	def test_the_modules_the_scope_picked_run_in_shards(self):
		result, commands, _ = self.run_runner(modules="crm.tests.a crm.tests.b")
		self.assertEqual(result.returncode, 0, result.stderr)
		self.assertIn(
			"python|parallel_tests.py --site crm-integration.localhost --modules crm.tests.a crm.tests.b",
			commands,
		)

	def test_site_setup_failure_never_starts_native_tests(self):
		result, commands, _ = self.run_runner(failure="crm._ci_setup.native_fixture_graph")
		self.assertEqual(result.returncode, 17)
		self.assertFalse(any("run-tests" in command or "parallel_tests" in command for command in commands))

	def test_migration_installs_base_then_seeds_and_upgrades_candidate(self):
		result, commands, artifacts = self.run_runner("migration")
		self.assertEqual(result.returncode, 0, result.stderr)
		stages = [
			"base|--site crm-integration.localhost install-app crm",
			"base|--site crm-integration.localhost execute crm._ci_migration.seed",
			"head|--site crm-integration.localhost execute crm._ci_migration.guard",
			"head|--site crm-integration.localhost migrate",
			"head|--site crm-integration.localhost execute crm._ci_migration.verify",
			"python|parallel_tests.py --site crm-integration.localhost",
		]
		positions = [commands.index(stage) for stage in stages]
		self.assertEqual(positions, sorted(positions))
		self.assertIn("migrate.log", artifacts)
		self.assertIn("migration-baseline.json", artifacts)

	def test_an_upgrade_with_nothing_to_apply_verifies_and_leaves_the_suite_to_tests(self):
		result, commands, artifacts = self.run_runner("migration", suite="false")
		self.assertEqual(result.returncode, 0, result.stderr)
		self.assertIn("head|--site crm-integration.localhost execute crm._ci_migration.verify", commands)
		self.assertFalse(any("parallel_tests" in c or "_ci_setup" in c or "run-tests" in c for c in commands))
		self.assertIn("migrate.log", artifacts)

	def test_guard_failure_stops_before_migration(self):
		result, commands, _ = self.run_runner("migration", failure="crm._ci_migration.guard")
		self.assertEqual(result.returncode, 17)
		self.assertFalse(any(command.endswith(" migrate") for command in commands))

	def test_migration_failure_propagates_through_tee_and_stops(self):
		result, commands, artifacts = self.run_runner("migration", failure=" migrate")
		self.assertEqual(result.returncode, 17)
		self.assertIn("migrate.log", artifacts)
		self.assertFalse(
			any("_ci_migration.verify" in command or "run-tests" in command for command in commands)
		)

	def test_failed_preservation_retains_evidence_and_never_starts_native_tests(self):
		result, commands, artifacts = self.run_runner("migration", failure="crm._ci_migration.verify")
		self.assertEqual(result.returncode, 17)
		self.assertIn("migration-baseline.json", artifacts)
		self.assertIn("migrate.log", artifacts)
		self.assertFalse(any("run-tests" in command for command in commands))

	def test_native_failure_remains_fatal(self):
		result, _, _ = self.run_runner(failure="parallel_tests.py")
		self.assertEqual(result.returncode, 17)
		result, _, _ = self.run_runner(coverage=True, failure="run-tests")
		self.assertEqual(result.returncode, 17)

	def test_missing_coverage_is_a_failure(self):
		result, _, _ = self.run_runner(coverage=True, omit_coverage=True)
		self.assertNotEqual(result.returncode, 0)

	def test_shell_mode_runs_only_the_selected_modules(self):
		result, commands, _ = self.run_runner(
			"shell", modules="crm.tests.test_shell_boot crm.tests.test_documentos"
		)
		self.assertEqual(result.returncode, 0, result.stderr)
		runs = [command for command in commands if "run-tests" in command]
		self.assertEqual(
			runs,
			[
				"head|--site crm-integration.localhost run-tests --app crm --module crm.tests.test_shell_boot",
				"head|--site crm-integration.localhost run-tests --app crm --module crm.tests.test_documentos",
			],
		)
		self.assertIn("head|--site crm-integration.localhost install-app erpnext", commands)
		self.assertIn("head|--site crm-integration.localhost execute crm._ci_setup.erp_fields", commands)
		self.assertTrue(self.registry_copied)

	def test_shell_mode_without_modules_cannot_pass(self):
		result, commands, _ = self.run_runner("shell")
		self.assertEqual(result.returncode, 2)
		self.assertEqual(commands, [])

	def test_shell_module_failure_remains_fatal(self):
		result, commands, _ = self.run_runner(
			"shell", modules="crm.tests.a crm.tests.b", failure="crm.tests.a"
		)
		self.assertEqual(result.returncode, 17)
		self.assertFalse(any("crm.tests.b" in command for command in commands))

	def test_unknown_mode_cannot_pass_without_tests(self):
		result, commands, _ = self.run_runner("invalid")
		self.assertEqual(result.returncode, 2)
		self.assertEqual(commands, [])


class LocalGateTests(unittest.TestCase):
	"""local.sh: every native test runs once at a landing."""

	def fold(self, server="true", shell="true", picked=""):
		text = (SCRIPTS_RUNNER / "local.sh").read_text()
		step = re.search(
			r'^if \[ "\$server" = true \] && \[ "\$shell" = true \]; then.*?^fi$', text, re.M | re.S
		).group()
		script = (
			f"server={server} shell={shell}\n"
			f"modules='crm.tests.test_shell_boot crm.tests.test_d12' test_modules='{picked}'\n"
			f'{{\n{step}\n}} >/dev/null\necho "$shell|$test_modules"'
		)
		done = subprocess.run(["bash", "-euc", script], text=True, capture_output=True, check=True)
		return done.stdout.strip()

	def test_the_shell_modules_run_in_tests(self):
		self.assertEqual(self.fold(), "false|")

	def test_a_picked_run_takes_the_shell_modules_along(self):
		self.assertEqual(
			self.fold(picked="crm.tests.test_d12 crm.tests.test_hoy"),
			"false|crm.tests.test_d12 crm.tests.test_hoy crm.tests.test_shell_boot",
		)

	def test_the_shell_job_stays_alone_without_tests(self):
		self.assertEqual(self.fold(server="false"), "true|")

	def test_tests_discovers_every_shell_module(self):
		# The folders and the file Frappe's discover_all_tests leaves out.
		skipped = {"node_modules", "locals", "public", "__pycache__", "boilerplate", "test_runner"}
		for module in scope.shell_modules():
			with self.subTest(module):
				self.assertFalse(skipped & set(module.split(".")))


SCRIPTS_SERVER_TRANSLATIONS = Path(__file__).resolve().parent

spec_server_translations = importlib.util.spec_from_file_location(
	"check_server_translations", SCRIPTS_SERVER_TRANSLATIONS / "check_server_translations.py"
)

guard = importlib.util.module_from_spec(spec_server_translations)

spec_server_translations.loader.exec_module(guard)

CATALOG = """msgid ""
msgstr ""
"Language: es_ES\\n"

msgid "Choose a valid lead."
msgstr "Elige un prospecto válido."

msgctxt "farewell"
msgid "Bye"
msgstr "Adiós"

#, fuzzy
msgid "Draft"
msgstr "Borrador"

msgid ""
"A long "
"message"
msgstr ""
"Un mensaje "
"largo"
# no blank line before the next entries
msgid "Saved."
msgstr "Guardado."
msgctxt "Productos"
msgid "Group"
msgstr "Grupo"
msgid "Open"
msgstr "Abrir"
"""


class ServerTranslationGuardTests(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)
		self.root = Path(self.tmp.name)
		self.catalog = self.root / "es.po"
		self.catalog.write_text(CATALOG, encoding="utf-8")
		self.baseline = self.root / "baseline.json"
		self.baseline.write_text("[]\n", encoding="utf-8")
		self.source(
			"crm/api/leads.py",
			'from frappe import _\n\n_("Choose a valid lead.")\n_("Bye", context="farewell")\n_("A long message")\n',
		)

	def source(self, relative, text):
		path = self.root / relative
		path.parent.mkdir(parents=True, exist_ok=True)
		path.write_text(text, encoding="utf-8")

	def run_guard(self, *argv):
		out = io.StringIO()
		with contextlib.redirect_stdout(out):
			rc = guard.main(
				list(argv), root=self.root, catalog_path=self.catalog, baseline_path=self.baseline
			)
		return rc, out.getvalue()

	def test_translated_messages_pass(self):
		self.assertEqual(self.run_guard(), (0, ""))

	def test_a_new_message_without_msgstr_fails_with_its_line(self):
		self.source("crm/api/deals.py", 'from frappe import _\n\n\n_("Deal not found.")\n')
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("crm/api/deals.py:4: no es-MX msgstr in crm/locale/es.po for 'Deal not found.'", out)

	def test_a_context_falls_back_to_the_plain_entry_but_not_the_reverse(self):
		self.source(
			"crm/api/more.py",
			'from frappe import _\n\n_("Choose a valid lead.", None, "Leads")\n_("Open", context="Tabs")\n_("Bye")\n',
		)
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertEqual(out.count("no es-MX msgstr"), 1)
		self.assertIn("for 'Bye'", out)

	def test_fuzzy_is_untranslated(self):
		self.source("crm/api/more.py", 'from frappe import _\n\n_("Draft")\n')
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("for 'Draft'", out)

	def test_rejects_fstring_translation_and_unwrapped_throw(self):
		self.source(
			"crm/api/bad.py",
			"import frappe\nfrom frappe import _\n\n"
			"def f(x):\n"
			'\t_(f"Bad {x}")\n'
			'\tfrappe.throw("Raw error.")\n'
			'\tfrappe.msgprint(_("Saved."), title="Raw title")\n',
		)
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("crm/api/bad.py:5: _() called with an f-string", out)
		self.assertIn("crm/api/bad.py:6: frappe.throw passes an unwrapped string literal", out)
		self.assertIn("crm/api/bad.py:7: frappe.msgprint(title=) passes an unwrapped string literal", out)

	def test_entries_without_a_blank_line_between_them_keep_their_own_key(self):
		self.source(
			"crm/api/more.py",
			'from frappe import _\n\n_("Saved.")\n_("Group", context="Productos")\n_("Open")\n',
		)
		self.assertEqual(self.run_guard(), (0, ""))

	def test_frappe_dot_underscore_is_read_too(self):
		self.source("crm/api/more.py", 'import frappe\n\nfrappe._("Deal not found.")\n')
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("crm/api/more.py:3: no es-MX msgstr", out)

	def test_tests_patches_and_variable_messages_are_not_read(self):
		for relative in ("crm/tests/test_x.py", "crm/patches/v1/fix.py", "crm/api/test_y.py"):
			self.source(relative, 'from frappe import _\n\n_("Only in a test")\n')
		self.source("crm/api/built.py", 'from frappe import _\n\nname = "x"\n_(name)\n')
		self.assertEqual(self.run_guard(), (0, ""))

	def test_the_baseline_only_shrinks(self):
		self.source("crm/api/deals.py", 'from frappe import _\n\n_("Deal not found.")\n')
		self.baseline.write_text(json.dumps([[None, "Deal not found."], [None, "Choose a valid lead."]]))
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("1 message(s) in baseline.json have a msgstr now or left the code", out)
		self.assertEqual(self.run_guard("--prune")[0], 0)
		self.assertEqual(json.loads(self.baseline.read_text()), [[None, "Deal not found."]])
		self.source("crm/api/later.py", 'from frappe import _\n\n_("Another one")\n')
		self.run_guard("--prune")
		self.assertEqual(json.loads(self.baseline.read_text()), [[None, "Deal not found."]])
		self.assertEqual(self.run_guard()[0], 1)


SCRIPTS_WHITELIST_PERMISSIONS = Path(__file__).resolve().parent

spec_whitelist_permissions = importlib.util.spec_from_file_location(
	"check_whitelist_permissions", SCRIPTS_WHITELIST_PERMISSIONS / "check_whitelist_permissions.py"
)

guard_whitelist_permissions = importlib.util.module_from_spec(spec_whitelist_permissions)

spec_whitelist_permissions.loader.exec_module(guard_whitelist_permissions)

API = '''import frappe

import crm.api.helpers as helpers
from crm.api.helpers import require_manager


def _deny():
	raise frappe.PermissionError


@frappe.whitelist()
def checked(name):
	frappe.has_permission("CRM Deal", "read", name, throw=True)


@frappe.whitelist()
def through_a_local_helper(name):
	if name != "mine":
		_deny()


@frappe.whitelist()
def through_an_imported_helper():
	require_manager()


@frappe.whitelist()
def keeps_frappe_checks(doc):
	frappe.get_doc(doc).insert()


@frappe.whitelist()
def skips_frappe_checks(doc):
	frappe.get_doc(doc).insert(ignore_permissions=True)


@frappe.whitelist()
def flags_skip_frappe_checks(doc):
	doc = frappe.get_doc(doc)
	doc.flags.ignore_permissions = True
	doc.save()


@frappe.whitelist()
def a_list_insert_is_no_check():
	"""Mentions has_permission and PermissionError, which are words, not checks."""
	rows = frappe.get_all("CRM Deal")
	rows.insert(0, {"name": "header"})
	return rows


@frappe.whitelist()
def an_unused_answer_is_no_check(name):
	frappe.has_permission("CRM Deal", "read", name)
	return frappe.db.get_value("CRM Deal", name, "deal_owner")


@frappe.whitelist()
def catching_is_no_check(name):
	try:
		return frappe.get_doc("CRM Deal", name)
	except frappe.PermissionError:
		return None


@frappe.whitelist()
def a_returned_flag_is_no_check(name):
	return {"row": frappe.get_all("CRM Deal"), "can_write": frappe.has_permission("CRM Deal", "write")}


@frappe.whitelist()
def a_check_in_a_condition(name):
	if not frappe.has_permission("CRM Deal", "read", name):
		return None
	return frappe.db.get_value("CRM Deal", name, "deal_owner")


@frappe.whitelist()
def flags_update_skips_checks(doc):
	doc = frappe.get_doc(doc)
	doc.flags.update({"ignore_permissions": True})
	doc.insert()


@frappe.whitelist()
def expanded_keywords_skip_checks(doc, options):
	frappe.get_doc(doc).insert(**options)


@frappe.whitelist()
def saving_something_else_is_no_check():
	frappe.cache.save()
	return frappe.get_all("CRM Deal")


@frappe.whitelist()
def a_nested_check_that_never_runs():
	def never():
		frappe.only_for("System Manager")

	return frappe.get_all("CRM Deal")


@frappe.whitelist()
def through_a_module_import():
	helpers.require_manager()


@frappe.whitelist(allow_guest=True)
def webhook():
	pass


if True:

	@frappe.whitelist()
	def inside_a_block():
		return frappe.get_all("CRM Deal")


class Settings:
	def _guard(self):
		self.check_permission("write")

	@frappe.whitelist()
	def sync(self):
		frappe.enqueue("x")

	@frappe.whitelist()
	def reset(self):
		self._guard()
'''

HELPERS = """import frappe


def require_manager():
	frappe.only_for("Sales Manager")
"""

UNCHECKED = [
	"crm/api/deals.py:Settings.sync",
	"crm/api/deals.py:a_list_insert_is_no_check",
	"crm/api/deals.py:a_nested_check_that_never_runs",
	"crm/api/deals.py:a_returned_flag_is_no_check",
	"crm/api/deals.py:an_unused_answer_is_no_check",
	"crm/api/deals.py:catching_is_no_check",
	"crm/api/deals.py:expanded_keywords_skip_checks",
	"crm/api/deals.py:flags_skip_frappe_checks",
	"crm/api/deals.py:flags_update_skips_checks",
	"crm/api/deals.py:inside_a_block",
	"crm/api/deals.py:saving_something_else_is_no_check",
	"crm/api/deals.py:skips_frappe_checks",
]


class WhitelistPermissionGuardTests(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)
		self.root = Path(self.tmp.name)
		self.source("crm/api/deals.py", API)
		self.source("crm/api/helpers.py", HELPERS)
		self.allowlist = self.root / "allow.json"

	def source(self, relative, text):
		path = self.root / relative
		path.parent.mkdir(parents=True, exist_ok=True)
		path.write_text(text, encoding="utf-8")

	def run_guard(self, allowed):
		self.allowlist.write_text(json.dumps(allowed), encoding="utf-8")
		out = io.StringIO()
		with contextlib.redirect_stdout(out):
			rc = guard_whitelist_permissions.main(root=self.root, allowlist_path=self.allowlist)
		return rc, out.getvalue()

	def test_methods_without_a_check_are_named_and_the_rest_pass(self):
		self.assertEqual(guard_whitelist_permissions.unchecked(self.root), UNCHECKED)

	def test_an_unlisted_method_fails_and_a_reason_lets_it_pass(self):
		reasons = dict.fromkeys(UNCHECKED, "test fixture")
		del reasons["crm/api/deals.py:skips_frappe_checks"]
		rc, out = self.run_guard(reasons)
		self.assertEqual(rc, 1)
		self.assertIn(
			"crm/api/deals.py:skips_frappe_checks: whitelisted method reaches no permission check", out
		)
		rc, _ = self.run_guard(dict.fromkeys(UNCHECKED, "test fixture"))
		self.assertEqual(rc, 0)

	def test_a_listed_method_that_checks_now_must_leave_the_list(self):
		rc, out = self.run_guard({**dict.fromkeys(UNCHECKED, "x"), "crm/api/deals.py:checked": "x"})
		self.assertEqual(rc, 1)
		self.assertIn("crm/api/deals.py:checked: listed in allow.json but it checks permission now", out)

	def test_a_package_s_relative_import_is_followed(self):
		self.source("crm/pkg/helpers.py", HELPERS)
		self.source(
			"crm/pkg/__init__.py",
			"import frappe\n\nfrom .helpers import require_manager\n\n\n"
			"@frappe.whitelist()\ndef guarded():\n\trequire_manager()\n",
		)
		self.assertNotIn("crm/pkg/__init__.py:guarded", guard_whitelist_permissions.unchecked(self.root))

	def test_tests_and_patches_are_not_read(self):
		for relative in ("crm/tests/test_x.py", "crm/patches/v1/fix.py", "crm/api/test_y.py"):
			self.source(relative, "import frappe\n\n\n@frappe.whitelist()\ndef loose():\n\tpass\n")
		self.assertNotIn("loose", " ".join(guard_whitelist_permissions.unchecked(self.root)))


class TestWorkspaceBrandingPatch(unittest.TestCase):
	def run_patch(self, current):
		frappe = SimpleNamespace(db=Mock(), clear_document_cache=Mock(), cache=Mock())
		frappe.db.get_value.return_value = current
		path = Path(__file__).resolve().parents[2] / "crm/patches/v1_0/update_crm_workspace_branding.py"
		spec = importlib.util.spec_from_file_location("workspace_branding_patch", path)
		module = importlib.util.module_from_spec(spec)
		with patch.dict(sys.modules, {"frappe": frappe}):
			spec.loader.exec_module(module)
			module.execute()
		return frappe

	def test_updates_original_labels_on_the_existing_record_only(self):
		frappe = self.run_patch({"label": "Frappe CRM", "title": "Frappe CRM"})
		frappe.db.set_value.assert_called_once_with(
			"Workspace", "Frappe CRM", {"label": "Sales CRM", "title": "CRM"}, update_modified=False
		)
		frappe.clear_document_cache.assert_called_once_with("Workspace", "Frappe CRM")

	def test_rerun_and_missing_workspace_do_not_write(self):
		for current in (None, {"label": "Sales CRM", "title": "CRM"}):
			with self.subTest(current=current):
				self.run_patch(current).db.set_value.assert_not_called()

	def test_interim_branded_label_is_replaced(self):
		frappe = self.run_patch({"label": "CRM · Muelle", "title": "CRM"})
		frappe.db.set_value.assert_called_once_with(
			"Workspace", "Frappe CRM", {"label": "Sales CRM"}, update_modified=False
		)

	def test_custom_labels_survive(self):
		self.run_patch({"label": "Mi negocio", "title": "Mis ventas"}).db.set_value.assert_not_called()
		frappe = self.run_patch({"label": "Mi negocio", "title": "Frappe CRM"})
		frappe.db.set_value.assert_called_once_with(
			"Workspace", "Frappe CRM", {"title": "CRM"}, update_modified=False
		)

	def test_fixture_keeps_a_unique_label_without_triggering_workspace_export_rename(self):
		path = Path(__file__).resolve().parents[2] / "crm/fcrm/workspace/frappe_crm/frappe_crm.json"
		workspace = json.loads(path.read_text())
		self.assertEqual(workspace["name"], "Frappe CRM")
		self.assertEqual(workspace["title"], "CRM")
		self.assertEqual(workspace["label"], "Sales CRM")
		# Workspace.before_export renames when title != label and label == name.
		self.assertNotEqual(workspace["label"], workspace["name"])
		# ERPNext's independent CRM Workspace owns the unique label "CRM".
		self.assertNotEqual(workspace["label"], "CRM")


def _load_change_scope():
	"""scripts/test.py, loaded by path (it is a script, not a package module)."""
	path = Path(__file__).resolve().parents[2] / "scripts" / "test.py"
	spec = importlib.util.spec_from_file_location("change_scope_script", path)
	module = importlib.util.module_from_spec(spec)
	spec.loader.exec_module(module)
	return module


class ChangeScopeTest(unittest.TestCase):
	"""scripts/test.py picks the specs and site modules a change reaches (docs/TESTING.md)."""

	@classmethod
	def setUpClass(cls):
		cls.m = _load_change_scope()
		cls.spec = cls.m.SPECS[0].replace("*", "zz/a")
		cls.walker = cls.m.SPECS[0].replace("*", "zz/walker")
		cls.source = f"{cls.m.FRONTEND}/src/zz/Thing.vue"

	def by_import(self, value):
		old = self.m.SPECS_BY_IMPORT
		self.m.SPECS_BY_IMPORT = value
		self.addCleanup(setattr, self.m, "SPECS_BY_IMPORT", old)

	def specs(self, changed, texts):
		return self.m.select_specs(
			changed, sorted(texts), text=lambda p: texts.get(p, ""), exists=lambda p: True
		)

	def test_a_frontend_file_goes_to_vitest_related_and_wakes_the_walkers(self):
		texts = {self.spec: "import x from 'y'", self.walker: "fs.readdirSync(src)"}
		self.by_import(True)
		sources, picked, _ = self.specs([self.source], texts)
		self.assertEqual(sources, [self.source])
		self.assertEqual(picked, [self.walker])
		self.by_import(False)
		self.assertEqual(self.specs([self.source], texts)[:2], (["*"], []))

	def test_a_spec_that_names_a_changed_file_runs(self):
		texts = {self.spec: "readFileSync('locale/es.po')", self.walker: "nothing"}
		sources, picked, _ = self.specs([f"{self.m.APP_DIR}/locale/es.po"], texts)
		self.assertEqual((sources, picked), ([], [self.spec]))

	def test_a_common_name_needs_its_folder(self):
		texts = {self.spec: "import '../lib/index.js'"}
		self.by_import(True)
		self.assertEqual(self.specs([f"{self.m.FRONTEND}/src/other/index.js"], texts)[1], [])
		self.assertEqual(self.specs([f"{self.m.FRONTEND}/src/lib/index.js"], texts)[1], [self.spec])

	def test_config_runs_every_spec_and_docs_run_none(self):
		self.assertEqual(self.specs([f"{self.m.FRONTEND}/package.json"], {})[0], ["*"])
		self.assertEqual(self.specs(["docs/TESTING.md"], {self.spec: "TESTING.md"})[:2], ([], []))

	def site(self, changed, texts):
		return self.m.select_site(
			changed, sorted(texts), text=lambda p: texts.get(p, ""), exists=lambda p: True
		)[0]

	def test_site_modules_that_import_or_patch_a_changed_module_run(self):
		app = self.m.APP_DIR
		uses, patches, other = (f"{app}/tests/test_{n}.py" for n in ("uses", "patches", "other"))
		texts = {
			uses: f"from {app}.api import zz_mod, more\n",
			patches: f'patch("{app}.api.zz_mod.helper")',
			other: f"from {app}.api import zz_module\n",
			**{f"{app}/tests/test_pad{n}.py": "" for n in range(3)},
		}
		self.assertEqual(self.site([f"{app}/api/zz_mod.py"], texts), [patches, uses])

	def test_the_test_beside_a_changed_file_and_the_whole_set_on_hooks(self):
		app = self.m.APP_DIR
		beside = f"{app}/api/tests/test_zz_mod.py"
		texts = {beside: "", **{f"{app}/tests/test_pad{n}.py": "" for n in range(3)}}
		self.assertEqual(self.site([f"{app}/api/zz_mod.py"], texts), [beside])
		self.assertEqual(len(self.site([self.m.SITE_ALL[0]], texts)), 4)
		self.assertEqual(self.site([f"{self.m.FRONTEND}/src/zz/Thing.vue"], texts), [])


class ApiContractTests(unittest.TestCase):
	"""Frontend crm.* calls match backend @frappe.whitelist signatures."""

	@classmethod
	def setUpClass(cls):
		cls.contracts = load("check_api_contracts")

	def test_live_repo_has_no_endpoint_or_kwarg_drift(self):
		self.assertEqual(self.contracts.check(), [])

	def test_detects_missing_endpoint_unknown_kwarg_and_missing_required(self):
		with tempfile.TemporaryDirectory() as tmp:
			root = Path(tmp)
			(root / "crm/api").mkdir(parents=True)
			(root / "frontend/src").mkdir(parents=True)
			(root / "crm/api/sample.py").write_text(
				"import frappe\n"
				"@frappe.whitelist()\n"
				"def update(name, status='Open'):\n"
				"\treturn name\n"
				"@frappe.whitelist()\n"
				"def flexible(name, **kwargs):\n"
				"\treturn name\n",
				encoding="utf-8",
			)
			(root / "frontend/src/api.js").write_text(
				"const SERVICE = 'crm.api.sample'\n"
				"export function sampleApi(method, args = {}) { return call(`${SERVICE}.${method}`, args) }\n"
				"sampleApi('update', { name: 'D-1', bogus: 1 })\n"
				"sampleApi('update', { status: 'Won' })\n"
				"sampleApi('ghost', {})\n"
				"sampleApi('flexible', { name: 'D-1', extra: 2 })\n"
				"call('crm.api.sample.missing', {})\n"
				"call('crm.api.sample.update')\n",
				encoding="utf-8",
			)
			findings = self.contracts.check(root)
			joined = "\n".join(findings)
			self.assertIn("passes unknown kwarg(s) ['bogus']", joined)
			self.assertIn("omits required kwarg(s) ['name']", joined)
			self.assertIn("unknown endpoint crm.api.sample.ghost", joined)
			self.assertIn("unknown endpoint crm.api.sample.missing", joined)
			self.assertNotIn("flexible", joined)

	def test_view_publish_permission_has_one_source_of_truth(self):
		root = Path(__file__).resolve().parents[2]
		views_src = (root / "crm/fcrm/doctype/crm_view_settings/crm_view_settings.py").read_text(
			encoding="utf-8"
		)
		docs_src = (root / "crm/api/documentos.py").read_text(encoding="utf-8")
		self.assertIn("def can_publish()", views_src)
		self.assertIn('"System Manager"', views_src.split("def can_publish()", 1)[1].split("def ", 1)[0])
		self.assertIn("if not can_publish():", views_src)
		self.assertIn(
			"from crm.fcrm.doctype.crm_view_settings.crm_view_settings import can_publish", docs_src
		)
