"""«Ajustes del negocio» (crm.business_settings): curated rows, every other switch, writes."""

import json
import sys
from copy import deepcopy
from datetime import datetime
from types import ModuleType
from unittest import TestCase
from unittest.mock import MagicMock, patch

import frappe
from frappe.custom.doctype.property_setter.property_setter import make_property_setter
from frappe.tests import IntegrationTestCase
from frappe.tests.utils import FrappeTestCase

from crm import business_settings as hub
from crm.api import envios, prospects, terminales
from crm.api.effective_settings import get_effective_settings
from crm.api.exchange_rate import (
	_fetch_from_exchangerate_api,
	_fetch_from_exchangerate_host,
	_fetch_from_fawaz_api,
	_fetch_from_frankfurter,
	get_exchange_rate,
)
from crm.install import align_currency_with_company
from crm.lead import fields, follow_up
from crm.lead import settings as prospect_settings
from crm.pipeline.services.configuration import default_pipeline
from crm.www.crm import get_boot, get_state_options

STATE = {"value": False, "registers": {}, "level": "Encargados", "groups": set()}


def stand_in_rows():
	return [
		{
			"key": "demo.screen",
			"area": "ventas",
			"kind": "screen",
			"label": "Pantalla",
			"help": "Abre la pantalla.",
			"to": "/demo",
		},
		{
			"key": "demo.custom",
			"area": "caja",
			"kind": "switch",
			"label": "Propio",
			"on": "Prendido",
			"off": "Apagado",
			"get": "crm.tests.test_settings.stand_in_get",
			"set": "crm.tests.test_settings.stand_in_set",
		},
		{
			"key": "demo.guarded",
			"area": "ventas",
			"kind": "switch",
			"label": "Con reglas",
			"get": "crm.tests.test_settings.stand_in_guarded_get",
			"set": "crm.tests.test_settings.stand_in_guarded_set",
			"covers": [["FCRM Settings", "update_timestamp_on_new_communication"], "not a pair"],
		},
		{
			"key": "demo.single",
			"area": "nowhere",
			"kind": "switch",
			"label": "De Single",
			"doctype": "FCRM Settings",
			"field": "auto_mark_replied_on_response",
		},
		{"key": "demo.broken", "label": "Sin destino", "kind": "screen"},
		{
			"key": "demo.color",
			"area": "otros",
			"kind": "palette",
			"label": "Color",
			"doctype": "FCRM Settings",
			"save": "demo.save_color",
			"stored": {"accent": "", "tone": "Neutral", "density": "Comfortable"},
			"palette": {"accent": "#171717"},
			"swatches": [
				{"key": "gris", "label": "Gris", "accent": "", "light": "#171717", "dark": "#ededed"},
				{"key": "sin-color", "label": "Sin color"},
			],
		},
		{
			"key": "demo.color_without_swatches",
			"label": "Color",
			"kind": "palette",
			"save": "x",
			"doctype": "FCRM Settings",
		},
		*(
			{
				"key": f"demo.register.{register}",
				"area": "caja",
				"kind": "switch",
				"label": f"Caja {register}",
				"get": "crm.tests.test_settings.stand_in_register_get",
				"set": "crm.tests.test_settings.stand_in_register_set",
				"args": {"register": register},
			}
			for register in ("Norte", "Sur")
		),
		{
			"key": "demo.level",
			"area": "caja",
			"kind": "select",
			"label": "Quién pregunta",
			"options": [
				{"value": "Nadie", "label": "Nadie", "help": "Nadie lo abre."},
				{"value": "Encargados", "label": "Encargados"},
				{"value": "Todos", "label": "Todos"},
				{"value": "Todos", "label": "Repetido"},
				{"label": "Sin valor"},
				{"value": "Soporte", "label": "Lo pone soporte", "disabled": True},
			],
			"get": "crm.tests.test_settings.stand_in_level_get",
			"set": "crm.tests.test_settings.stand_in_level_set",
		},
		{
			"key": "demo.groups",
			"area": "caja",
			"kind": "select",
			"multiple": True,
			"label": "Precio variable",
			"options": [
				{"value": "Servicios", "label": "Servicios"},
				{"value": "Recargas", "label": "Recargas"},
			],
			"get": "crm.tests.test_settings.stand_in_groups_get",
			"set": "crm.tests.test_settings.stand_in_groups_set",
		},
		{
			"key": "demo.quiet",
			"area": "equipo",
			"kind": "select",
			"label": "Horario de silencio",
			"options": [{"value": "Nadie", "label": "Nadie"}, {"value": "Todos", "label": "Todos"}],
			"get": "crm.tests.test_settings.stand_in_level_get",
			"set": "crm.tests.test_settings.stand_in_level_set",
			"listed": False,
		},
		{
			"key": "demo.calendar",
			"area": "otros",
			"kind": "select",
			"label": "Vista del calendario",
			"doctype": "FCRM Settings",
			"field": "default_calendar_view",
			"options": [{"value": "Daily", "label": "Día"}, {"value": "Weekly", "label": "Semana"}],
		},
		{
			"key": "demo.select_not_in_field",
			"kind": "select",
			"label": "Una opción que el campo no tiene",
			"doctype": "FCRM Settings",
			"field": "default_calendar_view",
			"options": [{"value": "Hourly", "label": "Hora"}],
		},
		{
			"key": "demo.select_without_options",
			"kind": "select",
			"label": "Sin opciones",
			"get": "crm.tests.test_settings.stand_in_level_get",
			"set": "crm.tests.test_settings.stand_in_level_set",
		},
		{
			"key": "demo.bad_args",
			"label": "Argumentos que no son un dict",
			"get": "crm.tests.test_settings.stand_in_get",
			"set": "crm.tests.test_settings.stand_in_set",
			"args": ["Norte"],
		},
	]


def stand_in_get():
	return STATE["value"]


def stand_in_set(value):
	STATE["value"] = bool(value)


def stand_in_guarded_get():
	return STATE.get("guarded", False)


def stand_in_guarded_set(value):
	if value and not STATE.get("ready"):
		frappe.throw("Primero termina de activarlo.")
	STATE["guarded"] = bool(value)


def stand_in_level_get():
	return STATE["level"]


def stand_in_level_set(value):
	STATE["level"] = value


def stand_in_groups_get():
	return sorted(STATE["groups"])


def stand_in_groups_set(value, on):
	(STATE["groups"].add if on else STATE["groups"].discard)(value)


def stand_in_register_get(register):
	return STATE["registers"].get(register, False)


def stand_in_register_set(value, register):
	STATE["registers"][register] = bool(value)


class TestBusinessSettings(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		STATE["value"] = False
		STATE["registers"] = {}
		STATE["level"] = "Encargados"
		STATE["groups"] = set()
		STATE["guarded"] = False
		STATE["ready"] = False
		self.original = frappe.db.get_single_value("FCRM Settings", "auto_mark_replied_on_response")
		self.calendar = frappe.db.get_single_value("FCRM Settings", "default_calendar_view")
		paths = patch.object(hub, "_paths", return_value=["demo.rows"])
		load = patch.object(hub, "_load", return_value=stand_in_rows)
		for context in (paths, load):
			context.start()
			self.addCleanup(context.stop)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.set_single_value("FCRM Settings", "auto_mark_replied_on_response", self.original)
		frappe.db.set_single_value("FCRM Settings", "default_calendar_view", self.calendar)
		super().tearDown()

	def test_curated_rows_resolve_their_values_and_drop_what_cannot_work(self):
		rows = {row["key"]: row for row in hub.curated()}
		self.assertEqual(
			set(rows),
			{
				"demo.screen",
				"demo.custom",
				"demo.guarded",
				"demo.single",
				"demo.color",
				"demo.register.Norte",
				"demo.register.Sur",
				"demo.level",
				"demo.quiet",
				"demo.groups",
				"demo.calendar",
			},
		)
		self.assertEqual(rows["demo.screen"]["to"], "/demo")
		self.assertFalse(rows["demo.custom"]["value"])
		# An unknown area reads «Otros».
		self.assertEqual(rows["demo.single"]["area"], "otros")
		self.assertTrue(rows["demo.single"]["can_change"])

	def test_an_unlisted_row_stays_off_the_page_and_still_changes(self):
		page = hub.page()
		self.assertNotIn("demo.quiet", {row["key"] for row in page["curated"]})
		self.assertIn("demo.level", {row["key"] for row in page["curated"]})
		self.assertFalse(next(row for row in hub.curated() if row["key"] == "demo.quiet")["listed"])
		self.assertEqual(hub.set_choice("demo.quiet", "Todos")["value"], "Todos")
		self.assertEqual(STATE["level"], "Todos")

	def test_a_provider_that_fails_hides_only_its_rows(self):
		def broken():
			raise RuntimeError("boom")

		with patch.object(hub, "_load", return_value=broken):
			self.assertEqual(hub.curated(), [])

	def test_every_other_switch_lists_settings_checks_but_not_the_curated_ones(self):
		page = hub.page()
		keys = {row["key"] for row in page["advanced"]}
		self.assertNotIn("FCRM Settings:auto_mark_replied_on_response", keys)
		self.assertTrue(all(row["app"] not in hub.SKIPPED_APPS for row in page["advanced"]))
		self.assertTrue(all(":" in key for key in keys))

	def test_a_row_that_covers_a_settings_check_takes_it_out_of_every_other_switch(self):
		page = hub.page()
		keys = {row["key"] for row in page["advanced"]}
		self.assertNotIn("FCRM Settings:update_timestamp_on_new_communication", keys)
		guarded = next(row for row in page["curated"] if row["key"] == "demo.guarded")
		self.assertEqual(guarded["covers"], [["FCRM Settings", "update_timestamp_on_new_communication"]])

	def test_a_covered_check_is_written_through_its_row_and_its_rules(self):
		before = frappe.db.get_single_value("FCRM Settings", "update_timestamp_on_new_communication")
		with self.assertRaises(frappe.ValidationError):
			hub.set_switch("FCRM Settings:update_timestamp_on_new_communication", 1)
		self.assertFalse(STATE["guarded"])
		STATE["ready"] = True
		answer = hub.set_switch("FCRM Settings:update_timestamp_on_new_communication", 1)
		self.assertEqual(
			answer, {"key": "FCRM Settings:update_timestamp_on_new_communication", "value": True}
		)
		self.assertTrue(STATE["guarded"])
		# The row's own setter decides; the Single itself was not written here.
		self.assertEqual(
			frappe.db.get_single_value("FCRM Settings", "update_timestamp_on_new_communication"), before
		)

	def test_a_custom_switch_is_written_by_its_app(self):
		answer = hub.set_switch("demo.custom", 1)
		self.assertTrue(answer["value"])
		self.assertTrue(STATE["value"])

	def test_one_switch_per_record_carries_its_arguments(self):
		answer = hub.set_switch("demo.register.Sur", 1)
		self.assertTrue(answer["value"])
		self.assertEqual(STATE["registers"], {"Sur": True})
		rows = {row["key"]: row for row in hub.curated()}
		self.assertTrue(rows["demo.register.Sur"]["value"])
		self.assertFalse(rows["demo.register.Norte"]["value"])

	def test_a_single_check_is_written_through_its_document(self):
		answer = hub.set_switch("demo.single", 0)
		self.assertFalse(answer["value"])
		self.assertEqual(frappe.db.get_single_value("FCRM Settings", "auto_mark_replied_on_response"), 0)

	def test_an_unknown_or_non_settings_field_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			hub.set_switch("System Settings:enable_scheduler", 1)
		with self.assertRaises(frappe.ValidationError):
			hub.set_switch("FCRM Settings:no_such_field", 1)
		with self.assertRaises(frappe.ValidationError):
			hub.set_switch("demo.custom", "maybe")

	def test_someone_who_may_not_write_the_settings_is_refused(self):
		email = f"zz-negocio-{frappe.generate_hash(length=6)}@example.invalid"
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Cajera",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		)
		user.flags.no_welcome_mail = True
		user.insert(ignore_permissions=True)
		self.addCleanup(frappe.delete_doc, "User", email, force=True, ignore_missing=True)
		frappe.set_user(email)
		with self.assertRaises(frappe.PermissionError):
			hub.set_switch("demo.single", 1)

	def test_the_shop_colour_row_passes_through_with_who_may_change_it(self):
		row = next(row for row in hub.page()["curated"] if row["key"] == "demo.color")
		self.assertEqual(row["kind"], "palette")
		self.assertEqual(row["save"], "demo.save_color")
		# a swatch without its colour is dropped, the rest keep their five keys
		self.assertEqual([swatch["key"] for swatch in row["swatches"]], ["gris"])
		self.assertEqual(row["stored"]["tone"], "Neutral")
		self.assertTrue(row["can_change"])
		with self.assertRaises(frappe.ValidationError):
			hub.set_switch("demo.color", 1)
		email = f"zz-color-{frappe.generate_hash(length=6)}@example.invalid"
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Vendedora",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		)
		user.flags.no_welcome_mail = True
		user.insert(ignore_permissions=True)
		self.addCleanup(frappe.delete_doc, "User", email, force=True, ignore_missing=True)
		frappe.set_user(email)
		row = next(row for row in hub.curated() if row["key"] == "demo.color")
		self.assertFalse(row["can_change"])

	def test_a_select_row_carries_its_options_and_the_value_it_holds(self):
		rows = {row["key"]: row for row in hub.curated()}
		level = rows["demo.level"]
		self.assertEqual(level["value"], "Encargados")
		self.assertFalse(level["multiple"])
		# a repeated value and an option without one are dropped; a disabled one stays, marked
		self.assertEqual([o["value"] for o in level["options"]], ["Nadie", "Encargados", "Todos", "Soporte"])
		self.assertEqual(level["options"][0]["help"], "Nadie lo abre.")
		self.assertTrue(level["options"][3]["disabled"])
		self.assertEqual(rows["demo.groups"]["value"], [])
		self.assertTrue(rows["demo.groups"]["multiple"])
		self.assertEqual(rows["demo.calendar"]["value"], self.calendar)
		self.assertTrue(rows["demo.calendar"]["can_change"])

	def test_a_choice_is_written_by_its_app_and_read_back(self):
		answer = hub.set_choice("demo.level", "Todos")
		self.assertEqual(answer, {"key": "demo.level", "value": "Todos"})
		self.assertEqual(STATE["level"], "Todos")

	def test_a_choice_the_row_does_not_offer_is_refused(self):
		for value in ("Soporte", "Gerentes", None):
			with self.assertRaises(frappe.ValidationError):
				hub.set_choice("demo.level", value)
		self.assertEqual(STATE["level"], "Encargados")
		with self.assertRaises(frappe.ValidationError):
			hub.set_choice("demo.custom", "Todos")
		with self.assertRaises(frappe.ValidationError):
			hub.set_switch("demo.level", 1)

	def test_a_multiple_choice_turns_one_option_at_a_time(self):
		self.assertEqual(hub.set_choice("demo.groups", "Servicios", 1)["value"], ["Servicios"])
		self.assertEqual(hub.set_choice("demo.groups", "Recargas", "1")["value"], ["Recargas", "Servicios"])
		self.assertEqual(hub.set_choice("demo.groups", "Servicios", 0)["value"], ["Recargas"])
		with self.assertRaises(frappe.ValidationError):
			hub.set_choice("demo.groups", "Recargas", "tal vez")

	def test_a_single_select_is_written_through_its_document(self):
		answer = hub.set_choice("demo.calendar", "Daily")
		self.assertEqual(answer["value"], "Daily")
		self.assertEqual(frappe.db.get_single_value("FCRM Settings", "default_calendar_view"), "Daily")
		with self.assertRaises(frappe.ValidationError):
			hub.set_choice("demo.calendar", "Monthly")

	def test_someone_who_may_not_write_cannot_choose(self):
		email = f"zz-opcion-{frappe.generate_hash(length=6)}@example.invalid"
		user = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Cajero",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		)
		user.flags.no_welcome_mail = True
		user.insert(ignore_permissions=True)
		self.addCleanup(frappe.delete_doc, "User", email, force=True, ignore_missing=True)
		frappe.set_user(email)
		row = next(row for row in hub.curated() if row["key"] == "demo.calendar")
		self.assertFalse(row["can_change"])
		with self.assertRaises(frappe.PermissionError):
			hub.set_choice("demo.calendar", "Daily")


class TestTerminalesPage(IntegrationTestCase):
	"""Terminales de pago (crm.api.terminales): the app's own list, or who adds the app the shop lacks."""

	def setUp(self):
		installed = [app for app in frappe.get_installed_apps() if app != terminales.APP]
		self.apps = self.enterContext(
			patch.object(terminales.frappe, "get_installed_apps", return_value=installed)
		)
		self.addCleanup(frappe.set_user, "Administrator")

	def as_roles(self, *roles):
		self.enterContext(patch.object(frappe, "get_roles", return_value=["All", *roles]))
		frappe.set_user("test@example.com")

	def test_a_shop_without_the_app_says_who_adds_it(self):
		self.as_roles("System Manager")
		for account, answer in (
			({"cuenta": True, "available": True}, "me"),
			({"cuenta": False, "available": True}, "owner"),
			({"cuenta": False, "available": False}, "muelle"),
		):
			with self.subTest(answer=answer), patch.object(terminales, "account", return_value=account):
				self.assertEqual(terminales.page(), {"setup": answer})

	def test_a_shop_without_the_app_refuses_whom_the_app_would(self):
		self.as_roles("Sales User", "Sales Manager")
		with self.assertRaises(frappe.PermissionError):
			terminales.page()

	def test_with_the_app_its_own_list_answers_and_refuses(self):
		self.apps.return_value = [*self.apps.return_value, terminales.APP]
		self.as_roles("Sales User")
		listing = MagicMock(return_value={"terminals": []})
		with patch.object(terminales.frappe, "get_attr", return_value=listing) as found:
			self.assertEqual(terminales.page(), {"terminals": []})
			found.assert_called_once_with("payment_terminals.api.pairing.listar_terminales_configuradas")
			listing.side_effect = frappe.PermissionError
			with self.assertRaises(frappe.PermissionError):
				terminales.page()

	def test_the_roles_are_the_apps(self):
		try:
			from payment_terminals.api.pairing import PAIRING_MANAGER_ROLES
		except ImportError:
			self.skipTest("payment_terminals is not on this bench")
		self.assertEqual(terminales.MANAGER_ROLES, PAIRING_MANAGER_ROLES)


class TestEnviosPage(IntegrationTestCase):
	"""Envíos (crm.api.envios): the shipping app's own page, or who adds the app the shop lacks."""

	def setUp(self):
		installed = [app for app in frappe.get_installed_apps() if app != envios.APP]
		self.apps = self.enterContext(
			patch.object(envios.frappe, "get_installed_apps", return_value=installed)
		)
		self.addCleanup(frappe.set_user, "Administrator")

	def as_roles(self, *roles):
		self.enterContext(patch.object(frappe, "get_roles", return_value=["All", *roles]))
		frappe.set_user("test@example.com")

	def test_a_shop_without_the_app_says_who_adds_it_only_to_whom_the_app_would_open(self):
		self.as_roles("System Manager")
		with patch.object(terminales, "account", return_value={"cuenta": True, "available": True}):
			self.assertEqual(envios.page(), {"setup": "me"})
		self.as_roles("Stock Manager", "Sales Manager")
		with self.assertRaises(frappe.PermissionError):
			envios.page()

	def test_with_the_app_its_own_page_answers_and_refuses(self):
		self.apps.return_value = [*self.apps.return_value, envios.APP]
		self.as_roles("Stock User")
		own = MagicMock(return_value={"enabled": True})
		with patch.object(envios.frappe, "get_attr", return_value=own) as found:
			self.assertEqual(envios.page(), {"enabled": True})
			found.assert_called_once_with("envia_connector.api.cuentas.page")
			own.side_effect = frappe.PermissionError
			with self.assertRaises(frappe.PermissionError):
				envios.page()


class ShellColourRowTests(TestCase):
	"""The shop's colour is the shell's own setting: Ajustes del negocio lists its row even when no app's hook names it."""

	OTHER = "otra_app.ajustes.rows"

	def paths(self, hooks, apps, provider=None):
		with (
			patch.object(frappe, "get_hooks", return_value=hooks),
			patch.object(frappe, "get_installed_apps", return_value=apps),
			patch.object(frappe, "get_attr", side_effect=provider or (lambda path: object())),
		):
			return hub._paths()

	def test_the_colour_row_is_listed_when_no_hook_names_it(self):
		self.assertEqual(self.paths([self.OTHER], ["frappe", "crm", "doco"]), [self.OTHER, hub.SHELL_COLOUR])

	def test_a_hook_that_names_it_lists_it_once(self):
		hooks = [hub.SHELL_COLOUR, self.OTHER]
		self.assertEqual(self.paths(hooks, ["frappe", "crm", "doco"]), hooks)

	def test_a_site_without_the_appearance_has_no_colour_row(self):
		self.assertEqual(self.paths([self.OTHER], ["frappe", "crm"]), [self.OTHER])

		def missing(path):
			raise AttributeError(path)

		self.assertEqual(self.paths([self.OTHER], ["frappe", "crm", "doco"], missing), [self.OTHER])


class TestEffectiveSettings(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.key = frappe.generate_hash(length=10)
		self.manager = self.user("manager", "Sales Manager")
		self.seller = self.user("seller", "Sales User")
		self.admin = self.user("admin", "System Manager")
		self.stage = frappe.get_doc(
			{
				"doctype": "CRM Deal Status",
				"deal_status": f"Effective {self.key}",
				"type": "Open",
				"probability": 15,
			}
		).insert()
		self.pipeline = self.make_pipeline("A")
		self.other = self.make_pipeline("B")
		self.holiday = frappe.get_doc(
			{
				"doctype": "CRM Holiday List",
				"holiday_list_name": f"Effective holiday {self.key}",
				"from_date": "2026-01-01",
				"to_date": "2026-12-31",
				"holidays": [
					{"date": "2026-12-25", "description": "Private holiday description", "weekly_off": 0}
				],
			}
		).insert()
		priority = frappe.get_list("CRM Communication Status", pluck="name", limit_page_length=1)[0]
		self.sla = frappe.get_doc(
			{
				"doctype": "CRM Service Level Agreement",
				"sla_name": f"Effective SLA {self.key}",
				"apply_on": "CRM Deal",
				"enabled": 1,
				"condition": "doc.name != 'private-condition-marker'",
				"holiday_list": self.holiday.name,
				"working_hours": [{"workday": "Monday", "start_time": "09:00:00", "end_time": "17:00:00"}],
				"priorities": [{"priority": priority, "default_priority": 1, "first_response_time": 3600}],
			}
		).insert()
		self.assignment = self.rule("CRM Deal")
		self.unrelated = self.rule("User")

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.rollback()
		for doctype in (
			"CRM Pipeline",
			"CRM Service Day",
			"FCRM Settings",
			"System Settings",
			"User",
			"CRM Holiday List",
		):
			frappe.clear_cache(doctype=doctype)
		super().tearDown()

	def user(self, label, role):
		return (
			frappe.get_doc(
				{
					"doctype": "User",
					"email": f"effective-{label}-{self.key}@example.invalid",
					"first_name": label,
					"send_welcome_email": 0,
					"roles": [{"role": role}],
				}
			)
			.insert()
			.name
		)

	def make_pipeline(self, label, **values):
		return frappe.get_doc(
			{
				"doctype": "CRM Pipeline",
				"pipeline_name": f"Effective {label} {self.key}",
				"currency": "USD",
				"probability_policy": "Stage",
				"stages": [{"status": self.stage.name, "probability": 27}],
				**values,
			}
		).insert()

	def rule(self, doctype):
		return frappe.get_doc(
			{
				"doctype": "Assignment Rule",
				"document_type": doctype,
				"disabled": 1,
				"rule": "Round Robin",
				"priority": 3,
				"assign_condition": "name != 'private-assignment-marker'",
				"users": [{"user": self.admin}],
				"assignment_days": [{"day": "Tuesday"}],
			}
		).insert(set_name=f"Effective {doctype} {self.key}")

	def test_sales_user_cannot_discover_manager_configuration(self):
		frappe.set_user(self.seller)
		with self.assertRaises(frappe.PermissionError):
			get_effective_settings(pipeline=self.pipeline.name)

	def test_read_summary_preserves_records_and_uses_canonical_sources(self):
		before = {
			doc.doctype + doc.name: doc.reload().as_dict()
			for doc in (self.pipeline, self.sla, self.holiday, self.assignment)
		}
		frappe.set_user(self.admin)
		self.assertTrue(frappe.has_permission("CRM Pipeline", "read", doc=self.pipeline.name))
		result = get_effective_settings(pipeline=self.pipeline.name)
		sections = result["sections"]
		self.assertEqual(sections["pipeline"]["state"], "configured")
		self.assertEqual(sections["pipeline"]["values"]["currency"], "USD")
		self.assertEqual(sections["pipeline"]["values"]["default"]["name"], default_pipeline())
		self.assertEqual(sections["pipeline"]["items"][0]["probability"], 27)
		self.assertEqual(sections["pipeline"]["source"]["editor"], "Sales pipelines")
		self.assertEqual(sections["slas"]["applicability"], "record_conditions_required")
		rule = next(item for item in sections["slas"]["items"] if item["name"] == self.sla.name)
		self.assertTrue(rule["conditional"])
		self.assertEqual(rule["hours"][0]["day"], "Monday")
		self.assertEqual(str(rule["holiday"]["items"][0]["date"]), "2026-12-25")
		assignment = next(
			item for item in sections["assignment"]["items"] if item["name"] == self.assignment.name
		)
		self.assertEqual(assignment["weekdays"], ["Tuesday"])
		self.assertNotIn(self.unrelated.name, [item["name"] for item in sections["assignment"]["items"]])
		serialized = frappe.as_json(result)
		for private in (
			"private-condition-marker",
			"private-assignment-marker",
			"Private holiday description",
		):
			self.assertNotIn(private, serialized)
		self.assertEqual(
			before,
			{
				doc.doctype + doc.name: doc.reload().as_dict()
				for doc in (self.pipeline, self.sla, self.holiday, self.assignment)
			},
		)

	def test_pipeline_record_scope_excludes_other_pipeline_and_known_name(self):
		frappe.get_doc(
			{
				"doctype": "User Permission",
				"user": self.manager,
				"allow": "CRM Pipeline",
				"for_value": self.pipeline.name,
			}
		).insert()
		frappe.set_user(self.manager)
		result = get_effective_settings(pipeline=self.other.name)
		self.assertEqual(result["sections"]["pipeline"], {"state": "denied"})
		self.assertNotIn(self.other.name, [row["name"] for row in result["choices"].get("pipelines", [])])
		self.assertNotIn(self.other.pipeline_name, frappe.as_json(result))

	def test_masked_pipeline_field_never_leaks_value_or_sibling_details(self):
		make_property_setter("CRM Pipeline", "currency", "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Pipeline")
		frappe.set_user(self.manager)
		result = get_effective_settings(pipeline=self.pipeline.name)
		self.assertEqual(result["sections"]["pipeline"], {"state": "denied"})

	def test_child_hours_permlevel_is_enforced_using_parent_permissions(self):
		make_property_setter("CRM Service Day", "start_time", "permlevel", 9, "Int")
		frappe.clear_cache(doctype="CRM Service Day")
		frappe.set_user(self.manager)
		result = get_effective_settings(pipeline=self.pipeline.name)
		self.assertEqual(result["sections"]["slas"]["state"], "denied")
		self.assertNotIn("09:00:00", frappe.as_json(result["sections"]["slas"]))

	def test_site_and_personal_timezones_have_separate_readable_sources(self):
		frappe.db.set_single_value("System Settings", "time_zone", "America/Mazatlan")
		frappe.db.set_value("User", self.admin, "time_zone", "Europe/Madrid")
		frappe.clear_cache(doctype="System Settings")
		frappe.set_user(self.admin)
		sections = get_effective_settings()["sections"]
		self.assertEqual(sections["site_timezone"]["values"]["effective_timezone"], "America/Mazatlan")
		self.assertEqual(sections["personal_timezone"]["values"]["effective_timezone"], "Europe/Madrid")
		self.assertFalse(sections["personal_timezone"]["values"]["inherits_site"])

	def test_unreadable_site_timezone_is_not_leaked_by_personal_fallback(self):
		frappe.db.set_value("User", self.admin, "time_zone", "")
		make_property_setter("System Settings", "time_zone", "mask", 1, "Check")
		frappe.clear_cache(doctype="System Settings")
		frappe.set_user(self.admin)
		sections = get_effective_settings()["sections"]
		self.assertEqual(sections["site_timezone"], {"state": "denied"})
		self.assertEqual(sections["personal_timezone"]["state"], "not_configured")
		self.assertIsNone(sections["personal_timezone"]["values"]["effective_timezone"])

	def test_unconfigured_holidays_and_empty_weekdays_are_not_unified(self):
		self.sla.holiday_list = None
		self.sla.save()
		# Native v16 requires weekdays on save. Exercise a pre-existing incomplete
		# rule without weakening that validation or inventing a valid save path.
		frappe.db.delete(
			self.assignment.meta.get_field("assignment_days").options,
			{
				"parent": self.assignment.name,
				"parenttype": "Assignment Rule",
				"parentfield": "assignment_days",
			},
		)
		frappe.set_user(self.admin)
		sections = get_effective_settings()["sections"]
		rule = next(item for item in sections["slas"]["items"] if item["name"] == self.sla.name)
		assignment = next(
			item for item in sections["assignment"]["items"] if item["name"] == self.assignment.name
		)
		self.assertEqual(rule["holiday"], {"state": "not_configured"})
		self.assertEqual(assignment["weekdays"], [])
		self.assertEqual(rule["hours"][0]["day"], "Monday")

	def test_masked_parent_table_does_not_disclose_stage_contents(self):
		make_property_setter("CRM Pipeline", "stages", "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Pipeline")
		frappe.set_user(self.manager)
		section = get_effective_settings(pipeline=self.pipeline.name)["sections"]["pipeline"]
		self.assertEqual(section, {"state": "denied"})

	def test_masked_child_field_is_checked_with_parent_permissions(self):
		make_property_setter("CRM Service Day", "start_time", "mask", 1, "Check")
		frappe.clear_cache(doctype="CRM Service Day")
		frappe.set_user(self.manager)
		section = get_effective_settings(pipeline=self.pipeline.name)["sections"]["slas"]
		self.assertEqual(section["state"], "denied")
		self.assertEqual(section["items"], [])
		self.assertIn("denied", section["warnings"])
		self.assertNotIn(self.sla.name, frappe.as_json(section))
		self.assertNotIn('"hours":', frappe.as_json(section))
		# List-level setup guidance is still readable; denied records and child
		# values are absent without pretending the whole DocType is forbidden.
		self.assertEqual(section["source"]["doctype"], "CRM Service Level Agreement")

	def test_read_failure_is_unavailable_not_false_empty_configuration(self):
		original = frappe.get_doc

		def interrupted(*args, **kwargs):
			if args and args[0] == "FCRM Settings":
				raise RuntimeError("simulated source outage")
			return original(*args, **kwargs)

		with patch("frappe.get_doc", side_effect=interrupted):
			sections = get_effective_settings(pipeline=self.pipeline.name)["sections"]
		self.assertEqual(sections["crm_currency"], {"state": "unavailable"})
		self.assertEqual(sections["hierarchy"], {"state": "unavailable"})
		self.assertEqual(sections["pipeline"]["state"], "configured")

	def test_company_specific_default_uses_native_resolution(self):
		if frappe.db.exists("DocType", "Company"):
			companies = frappe.get_list("Company", pluck="name", limit_page_length=1)
			company = (
				companies[0]
				if companies
				else frappe.get_doc(
					{
						"doctype": "Company",
						"company_name": f"Effective scope {self.key}",
						"abbr": self.key[:5].upper(),
						"default_currency": "MXN",
						"country": "Mexico",
						"chart_of_accounts": "Standard",
					}
				)
				.insert()
				.name
			)
		else:
			company = f"Standalone company scope {self.key}"
		# Reuse an existing default if the full-app fixture configured this company.
		default = default_pipeline(company)
		if default and frappe.get_doc("CRM Pipeline", default).sales_company == company:
			expected = default
		else:
			expected = self.make_pipeline("Company", sales_company=company, is_default=1).name
		result = get_effective_settings(company=company)
		self.assertEqual(result["sections"]["pipeline"]["values"]["name"], expected)
		self.assertIn(self.pipeline.name, [row["name"] for row in result["choices"]["pipelines"]])
		self.assertEqual(result["sections"]["pipeline"]["values"]["default"]["company"], company)


OFF = {
	"companies": False,
	"inquiries": True,
	"phone_required": True,
	"first_follow_up": "none",
	"ask_salutation": False,
	"ask_gender": False,
}

ON = {**OFF, "companies": True, "ask_salutation": True, "ask_gender": True, "phone_required": False}

# The Quick Entry a CRM site ships: person, organization, lead.
QUICK_ENTRY = [
	{
		"name": "first_tab",
		"sections": [
			{
				"name": "person_section",
				"columns": [
					{"name": "c1", "fields": [{"fieldname": "salutation"}, {"fieldname": "email"}]},
					{"name": "c2", "fields": [{"fieldname": "first_name"}, {"fieldname": "mobile_no"}]},
					{"name": "c3", "fields": [{"fieldname": "gender"}, {"fieldname": "source"}]},
				],
			},
			{
				"name": "organization_section",
				"columns": [
					{"name": "c4", "fields": [{"fieldname": "organization"}, {"fieldname": "website"}]},
					{"name": "c5", "fields": [{"fieldname": "no_of_employees"}, {"fieldname": "industry"}]},
				],
			},
			{"name": "lead_section", "columns": [{"name": "c6", "fields": [{"fieldname": "status"}]}]},
		],
	}
]


def names(tabs):
	return [
		field["fieldname"] if isinstance(field, dict) else field
		for tab in tabs
		for section in tab["sections"]
		for column in section.get("columns") or []
		for field in column.get("fields") or []
	]


def sections(tabs):
	return [section["name"] for tab in tabs for section in tab["sections"]]


class SettingsTests(TestCase):
	def test_a_shop_that_never_chose_reads_the_defaults_with_its_giro(self):
		with patch.object(prospect_settings, "_stored", return_value={}):
			for giro, companies in (("celulares", False), ("refacciones", True), ("", False)):
				with self.subTest(giro=giro), patch.object(prospect_settings, "_giro", return_value=giro):
					values = prospect_settings.get()
					self.assertEqual(values["companies"], companies)
					self.assertTrue(values["inquiries"])
					self.assertTrue(values["phone_required"])
					self.assertEqual(values["first_follow_up"], "none")
					self.assertFalse(values["ask_salutation"])

	def test_a_choice_beats_the_giro_and_a_broken_value_falls_back(self):
		stored = {"companies": False, "first_follow_up": "someday", "inquiries": "yes"}
		with (
			patch.object(prospect_settings, "_stored", return_value=stored),
			patch.object(prospect_settings, "_giro", return_value="refacciones"),
		):
			values = prospect_settings.get()
		self.assertFalse(values["companies"])
		self.assertEqual(values["first_follow_up"], "none")
		self.assertTrue(values["inquiries"])

	def test_save_keeps_the_other_choices_and_stores_only_what_was_sent(self):
		written = {}
		with (
			patch.object(prospect_settings, "can_change", return_value=True),
			patch.object(prospect_settings, "_stored", return_value={"inquiries": False}),
			patch.object(prospect_settings, "_giro", return_value="celulares"),
			patch.object(
				frappe.db,
				"set_single_value",
				side_effect=lambda dt, field, value: written.update({field: value}),
			),
		):
			prospect_settings.save({"companies": 1, "first_follow_up": "tomorrow"})
		self.assertEqual(
			json.loads(written["prospect_settings"]),
			{"companies": True, "first_follow_up": "tomorrow", "inquiries": False},
		)

	def test_save_refuses_unknown_keys_values_and_people_who_are_not_managers(self):
		with (
			patch.object(prospect_settings, "can_change", return_value=True),
			patch.object(prospect_settings, "_stored", return_value={}),
			patch.object(frappe.db, "set_single_value") as write,
		):
			for changes in ({"currency": "MXN"}, {"companies": "maybe"}, {"first_follow_up": "3d"}, {}):
				with self.subTest(changes=changes), self.assertRaises(frappe.ValidationError):
					prospect_settings.save(changes)
			write.assert_not_called()
		with (
			patch.object(prospect_settings, "can_change", return_value=False),
			self.assertRaises(frappe.PermissionError),
		):
			prospect_settings.save({"companies": True})

	def test_an_origin_needs_a_short_name(self):
		with patch.object(prospect_settings, "can_change", return_value=True):
			for name in ("", "   ", "x" * 61):
				with self.subTest(name=name), self.assertRaises(frappe.ValidationError):
					prospect_settings.add_source(name)


class FieldsTests(TestCase):
	def test_without_companies_the_form_drops_the_organization_and_its_section(self):
		tabs = fields.apply("CRM Lead", "Quick Entry", deepcopy(QUICK_ENTRY), OFF)
		self.assertNotIn("organization_section", sections(tabs))
		for name in ("organization", "website", "no_of_employees", "industry", "salutation", "gender"):
			self.assertNotIn(name, names(tabs))
		self.assertEqual(names(tabs), ["email", "first_name", "mobile_no", "source", "status"])

	def test_with_companies_and_person_fields_the_form_keeps_everything(self):
		tabs = fields.apply("CRM Lead", "Quick Entry", deepcopy(QUICK_ENTRY), ON)
		self.assertEqual(names(tabs), names(QUICK_ENTRY))
		mobile = next(
			f for f in tabs[0]["sections"][0]["columns"][1]["fields"] if f["fieldname"] == "mobile_no"
		)
		self.assertNotIn("reqd", mobile)

	def test_the_phone_is_required_and_the_form_offers_only_the_shops_origins(self):
		with patch.object(prospect_settings, "origins_can_hide", return_value=True):
			tabs = fields.apply("CRM Lead", "Quick Entry", deepcopy(QUICK_ENTRY), OFF)
		by_name = {
			f["fieldname"]: f
			for f in (
				field for tab in tabs for s in tab["sections"] for c in s["columns"] for field in c["fields"]
			)
		}
		self.assertEqual(by_name["mobile_no"]["reqd"], 1)
		self.assertEqual(json.loads(by_name["source"]["link_filters"]), {"disabled": 0})

	def test_a_form_with_only_the_landline_requires_that(self):
		layout = [
			{"name": "t", "sections": [{"name": "s", "columns": [{"fields": [{"fieldname": "phone"}]}]}]}
		]
		tabs = fields.apply("CRM Lead", "Quick Entry", layout, OFF)
		self.assertEqual(tabs[0]["sections"][0]["columns"][0]["fields"][0]["reqd"], 1)

	def test_the_record_keeps_person_fields_and_deals_follow_companies(self):
		data = fields.apply("CRM Lead", "Data Fields", deepcopy(QUICK_ENTRY), OFF)
		self.assertIn("salutation", names(data))
		self.assertNotIn("organization", names(data))
		deal = [
			{
				"name": "t",
				"sections": [
					{
						"name": "organization_section",
						"columns": [{"fields": [{"fieldname": "organization"}]}],
					},
					{
						"name": "organization_details_section",
						"columns": [
							{"fields": [{"fieldname": "organization_name"}, {"fieldname": "territory"}]}
						],
					},
					{"name": "deal_section", "columns": [{"fields": [{"fieldname": "status"}]}]},
				],
			}
		]
		# The form drops the company sections whole (territory with them, as before)...
		self.assertEqual(
			sections(fields.apply("CRM Deal", "Quick Entry", deepcopy(deal), OFF)), ["deal_section"]
		)
		# ...the record keeps the territory.
		self.assertEqual(
			names(fields.apply("CRM Deal", "Data Fields", deepcopy(deal), OFF)), ["territory", "status"]
		)
		self.assertEqual(
			sections(fields.apply("CRM Deal", "Quick Entry", deepcopy(deal), ON)),
			["organization_section", "organization_details_section", "deal_section"],
		)

	def test_side_panels_and_other_doctypes(self):
		panel = [
			{
				"name": "details",
				"columns": [{"fields": [{"fieldname": "organization"}, {"fieldname": "email"}]}],
			},
			{"name": "org", "columns": [{"fields": [{"fieldname": "industry"}]}]},
			{"name": "empty", "columns": []},
		]
		out = fields.apply_sections("CRM Lead", deepcopy(panel), OFF)
		self.assertEqual([s["name"] for s in out], ["details", "empty"])
		self.assertEqual(out[0]["columns"][0]["fields"], [{"fieldname": "email"}])
		self.assertEqual(fields.apply_sections("Contact", deepcopy(panel), OFF), panel)


class FollowUpTests(TestCase):
	def lead(self, **values):
		return frappe._dict({"name": "CRM-LEAD-0001", "lead_owner": "ana@example.com", **values})

	def test_the_due_time_follows_the_choice(self):
		now = datetime(2026, 11, 20, 18, 30)
		self.assertEqual(follow_up.due_for("2h", now), datetime(2026, 11, 20, 20, 30))
		self.assertEqual(follow_up.due_for("tomorrow", now), datetime(2026, 11, 21, 18, 30))
		self.assertIsNone(follow_up.due_for("none", now))

	def test_a_new_prospect_gets_one_follow_up_for_its_owner(self):
		with (
			patch.object(prospect_settings, "get", return_value={**OFF, "first_follow_up": "tomorrow"}),
			patch.object(follow_up.follow_up, "upsert") as upsert,
			patch.object(frappe.db, "savepoint"),
		):
			follow_up.on_lead_insert(self.lead(mobile_no="+52 55 1234 5678"))
		kwargs = upsert.call_args.kwargs
		self.assertEqual(kwargs["slot"], "CRM Lead:CRM-LEAD-0001:primer-seguimiento")
		self.assertEqual(kwargs["owner"], "ana@example.com")
		self.assertEqual(kwargs["activity_type"], "WhatsApp")
		self.assertTrue(kwargs["ignore_permissions"])

	def test_no_follow_up_when_off_converted_or_imported(self):
		with (
			patch.object(prospect_settings, "get", return_value=OFF),
			patch.object(follow_up.follow_up, "upsert") as upsert,
		):
			follow_up.on_lead_insert(self.lead())
		upsert.assert_not_called()
		with (
			patch.object(prospect_settings, "get", return_value={**OFF, "first_follow_up": "2h"}),
			patch.object(follow_up.follow_up, "upsert") as upsert,
		):
			follow_up.on_lead_insert(self.lead(converted=1))
			# frappe.flags is a _dict (no __dict__ for patch.object): set it and put it back.
			before = frappe.flags.in_import
			frappe.flags.in_import = True
			try:
				follow_up.on_lead_insert(self.lead())
			finally:
				frappe.flags.in_import = before
		upsert.assert_not_called()

	def test_a_failed_follow_up_never_costs_the_prospect(self):
		with (
			patch.object(prospect_settings, "get", return_value={**OFF, "first_follow_up": "2h"}),
			patch.object(follow_up.follow_up, "upsert", side_effect=frappe.ValidationError("no")),
			patch.object(frappe.db, "savepoint"),
			patch.object(frappe.db, "rollback") as rollback,
			patch.object(frappe, "log_error") as log_error,
		):
			follow_up.on_lead_insert(self.lead())
		rollback.assert_called_once_with(save_point=follow_up.SAVEPOINT)
		log_error.assert_called_once()

	def test_the_follow_up_moves_to_whoever_the_lead_is_assigned_to(self):
		todo = frappe._dict(
			reference_type="CRM Lead",
			reference_name="CRM-LEAD-0001",
			allocated_to="beto@example.com",
			status="Open",
		)
		with (
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(follow_up.follow_up, "reassign") as reassign,
		):
			follow_up.on_todo_insert(todo)
			follow_up.on_todo_insert(frappe._dict({**todo, "reference_type": "CRM Deal"}))
		reassign.assert_called_once_with(
			slot="CRM Lead:CRM-LEAD-0001:primer-seguimiento", owner="beto@example.com"
		)


class ProspectChipTests(TestCase):
	def test_a_source_the_vocabulary_does_not_know_is_its_own_chip(self):
		self.assertEqual(prospects.lead_chip("Website"), "web")
		self.assertEqual(prospects.lead_chip("TikTok"), "origen:TikTok")
		self.assertEqual(prospects.lead_chip(""), "otro")
		self.assertEqual(prospects.chip_label("origen:TikTok"), "TikTok")
		self.assertEqual(prospects.chip_label("web"), "Sitio web")

	def test_own_chips_filter_the_list_and_consultas_capture_follows_the_switch(self):
		with (
			patch("crm.api.check_app_permission", return_value=True),
			patch.object(prospect_settings, "get", return_value={**OFF, "inquiries": False}),
			patch.object(prospects, "_inquiries_available", return_value=True),
			patch.object(prospects, "_grouped", return_value={"TikTok": 3, "Website": 2}),
			patch.object(prospects, "_grouped_inquiries", return_value={"Manual": 1}),
			patch.object(prospects, "_lead_rows", return_value=[]) as lead_rows,
			patch.object(prospects, "_inquiry_rows", return_value=[]),
			patch.object(prospect_settings, "can_change", return_value=False),
		):
			out = prospects.list_prospects(source="origen:TikTok")
		self.assertEqual(lead_rows.call_args.args[2], ["TikTok"])
		self.assertFalse(lead_rows.call_args.args[3])  # no companies: no organization search
		self.assertIn({"key": "origen:TikTok", "label": "TikTok", "count": 3}, out["sources"])
		self.assertTrue(out["inquiries_enabled"])
		self.assertFalse(out["inquiries_capture"])
		self.assertFalse(out["can_change_settings"])


class ApiTests(TestCase):
	def test_a_save_answers_with_what_it_wrote(self):
		saved = {**OFF, "companies": True}
		with (
			patch("crm.api.check_app_permission", return_value=True),
			patch.object(prospect_settings, "save", return_value=saved) as save,
			patch.object(prospect_settings, "get", side_effect=AssertionError("re-read")),
			patch.object(prospect_settings, "sources", return_value=[]),
			patch.object(prospect_settings, "can_change", return_value=True),
		):
			from crm.api import prospect_settings as api

			out = api.save_settings('{"companies": 1}')
		save.assert_called_once_with({"companies": 1})
		self.assertEqual(out["settings"], saved)


class SourceChipTests(TestCase):
	def test_lead_sources_and_inquiry_types_share_one_vocabulary(self):
		for raw, key in (
			("Storefront", "tienda"),
			("Storefront Newsletter", "tienda"),
			("Web Form", "web"),
			("Website", "web"),
			("Walk In", "mostrador"),
			("Mostrador", "mostrador"),
			("Facebook", "facebook"),
			("Instagram", "instagram"),
			("WhatsApp", "whatsapp"),
			("Email", "correo"),
			("Cold Calling", "llamada"),
			("Manual", "manual"),
			("Other", "otro"),
			(None, "otro"),
			("", "otro"),
		):
			with self.subTest(raw=raw):
				self.assertEqual(prospects.source_key(raw), key)
				self.assertIn(key, prospects.SOURCE_LABELS)

	def test_invalid_arguments_are_refused_before_any_query(self):
		with patch("crm.api.check_app_permission", return_value=True):
			for kwargs in ({"kind": "deal"}, {"source": "tiktok"}, {"page_length": 0}, {"start": -1}):
				with self.subTest(kwargs=kwargs), self.assertRaises(frappe.ValidationError):
					prospects.list_prospects(**kwargs)

	def test_without_ventas_access_the_list_is_refused(self):
		with (
			patch("crm.api.check_app_permission", return_value=False),
			self.assertRaises(frappe.PermissionError),
		):
			prospects.list_prospects()

	def test_kind_chips_count_both_kinds_whatever_kind_is_on(self):
		# «Consultas» on used to read «Todos 0 · Prospectos 0» over 46 leads.
		with (
			patch("crm.api.check_app_permission", return_value=True),
			patch.object(prospects, "_inquiries_available", return_value=True),
			patch.object(prospects, "_grouped", return_value={"Website": 40, "Walk In": 6}),
			patch.object(prospects, "_grouped_inquiries", return_value={"Manual": 2}),
			patch.object(prospects, "_lead_rows", return_value=[]),
			patch.object(prospects, "_inquiry_rows", return_value=[]),
		):
			for kind in (None, "lead", "inquiry"):
				with self.subTest(kind=kind):
					out = prospects.list_prospects(kind=kind)
					self.assertEqual(out["counts"], {"lead": 46, "inquiry": 2})
			# the source chips stay within the kind that is on
			only_inquiries = prospects.list_prospects(kind="inquiry")
			self.assertEqual([chip["key"] for chip in only_inquiries["sources"]], ["manual"])


def _fake_india_compliance(states: dict) -> dict:
	"""Build a fake `india_compliance.gst_india.constants` module tree for sys.modules."""
	root = ModuleType("india_compliance")
	gst = ModuleType("india_compliance.gst_india")
	constants = ModuleType("india_compliance.gst_india.constants")
	constants.INDIAN_STATES = states
	return {
		"india_compliance": root,
		"india_compliance.gst_india": gst,
		"india_compliance.gst_india.constants": constants,
	}


class TestGetStateOptions(FrappeTestCase):
	def test_returns_a_dict(self):
		# Never raises; always a dict regardless of what's installed.
		self.assertIsInstance(get_state_options(), dict)

	def test_empty_without_india_compliance(self):
		with patch("crm.www.crm.get_installed_apps", return_value=["frappe", "crm"]):
			self.assertEqual(get_state_options(), {})

	def test_resilient_when_get_installed_apps_raises(self):
		# The v15 boot-context concern: get_installed_apps blowing up must NOT break boot.
		with patch("crm.www.crm.get_installed_apps", side_effect=Exception("boot context")):
			self.assertEqual(get_state_options(), {})

	def test_resilient_when_import_fails(self):
		# App reported installed but the constant import fails (e.g. version mismatch).
		# Inject a constants module lacking INDIAN_STATES so the import fails deterministically,
		# regardless of whether india_compliance is actually importable in this environment.
		broken = _fake_india_compliance({})
		del broken["india_compliance.gst_india.constants"].INDIAN_STATES
		with (
			patch("crm.www.crm.get_installed_apps", return_value=["frappe", "crm", "india_compliance"]),
			patch.dict(sys.modules, broken),
		):
			self.assertEqual(get_state_options(), {})

	def test_returns_states_when_app_installed(self):
		states = {"Goa": "30", "Kerala": "32", "Punjab": "03"}
		with (
			patch(
				"crm.www.crm.get_installed_apps",
				return_value=["frappe", "crm", "india_compliance"],
			),
			patch.dict(sys.modules, _fake_india_compliance(states)),
		):
			result = get_state_options()
		self.assertEqual(list(result.keys()), ["India"])
		self.assertEqual(result["India"], ["Goa", "Kerala", "Punjab"])


class TestGetBoot(FrappeTestCase):
	def test_boot_includes_state_options_and_does_not_raise(self):
		boot = get_boot()
		self.assertIn("state_options", boot)
		self.assertIsInstance(boot["state_options"], dict)

	def test_boot_degrades_when_state_lookup_fails(self):
		# The v15 boot-context concern: if the state lookup misbehaves, get_boot must still
		# succeed and state_options must be an empty map (never break page load). Patch only
		# the binding used by get_state_options — patching frappe.get_installed_apps globally
		# would break unrelated earlier boot steps (get_translated_doctypes resolves hooks via
		# get_installed_apps), which is what made this test fail in CI.
		with patch("crm.www.crm.get_installed_apps", side_effect=Exception("boot context")):
			boot = get_boot()
		self.assertEqual(boot["state_options"], {})


class TestCrmCurrencyFollowsCompany(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		company = frappe.defaults.get_global_default("company")
		if not company and "erpnext" in frappe.get_installed_apps():
			company = frappe.db.get_value("Company", {}, "name")
			frappe.defaults.set_global_default("company", company)
			self.addCleanup(frappe.clear_cache)
		self.target = frappe.get_cached_value("Company", company, "default_currency") if company else None
		if not self.target:
			self.skipTest("needs a default company with a currency")
		self.other = "INR" if self.target != "INR" else "USD"
		frappe.db.set_single_value("FCRM Settings", "currency", self.other)
		self.addCleanup(frappe.db.rollback)

	def test_a_site_with_no_deals_takes_the_company_currency(self):
		frappe.db.delete("CRM Deal")
		self.assertEqual(align_currency_with_company(), self.target)
		self.assertEqual(frappe.db.get_single_value("FCRM Settings", "currency"), self.target)
		self.assertIsNone(align_currency_with_company())

	def test_deals_already_priced_keep_their_currency(self):
		if not frappe.db.count("CRM Deal"):
			# A bare row is enough: the rule only asks whether any deal exists.
			frappe.db.sql(
				"""INSERT INTO `tabCRM Deal` (name, creation, modified, owner, modified_by, docstatus)
				VALUES ('CRM-DEAL-CURRENCY-TEST', NOW(), NOW(), 'Administrator', 'Administrator', 0)"""
			)
		self.assertIsNone(align_currency_with_company())
		self.assertEqual(frappe.db.get_single_value("FCRM Settings", "currency"), self.other)


def _make_response(ok: bool, json_data: dict) -> MagicMock:
	"""Helper: build a fake requests.Response."""
	mock = MagicMock()
	mock.ok = ok
	mock.json.return_value = json_data
	return mock


def _mock_settings(provider: str, access_key: str = "") -> MagicMock:
	"""Helper: build a fake FCRM Settings single document."""
	settings = MagicMock()
	settings.service_provider = provider
	settings.access_key = access_key
	return settings


class TestFetchFromFrankfurter(FrappeTestCase):
	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_rate_on_success(self, mock_get):
		mock_get.return_value = _make_response(True, {"rates": {"INR": 83.5}})

		rate = _fetch_from_frankfurter("USD", "INR", "latest")

		self.assertEqual(rate, 83.5)
		mock_get.assert_called_once()

	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_none_when_response_not_ok(self, mock_get):
		mock_get.return_value = _make_response(False, {})

		rate = _fetch_from_frankfurter("USD", "INR", "latest")

		self.assertIsNone(rate)

	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_none_on_missing_currency_key(self, mock_get):
		# response is ok but to_currency key is absent — should not raise KeyError
		mock_get.return_value = _make_response(True, {"rates": {}})

		rate = _fetch_from_frankfurter("USD", "INR", "latest")

		self.assertIsNone(rate)

	@patch(
		"crm.api.exchange_rate.requests.get",
		side_effect=Exception("Connection refused"),
	)
	def test_returns_none_on_network_error(self, mock_get):
		rate = _fetch_from_frankfurter("USD", "INR", "latest")

		self.assertIsNone(rate)


class TestFetchFromFawazApi(FrappeTestCase):
	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_rate_on_success(self, mock_get):
		mock_get.return_value = _make_response(True, {"usd": {"inr": 83.5}})

		rate = _fetch_from_fawaz_api("USD", "INR", "latest")

		self.assertEqual(rate, 83.5)

	@patch("crm.api.exchange_rate.requests.get")
	def test_falls_back_to_second_url_when_first_fails(self, mock_get):
		# First URL raises, second URL succeeds
		mock_get.side_effect = [
			Exception("CDN timeout"),
			_make_response(True, {"usd": {"inr": 83.5}}),
		]

		rate = _fetch_from_fawaz_api("USD", "INR", "latest")

		self.assertEqual(rate, 83.5)
		self.assertEqual(mock_get.call_count, 2)

	@patch(
		"crm.api.exchange_rate.requests.get",
		side_effect=Exception("Network error"),
	)
	def test_returns_none_when_all_urls_fail(self, mock_get):
		rate = _fetch_from_fawaz_api("USD", "INR", "latest")

		self.assertIsNone(rate)


class TestFetchFromExchangeRateHost(FrappeTestCase):
	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_rate_on_success(self, mock_get):
		mock_get.return_value = _make_response(True, {"result": 83.5})
		settings = _mock_settings("exchangerate.host", access_key="test_key")

		rate = _fetch_from_exchangerate_host(settings, "USD", "INR", "latest")

		self.assertEqual(rate, 83.5)

	def test_raises_when_access_key_missing(self):
		settings = _mock_settings("exchangerate.host", access_key="")

		with self.assertRaises(frappe.exceptions.ValidationError):
			_fetch_from_exchangerate_host(settings, "USD", "INR", "latest")

	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_none_when_response_not_ok(self, mock_get):
		mock_get.return_value = _make_response(False, {})
		settings = _mock_settings("exchangerate.host", access_key="test_key")

		rate = _fetch_from_exchangerate_host(settings, "USD", "INR", "latest")

		self.assertIsNone(rate)


class TestFetchFromExchangeRateApi(FrappeTestCase):
	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_rate_on_success(self, mock_get):
		mock_get.return_value = _make_response(True, {"result": "success", "conversion_rate": 83.5})
		settings = _mock_settings("exchangerate-api", access_key="test_key")

		rate = _fetch_from_exchangerate_api(settings, "USD", "INR")

		self.assertEqual(rate, 83.5)

	def test_raises_when_access_key_missing(self):
		settings = _mock_settings("exchangerate-api", access_key="")

		with self.assertRaises(frappe.exceptions.ValidationError):
			_fetch_from_exchangerate_api(settings, "USD", "INR")

	@patch("crm.api.exchange_rate.requests.get")
	def test_returns_none_when_api_result_is_not_success(self, mock_get):
		mock_get.return_value = _make_response(True, {"result": "error", "error-type": "invalid-key"})
		settings = _mock_settings("exchangerate-api", access_key="bad_key")

		rate = _fetch_from_exchangerate_api(settings, "USD", "INR")

		self.assertIsNone(rate)


class TestGetExchangeRate(FrappeTestCase):
	def setUp(self):
		frappe.cache().delete_value("exchange_rate_USD_INR_latest")
		frappe.cache().delete_value(f"exchange_rate_USD_INR_{frappe.utils.today()}")

	@patch("crm.api.exchange_rate._fetch_exchange_rate")
	def test_returns_rate_on_success(self, mock_fetch):
		mock_fetch.return_value = (83.5, "frankfurter")

		rate = get_exchange_rate("USD", "INR")

		self.assertEqual(rate, 83.5)

	@patch("crm.api.exchange_rate._fetch_exchange_rate")
	def test_caches_result_and_skips_second_fetch(self, mock_fetch):
		mock_fetch.return_value = (83.5, "frankfurter")

		get_exchange_rate("USD", "INR")
		get_exchange_rate("USD", "INR")

		# _fetch_exchange_rate should only be called once; second call hits cache
		mock_fetch.assert_called_once()

	@patch("crm.api.exchange_rate._fetch_exchange_rate")
	def test_raises_when_all_providers_fail(self, mock_fetch):
		mock_fetch.return_value = (None, "frankfurter")

		with self.assertRaises(frappe.exceptions.ValidationError):
			get_exchange_rate("USD", "XYZ")
