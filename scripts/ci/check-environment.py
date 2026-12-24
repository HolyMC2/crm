"""Refuse a native CI image that cannot satisfy this CRM revision's dependencies, or that neither scripts/ci/image.json records (its frappe and erpnext commits and source patches, ci_image.py) nor devflow named as production's (CRM_CI_IMAGE_FROM=production, scripts/ci/local.sh)."""

import importlib.util
import os
import sys
from importlib.metadata import version
from pathlib import Path

import tomllib
from packaging.requirements import Requirement
from packaging.specifiers import SpecifierSet
from packaging.version import Version

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ci_image

config = tomllib.loads(Path(sys.argv[1]).read_text())
frappe_version = Version(version("frappe"))
constraint = config["tool"]["bench"]["frappe-dependencies"]["frappe"]
if frappe_version.major != 16 or frappe_version not in SpecifierSet(constraint):
	raise RuntimeError(
		f"CI image Frappe {frappe_version} does not satisfy supported Frappe 16 / {constraint}"
	)
for value in config["project"]["dependencies"]:
	requirement = Requirement(value)
	if requirement.marker is not None and not requirement.marker.evaluate():
		continue
	installed = version(requirement.name)
	if installed not in requirement.specifier:
		raise RuntimeError(f"CI image has {requirement.name} {installed}, but CRM requires {value}")

# The bench is three levels above frappe's package: <bench>/apps/frappe/frappe/__init__.py.
bench = Path(importlib.util.find_spec("frappe").origin).parents[3]
baked, applied = ci_image.baked_commits(bench), ci_image.applied_patches(bench)
followed = os.environ.get("CRM_CI_IMAGE_FROM") == "production"
mismatches = [] if followed else ci_image.framework_mismatches(ci_image.load(), baked, applied)
if mismatches:
	raise RuntimeError(
		"The CI image is not the one scripts/ci/image.json records (" + "; ".join(mismatches) + "). "
		"Run on the recorded image or on production's (CRM_CI_IMAGE=production), or move image.json and "
		"SHELL_CI_IMAGE to the prod tenant image together (docs/CI.md «The CI image is prod's»)."
	)
print(
	f"Native image satisfies CRM dependencies on Frappe {frappe_version}: "
	f"{'production’s' if followed else 'the one image.json records'}, frappe {baked.get('frappe', '')[:12]}, "
	f"erpnext {baked.get('erpnext', '')[:12]}, {len(applied)} source patches"
)
