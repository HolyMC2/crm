"""The CI image record (scripts/ci/image.json) and the pins that must agree with it, without Docker."""

import importlib.util
import json
import re
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
ROOT = SCRIPTS.parents[1]

spec = importlib.util.spec_from_file_location("ci_image", SCRIPTS / "ci_image.py")
ci_image = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ci_image)

FRAPPE = "a" * 40
ERPNEXT = "b" * 40
IMAGE = "ghcr.io/holymc2/doco-bench@sha256:" + "c" * 64


def manifest(bench, **commits):
	(bench / ".muelle").mkdir(parents=True)
	(bench / ci_image.MANIFEST).write_text(
		json.dumps({"apps": [{"name": name, "commit": commit} for name, commit in commits.items()]})
	)


class RecordTests(unittest.TestCase):
	def test_the_committed_record_names_an_image_and_its_framework_commits(self):
		record = ci_image.load()
		self.assertRegex(record["image"], ci_image.IMAGE)
		self.assertRegex(record["frappe"], ci_image.COMMIT)
		self.assertRegex(record["erpnext"], ci_image.COMMIT)

	def test_every_native_job_runs_the_recorded_image(self):
		record = ci_image.load()
		workflow = (ROOT / ".github/workflows/server-tests.yml").read_text()
		shell = re.findall(r"^\s*SHELL_CI_IMAGE:\s*(\S+)", workflow, re.M)
		self.assertEqual(shell, [record["image"]])
		# local.sh reads the record; a digest of its own would drift from it.
		local = (SCRIPTS / "local.sh").read_text()
		self.assertNotRegex(local, r"doco-bench@sha256:[0-9a-f]{64}")
		self.assertIn("scripts/ci/image.json", local)

	def test_the_cli_prints_the_image_for_local_sh(self):
		record = json.dumps({"image": IMAGE, "frappe": FRAPPE, "erpnext": ERPNEXT})
		result = subprocess.run(
			[sys.executable, str(SCRIPTS / "ci_image.py"), "image", "/dev/stdin"],
			input=record,
			capture_output=True,
			text=True,
		)
		self.assertEqual((result.returncode, result.stdout.strip()), (0, IMAGE), result.stderr)

	def test_a_tag_a_short_commit_or_a_missing_framework_is_refused(self):
		cases = [
			{"image": "ghcr.io/holymc2/doco-bench:vall-lanes-x", "frappe": FRAPPE, "erpnext": ERPNEXT},
			{"image": IMAGE, "frappe": FRAPPE[:12], "erpnext": ERPNEXT},
			{"image": IMAGE, "frappe": FRAPPE},
			[],
		]
		for record in cases:
			with self.subTest(record=record), tempfile.TemporaryDirectory() as directory:
				path = Path(directory) / "image.json"
				path.write_text(json.dumps(record))
				with self.assertRaises(ValueError):
					ci_image.load(path)


class ImageFrameworkTests(unittest.TestCase):
	record = {"image": IMAGE, "frappe": FRAPPE, "erpnext": ERPNEXT}

	def test_an_image_baking_the_recorded_commits_passes(self):
		with tempfile.TemporaryDirectory() as directory:
			manifest(Path(directory), frappe=FRAPPE, erpnext=ERPNEXT, crm="d" * 40)
			baked = ci_image.baked_commits(directory)
		self.assertEqual(ci_image.framework_mismatches(self.record, baked), [])

	def test_an_image_with_another_frappe_or_no_erpnext_is_named(self):
		with tempfile.TemporaryDirectory() as directory:
			manifest(Path(directory), frappe="e" * 40)
			baked = ci_image.baked_commits(directory)
		problems = ci_image.framework_mismatches(self.record, baked)
		self.assertEqual(len(problems), 2)
		self.assertIn("frappe: the image bakes " + "e" * 40, problems[0])
		self.assertIn("erpnext: the image bakes no recorded commit", problems[1])

	def test_an_image_without_a_source_manifest_is_refused(self):
		with tempfile.TemporaryDirectory() as directory, self.assertRaises(ValueError):
			ci_image.baked_commits(directory)


if __name__ == "__main__":
	unittest.main()
