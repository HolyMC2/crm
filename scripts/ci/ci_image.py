"""The image crm's native CI runs on, as scripts/ci/image.json records it.

image.json names one immutable Muelle image (a ghcr.io/holymc2/doco-bench digest) and the frappe and
erpnext commits it bakes: the prod tenant image of the last roll that moved them. Two checks keep the
record honest. check-environment.py compares it with the image's own source manifest inside every
native job, so the record cannot name a framework the image does not run. Muelle's bake check compares
it with build/source-lock.json, so the image cannot fall behind the framework prod runs.

`python3 scripts/ci/ci_image.py image [RECORD]` prints the image, for scripts/ci/local.sh.
"""

import json
import re
import sys
from pathlib import Path

RECORD = Path(__file__).with_name("image.json")
IMAGE = re.compile(r"ghcr\.io/holymc2/doco-bench@sha256:[0-9a-f]{64}")
COMMIT = re.compile(r"[0-9a-f]{40}")
FRAMEWORK = ("frappe", "erpnext")
# Where a Muelle image keeps the commits it baked (muelle scripts/lib/build_source_manifest.py).
MANIFEST = ".muelle/source-manifest.json"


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
	return record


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


def framework_mismatches(record, baked):
	"""One line per framework app whose baked commit is not the record's."""
	return [
		f"{name}: the image bakes {baked.get(name) or 'no recorded commit'}, "
		f"scripts/ci/image.json records {record[name]}"
		for name in FRAMEWORK
		if baked.get(name) != record[name]
	]


if __name__ == "__main__":
	if len(sys.argv) not in (2, 3) or sys.argv[1] != "image":
		sys.exit("usage: ci_image.py image [RECORD]")
	try:
		print(load(sys.argv[2] if len(sys.argv) == 3 else RECORD)["image"])
	except ValueError as error:
		sys.exit(str(error))
