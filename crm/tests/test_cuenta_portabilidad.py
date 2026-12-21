# ci: shell-apis
"""Isolated unit tests for account portability and free external accountant seats."""

from __future__ import annotations

import importlib.util
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import MagicMock, patch


def _load_portabilidad():
	try:
		from crm.api import cuenta_portabilidad as mod

		return mod
	except ImportError:
		path = Path(__file__).resolve().parents[1] / "api" / "cuenta_portabilidad.py"
		spec = importlib.util.spec_from_file_location("crm_cuenta_portabilidad_standalone", path)
		mod = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(mod)
		return mod


portabilidad = _load_portabilidad()


class _StubPermissionError(Exception):
	pass


def _make_stub_frappe(
	user: str = "dueno@empresa.test",
	roles: tuple[str, ...] = ("System Manager",),
	perms: dict[str, bool] | None = None,
	exists: dict[str, bool] | None = None,
	site: str = "miempresa.muelle.mx",
):
	perms = perms or {}
	exists = exists or {}

	def _throw(msg, exc=Exception):
		raise exc(msg)

	return SimpleNamespace(
		session=SimpleNamespace(user=user),
		local=SimpleNamespace(site=site),
		PermissionError=_StubPermissionError,
		throw=_throw,
		get_roles=MagicMock(return_value=list(roles)),
		has_permission=MagicMock(side_effect=lambda dt, ptype="read", doc=None: perms.get(dt, True)),
		get_list=MagicMock(return_value=[]),
		get_all=MagicMock(return_value=[]),
		db=SimpleNamespace(
			exists=MagicMock(side_effect=lambda _dt, name: exists.get(name, True)),
		),
	)


class TestAccountantSeatCounting(TestCase):
	def test_excludes_external_accountant_roles_and_marks_zero_cost_unlimited(self):
		users = [
			{
				"email": "dueno@empresa.test",
				"full_name": "Ana Dueña",
				"enabled": 1,
				"roles": ["System Manager"],
			},
			{
				"email": "ventas@empresa.test",
				"full_name": "Luis Ventas",
				"enabled": 1,
				"roles": ["Sales User"],
			},
			{
				"email": "cp@despacho.test",
				"full_name": "Laura Contadora",
				"enabled": 1,
				"roles": ["Contador Externo", "Accounts Manager"],
			},
			{
				"email": "aux@despacho.test",
				"full_name": "Carlos Auxiliar",
				"enabled": 1,
				"roles": ["Despacho", "Accounts User"],
			},
		]
		result = portabilidad.count_accountant_seats(users)
		self.assertEqual(result["billable_seats"], 2)
		self.assertEqual(result["external_accountant_seats"], 2)
		self.assertEqual(result["total_active_seats"], 4)
		self.assertEqual(result["external_accountant_seat_price"], 0.0)
		self.assertTrue(result["unlimited"])
		self.assertTrue(result["badge"])
		emails = [u["email"] for u in result["external_accountant_users"]]
		self.assertEqual(emails, ["cp@despacho.test", "aux@despacho.test"])

	def test_ignores_system_disabled_website_and_duplicate_users(self):
		users = [
			{"name": "Administrator", "enabled": 1, "roles": ["System Manager"]},
			{"name": "Guest", "enabled": 1, "roles": ["Guest"]},
			{"email": "baja@empresa.test", "enabled": 0, "roles": ["Sales User"]},
			{
				"email": "portal@cliente.test",
				"enabled": 1,
				"user_type": "Website User",
				"roles": ["Customer"],
			},
			{"email": "caja@empresa.test", "enabled": 1, "roles": [{"role": "POS User"}]},
			{"email": "CAJA@EMPRESA.TEST", "enabled": 1, "roles": ["Sales User"]},
			SimpleNamespace(
				email="socia@despacho.test",
				full_name="Socia Fiscal",
				enabled=True,
				roles="Despacho, Accounts Manager",
			),
		]
		result = portabilidad.count_accountant_seats(users)
		self.assertEqual(result["billable_seats"], 1)
		self.assertEqual(result["external_accountant_seats"], 1)
		self.assertEqual(result["inactive_seats"], 2)
		self.assertEqual(result["external_accountant_users"][0]["full_name"], "Socia Fiscal")


class TestPortableExportManifest(TestCase):
	def test_builds_all_six_datasets_with_standard_export_links_and_counts(self):
		manifest = portabilidad.build_portable_export_manifest(
			"taller.muelle.mx",
			counts={
				"customers": 120,
				"suppliers": 35,
				"items": 410,
				"invoices": 890,
				"journal_entries": 240,
				"bank_transactions": 510,
			},
		)
		self.assertEqual(manifest["tenant"], "taller.muelle.mx")
		self.assertEqual(manifest["lock_in_fee"], 0.0)
		self.assertTrue(manifest["open_formats_only"])
		self.assertEqual(manifest["available_count"], 6)
		self.assertEqual(manifest["estimated_records"], 2205)

		by_key = {entry["key"]: entry for entry in manifest["entries"]}
		self.assertEqual(
			set(by_key),
			{"customers", "suppliers", "items", "invoices", "journal_entries", "bank_transactions"},
		)
		self.assertIn("frappe.desk.reportview.export_query", by_key["customers"]["csv_url"])
		self.assertIn("doctype=Customer", by_key["customers"]["csv_url"])
		self.assertEqual(by_key["customers"]["json_url"], "/api/resource/Customer?limit_page_length=0")
		self.assertIn("Sales%20Invoice", by_key["invoices"]["json_url"])
		self.assertIn("Bank%20Transaction", by_key["bank_transactions"]["json_url"])

	def test_marks_inaccessible_doctypes_unavailable_with_zero_counts(self):
		manifest = portabilidad.build_portable_export_manifest(
			"crm-only.muelle.mx",
			counts={"customers": 45, "bank_transactions": 99},
			accessible_doctypes={"Customer"},
		)
		by_key = {entry["key"]: entry for entry in manifest["entries"]}
		self.assertTrue(by_key["customers"]["available"])
		self.assertEqual(by_key["customers"]["record_count"], 45)
		self.assertFalse(by_key["bank_transactions"]["available"])
		self.assertEqual(by_key["bank_transactions"]["record_count"], 0)
		self.assertEqual(by_key["bank_transactions"]["csv_url"], "")
		self.assertEqual(manifest["available_count"], 1)
		self.assertEqual(manifest["estimated_records"], 45)


class TestGetPortabilidadEndpoint(TestCase):
	def test_rejects_guest_and_non_admin_roles(self):
		guest_stub = _make_stub_frappe(user="Guest", roles=("Guest",))
		with patch.object(portabilidad, "frappe", guest_stub):
			with self.assertRaises(_StubPermissionError):
				portabilidad.get_portabilidad()

		seller_stub = _make_stub_frappe(user="ventas@empresa.test", roles=("Sales User",))
		with patch.object(portabilidad, "frappe", seller_stub):
			with self.assertRaises(_StubPermissionError):
				portabilidad.get_portabilidad()

	def test_allows_system_manager_and_mi_plan_and_aggregates_counts(self):
		stub = _make_stub_frappe(user="dueno@empresa.test", roles=("System Manager",))

		def fake_get_list(doctype, **kwargs):
			if doctype == "User":
				return [
					{
						"name": "dueno@empresa.test",
						"email": "dueno@empresa.test",
						"full_name": "Dueño",
						"enabled": 1,
						"user_type": "System User",
					},
					{
						"name": "despacho@firma.test",
						"email": "despacho@firma.test",
						"full_name": "Despacho Fiscal",
						"enabled": 1,
						"user_type": "System User",
					},
				]
			totals = {
				"Customer": 42,
				"Supplier": 11,
				"Item": 88,
				"Sales Invoice": 100,
				"Purchase Invoice": 25,
				"Journal Entry": 30,
				"GL Entry": 120,
				"Bank Transaction": 64,
			}
			return [{"total": totals.get(doctype, 0)}]

		stub.get_list = MagicMock(side_effect=fake_get_list)
		stub.get_all = MagicMock(
			return_value=[
				{"parent": "dueno@empresa.test", "role": "System Manager"},
				{"parent": "despacho@firma.test", "role": "Contador Externo"},
			]
		)

		with patch.object(portabilidad, "frappe", stub):
			result = portabilidad.get_portabilidad()

		self.assertEqual(result["accountant_seats"]["billable_seats"], 1)
		self.assertEqual(result["accountant_seats"]["external_accountant_seats"], 1)
		self.assertEqual(
			result["accountant_seats"]["external_accountant_users"][0]["email"], "despacho@firma.test"
		)
		by_key = {entry["key"]: entry for entry in result["export_manifest"]["entries"]}
		self.assertEqual(by_key["customers"]["record_count"], 42)
		self.assertEqual(by_key["invoices"]["record_count"], 125)
		self.assertEqual(by_key["journal_entries"]["record_count"], 150)
		self.assertEqual(by_key["bank_transactions"]["record_count"], 64)
		self.assertEqual(result["export_manifest"]["estimated_records"], 480)

	def test_degrades_gracefully_when_accounting_doctypes_absent(self):
		stub = _make_stub_frappe(
			user="plan@empresa.test",
			roles=("Mi Plan",),
			exists={
				"User": True,
				"Has Role": True,
				"Customer": True,
				"Supplier": False,
				"Item": True,
				"Sales Invoice": False,
				"Purchase Invoice": False,
				"Journal Entry": False,
				"GL Entry": False,
				"Bank Transaction": False,
			},
		)
		stub.get_list = MagicMock(side_effect=lambda dt, **kw: [] if dt == "User" else [{"total": 7}])
		with patch.object(portabilidad, "frappe", stub):
			result = portabilidad.get_portabilidad()

		self.assertEqual(result["export_manifest"]["available_count"], 2)
		self.assertEqual(result["export_manifest"]["estimated_records"], 14)
