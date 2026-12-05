"""The image crm's native CI runs on, as scripts/ci/image.json records it.

image.json names one immutable Muelle image (a ghcr.io/holymc2/doco-bench digest), the frappe and
erpnext commits it bakes and the frappe and erpnext source patches it applies: the prod tenant image of
the last roll that moved them. Two checks keep the record honest. check-environment.py compares it with
the image's own source manifest and patch receipt inside every native job, so the record cannot name a
framework the image does not run. Muelle's bake check compares it with build/source-lock.json, so the
image cannot fall behind the framework prod runs.

`python3 scripts/ci/ci_image.py image [RECORD]` prints the image, for scripts/ci/local.sh and the
workflows.
"""

import json
import re
import sys
from pathlib import Path

RECORD = Path(__file__).with_name("image.json")
IMAGE = re.compile(r"ghcr\.io/holymc2/doco-bench@sha256:[0-9a-f]{64}")
COMMIT = re.compile(r"[0-9a-f]{40}")
SHA256 = re.compile(r"[0-9a-f]{64}")
FRAMEWORK = ("frappe", "erpnext")
PATCH_FILE = re.compile(r"(frappe|erpnext)/[A-Za-z0-9][A-Za-z0-9._-]*\.patch")
# Where a Muelle image keeps the commits it baked (muelle scripts/lib/build_source_manifest.py) and
# the source patches it applied (muelle scripts/lib/apply_source_patches.py).
MANIFEST = ".muelle/source-manifest.json"
PATCH_RECEIPT = ".muelle/source-patches.json"


def load(path=RECORD):
	"""The record, refused unless it names an image digest and the full commits it bakes."""
	try:
		record = json.loads(Path(path).read_text())
	except (OSError, ValueError) as error:
		raise ValueError(f"scripts/ci/image.json: cannot read the CI image record ({error})") from None
	if not isinstance(record, dict) or not IMAGE.fullmatch(str(record.get("image") or "")):
		raise ValueError(
			"scripts/ci/image.json: «image» must be a ghcr.io/holymc2/doco-bench@sha256:<64 hex> digest"
		)
	for name in FRAMEWORK:
		if not COMMIT.fullmatch(str(record.get(name) or "")):
			raise ValueError(f"scripts/ci/image.json: «{name}» must be the full commit the image bakes")
	patches = record.get("patches")
	if not isinstance(patches, list) or not all(
		isinstance(p, dict)
		and PATCH_FILE.fullmatch(str(p.get("file") or ""))
		and SHA256.fullmatch(str(p.get("sha256") or ""))
		for p in patches
	):
		raise ValueError(
			"scripts/ci/image.json: «patches» must list the frappe and erpnext source patches the image "
			'applies, each {"file": "<app>/<name>.patch", "sha256": …} ([] for none)'
		)
	return record


def patch_hashes(patches, framework):
	"""The sorted sha256 of the patches to one framework app, from {file, sha256} rows."""
	return sorted(p["sha256"] for p in patches if str(p.get("file") or "").split("/", 1)[0] == framework)


def baked_commits(bench):
	"""{app: commit} from the image's source manifest; ValueError when the image has none."""
	path = Path(bench) / MANIFEST
	try:
		manifest = json.loads(path.read_text())
	except (OSError, ValueError):
		raise ValueError(
			f"the image has no readable {MANIFEST}: crm CI runs only on a Muelle image baked from a source lock"
		) from None
	apps = manifest.get("apps") if isinstance(manifest, dict) else None
	return {
		app["name"]: app.get("commit") or ""
		for app in apps or []
		if isinstance(app, dict) and isinstance(app.get("name"), str)
	}


def applied_patches(bench):
	"""[{file, sha256}] of the image's patch receipt; ValueError when the image has none."""
	path = Path(bench) / PATCH_RECEIPT
	try:
		receipt = json.loads(path.read_text())
	except (OSError, ValueError):
		raise ValueError(
			f"the image has no readable {PATCH_RECEIPT}: crm CI runs only on a Muelle image baked from a source lock"
		) from None
	patches = receipt.get("patches") if isinstance(receipt, dict) else None
	if not isinstance(patches, list):
		raise ValueError(f"the image's {PATCH_RECEIPT} has no «patches» list")
	return [p for p in patches if isinstance(p, dict)]


def framework_mismatches(record, baked, applied):
	"""One line per framework app whose baked commit or applied patches are not the record's."""
	problems = []
	for name in FRAMEWORK:
		if baked.get(name) != record[name]:
			problems.append(
				f"{name}: the image bakes {baked.get(name) or 'no recorded commit'}, "
				f"scripts/ci/image.json records {record[name]}"
			)
		elif patch_hashes(applied, name) != patch_hashes(record["patches"], name):
			problems.append(
				f"{name}: the image applies {len(patch_hashes(applied, name))} source patch(es), not the "
				f"{len(patch_hashes(record['patches'], name))} scripts/ci/image.json records"
			)
	return problems


if __name__ == "__main__":
	if len(sys.argv) not in (2, 3) or sys.argv[1] != "image":
		sys.exit("usage: ci_image.py image [RECORD]")
	try:
		print(load(sys.argv[2] if len(sys.argv) == 3 else RECORD)["image"])
	except ValueError as error:
		sys.exit(str(error))
