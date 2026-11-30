"""The whitelisted-method permission guard (check_whitelist_permissions.py), on a throwaway tree."""

import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
	"check_whitelist_permissions", SCRIPTS / "check_whitelist_permissions.py"
)
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)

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
			rc = guard.main(root=self.root, allowlist_path=self.allowlist)
		return rc, out.getvalue()

	def test_methods_without_a_check_are_named_and_the_rest_pass(self):
		self.assertEqual(guard.unchecked(self.root), UNCHECKED)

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
		self.assertNotIn("crm/pkg/__init__.py:guarded", guard.unchecked(self.root))

	def test_tests_and_patches_are_not_read(self):
		for relative in ("crm/tests/test_x.py", "crm/patches/v1/fix.py", "crm/api/test_y.py"):
			self.source(relative, "import frappe\n\n\n@frappe.whitelist()\ndef loose():\n\tpass\n")
		self.assertNotIn("loose", " ".join(guard.unchecked(self.root)))


if __name__ == "__main__":
	unittest.main()
