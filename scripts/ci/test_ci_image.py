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
		local = (SCRIPTS / "local.sh").read_text()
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
			[sys.executable, str(SCRIPTS / "ci_image.py"), "image", "/dev/stdin"],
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


if __name__ == "__main__":
	unittest.main()
