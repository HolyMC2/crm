# ci: shell-apis
"""One shell boot for every Muelle route; providers never grant access."""

import re
import sys
from pathlib import Path
from unittest import TestCase, skipIf
from unittest.mock import patch

try:
	import frappe
	from unidecode import unidecode

	from crm.api import documentos, shell
	from crm.api import live_sync as live_sync_api
	from crm.live_sync import journal, probe

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False


def read_what_the_shell_builds(case):
	"""These tests read what the shell builds for the mocks of each step, not its copy of an earlier answer (TestShellBootCache holds the copy's own tests)."""
	patcher = patch.object(shell.read_cache, "read", return_value=None)
	patcher.start()
	case.addCleanup(patcher.stop)


def _set_country(country):
	frappe.db.set_single_value("System Settings", "country", country)
	frappe.clear_document_cache("System Settings", "System Settings")
	# get_system_settings reads the client cache, whose own invalidation arrives later.
	frappe.client_cache.delete_value(frappe.get_document_cache_key("System Settings", "System Settings"))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestShellBoot(TestCase):
	def setUp(self):
		read_what_the_shell_builds(self)
		self.previous = frappe.session.user
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.defaults.clear_user_default(shell.MOBILE_SLOTS_DEFAULT)
		frappe.defaults.clear_user_default(shell.LAYOUT_DEFAULT)
		frappe.defaults.clear_user_default(shell.RAIL_DEFAULT)
		frappe.set_user(self.previous)

	def test_boot_reports_identity_and_module_capabilities(self):
		data = shell.boot()
		self.assertEqual(data["user"]["name"], "Administrator")
		self.assertTrue(data["user"]["is_admin"])
		self.assertIn("ventas", data["modules"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])
		self.assertEqual(data["sales_access"], data["modules"]["ventas"]["enabled"])
		self.assertIn("locale", data)

	def test_the_page_boot_names_the_tax_id_as_the_shop_does(self):
		from types import SimpleNamespace

		from crm.www import crm as entry

		real = frappe.get_meta
		customer = SimpleNamespace(
			get_field=lambda name: SimpleNamespace(label="NIT") if name == "tax_id" else None
		)

		def meta(doctype, *args, **kwargs):
			return customer if doctype == "Customer" else real(doctype, *args, **kwargs)

		with (
			patch.object(entry.frappe, "get_meta", side_effect=meta),
			patch.object(entry.frappe, "get_installed_apps", return_value=["frappe", "erpnext", "crm"]),
		):
			self.assertEqual(entry._tax_id_label(), "NIT")
		with patch.object(entry.frappe, "get_installed_apps", return_value=["frappe", "crm"]):
			self.assertEqual(entry._tax_id_label(), "")
		boot = entry.get_boot(neutral=True, module="hoy")
		self.assertIn("tax_id_label", boot)
		self.assertNotIn("persona_captured", boot)

	def test_the_page_boot_names_the_shops_country(self):
		from crm.www import crm as entry

		before = frappe.db.get_single_value("System Settings", "country")
		try:
			for country, code in (("Colombia", "CO"), ("United States", "US"), ("Mexico", "MX"), (None, "")):
				_set_country(country)
				self.assertEqual(entry.get_boot(neutral=True, module="hoy")["country_code"], code)
		finally:
			_set_country(before)

	def test_older_doco_without_contactos_turns_the_module_off_not_the_shell(self):
		with patch.dict(sys.modules, {"doco.contactos.api": None}):
			data = shell.boot()
			landing = shell.first_module()
		self.assertFalse(data["modules"]["contactos"]["enabled"])
		self.assertEqual(data["modules"]["contactos"]["state"], "off")
		self.assertTrue(data["modules"]["contactos"]["reason"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])
		self.assertNotEqual(landing, "contactos")

	def test_an_older_doco_without_a_module_turns_it_off_not_the_shell(self):
		# (doco module that is missing, shell module, its closed capabilities, Ventas stays on)
		for missing, key, closed, ventas in (
			("doco.workspaces.purchasing", "compras", {}, True),
			("doco.workspaces.receivables", "cobranza", {}, True),
			("doco.workspaces.payables", "gastos", {}, True),
			("doco.docoutils.documents.bandeja", "archivos", {}, True),
			("doco.workspaces.products", "productos", {}, True),
			("doco.pendientes.api", "pendientes", {}, True),
			("doco.proyectos.api", "proyectos", {}, True),
			("doco.agenda.api", "agenda", {"read": False, "create": False}, True),
			("doco.garantias.service", "garantias", {}, True),
			("doco.encuestas.service", "encuestas", {}, False),
			("doco.erp_experience.equipo_team", "equipo", {}, True),
			("doco.manual.service", "manual", {}, True),
		):
			with self.subTest(module=key):
				with patch.dict(sys.modules, {missing: None}):
					data = shell.boot()
				self.assertFalse(data["modules"][key]["enabled"])
				self.assertTrue(data["modules"][key]["reason"])
				self.assertEqual(data["modules"][key]["capabilities"], closed)
				if ventas:
					self.assertTrue(data["modules"]["ventas"]["enabled"])

	def _contactos_on(self):
		return {"key": "contactos", "enabled": True, "reason": None, "capabilities": {"read": True}}

	def test_ventas_enabled_for_a_crm_user(self):
		ventas = shell.boot()["modules"]["ventas"]
		self.assertEqual(
			ventas,
			{
				"key": "ventas",
				"state": "ready",
				"enabled": True,
				"reason": None,
				"reason_code": None,
				"reason_text": None,
				"resolve": None,
				"retry": False,
				"capabilities": {"read": True},
			},
		)

	def test_ventas_refused_keeps_its_own_reason_and_the_other_modules(self):
		with (
			patch("crm.api.check_app_permission", return_value=False),
			patch.object(shell, "_contactos", self._contactos_on),
		):
			data = shell.boot()
		self.assertFalse(data["modules"]["ventas"]["enabled"])
		self.assertTrue(data["modules"]["ventas"]["reason"])
		self.assertEqual(data["modules"]["ventas"]["capabilities"], {"read": False})
		self.assertFalse(data["sales_access"])
		self.assertTrue(data["modules"]["contactos"]["enabled"])

	def test_ventas_unavailable_with_the_reason_when_its_provider_refuses(self):
		with (
			patch("crm.api.check_app_permission", side_effect=frappe.PermissionError),
			patch.object(shell, "_contactos", self._contactos_on),
		):
			data = shell.boot()
		ventas = data["modules"]["ventas"]
		self.assertEqual(ventas["state"], "unavailable")
		self.assertFalse(ventas["enabled"])
		self.assertEqual(ventas["reason_code"], "permission")
		self.assertTrue(ventas["reason_text"])
		self.assertFalse(data["sales_access"])

	def test_saved_bar_keeps_known_modules_once_and_at_most_four(self):
		# Hoy is always first on the bar, so a layout never stores it.
		saved = shell.save_mobile_slots(
			'["ventas", "bogus", "contactos", "ventas", "hoy", "agenda", "compras", "gastos"]'
		)
		self.assertEqual(saved, ["ventas", "contactos", "agenda", "compras"])
		self.assertEqual(shell.boot()["mobile_slots"], saved)
		self.assertEqual(shell.boot()["layout"]["dock"], saved)

	def test_a_bar_saved_before_layouts_reads_as_my_dock(self):
		frappe.defaults.set_user_default(shell.MOBILE_SLOTS_DEFAULT, '["hoy", "compras", "agenda"]')
		layout = shell.boot()["layout"]
		self.assertEqual(layout["source"], "personal")
		self.assertEqual(layout["dock"], ["compras", "agenda"])

	def test_my_layout_places_each_known_place_once(self):
		saved = shell.save_layout(
			{
				"dock": ["inventario", "scan", "compras", "productos", "agenda"],
				"order": ["scan", "bogus", "ventas", "avisos", "hoy"],
				"hidden": ["ventas", "encuestas", "pos"],
			}
		)
		self.assertEqual(saved["dock"], ["inventario", "scan", "compras", "productos"])
		# A docked place is in Más and hidden never; Hoy and Avisos are never arranged.
		self.assertEqual(saved["order"], ["ventas"])
		# Hidden is a flag: a hidden place keeps its spot in Más («ventas» stays in order).
		self.assertEqual(saved["hidden"], ["ventas", "encuestas", "pos"])
		layout = shell.boot()["layout"]
		self.assertEqual(layout["source"], "personal")
		self.assertEqual(layout["hidden"], ["ventas", "encuestas", "pos"])
		with self.assertRaises(frappe.ValidationError):
			shell.save_layout("not a layout")

	def test_the_owner_sets_a_layout_per_class_and_mine_wins(self):
		before = frappe.defaults.get_global_default(shell.TEAM_LAYOUTS_DEFAULT)
		try:
			shell.save_team_layout("dueno", {"dock": ["bancos", "efectivo"], "hidden": ["encuestas"]})
			self.assertEqual(shell.team_layouts()["layouts"]["dueno"]["dock"], ["bancos", "efectivo"])
			layout = shell.boot()["layout"]
			self.assertEqual((layout["source"], layout["dock"]), ("team", ["bancos", "efectivo"]))
			shell.save_layout({"dock": ["ventas"]})
			self.assertEqual(shell.boot()["layout"]["dock"], ["ventas"])
			# «Volver al de mi puesto» drops mine and answers with the class's.
			back = shell.reset_layout("dueno")
			self.assertEqual((back["source"], back["hidden"]), ("team", ["encuestas"]))
			self.assertEqual(shell.boot()["layout"]["source"], "team")
			# Unknown class names fall back to the class without a puesto.
			self.assertEqual(shell.reset_layout("bogus")["source"], "default")
			# An empty layout drops the class back to the contracts defaults.
			shell.save_team_layout("dueno", None)
			self.assertNotIn("dueno", shell.team_layouts()["layouts"])
			self.assertEqual(shell.boot()["layout"]["source"], "default")
			with self.assertRaises(frappe.ValidationError):
				shell.save_team_layout("jefe", {"dock": ["ventas"]})
		finally:
			frappe.defaults.set_global_default(shell.TEAM_LAYOUTS_DEFAULT, before or "")

	def test_resetting_every_puesto_drops_each_class_and_keeps_mine(self):
		before = frappe.defaults.get_global_default(shell.TEAM_LAYOUTS_DEFAULT)
		try:
			shell.save_team_layout("dueno", {"dock": ["bancos"]})
			answer = shell.save_team_layout("cajero", {"dock": ["productos"]})
			self.assertEqual(set(answer["layouts"]), {"dueno", "cajero"})
			# Who a change reaches: a count per class, never names.
			self.assertTrue(all(isinstance(n, int) and n > 0 for n in answer["following"].values()))
			shell.save_layout({"dock": ["ventas"]})
			cleared = shell.reset_team_layouts()
			self.assertEqual(cleared["layouts"], {})
			self.assertEqual(shell.team_layouts()["layouts"], {})
			# Whoever arranged their own keeps it.
			self.assertEqual(shell.boot()["layout"]["dock"], ["ventas"])
		finally:
			frappe.defaults.set_global_default(shell.TEAM_LAYOUTS_DEFAULT, before or "")

	def test_following_counts_staff_without_their_own_layout(self):
		classes = {"a@x.mx": "cajero", "b@x.mx": "cajero", "c@x.mx": "dueno"}
		with (
			patch.object(shell, "_staff_classes", return_value=classes),
			patch.object(shell, "_arranged_their_own", return_value={"b@x.mx"}),
		):
			self.assertEqual(shell._following(), {"cajero": 1, "dueno": 1})

	def test_a_module_arranges_its_own_sections_per_class_and_mine_wins(self):
		before = frappe.defaults.get_global_default(shell.TEAM_MODULE_LAYOUTS_DEFAULT)
		try:
			self.assertNotIn("ventas", shell.boot()["module_layouts"])
			shell.save_team_layout(
				"dueno",
				{"dock": ["deals", "inbox"], "order": ["leads", "tasks"], "hidden": ["tasks"]},
				"ventas",
			)
			ventas = shell.boot()["module_layouts"]["ventas"]
			self.assertEqual((ventas["source"], ventas["dock"]), ("team", ["deals", "inbox"]))
			self.assertEqual(ventas["hidden"], ["tasks"])
			# The bar is untouched by a module's layout.
			self.assertEqual(shell.boot()["layout"]["source"], "default")
			saved = shell.save_layout({"order": ["cobranza", "", 7, "obra-y-entregas"]}, "inmobiliaria")
			# A module names its own keys; the server keeps short strings only.
			self.assertEqual(saved["order"], ["cobranza", "obra-y-entregas"])
			mine = shell.boot()["module_layouts"]
			self.assertEqual(mine["inmobiliaria"]["source"], "personal")
			self.assertEqual(mine["ventas"]["source"], "team")
			back = shell.reset_layout("dueno", "inmobiliaria")
			self.assertEqual(back["source"], "default")
			self.assertNotIn("inmobiliaria", shell.boot()["module_layouts"])
			shell.reset_team_layouts("ventas")
			self.assertEqual(shell.boot()["module_layouts"], {})
			with self.assertRaises(frappe.ValidationError):
				shell.save_layout({"order": ["x"]}, "compras")
		finally:
			frappe.defaults.clear_user_default(shell.MODULE_LAYOUTS_DEFAULT)
			frappe.defaults.set_global_default(shell.TEAM_MODULE_LAYOUTS_DEFAULT, before or "")

	def test_boot_says_who_manages_sales(self):
		# Más read every CRM user only to know this.
		self.assertIs(shell.boot()["user"]["manages_sales"], True)
		for roles, manages in ((["Sales Manager", "Sales User"], True), (["Sales User"], False)):
			with self.subTest(roles=roles), patch.object(frappe, "get_roles", return_value=roles):
				self.assertIs(shell.boot()["user"]["manages_sales"], manages)

	def test_only_the_owner_arranges_the_team(self):
		self.assertTrue(shell.boot()["user"]["arranges_team"])
		with patch.object(shell, "_may_arrange_team", return_value=False):
			with self.assertRaises(frappe.PermissionError):
				shell.team_layouts()
			with self.assertRaises(frappe.PermissionError):
				shell.save_team_layout("vendedor", {"dock": ["ventas"]})
			with self.assertRaises(frappe.PermissionError):
				shell.reset_team_layouts()
			with self.assertRaises(frappe.PermissionError):
				shell.team_layouts("ventas")

	def test_layout_places_follow_the_contracts_registry(self):
		registry = Path(__file__).parents[2] / "frontend/src/vendor/muelle-shell/contracts/registry.ts"
		if not registry.exists():
			self.skipTest("frontend sources are not in this checkout")
		text = registry.read_text()
		apps = text.split("export const SIBLING_APPS", 1)[1]
		self.assertEqual(set(re.findall(r"key: '([a-z]+)'", apps)), set(shell.SIBLING_KEYS))
		roles = text.split("export type NavRole", 1)[1].split("export", 1)[0]
		self.assertEqual(set(re.findall(r"'([a-z]+)'", roles)), set(shell.NAV_CLASSES))

	def test_rail_width_follows_the_user_and_refuses_unknown_states(self):
		self.assertIsNone(shell.boot()["rail"])
		self.assertEqual(shell.save_rail("collapsed"), "collapsed")
		self.assertEqual(shell.boot()["rail"], "collapsed")
		self.assertEqual(shell.save_rail("expanded"), "expanded")
		self.assertEqual(shell.boot()["rail"], "expanded")
		with self.assertRaises(frappe.ValidationError):
			shell.save_rail("wide")
		self.assertEqual(shell.boot()["rail"], "expanded")

	def test_rail_counts_show_only_waiting_work_and_skip_a_failing_source(self):
		with patch.object(
			shell,
			"_RAIL_COUNTS",
			(
				("ventas", lambda: {"count": 3, "urgent": False}),
				("pendientes", lambda: {"count": 0, "urgent": False}),
				("broken", lambda: 1 / 0),
				("denied", lambda: frappe.throw("no", frappe.PermissionError)),
			),
		):
			self.assertEqual(shell.rail_counts(), {"ventas": {"count": 3, "urgent": False}})

	def test_rail_counts_read_the_installed_sources(self):
		answer = shell.rail_counts()
		self.assertIsInstance(answer, dict)
		for key, found in answer.items():
			self.assertIn(key, ("ventas", "pendientes", "scan", "pos", "taller", "clinica", "mercado"))
			self.assertGreater(found["count"], 0)

	def test_other_apps_count_their_rail_icon_through_a_hook(self):
		real_hooks = frappe.get_hooks
		probe = "crm.tests.test_shell_boot"
		paths = {
			"taller": [f"{probe}._waiting_four"],
			"pos": [f"{probe}._waiting_none"],
			"clinica": [f"{probe}._failing_count"],
			"mercado": [f"{probe}._no_such_count"],
		}
		with (
			patch.object(shell, "_RAIL_COUNTS", ()),
			patch.object(
				frappe,
				"get_hooks",
				lambda hook=None, *a, **kw: (
					paths if hook == "muelle_rail_counts" else real_hooks(hook, *a, **kw)
				),
			),
		):
			self.assertEqual(shell.rail_counts(), {"taller": {"count": 4, "urgent": True}})

	def test_several_sources_of_one_place_add_up(self):
		real_hooks = frappe.get_hooks
		probe = "crm.tests.test_shell_boot"
		paths = {
			# doco's «Solicitudes de clientes» counts for Ventas beside its conversations
			"ventas": [f"{probe}._waiting_four", f"{probe}._failing_count", f"{probe}._waiting_none"],
			"taller": [f"{probe}._waiting_four"],
		}
		with (
			patch.object(shell, "_RAIL_COUNTS", (("ventas", lambda: {"count": 3, "urgent": False}),)),
			patch.object(
				frappe,
				"get_hooks",
				lambda hook=None, *a, **kw: (
					paths if hook == "muelle_rail_counts" else real_hooks(hook, *a, **kw)
				),
			),
		):
			self.assertEqual(
				shell.rail_counts(),
				{"ventas": {"count": 7, "urgent": True}, "taller": {"count": 4, "urgent": True}},
			)

	def _bar_status_with_shifts(self, rows, now="2026-11-26 10:00:00"):
		import frappe.utils
		from frappe.utils import get_datetime

		seen = {}

		def get_all(doctype, **kw):
			seen.update(kw.get("filters") or {})
			return [frappe._dict(row) for row in rows]

		with (
			patch.object(frappe.db, "table_exists", lambda doctype, *a, **kw: doctype == shell.POS_SHIFT),
			patch.object(frappe, "get_all", get_all),
			patch.object(frappe.utils, "now_datetime", lambda: get_datetime(now)),
		):
			return shell.bar_status(), seen

	def test_the_bar_names_the_caja_left_open_from_an_earlier_day(self):
		answer, filters = self._bar_status_with_shifts(
			[{"name": "POS-OS-1", "pos_profile": "Mostrador", "period_start_date": "2026-11-25 09:02:00"}]
		)
		self.assertEqual(
			answer["caja"], {"name": "POS-OS-1", "pos_profile": "Mostrador", "since": "2026-11-25 09:02:00"}
		)
		# Only the worker's own open shift.
		self.assertEqual(filters, {"user": "Administrator", "status": "Open", "docstatus": 1})

	def test_a_shift_open_today_or_past_midnight_is_not_left_open(self):
		today, _ = self._bar_status_with_shifts(
			[{"name": "POS-OS-2", "pos_profile": "Mostrador", "period_start_date": "2026-11-26 08:00:00"}]
		)
		self.assertIsNone(today["caja"])
		late_close, _ = self._bar_status_with_shifts(
			[{"name": "POS-OS-3", "pos_profile": "Mostrador", "period_start_date": "2026-11-25 18:00:00"}],
			now="2026-11-26 01:00:00",
		)
		self.assertIsNone(late_close["caja"])

	def test_the_bar_says_nothing_without_the_pos_or_when_its_read_fails(self):
		with patch.object(frappe.db, "table_exists", lambda *a, **kw: False):
			self.assertEqual(shell.bar_status(), {"caja": None})
		with patch.object(shell, "_caja_left_open", lambda: 1 / 0):
			self.assertEqual(shell.bar_status(), {"caja": None})

	def test_module_keys_follow_the_contracts_registry(self):
		registry = Path(__file__).parents[2] / "frontend/src/vendor/muelle-shell/contracts/registry.ts"
		if not registry.exists():
			self.skipTest("frontend sources are not in this checkout")
		catalog = registry.read_text().split("export const SHELL_MODULES", 1)[1].split("])", 1)[0]
		self.assertEqual(tuple(re.findall(r"key: '([a-z]+)'", catalog)), shell.MODULE_KEYS)

	def _skip_without_purchasing(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Compras (doco) is not installed")
		try:
			import doco.workspaces.purchasing
		except ImportError:
			self.skipTest("This doco has no purchasing service")

	def test_compras_provider_reports_purchase_order_access(self):
		self._skip_without_purchasing()
		compras = shell.boot()["modules"]["compras"]
		self.assertTrue(compras["enabled"])
		self.assertIsNone(compras["reason"])
		self.assertEqual(compras["capabilities"], {"read": True, "create": True})

	def test_compras_needs_purchase_order_read_and_carries_its_own_reason(self):
		self._skip_without_purchasing()
		answer = {"enabled": True, "capabilities": {"orders": False, "requests": True, "create": False}}
		with patch("doco.workspaces.purchasing.bootstrap", return_value=answer):
			data = shell.boot()
		compras = data["modules"]["compras"]
		self.assertFalse(compras["enabled"])
		self.assertTrue(compras["reason"])
		self.assertFalse(compras["capabilities"]["create"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_compras_create_follows_purchase_order_create(self):
		self._skip_without_purchasing()
		answer = {"enabled": True, "capabilities": {"orders": True, "create": False}}
		with patch("doco.workspaces.purchasing.bootstrap", return_value=answer):
			compras = shell.boot()["modules"]["compras"]
		self.assertEqual(compras["capabilities"], {"read": True, "create": False})

	def test_compras_alone_opens_the_shell_without_contactos_or_ventas(self):
		self._skip_without_purchasing()

		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
		):
			data = shell.boot()
		self.assertTrue(data["modules"]["compras"]["enabled"])
		self.assertFalse(data["sales_access"])

	def _skip_without_receivables(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Cobranza (doco) is not installed")
		try:
			import doco.workspaces.receivables
		except ImportError:
			self.skipTest("This doco has no receivables service")

	def test_cobranza_provider_reports_invoice_access_and_reminders(self):
		self._skip_without_receivables()
		cobranza = shell.boot()["modules"]["cobranza"]
		self.assertTrue(cobranza["enabled"])
		self.assertIsNone(cobranza["reason"])
		self.assertEqual(cobranza["capabilities"], {"read": True, "create": True})

	def test_refused_cobranza_carries_its_own_reason_and_leaves_others(self):
		self._skip_without_receivables()
		answer = {"enabled": False, "reason": "Pide permiso", "capabilities": {}}
		with patch("doco.workspaces.receivables.bootstrap", return_value=answer):
			data = shell.boot()
		cobranza = data["modules"]["cobranza"]
		self.assertEqual((cobranza["enabled"], cobranza["reason"]), (False, "Pide permiso"))
		self.assertEqual(cobranza["capabilities"], {"read": False, "create": False})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_cobranza_alone_opens_the_shell_without_contactos_or_ventas(self):
		self._skip_without_receivables()

		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
		):
			data = shell.boot()
		self.assertTrue(data["modules"]["cobranza"]["enabled"])
		self.assertFalse(data["sales_access"])

	def test_avisos_provider_reports_staff_access_and_grouped_badge(self):
		data = shell.boot()
		avisos = data["modules"]["avisos"]
		self.assertTrue(avisos["enabled"])
		self.assertTrue(avisos["capabilities"]["read"])
		self.assertEqual(set(avisos["badge"]), {"count", "capped"})

	def test_avisos_alone_opens_the_shell_without_contactos_or_ventas(self):
		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
		):
			data = shell.boot()
		self.assertTrue(data["modules"]["avisos"]["enabled"])
		self.assertFalse(data["sales_access"])

	def test_refused_avisos_carries_its_own_reason(self):
		with patch("crm.avisos.stream.is_enabled", return_value=False):
			data = shell.boot()
		avisos = data["modules"]["avisos"]
		self.assertFalse(avisos["enabled"])
		self.assertTrue(avisos["reason"])
		self.assertIsNone(avisos["badge"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_avisos_provider_permission_error_leaves_the_module_unavailable_with_the_reason(self):
		with patch("crm.api.avisos.get_capabilities", side_effect=frappe.PermissionError):
			data = shell.boot()
		avisos = data["modules"]["avisos"]
		self.assertEqual(avisos["state"], "unavailable")
		self.assertFalse(avisos["enabled"])
		self.assertEqual(avisos["reason_code"], "permission")
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def _skip_without_bandeja(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Archivos (doco) is not installed")
		try:
			import doco.docoutils.documents.bandeja
		except ImportError:
			self.skipTest("This doco has no Archivos service")

	def _skip_without_payables(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Gastos (doco) is not installed")
		try:
			import doco.workspaces.payables
		except ImportError:
			self.skipTest("This doco has no Gastos service")

	def test_gastos_provider_reports_bill_access(self):
		self._skip_without_payables()
		gastos = shell.boot()["modules"]["gastos"]
		self.assertTrue(gastos["enabled"])
		self.assertIsNone(gastos["reason"])
		self.assertEqual(
			{key: gastos["capabilities"][key] for key in ("read", "create", "submit", "pay")},
			{"read": True, "create": True, "submit": True, "pay": True},
		)

	def test_gastos_refusal_carries_its_own_reason_and_leaves_others(self):
		self._skip_without_payables()
		answer = {"enabled": False, "reason": "Pide permiso para consultar facturas de proveedor."}
		with patch("doco.workspaces.payables.bootstrap", return_value=answer):
			data = shell.boot()
		gastos = data["modules"]["gastos"]
		self.assertFalse(gastos["enabled"])
		self.assertEqual(gastos["reason"], answer["reason"])
		self.assertEqual(gastos["capabilities"], self._gastos_caps())
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_gastos_pay_follows_the_service_capability(self):
		self._skip_without_payables()
		answer = {"enabled": True, "capabilities": {"read": True, "submit": True, "pay": False}}
		with patch("doco.workspaces.payables.bootstrap", return_value=answer):
			gastos = shell.boot()["modules"]["gastos"]
		self.assertEqual(gastos["capabilities"], self._gastos_caps(read=True, create=True, submit=True))

	def test_gastos_create_is_the_bill_permission_for_bill_readers_only(self):
		self._skip_without_payables()
		bills = {"enabled": True, "capabilities": {"read": True, "submit": True, "pay": True}}
		with (
			patch("doco.workspaces.payables.bootstrap", return_value=bills),
			patch("crm.api.gastos.can_create_bill", return_value=False),
		):
			gastos = shell.boot()["modules"]["gastos"]
		self.assertEqual(gastos["capabilities"], self._gastos_caps(read=True, submit=True, pay=True))
		# Whoever reads no bills has no «Por registrar» queue, so no door either.
		claim_only = {
			"enabled": True,
			"capabilities": {"read": False},
			"claims": {"enabled": True, "file": True},
		}
		with (
			patch("doco.workspaces.payables.bootstrap", return_value=claim_only),
			patch("crm.api.gastos.can_create_bill", return_value=True),
		):
			gastos = shell.boot()["modules"]["gastos"]
		self.assertEqual(gastos["capabilities"], self._gastos_caps(claims=True, claim=True))

	@staticmethod
	def _gastos_caps(**on):
		keys = (
			"read",
			"create",
			"submit",
			"pay",
			"claims",
			"claim",
			"decide",
			"reimburse",
			"presupuesto",
			"presupuesto_edit",
		)
		return {key: bool(on.get(key)) for key in keys}

	def test_gastos_opens_for_an_employee_who_only_files_expenses(self):
		self._skip_without_payables()
		answer = {
			"enabled": True,
			"capabilities": {"read": False, "submit": False, "pay": False},
			"claims": {"enabled": True, "file": True, "decide": False, "reimburse": False},
		}
		with patch("doco.workspaces.payables.bootstrap", return_value=answer):
			gastos = shell.boot()["modules"]["gastos"]
		self.assertTrue(gastos["enabled"])
		# No supplier bills for her: Hoy's «Facturas por pagar» and the bill links stay off.
		self.assertEqual(gastos["capabilities"], self._gastos_caps(claims=True, claim=True))

	def test_whoever_files_only_for_colleagues_has_the_door_to_a_new_expense(self):
		self._skip_without_payables()
		answer = {
			"enabled": True,
			"capabilities": {"read": False},
			"claims": {"enabled": True, "file": False, "file_for": True, "decide": True},
		}
		with patch("doco.workspaces.payables.bootstrap", return_value=answer):
			gastos = shell.boot()["modules"]["gastos"]
		self.assertEqual(gastos["capabilities"], self._gastos_caps(claims=True, claim=True, decide=True))

	def test_gastos_without_hrms_keeps_bills_and_says_why_for_claim_only(self):
		self._skip_without_payables()
		reason = "Los gastos de empleados usan el módulo de personal, que este sistema no tiene."
		bills = {
			"enabled": True,
			"capabilities": {"read": True, "submit": True, "pay": True},
			"claims": {"enabled": False, "code": "no_hrms", "reason": reason},
		}
		with patch("doco.workspaces.payables.bootstrap", return_value=bills):
			gastos = shell.boot()["modules"]["gastos"]
		self.assertTrue(gastos["enabled"])
		self.assertEqual(
			gastos["capabilities"], self._gastos_caps(read=True, create=True, submit=True, pay=True)
		)
		claim_only = {
			"enabled": False,
			"reason": reason,
			"capabilities": {"read": False},
			"claims": {"enabled": False, "code": "no_hrms", "reason": reason},
		}
		with patch("doco.workspaces.payables.bootstrap", return_value=claim_only):
			data = shell.boot()
		self.assertFalse(data["modules"]["gastos"]["enabled"])
		self.assertEqual(data["modules"]["gastos"]["reason"], reason)
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_gastos_nobody_gets_the_bill_reason(self):
		self._skip_without_payables()
		answer = {"enabled": False, "capabilities": {}, "claims": {"enabled": False, "code": None}}
		with patch("doco.workspaces.payables.bootstrap", return_value=answer):
			gastos = shell.boot()["modules"]["gastos"]
		self.assertFalse(gastos["enabled"])
		self.assertTrue(gastos["reason"])
		self.assertEqual(gastos["capabilities"], self._gastos_caps())

	def test_gastos_alone_opens_the_shell_and_is_a_landing(self):
		self._skip_without_payables()

		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_hoy", off("hoy")),
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
			patch.object(shell, "_pendientes", off("pendientes")),
			patch.object(shell, "_proyectos", off("proyectos")),
			patch.object(shell, "_agenda", off("agenda")),
			patch.object(shell, "_cobranza", off("cobranza")),
			patch.object(shell, "_compras", off("compras")),
		):
			data = shell.boot()
			landing = shell.first_module()
		self.assertTrue(data["modules"]["gastos"]["enabled"])
		self.assertFalse(data["sales_access"])
		self.assertEqual(landing, "gastos")

	def test_archivos_provider_reports_evidence_access(self):
		self._skip_without_bandeja()
		archivos = shell.boot()["modules"]["archivos"]
		self.assertTrue(archivos["enabled"])
		self.assertIsNone(archivos["reason"])
		self.assertEqual(archivos["capabilities"], {"read": True, "create": True})

	def test_archivos_refusal_carries_its_own_reason_and_leaves_others(self):
		self._skip_without_bandeja()
		answer = {"enabled": False, "reason": "Tu puesto no tiene acceso a Archivos."}
		with patch("doco.docoutils.documents.bandeja.boot", return_value=answer):
			data = shell.boot()
		archivos = data["modules"]["archivos"]
		self.assertFalse(archivos["enabled"])
		self.assertEqual(archivos["reason"], answer["reason"])
		self.assertEqual(archivos["capabilities"], {"read": False, "create": False})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_archivos_alone_opens_the_shell_without_contactos_or_ventas(self):
		self._skip_without_bandeja()

		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
		):
			data = shell.boot()
		self.assertTrue(data["modules"]["archivos"]["enabled"])
		self.assertFalse(data["sales_access"])

	def _skip_without_products(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Productos (doco) is not installed")
		try:
			import doco.workspaces.products
		except ImportError:
			self.skipTest("This doco has no products service")

	def test_productos_provider_reports_item_access(self):
		self._skip_without_products()
		productos = shell.boot()["modules"]["productos"]
		self.assertTrue(productos["enabled"])
		self.assertIsNone(productos["reason"])
		self.assertEqual(productos["capabilities"], {"read": True, "edit": True})

	def test_productos_refusal_carries_its_own_reason_and_leaves_others(self):
		self._skip_without_products()
		answer = {"enabled": False, "reason": "Pide permiso para consultar artículos.", "capabilities": {}}
		with patch("doco.workspaces.products.bootstrap", return_value=answer):
			data = shell.boot()
		productos = data["modules"]["productos"]
		self.assertFalse(productos["enabled"])
		self.assertEqual(productos["reason"], answer["reason"])
		self.assertEqual(productos["capabilities"], {"read": False, "edit": False})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_productos_edit_follows_item_write(self):
		self._skip_without_products()
		answer = {"enabled": True, "capabilities": {"read": True, "edit": False}}
		with patch("doco.workspaces.products.bootstrap", return_value=answer):
			productos = shell.boot()["modules"]["productos"]
		self.assertEqual(productos["capabilities"], {"read": True, "edit": False})

	def test_productos_alone_opens_the_shell_without_contactos_or_ventas(self):
		self._skip_without_products()

		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
		):
			data = shell.boot()
		self.assertTrue(data["modules"]["productos"]["enabled"])
		self.assertFalse(data["sales_access"])

	def _skip_without_pendientes(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Pendientes (doco) is not installed")
		try:
			import doco.pendientes.api
		except ImportError:
			self.skipTest("This doco has no Pendientes service")

	def test_pendientes_provider_reports_queue_access_and_context(self):
		self._skip_without_pendientes()
		pendientes = shell.boot()["modules"]["pendientes"]
		self.assertTrue(pendientes["enabled"])
		self.assertIsNone(pendientes["reason"])
		self.assertTrue(pendientes["capabilities"]["read"])
		self.assertEqual(pendientes["user"], "Administrator")
		self.assertTrue(pendientes["today"])
		self.assertIn("ToDo", pendientes["sources"])

	def test_refused_pendientes_carries_its_own_reason_and_no_actions(self):
		self._skip_without_pendientes()
		answer = {
			"enabled": False,
			"reason": "Pide permiso para leer tus pendientes.",
			"capabilities": {"create": True, "create_crm": True, "team": True},
		}
		with patch("doco.pendientes.api.bootstrap", return_value=answer):
			data = shell.boot()
		pendientes = data["modules"]["pendientes"]
		self.assertFalse(pendientes["enabled"])
		self.assertEqual(pendientes["reason"], answer["reason"])
		self.assertFalse(any(pendientes["capabilities"].values()))
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_pendientes_alone_opens_the_shell_and_is_the_first_module(self):
		self._skip_without_pendientes()

		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_hoy", off("hoy")),
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
		):
			data = shell.boot()
			first = shell.first_module()
		self.assertTrue(data["modules"]["pendientes"]["enabled"])
		self.assertFalse(data["sales_access"])
		self.assertEqual(first, "pendientes")

	def _skip_without_proyectos(self):
		self._skip_without_pendientes()
		try:
			import doco.proyectos.api
		except ImportError:
			self.skipTest("doco without Proyectos")
		if not frappe.db.exists("DocType", "Project"):
			self.skipTest("ERPNext Project not installed")

	def test_proyectos_provider_follows_project_read_access(self):
		self._skip_without_proyectos()
		proyectos = shell.boot()["modules"]["proyectos"]
		self.assertTrue(proyectos["enabled"])
		self.assertIsNone(proyectos["reason"])
		self.assertTrue(proyectos["capabilities"]["read"])
		self.assertTrue(proyectos["capabilities"]["create"])
		self.assertTrue(proyectos["today"])

	def test_refused_proyectos_carries_its_own_reason_and_no_actions(self):
		self._skip_without_proyectos()
		answer = {
			"enabled": False,
			"reason": "Pide al encargado el rol «Projects User» para ver los proyectos.",
			"capabilities": {"create": True, "write": True, "pendientes": True},
		}
		with patch("doco.proyectos.api.bootstrap", return_value=answer):
			data = shell.boot()
		proyectos = data["modules"]["proyectos"]
		self.assertFalse(proyectos["enabled"])
		self.assertEqual(proyectos["reason"], answer["reason"])
		self.assertFalse(any(proyectos["capabilities"].values()))
		self.assertTrue(data["modules"]["pendientes"]["enabled"])

	def _skip_without_agenda(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Agenda (doco) is not installed")
		try:
			import doco.agenda.api
		except ImportError:
			self.skipTest("This doco has no Agenda service")

	def test_agenda_provider_reports_event_access(self):
		self._skip_without_agenda()
		from crm.api.agenda import get_capabilities

		# Which sources open depends on the site's setup; the provider mirrors the answer.
		expected = get_capabilities()
		agenda = shell.boot()["modules"]["agenda"]
		self.assertEqual(agenda["enabled"], bool(expected["enabled"]))
		self.assertEqual(agenda["capabilities"]["read"], agenda["enabled"])
		if agenda["enabled"]:
			self.assertIsNone(agenda["reason"])
		else:
			self.assertTrue(agenda["reason"])

	def test_a_doco_whose_agenda_has_no_sources_leaves_the_agenda_off_and_the_shell_up(self):
		# crm updated before doco: doco.agenda.api imports but has no `sources`.
		self._skip_without_agenda()
		import doco.agenda.api as agenda_api

		from crm.api.agenda import get_capabilities

		missing = object()
		saved = agenda_api.__dict__.pop("sources", missing)
		try:
			answer = get_capabilities()
			data = shell.boot()
		finally:
			if saved is not missing:
				agenda_api.sources = saved
		self.assertFalse(answer["enabled"])
		self.assertEqual(answer["sources"], [])
		self.assertTrue(answer["reason"])
		self.assertFalse(data["modules"]["agenda"]["enabled"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_refused_agenda_carries_its_own_reason_and_leaves_others(self):
		answer = {"enabled": False, "reason": "Tu cuenta no puede abrir la Agenda.", "sources": []}
		with patch("crm.api.agenda.get_capabilities", return_value=answer):
			data = shell.boot()
		agenda = data["modules"]["agenda"]
		self.assertFalse(agenda["enabled"])
		self.assertEqual(agenda["reason"], answer["reason"])
		self.assertEqual(agenda["capabilities"], {"read": False, "create": False})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_agenda_create_follows_a_source_that_can_create(self):
		answer = {"enabled": True, "sources": [{"key": "events", "enabled": True, "canCreate": False}]}
		with patch("crm.api.agenda.get_capabilities", return_value=answer):
			agenda = shell.boot()["modules"]["agenda"]
		self.assertEqual(agenda["capabilities"], {"read": True, "create": False})

	def _skip_without_garantias(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Garantías (doco) is not installed")
		try:
			import doco.garantias.service
		except ImportError:
			self.skipTest("This doco has no Garantías service")

	def test_garantias_provider_reports_claim_access(self):
		self._skip_without_garantias()
		garantias = shell.boot()["modules"]["garantias"]
		self.assertTrue(garantias["enabled"])
		self.assertIsNone(garantias["reason"])
		self.assertTrue(garantias["capabilities"]["read"])
		self.assertTrue(garantias["capabilities"]["create"])

	def test_garantias_refusal_carries_its_own_reason_and_leaves_ventas(self):
		self._skip_without_garantias()
		answer = {"enabled": False, "reason": "Sin acceso a casos", "capabilities": {}}
		with patch("doco.garantias.service.bootstrap", return_value=answer):
			data = shell.boot()
		garantias = data["modules"]["garantias"]
		self.assertFalse(garantias["enabled"])
		self.assertEqual(garantias["reason"], "Sin acceso a casos")
		self.assertEqual(garantias["capabilities"], {})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_garantias_alone_opens_the_shell(self):
		self._skip_without_garantias()

		def off(key):
			return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}

		with (
			patch.object(shell, "_contactos", off("contactos")),
			patch.object(shell, "_ventas", off("ventas")),
		):
			data = shell.boot()
		self.assertTrue(data["modules"]["garantias"]["enabled"])
		self.assertFalse(data["sales_access"])

	def _skip_without_encuestas(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Encuestas (doco) is not installed")
		try:
			import doco.encuestas.service
		except ImportError:
			self.skipTest("This doco has no Encuestas service")

	def test_encuestas_provider_reports_answer_access(self):
		self._skip_without_encuestas()
		encuestas = shell.boot()["modules"]["encuestas"]
		self.assertTrue(encuestas["enabled"])
		self.assertIsNone(encuestas["reason"])
		self.assertTrue(encuestas["capabilities"]["read"])
		self.assertTrue(encuestas["capabilities"]["follow_up"])
		self.assertTrue(encuestas["capabilities"]["setup"])

	def test_encuestas_refusal_carries_its_own_reason_and_leaves_ventas(self):
		self._skip_without_encuestas()
		answer = {"enabled": False, "reason": "Sin acceso a respuestas", "capabilities": {}}
		with patch("doco.encuestas.service.bootstrap", return_value=answer):
			data = shell.boot()
		encuestas = data["modules"]["encuestas"]
		self.assertFalse(encuestas["enabled"])
		self.assertEqual(encuestas["reason"], "Sin acceso a respuestas")
		self.assertEqual(encuestas["capabilities"], {})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def _skip_without_equipo(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Equipo (doco) is not installed")
		try:
			import doco.erp_experience.equipo_team
		except ImportError:
			self.skipTest("This doco has no Equipo queues")

	def test_equipo_provider_reports_team_access(self):
		self._skip_without_equipo()
		equipo = shell.boot()["modules"]["equipo"]
		self.assertTrue(equipo["enabled"])
		self.assertIsNone(equipo["reason"])
		self.assertTrue(equipo["capabilities"]["read"])

	def test_equipo_refusal_carries_its_own_reason_and_leaves_ventas(self):
		self._skip_without_equipo()
		answer = {"enabled": False, "reason": "Solo dueño y encargados", "capabilities": {}}
		with patch("doco.erp_experience.equipo_team.shell_module", return_value=answer):
			data = shell.boot()
		equipo = data["modules"]["equipo"]
		self.assertFalse(equipo["enabled"])
		self.assertEqual(equipo["reason"], "Solo dueño y encargados")
		self.assertEqual(equipo["capabilities"], {})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_equipo_without_hrms_stays_on_and_says_why(self):
		self._skip_without_equipo()
		answer = {
			"enabled": True,
			"reason": None,
			"capabilities": {"read": True, "hr": False, "hire": False, "configure": False},
			"hr_reason": "Sin módulo de personal",
		}
		with patch("doco.erp_experience.equipo_team.shell_module", return_value=answer):
			equipo = shell.boot()["modules"]["equipo"]
		self.assertTrue(equipo["enabled"])
		self.assertFalse(equipo["capabilities"]["hr"])
		self.assertEqual(equipo["hr_reason"], "Sin módulo de personal")

	def _skip_without_manual(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Manual de la tienda (doco) is not installed")
		try:
			import doco.manual.service
		except ImportError:
			self.skipTest("This doco has no shop manual")

	def test_manual_provider_reports_reader_and_editor_access(self):
		self._skip_without_manual()
		manual = shell.boot()["modules"]["manual"]
		self.assertTrue(manual["enabled"])
		self.assertIsNone(manual["reason"])
		self.assertTrue(manual["capabilities"]["read"])
		# Administrator writes the manual (System Manager by DocPerm).
		self.assertTrue(manual["capabilities"]["write"])

	def test_manual_refusal_carries_its_own_reason_and_leaves_ventas(self):
		self._skip_without_manual()
		answer = {"enabled": False, "reason": "Solo cuentas del equipo", "capabilities": {}}
		with patch("doco.manual.service.bootstrap", return_value=answer):
			data = shell.boot()
		manual = data["modules"]["manual"]
		self.assertFalse(manual["enabled"])
		self.assertEqual(manual["reason"], "Solo cuentas del equipo")
		self.assertEqual(manual["capabilities"], {})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_guest_cannot_boot(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			shell.boot()

	def _skip_without_resultados(self):
		from crm.api import resultados

		# Ask for the cards themselves, not for the app: the pinned CI image has
		# an older Mercado installed that registers no Resultados card yet, and
		# then the module is legitimately absent from boot.
		if not resultados._providers():
			self.skipTest("Resultados cards come from Mercado or Taller")

	def test_resultados_enabled_when_a_card_is_readable(self):
		self._skip_without_resultados()
		module = shell.boot()["modules"]["resultados"]
		self.assertTrue(module["enabled"])
		self.assertIsNone(module["reason"])
		self.assertEqual(module["capabilities"], {"read": True})

	def test_resultados_refused_carries_the_cards_reason(self):
		from crm.api import resultados

		self._skip_without_resultados()
		answer = {"enabled": False, "reason": "Pide acceso a las ventas de tu tienda."}
		with patch.object(resultados, "get_capabilities", return_value=answer):
			data = shell.boot()
		module = data["modules"]["resultados"]
		self.assertFalse(module["enabled"])
		self.assertEqual(module["reason"], answer["reason"])
		self.assertEqual(module["capabilities"], {"read": False})
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_resultados_absent_without_mercado_and_taller(self):
		from crm.api import resultados

		with patch.object(resultados, "_providers", return_value=[]):
			data = shell.boot()
			landing = shell.first_module()
		self.assertNotIn("resultados", data["modules"])
		self.assertNotEqual(landing, "resultados")

	def test_resultados_boot_check_reads_no_numbers(self):
		from crm.api import resultados

		self._skip_without_resultados()
		calls = []
		real = frappe.get_attr

		cards = set(frappe.get_hooks("muelle_resultados_cards") or [])

		def spy(path, *args, **kwargs):
			fn = real(path, *args, **kwargs)
			if path not in cards:
				return fn
			return lambda ctx: calls.append(ctx) or fn(ctx)

		with patch.object(frappe, "get_attr", side_effect=spy):
			resultados.get_capabilities()
		self.assertTrue(calls)
		self.assertTrue(all(ctx.get("check") for ctx in calls))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestRecentResolution(TestCase):
	"""Palette recents are references; titles come back only while the user may read them."""

	def setUp(self):
		read_what_the_shell_builds(self)
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Contactos (doco) is not installed")
		self.mine = self._contact("Recent", "Visible")
		self.hidden = self._contact("Recent", "Revoked")
		self.seller = self._user("recent-seller@example.test", ["Sales User"])
		self.nobody = self._user("recent-nobody@example.test", [])

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.delete("User Permission", {"user": self.seller})
		frappe.set_user(self.previous)
		frappe.db.rollback()

	def _contact(self, first, last):
		doc = frappe.get_doc({"doctype": "Contact", "first_name": first, "last_name": last}).insert(
			ignore_permissions=True
		)
		return doc.name

	def _user(self, email, roles):
		if not frappe.db.exists("User", email):
			user = frappe.get_doc(
				{"doctype": "User", "email": email, "first_name": "Recent", "send_welcome_email": 0}
			)
			user.flags.no_welcome_mail = True
			user.insert(ignore_permissions=True)
			user.add_roles(*roles)
		return email

	def _records(self):
		return [
			{"source": "contact", "name": self.mine},
			{"source": "contact", "name": self.hidden},
			{"source": "bogus", "name": "x"},
			{"source": "contact", "name": "does-not-exist"},
		]

	def test_titles_for_readable_records_only(self):
		frappe.set_user(self.seller)
		if not shell.boot()["modules"]["contactos"]["enabled"]:
			self.skipTest("Sales User has no Contactos directory on this site")
		rows = shell.resolve_recent(self._records())
		self.assertEqual({row["name"] for row in rows}, {self.mine, self.hidden})
		self.assertTrue(all(set(row) == {"source", "name", "title"} for row in rows))

	def test_record_level_revocation_drops_the_recent(self):
		frappe.get_doc(
			{"doctype": "User Permission", "user": self.seller, "allow": "Contact", "for_value": self.mine}
		).insert(ignore_permissions=True)
		frappe.set_user(self.seller)
		if not shell.boot()["modules"]["contactos"]["enabled"]:
			self.skipTest("Sales User has no Contactos directory on this site")
		rows = shell.resolve_recent(self._records())
		self.assertEqual([row["name"] for row in rows], [self.mine])

	def test_module_revocation_returns_nothing(self):
		frappe.set_user(self.nobody)
		self.assertEqual(shell.resolve_recent(self._records()), [])

	def test_guest_cannot_resolve(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			shell.resolve_recent(self._records())


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestRecentDeals(TestCase):
	"""Ventas deals in the palette recents follow the same read checks as Contactos records."""

	def setUp(self):
		from crm.tests.test_deals import open_deal_status

		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		deal = frappe.get_doc(
			{
				"doctype": "CRM Deal",
				"status": open_deal_status(),
				"deal_owner": "Administrator",
				"lead_name": "Recent Deal",
				"expected_deal_value": 100,
				"expected_closure_date": frappe.utils.add_to_date(frappe.utils.nowdate(), days=30),
			}
		)
		deal.flags.ignore_permissions = True
		deal.insert()
		self.deal = deal.name

	def tearDown(self):
		frappe.set_user(self.previous)
		frappe.db.rollback()

	def _records(self):
		return [{"source": "deal", "name": self.deal}, {"source": "deal", "name": "does-not-exist"}]

	def test_readable_deal_comes_back_with_its_title(self):
		rows = shell.resolve_recent(self._records())
		self.assertEqual(rows, [{"source": "deal", "name": self.deal, "title": "Recent Deal"}])

	def test_ventas_refused_drops_deals(self):
		with patch("crm.api.check_app_permission", return_value=False):
			self.assertEqual(shell.resolve_recent(self._records()), [])

	def test_record_level_revocation_drops_the_deal(self):
		with patch("frappe.model.document.Document.has_permission", return_value=False):
			self.assertEqual(shell.resolve_recent(self._records()), [])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestInmobiliariaModule(TestCase):
	"""INMO-SH: the real-estate app's shell screens are a module only where the app is installed."""

	def setUp(self):
		read_what_the_shell_builds(self)
		self.previous = frappe.session.user
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user(self.previous)

	def _apps(self, with_app):
		apps = [a for a in frappe.get_installed_apps() if a != "inmobiliaria"]
		return patch("frappe.get_installed_apps", return_value=apps + (["inmobiliaria"] if with_app else []))

	def _boot_with(self, dto):
		with (
			patch.object(shell, "_inmobiliaria", return_value=dto),
			patch.object(shell, "_puesto", return_value=None),
		):
			return shell.boot()

	def test_absent_without_the_app(self):
		with self._apps(False):
			self.assertIsNone(shell._inmobiliaria())
		data = self._boot_with(None)
		self.assertNotIn("inmobiliaria", data["modules"])

	def test_older_app_turns_the_module_off_not_the_shell(self):
		with self._apps(True), patch.dict(sys.modules, {"inmobiliaria.api.shell": None}):
			module = shell._inmobiliaria()
		self.assertFalse(module["enabled"])
		self.assertTrue(module["reason"])
		self.assertEqual(module["capabilities"], {})
		data = self._boot_with(module)
		self.assertFalse(data["modules"]["inmobiliaria"]["enabled"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_the_app_decides_and_gives_its_workers_their_bar(self):
		import types

		fake = types.ModuleType("inmobiliaria.api.shell")
		fake.modulo = lambda: {
			"key": "inmobiliaria",
			"enabled": True,
			"capabilities": {"read": True, "board": True},
			"nav_role": "inmobiliaria",
		}
		with self._apps(True), patch.dict(sys.modules, {"inmobiliaria.api.shell": fake}):
			module = shell._inmobiliaria()
		self.assertTrue(module["enabled"])
		self.assertEqual(module["capabilities"], {"read": True, "board": True})
		self.assertEqual(self._boot_with(module)["user"]["nav_role"], "inmobiliaria")

		fake.modulo = lambda: {
			"key": "inmobiliaria",
			"enabled": False,
			"reason": "No",
			"nav_role": "inmobiliaria",
		}
		with self._apps(True), patch.dict(sys.modules, {"inmobiliaria.api.shell": fake}):
			module = shell._inmobiliaria()
		self.assertFalse(module["enabled"])
		self.assertEqual(module["capabilities"], {})
		self.assertNotEqual(self._boot_with(module)["user"]["nav_role"], "inmobiliaria")


def _waiting_four():
	return {"count": 4, "urgent": 1}


def _waiting_none():
	return None


def _failing_count():
	return 1 / 0


def _off(key):
	return lambda: {"key": key, "enabled": False, "reason": "off", "capabilities": {}}


def _taller():
	"""A `muelle_shell_modules` hook provider of another app that raises before naming its module."""
	raise RuntimeError("taller is broken")


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestShellBootResilience(TestCase):
	def setUp(self):
		read_what_the_shell_builds(self)
		self.previous = frappe.session.user
		frappe.set_user("Administrator")

	def tearDown(self):
		frappe.set_user(self.previous)

	def _logs(self, key):
		return frappe.get_all(
			"Error Log", filters={"method": f"shell boot {key}"}, fields=["error"], order_by="creation desc"
		)

	def test_contactos_builder_error_degrades_contactos_only_and_is_logged(self):
		logged = len(self._logs("contactos"))
		with patch.object(shell, "_contactos", side_effect=RuntimeError("tienda setting has no column")):
			data = shell.boot()
		contactos = data["modules"]["contactos"]
		self.assertEqual(contactos["state"], "unavailable")
		self.assertFalse(contactos["enabled"])
		self.assertEqual(contactos["reason_code"], "error")
		self.assertTrue(contactos["retry"])
		self.assertIn("Contactos", contactos["reason_text"])
		self.assertEqual(contactos["reason"], contactos["reason_text"])
		self.assertIsNone(contactos["resolve"])
		self.assertEqual(contactos["capabilities"], {})
		self.assertFalse(data["capabilities"]["directory"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])
		self.assertEqual(data["modules"]["ventas"]["state"], "ready")
		logs = self._logs("contactos")
		self.assertEqual(len(logs), logged + 1)
		self.assertIn("tienda setting has no column", logs[0]["error"])

	def test_contactos_settings_read_error_leaves_contactos_unavailable_not_the_shell(self):
		try:
			import doco.contactos.api
		except ImportError:
			self.skipTest("This doco has no Contactos service")
		with patch(
			"doco.contactos.api.bootstrap", side_effect=Exception("Contactos Settings: unknown column")
		):
			data = shell.boot()
			landing = shell.first_module()
		self.assertEqual(data["modules"]["contactos"]["state"], "unavailable")
		self.assertEqual(data["modules"]["contactos"]["reason_code"], "error")
		self.assertTrue(data["modules"]["ventas"]["enabled"])
		self.assertNotEqual(landing, "contactos")

	def test_permission_error_names_the_owner_and_keeps_the_module_closed(self):
		logged = len(self._logs("contactos"))
		with (
			patch.object(shell, "_contactos", side_effect=frappe.PermissionError),
			patch.object(shell, "_owner_name", return_value="Marco Pérez"),
		):
			data = shell.boot()
		contactos = data["modules"]["contactos"]
		self.assertEqual(contactos["state"], "unavailable")
		self.assertFalse(contactos["enabled"])
		self.assertEqual(contactos["reason_code"], "permission")
		self.assertTrue(contactos["retry"])
		self.assertIn("Contactos", contactos["reason_text"])
		self.assertIn("Marco Pérez", contactos["reason_text"])
		self.assertEqual(contactos["capabilities"], {})
		self.assertFalse(data["capabilities"]["directory"])
		self.assertEqual(len(self._logs("contactos")), logged + 1)

	def test_permission_error_without_an_owner_still_says_who_to_ask(self):
		with (
			patch.object(shell, "_contactos", side_effect=frappe.PermissionError),
			patch.object(shell, "_owner_name", return_value=None),
		):
			contactos = shell.boot()["modules"]["contactos"]
		self.assertEqual(contactos["reason_code"], "permission")
		self.assertIn("Contactos", contactos["reason_text"])

	def test_missing_app_says_the_shop_does_not_have_the_module_yet(self):
		with patch.object(shell, "_inmobiliaria", side_effect=ImportError("No module named 'inmobiliaria'")):
			entry = shell.boot()["modules"]["inmobiliaria"]
		self.assertEqual(entry["state"], "unavailable")
		self.assertEqual(entry["reason_code"], "missing_app")
		self.assertFalse(entry["retry"])
		self.assertIn("Inmobiliaria", entry["reason_text"])

	def test_error_detail_is_for_admins_only(self):
		with patch.object(shell, "_contactos", side_effect=RuntimeError("secret column name")):
			as_admin = shell.boot()["modules"]["contactos"]
			with patch.object(frappe, "get_roles", return_value=["Sales User", "Sales Manager"]):
				as_worker = shell.boot()["modules"]["contactos"]
		self.assertEqual(as_admin["detail"], "RuntimeError: secret column name")
		self.assertNotIn("detail", as_worker)
		self.assertNotIn("secret column name", as_worker["reason_text"])

	def test_ready_and_off_entries_carry_their_state(self):
		with patch.object(shell, "_contactos", _off("contactos")):
			data = shell.boot()
		self.assertEqual(data["modules"]["contactos"]["state"], "off")
		self.assertEqual(data["modules"]["contactos"]["reason_text"], "off")
		self.assertFalse(data["modules"]["contactos"]["retry"])
		self.assertIsNone(data["modules"]["contactos"]["reason_code"])
		self.assertEqual(data["modules"]["ventas"]["state"], "ready")
		self.assertIsNone(data["modules"]["ventas"]["reason_text"])

	def test_first_module_skips_a_module_whose_builder_raises(self):
		with patch.object(shell, "_hoy", side_effect=RuntimeError("hoy is broken")):
			landing = shell.first_module()
		self.assertNotEqual(landing, "hoy")

	def test_a_raising_hook_provider_is_unavailable_under_its_own_name(self):
		real_hooks = frappe.get_hooks

		def hooks(hook=None, *args, **kwargs):
			if hook == "muelle_shell_modules":
				return ["crm.tests.test_shell_boot._taller"]
			return real_hooks(hook, *args, **kwargs)

		with patch.object(frappe, "get_hooks", side_effect=hooks):
			entry = shell.boot()["modules"]["taller"]
		self.assertEqual(entry["state"], "unavailable")
		self.assertEqual(entry["reason_code"], "error")

	def test_two_hook_providers_with_the_same_function_name_both_boot(self):
		real_hooks, real_attr = frappe.get_hooks, frappe.get_attr
		paths = {
			"doco.taller.shell._shell": lambda: {"key": "taller", "enabled": True, "capabilities": {}},
			"mercado.shell._shell": lambda: {"key": "mercado", "enabled": True, "capabilities": {}},
		}

		def hooks(hook=None, *args, **kwargs):
			return list(paths) if hook == "muelle_shell_modules" else real_hooks(hook, *args, **kwargs)

		with (
			patch.object(frappe, "get_hooks", side_effect=hooks),
			patch.object(frappe, "get_attr", side_effect=lambda path: paths.get(path) or real_attr(path)),
		):
			modules = shell.boot()["modules"]
		self.assertEqual(modules["taller"]["state"], "ready")
		self.assertEqual(modules["mercado"]["state"], "ready")

	def test_the_boot_endpoints_own_errors_still_raise(self):
		with patch.object(shell, "_palette", side_effect=RuntimeError("palette is broken")):
			with self.assertRaises(RuntimeError):
				shell.boot()

	def test_when_only_a_failed_module_could_open_the_error_names_that_module_not_permissions(self):
		hosted = {key: _off(key) for key in shell.MODULE_KEYS if key != "contactos"}
		with (
			patch.object(shell, "_builtin_providers", return_value={**hosted, "contactos": lambda: 1 / 0}),
			patch.object(frappe, "get_hooks", return_value=[]),
		):
			with self.assertRaises(frappe.ValidationError) as caught:
				shell.boot()
		self.assertNotIsInstance(caught.exception, frappe.PermissionError)
		self.assertIn("Contactos", str(caught.exception))

	def test_palette_recents_survive_a_raising_contactos_builder(self):
		with patch.object(shell, "_contactos", side_effect=RuntimeError("tienda setting has no column")):
			rows = shell.resolve_recent([{"source": "deal", "name": "nope"}])
		self.assertEqual(rows, [])


USER = "d1-navrole@example.test"


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestNavRole(TestCase):
	def test_the_puesto_wins_when_it_maps(self):
		self.assertEqual(shell.nav_role("Cajero", ["Sales User"]), "cajero")
		self.assertEqual(shell.nav_role("Técnico", ["Sales User"]), "recepcion")
		self.assertEqual(shell.nav_role("Encargado", []), "dueno")
		self.assertEqual(shell.nav_role("Dueño", []), "dueno")

	def test_without_a_puesto_the_roles_decide(self):
		self.assertEqual(shell.nav_role(None, ["Stock User"]), "almacen")
		self.assertEqual(shell.nav_role(None, ["Purchase User", "Stock User"]), "compras")
		self.assertEqual(shell.nav_role(None, ["Sales User", "Stock User"]), "vendedor")
		self.assertEqual(shell.nav_role(None, ["POS User", "Sales User", "Stock User"]), "cajero")
		self.assertEqual(shell.nav_role(None, ["Accounts Manager", "Sales User"]), "dueno")
		# Who keeps the books: Contador's role (even with Accounts Manager) or Accounts User.
		self.assertEqual(shell.nav_role(None, ["Contador", "Accounts Manager"]), "contador")
		self.assertEqual(shell.nav_role(None, ["Accounts User", "Sales User"]), "contador")
		self.assertEqual(shell.nav_role(None, ["System Manager", "Contador"]), "dueno")
		# A puesto still wins over the accounting roles.
		self.assertEqual(shell.nav_role("Encargado", ["Accounts User"]), "dueno")
		# An unknown puesto falls through to the roles, nothing to a plain bar.
		self.assertEqual(shell.nav_role("Repartidor", ["Stock User"]), "almacen")
		self.assertIsNone(shell.nav_role(None, ["Guest", "All"]))

	def test_a_module_hint_beats_the_roles_but_not_the_puesto(self):
		# Inmobiliaria workers also hold Sales User; their module names their bar.
		self.assertEqual(shell.nav_role(None, ["Sales User"], "inmobiliaria"), "inmobiliaria")
		self.assertEqual(shell.nav_role("Cajero", ["Sales User"], "inmobiliaria"), "cajero")
		modules = {
			"inmobiliaria": {"key": "inmobiliaria", "enabled": True, "nav_role": "inmobiliaria"},
			"ventas": {"key": "ventas", "enabled": True},
		}
		self.assertEqual(shell._module_nav_hint(modules), "inmobiliaria")
		modules["inmobiliaria"]["enabled"] = False
		self.assertIsNone(shell._module_nav_hint(modules))

	def test_every_class_is_a_contracts_nav_role(self):
		known = {"vendedor", "recepcion", "compras", "dueno", "inmobiliaria", "almacen", "cajero", "contador"}
		self.assertLessEqual(set(shell.NAV_ROLES.values()), known)
		self.assertLessEqual({klass for _, klass in shell.ROLE_NAV_ROLES}, known)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestScopeHash(TestCase):
	def setUp(self):
		read_what_the_shell_builds(self)
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		if not frappe.db.exists("User", USER):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": USER,
					"first_name": "Navrole",
					"send_welcome_email": 0,
					"roles": [{"role": "Stock User"}],
				}
			).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user(self.previous)
		frappe.db.rollback()

	def test_a_role_change_changes_the_scope(self):
		before = shell.scope_hash(USER)
		self.assertRegex(before, r"^[0-9a-f]{12}$")
		self.assertEqual(shell.scope_hash(USER), before)
		frappe.get_doc("User", USER).add_roles("Purchase User")
		frappe.clear_cache(user=USER)
		self.assertNotEqual(shell.scope_hash(USER), before)

	def test_a_user_permission_changes_the_scope(self):
		before = shell.scope_hash(USER)
		company = frappe.db.exists("DocType", "Company") and frappe.db.get_value("Company", {}, "name")
		if not company:
			self.skipTest("no Company on this site")
		frappe.get_doc(
			{"doctype": "User Permission", "user": USER, "allow": "Company", "for_value": company}
		).insert(ignore_permissions=True)
		self.assertNotEqual(shell.scope_hash(USER), before)

	def test_guest_has_no_scope(self):
		self.assertEqual(shell.scope_hash("Guest"), "")

	def test_the_boot_carries_the_scope_and_the_class(self):
		data = shell.boot()
		self.assertEqual(data["scope"], shell.scope_hash("Administrator"))
		self.assertEqual(data["user"]["nav_role"], "dueno")


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDeskReach(TestCase):
	def setUp(self):
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		self.seller = self._user("e7-seller@example.test", ["Sales User"])
		self.nobody = self._user("e7-nobody@example.test", [])
		for user in ("Administrator", self.seller, self.nobody):
			shell.forget_desk_reach(user)

	def tearDown(self):
		frappe.set_user("Administrator")
		for user in ("Administrator", self.seller, self.nobody):
			shell.forget_desk_reach(user)
		frappe.set_user(self.previous)
		frappe.db.rollback()

	def _user(self, email, roles):
		if not frappe.db.exists("User", email):
			user = frappe.get_doc(
				{"doctype": "User", "email": email, "first_name": "E7", "send_welcome_email": 0}
			)
			user.flags.no_welcome_mail = True
			user.insert(ignore_permissions=True)
			user.add_roles(*roles)
		return email

	def test_the_stock_ledger_is_a_query_report_link_for_the_administrator(self):
		if not frappe.db.exists("Report", "Stock Ledger"):
			self.skipTest("ERPNext's Stock Ledger is not installed")
		rows = shell.reports("stock ledger")
		row = next(r for r in rows if r["name"] == "Stock Ledger")
		self.assertEqual(row["href"], "/app/query-report/Stock%20Ledger")
		self.assertEqual(row["ref_doctype"], "Stock Ledger Entry")
		self.assertTrue(row["title"] and row["ref_label"])
		self.assertEqual(shell.reports("zzz-no-such-report"), [])
		# Reports named by the term come before the ones that only report on its DocType.
		named = ["stock ledger" in (r["name"] + " " + unidecode(r["title"])).lower() for r in rows]
		self.assertEqual(named, sorted(named, reverse=True))
		self.assertTrue(named[0])

	def test_doctypes_lists_what_the_worker_reads_once_permissions_are_built(self):
		if not frappe.db.exists("DocType", "Warehouse"):
			self.skipTest("ERPNext's Warehouse is not installed")
		rows = documentos.doctypes("ware")
		self.assertIn("Warehouse", [r["doctype"] for r in rows])
		self.assertTrue(next(r for r in rows if r["doctype"] == "Warehouse")["create"])
		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		self.assertIn("Customer", [r["doctype"] for r in documentos.doctypes("customer")])

	def test_the_palette_reach_is_what_the_three_searches_answer_in_one_read(self):
		def names(rows, key="name"):
			return {row[key] for row in rows}

		reach = shell.palette_reach()
		self.assertEqual(
			set(reach), {"reports", "workspaces", "lists", "desk_types", "pages", "dashboards", "tags"}
		)
		self.assertLessEqual(names(shell.reports("")), names(reach["reports"]))
		self.assertLessEqual(names(shell.workspaces("")), names(reach["workspaces"]))
		self.assertEqual(reach["lists"], documentos.listable_doctypes())
		self.assertLessEqual(names(documentos.doctypes("ware"), "doctype"), names(reach["lists"], "doctype"))
		self.assertTrue(reach["lists"])
		for row in reach["lists"]:
			self.assertEqual(set(row), {"doctype", "label", "module", "create", "report"})
		# Child, single and virtual types are never lists.
		listed = names(reach["lists"], "doctype")
		for doctype in frappe.get_all(
			"DocType", filters={"istable": 1}, pluck="name", limit=20
		) + frappe.get_all("DocType", filters={"issingle": 1}, pluck="name", limit=20):
			self.assertNotIn(doctype, listed)
		self.assertIn("ToDo", listed)

	def test_a_single_is_a_desk_form_the_palette_reaches(self):
		rows = {row["doctype"]: row for row in shell.palette_reach()["desk_types"]}
		# Every single the Administrator reads, as the awesomebar offers frappe.boot.single_types.
		singles = set(frappe.get_all("DocType", filters={"issingle": 1, "istable": 0}, pluck="name"))
		readable = set(frappe.get_user().get_can_read())
		self.assertEqual({name for name, row in rows.items() if row["kind"] == "single"}, singles & readable)
		row = rows["System Settings"]
		self.assertEqual(
			row,
			{
				"doctype": "System Settings",
				"label": frappe._("System Settings"),
				"module": frappe._("Core"),
				"kind": "single",
				"href": "/app/system-settings",
			},
		)
		# Sorted by label, and never a child table or a type the floor already lists.
		labels = [unidecode(row["label"].lower()) for row in rows.values()]
		self.assertEqual(labels, sorted(labels))
		listed = {row["doctype"] for row in shell.palette_reach()["lists"]}
		for name, row in rows.items():
			self.assertEqual(row["kind"] == "tree", name in listed, name)

	def test_a_tree_opens_its_tree_view_and_a_virtual_type_its_desk_list(self):
		rows = {row["doctype"]: row for row in shell.palette_reach()["desk_types"]}
		for name in frappe.get_all(
			"DocType", filters={"is_tree": 1, "issingle": 0, "istable": 0}, pluck="name", limit=5
		):
			self.assertEqual(rows[name]["kind"], "tree")
			self.assertRegex(rows[name]["href"], r"^/app/[a-z0-9-]+/view/tree$")
		self.assertEqual(rows["RQ Job"]["kind"], "list")
		self.assertEqual(rows["RQ Job"]["href"], "/app/rq-job")

	def test_desk_types_follow_the_worker(self):
		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		reach = shell.palette_reach()
		readable = set(frappe.get_user().get_can_read())
		self.assertLessEqual({row["doctype"] for row in reach["desk_types"]}, readable)
		self.assertNotIn("System Settings", {row["doctype"] for row in reach["desk_types"]})
		frappe.set_user(self.nobody)
		frappe.local.user_perms = None
		self.assertEqual(shell.palette_reach()["desk_types"], [])

	def test_pages_are_the_desk_pages_the_worker_may_open(self):
		rows = {row["name"]: row for row in shell.palette_reach()["pages"]}
		self.assertEqual(
			rows["permission-manager"],
			{
				"name": "permission-manager",
				"title": "Role Permissions Manager",
				"label": frappe._("Role Permissions Manager"),
				"href": "/app/permission-manager",
			},
		)
		# Pages no row can open are left out: they need a route argument, or setup already ran.
		self.assertFalse(shell.DESK_PAGES_SKIPPED & set(rows))
		for row in rows.values():
			self.assertTrue(row["label"])
			self.assertRegex(row["href"], r"^/app/[^/\s]+$")
		# Desk's own set for each worker: a page with no role is everyone's, as in frappe.boot.page_info.
		from frappe.desk.desk_views import DeskViews

		for user in (self.seller, self.nobody):
			frappe.set_user(user)
			names = {row["name"] for row in shell.palette_reach()["pages"]}
			self.assertNotIn("permission-manager", names)
			allowed = DeskViews.get_allowed_pages()
			self.assertEqual(
				names,
				{
					name
					for name, info in allowed.items()
					if info.get("title") and name not in shell.DESK_PAGES_SKIPPED
				},
			)

	def test_dashboards_are_the_ones_desk_boots_with(self):
		from frappe.desk.desk_views import DeskViews

		rows = shell.palette_reach()["dashboards"]
		self.assertEqual(
			{row["name"] for row in rows}, {row["name"] for row in DeskViews.get_allowed_dashboards()}
		)
		for row in rows:
			self.assertEqual(set(row), {"name", "label", "href"})
			self.assertRegex(row["href"], r"^/app/dashboard-view/[^/\s]+$")
		frappe.set_user(self.nobody)
		self.assertEqual(shell.palette_reach()["dashboards"], [])

	def test_a_blocked_module_hides_its_forms_and_pages(self):
		frappe.set_user("Administrator")
		user = frappe.get_doc("User", self.seller)
		user.add_roles("System Manager")
		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		shell.forget_desk_reach(self.seller)
		reach = shell.palette_reach()
		self.assertIn("System Settings", {row["doctype"] for row in reach["desk_types"]})
		self.assertIn("permission-manager", {row["name"] for row in reach["pages"]})
		frappe.set_user("Administrator")
		user.reload()
		user.append("block_modules", {"module": "Core"})
		user.save(ignore_permissions=True)
		frappe.clear_cache(user=self.seller)
		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		shell.forget_desk_reach(self.seller)
		reach = shell.palette_reach()
		self.assertNotIn("System Settings", {row["doctype"] for row in reach["desk_types"]})
		self.assertNotIn("permission-manager", {row["name"] for row in reach["pages"]})

	def _todo(self, description):
		doc = frappe.get_doc({"doctype": "ToDo", "description": description})
		doc.insert(ignore_permissions=True)
		return doc

	def test_a_tag_reaches_the_documents_that_carry_it(self):
		from frappe.desk.doctype.tag.tag import add_tag

		todo = self._todo('<div class="ql-editor read-mode"><p>E7 llamar   al <b>proveedor</b></p></div>')
		add_tag("e7-urgente", "ToDo", todo.name)
		shell.forget_desk_reach("Administrator")
		self.assertIn("e7-urgente", shell.palette_reach()["tags"])
		rows = shell.tagged("#e7-urgente")
		self.assertEqual([(row["doctype"], row["name"]) for row in rows], [("ToDo", todo.name)])
		self.assertEqual(rows[0]["label"], frappe._("ToDo"))
		# A rich-text description reads as one plain line.
		self.assertEqual(rows[0]["title"], "E7 llamar al proveedor")
		self.assertNotIn("fields", rows[0])
		self.assertEqual(shell.tagged("e7-no-such-tag"), [])
		self.assertEqual(shell.tagged(""), [])
		# A worker who cannot read the document does not get it through its tag.
		frappe.set_user(self.nobody)
		frappe.local.user_perms = None
		self.assertEqual(shell.tagged("e7-urgente"), [])
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			shell.tagged("e7-urgente")

	def test_a_tag_is_named_only_to_who_reads_a_record_that_carries_it(self):
		from frappe.desk.doctype.tag.tag import add_tag, remove_tag

		from crm.api import masivo

		def told():
			reach = shell.palette_reach()["tags"]
			sheet = documentos.tag_suggestions("ToDo", "e7-", limit=30)
			other_sheet = documentos.tag_suggestions("Customer", "e7-", limit=30)
			many = next(a for a in masivo.opciones("ToDo")["acciones"] if a["clave"] == "etiquetar")
			return [
				{t for t in tags if t.startswith("e7-")}
				for tags in (reach, sheet, other_sheet, many["sugeridas"])
			]

		theirs = self._todo("E7 de otra persona")
		add_tag("e7-shared", "ToDo", theirs.name)
		add_tag("e7-secret", "ToDo", theirs.name)
		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		mine = self._todo("E7 mía")
		self.assertFalse(frappe.get_list("ToDo", filters={"name": theirs.name}))
		add_tag("e7-shared", "ToDo", mine.name)
		add_tag("e7-mine", "ToDo", mine.name)
		for tags in told():
			self.assertEqual(tags, {"e7-shared", "e7-mine"})
		# Taken off its last readable record, a tag is told no more, at once.
		remove_tag("e7-mine", "ToDo", mine.name)
		for tags in told():
			self.assertEqual(tags, {"e7-shared"})
		frappe.set_user("Administrator")
		frappe.local.user_perms = None
		self.assertIn("e7-secret", shell.palette_reach()["tags"])
		self.assertIn("e7-secret", documentos.tag_suggestions("ToDo", "e7-sec"))

	def test_the_most_used_tag_is_suggested_first(self):
		from frappe.desk.doctype.tag.tag import add_tag

		for description, tag in (("uno", "e7-a"), ("dos", "e7-b"), ("tres", "e7-b")):
			add_tag(tag, "ToDo", self._todo(description).name)
		self.assertEqual(documentos.tag_suggestions("ToDo", "e7-"), ["e7-b", "e7-a"])

	def test_the_records_of_others_do_not_crowd_out_a_tagged_one(self):
		from frappe.desk.doctype.tag.tag import add_tag

		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		mine = self._todo("E7 la mía")
		add_tag("e7-crowd", "ToDo", mine.name)
		frappe.set_user("Administrator")
		for number in range(shell.PALETTE_RECORDS * 4 + 1):
			add_tag("e7-crowd", "ToDo", self._todo(f"E7 ajena {number}").name)
		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		self.assertEqual([row["name"] for row in shell.tagged("e7-crowd")], [mine.name])

	def test_the_search_term_is_every_word_as_a_required_prefix(self):
		# Frappe's Match wraps the text as «+text*»: this reads «+pantalla* +samsung*».
		self.assertEqual(shell._fulltext_term("pantalla samsung"), "pantalla* +samsung")
		self.assertEqual(shell._fulltext_term("  Karla  "), "Karla")
		# Operators never pass, and words under three letters are below the index's token size.
		self.assertEqual(shell._fulltext_term('+juan -"perez" (a5) ~x*'), "juan* +perez")
		self.assertEqual(shell._fulltext_term("a5 de"), "")
		self.assertEqual(shell._fulltext_term(None), "")

	def test_records_of_other_types_are_searched_and_read_again_under_the_worker(self):
		todo = self._todo("E7 revisar la vitrina")
		listed = ["ToDo", "Customer", "Sales Invoice", "E7 No Such Type"]
		hits = [("ToDo", todo.name), ("ToDo", todo.name), ("ToDo", "e7-gone"), ("Customer", "E7 X")]
		with (
			patch(
				"frappe.desk.doctype.global_search_settings.global_search_settings.get_doctypes_for_global_search",
				return_value=listed,
			),
			patch.object(shell, "_index_hits", return_value=hits) as index,
		):
			rows = shell.search_records("revisar vitrina")
			# The types another provider searches are never asked for, nor one that is not readable.
			term, asked = index.call_args.args
			self.assertEqual(term, "revisar* +vitrina")
			self.assertEqual(asked, ["ToDo"])
			# Once each, and only what exists.
			self.assertEqual([(row["doctype"], row["name"]) for row in rows], [("ToDo", todo.name)])
			self.assertEqual(rows[0]["label"], frappe._("ToDo"))
			# Nothing to search for asks the index nothing.
			index.reset_mock()
			self.assertEqual(shell.search_records("a5"), [])
			index.assert_not_called()
			frappe.set_user(self.nobody)
			frappe.local.user_perms = None
			self.assertEqual(shell.search_records("revisar vitrina"), [])
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			shell.search_records("revisar")

	def test_the_index_query_runs(self):
		# Full-text rows only show once committed, so this checks the query itself.
		hits = shell._index_hits(shell._fulltext_term("zzz-e7-nothing"), ["ToDo"])
		self.assertEqual(hits, [])

	def test_the_palette_reach_follows_the_worker(self):
		if not frappe.db.exists("DocType", "Customer"):
			self.skipTest("ERPNext's Customer is not installed")
		frappe.set_user(self.seller)
		frappe.local.user_perms = None
		listed = {row["doctype"] for row in shell.palette_reach()["lists"]}
		self.assertIn("Customer", listed)
		self.assertNotIn("DocType", listed)
		frappe.set_user(self.nobody)
		frappe.local.user_perms = None
		self.assertEqual(shell.palette_reach()["reports"], [])
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			shell.palette_reach()

	def test_a_report_builder_report_opens_as_a_view_of_its_list(self):
		frappe.get_doc(
			{
				"doctype": "Report",
				"report_name": "E7 Facturas por cliente",
				"ref_doctype": "Sales Invoice" if frappe.db.exists("DocType", "Sales Invoice") else "ToDo",
				"report_type": "Report Builder",
				"is_standard": "No",
			}
		).insert(ignore_permissions=True)
		shell.forget_desk_reach("Administrator")
		row = next(r for r in shell.reports("e7 facturas") if r["name"] == "E7 Facturas por cliente")
		self.assertRegex(
			row["href"], r"^/app/(sales-invoice|todo)/view/report/E7%20Facturas%20por%20cliente$"
		)

	def test_a_user_without_roles_sees_no_report_rows(self):
		frappe.set_user(self.nobody)
		self.assertEqual(shell.reports(""), [])

	def test_a_seller_does_not_get_the_stock_ledger_and_the_term_narrows(self):
		frappe.set_user(self.seller)
		names = [r["name"] for r in shell.reports("")]
		self.assertNotIn("Stock Ledger", names)
		for row in shell.reports("ledger"):
			self.assertTrue(
				any("ledger" in str(v).lower() for v in (row["title"], row["name"], row["ref_label"])),
				row,
			)

	def test_workspaces_are_desk_links_of_the_pages_desk_shows(self):
		rows = shell.workspaces("")
		self.assertTrue(rows)
		self.assertLessEqual(len(rows), shell.DESK_REACH_LIMIT["workspaces"])
		self.assertEqual(len({r["name"] for r in rows}), len(rows))
		for row in rows:
			self.assertRegex(row["href"], r"^/app/(private/)?[^/\s]+$")
			self.assertTrue(row["label"])
		one = rows[0]
		self.assertIn(one["name"], [r["name"] for r in shell.workspaces(one["label"][:4])])
		self.assertEqual(shell.workspaces("zzz-no-such-workspace"), [])

	def test_a_blocked_module_hides_its_workspace(self):
		frappe.set_user(self.seller)
		rows = shell.workspaces("")
		public = next((r for r in rows if r["public"]), None)
		if not public:
			self.skipTest("the seller sees no public workspace to block")
		module = frappe.db.get_value("Workspace", public["name"], "module")
		if not module:
			self.skipTest("the workspace has no module")
		frappe.set_user("Administrator")
		user = frappe.get_doc("User", self.seller)
		user.append("block_modules", {"module": module})
		user.save(ignore_permissions=True)
		frappe.clear_cache(user=self.seller)
		frappe.set_user(self.seller)
		self.assertNotIn(public["name"], [r["name"] for r in shell.workspaces("")])

	def test_resolve_documents_keeps_only_readable_records(self):
		if not frappe.db.exists("DocType", "Warehouse"):
			self.skipTest("ERPNext is not installed")
		name = frappe.db.get_value("Warehouse", {}, "name")
		if not name:
			self.skipTest("no Warehouse on this site")
		records = [{"doctype": "Warehouse", "name": name}, {"doctype": "Warehouse", "name": "E7-no-such"}]
		rows = shell.resolve_documents(records)
		self.assertEqual([(r["doctype"], r["name"]) for r in rows], [("Warehouse", name)])
		self.assertIn("title", rows[0])
		frappe.set_user(self.nobody)
		self.assertEqual(shell.resolve_documents(records), [])


def _place(**overrides):
	return {
		"key": "asistencia",
		"label": "Asistencia",
		"icon": "lucide-clock",
		"href": "/desk/asistencia",
		**overrides,
	}


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestMorePlaces(TestCase):
	def collect(self, *answers):
		providers = {f"app.place_{index}": answer for index, answer in enumerate(answers)}

		def attr(path):
			answer = providers[path]
			if isinstance(answer, Exception):

				def fail():
					raise answer

				return fail
			return lambda: answer

		with (
			patch.object(frappe, "get_hooks", return_value=list(providers)),
			patch.object(frappe, "get_attr", side_effect=attr),
		):
			return shell.more_places()

	def test_a_place_passes_through_as_key_label_icon_href(self):
		self.assertEqual(self.collect(_place()), [_place()])

	def test_a_provider_that_declines_or_fails_costs_only_its_place(self):
		places = self.collect(None, RuntimeError("boom"), _place(key="otra", href="/taller/x"))
		self.assertEqual([place["key"] for place in places], ["otra"])

	def test_only_this_sites_desk_and_apps_are_reachable(self):
		for href in (
			"https://evil.test/x",
			"//evil.test/x",
			"/crm/hoy",
			"/desk//x",
			"/desk/a\\b",
			"",
			"javascript:x",
		):
			self.assertEqual(self.collect(_place(href=href)), [], href)
		self.assertEqual(len(self.collect(_place(href="/app/asistencia"))), 1)

	def test_a_place_never_shadows_a_module_or_another_place(self):
		places = self.collect(_place(key="equipo"), _place(), _place(label="Otra vez"))
		self.assertEqual([place["label"] for place in places], ["Asistencia"])

	def test_an_unknown_icon_reads_as_a_link_out(self):
		(place,) = self.collect(_place(icon="fa fa-clock"))
		self.assertEqual(place["icon"], "lucide-external-link")

	def test_the_list_is_bounded(self):
		places = self.collect(*(_place(key=f"p{index}") for index in range(10)))
		self.assertEqual(len(places), shell.MORE_PLACE_LIMIT)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestShellBootCache(TestCase):
	def setUp(self):
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		shell.bump_boot_cache()
		shell.bump_rail_counts_cache()

	def tearDown(self):
		shell.bump_boot_cache()
		shell.bump_rail_counts_cache()
		frappe.defaults.clear_user_default(shell.RAIL_DEFAULT)
		frappe.set_user(self.previous)

	def test_boot_caches_per_user_and_invalidates_on_save_rail(self):
		calls = {"n": 0}
		orig_build = shell._build_boot

		def counted_build(scope):
			calls["n"] += 1
			return orig_build(scope)

		with patch.object(shell, "_build_boot", side_effect=counted_build):
			first = shell.boot()
			second = shell.boot()
			self.assertEqual(calls["n"], 1)
			self.assertEqual(first["user"]["name"], second["user"]["name"])
			shell.save_rail("expanded")
			third = shell.boot()
			self.assertEqual(calls["n"], 2)
			self.assertEqual(third["rail"], "expanded")
			self.assertEqual(shell.boot(), third)

	def test_a_fresh_boot_skips_the_copy_and_replaces_it(self):
		answers = iter(("first", "second"))
		orig_build = shell._build_boot

		def marked_build(scope):
			return {**orig_build(scope), "landing": next(answers)}

		with patch.object(shell, "_build_boot", side_effect=marked_build):
			self.assertEqual(shell.boot()["landing"], "first")
			self.assertEqual(shell.boot(fresh=1)["landing"], "second")
			self.assertEqual(shell.boot()["landing"], "second")

	def test_the_page_boot_is_the_boot_or_nothing(self):
		self.assertEqual(shell.boot_for_page()["user"]["name"], "Administrator")
		for refusal in (frappe.PermissionError, RuntimeError("boom")):
			shell.bump_boot_cache()
			with patch.object(shell, "_build_boot", side_effect=refusal):
				self.assertIsNone(shell.boot_for_page())

	def test_pendientes_count_handles_dict_counts_from_doco(self):
		self.assertEqual(shell._count_value({"value": 7, "capped": False}), 7)
		self.assertEqual(shell._count_value(4), 4)
		self.assertEqual(shell._count_value(None), 0)

	def test_preload_chunks_picks_active_route_bundles(self):
		from crm.www import crm as crm_www

		fake_chunks = {
			"MuelleShell": "/assets/crm/frontend/assets/MuelleShell-aaaaaaaa.js",
			"Hoy": "/assets/crm/frontend/assets/Hoy-bbbbbbbb.js",
			"Pendientes": "/assets/crm/frontend/assets/Pendientes-cccccccc.js",
			"Productos": "/assets/crm/frontend/assets/Productos-dddddddd.js",
			"CrmRuntime": "/assets/crm/frontend/assets/CrmRuntime-eeeeeeee.js",
			"VentasFrame": "/assets/crm/frontend/assets/VentasFrame-ffffffff.js",
			"Inbox": "/assets/crm/frontend/assets/Inbox-11111111.js",
			"DealsView": "/assets/crm/frontend/assets/DealsView-22222222.js",
		}
		with (
			patch.object(crm_www.os.path, "getmtime", return_value=12345.0),
			patch.dict(crm_www._BUILD_FILES_CACHE, {"mtime": 12345.0, "chunks": fake_chunks}, clear=True),
		):
			hoy = crm_www._preload_chunks("hoy", "/crm/hoy")
			self.assertEqual(
				hoy,
				[
					"/assets/crm/frontend/assets/MuelleShell-aaaaaaaa.js",
					"/assets/crm/frontend/assets/Hoy-bbbbbbbb.js",
				],
			)
			prod = crm_www._preload_chunks("productos", "/crm/productos")
			self.assertEqual(
				prod,
				[
					"/assets/crm/frontend/assets/MuelleShell-aaaaaaaa.js",
					"/assets/crm/frontend/assets/Productos-dddddddd.js",
				],
			)
			inbox = crm_www._preload_chunks("ventas", "/crm/inbox")
			self.assertEqual(
				inbox,
				[
					"/assets/crm/frontend/assets/MuelleShell-aaaaaaaa.js",
					"/assets/crm/frontend/assets/CrmRuntime-eeeeeeee.js",
					"/assets/crm/frontend/assets/VentasFrame-ffffffff.js",
					"/assets/crm/frontend/assets/Inbox-11111111.js",
				],
			)
			deals = crm_www._preload_chunks("ventas", "/crm/deals")
			self.assertIn("/assets/crm/frontend/assets/DealsView-22222222.js", deals)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestLiveSyncProbe(TestCase):
	"""The shell's live views ask how long ago their doctypes changed instead of reading everything again."""

	def setUp(self):
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		frappe.cache.delete_value(journal.KEY)

	def tearDown(self):
		frappe.cache.delete_value(journal.KEY)
		frappe.set_user(self.previous)

	def note(self, *doctypes, at):
		for doctype in doctypes:
			journal.note_change(frappe._dict(doctype=doctype))
		with patch.object(journal, "now_ms", return_value=at):
			journal._flush()

	def test_a_change_is_written_after_the_commit_once_per_transaction(self):
		journal.last_changes([])
		journal.note_change(frappe._dict(doctype="ToDo"))
		journal.note_change(frappe._dict(doctype="Event"))
		self.assertEqual(journal.last_changes(["ToDo", "Event"])[1], {})
		journal._flush()
		began, last = journal.last_changes(["ToDo", "Event", "Note"])
		self.assertEqual(set(last), {"ToDo", "Event"})
		self.assertEqual(last["ToDo"], last["Event"])
		self.assertLessEqual(began, last["ToDo"])

	def test_another_app_notes_a_doctype_it_wrote_without_a_save(self):
		journal.last_changes([])
		journal.note_doctype("ToDo")
		frappe.db.rollback()
		journal._flush()
		self.assertEqual(journal.last_changes(["ToDo"])[1], {})
		journal.note_doctype("ToDo")
		journal.note_doctype("ToDo")
		journal._flush()
		self.assertEqual(set(journal.last_changes(["ToDo", "Event"])[1]), {"ToDo"})

	def test_each_doctype_answers_how_long_ago_it_changed_at_least(self):
		with patch.object(journal, "now_ms", return_value=1_000_000):
			journal.last_changes([])
		self.note("ToDo", at=1_100_000)
		with patch.object(journal, "now_ms", return_value=1_160_000):
			ages = live_sync_api.changed_since('["ToDo", "Event", "ToDo"]')
		slack = probe.CLOCK_SLACK_MS
		self.assertEqual(ages, {"ToDo": 60_000 - slack, "Event": 160_000 - slack})

	def test_without_its_record_the_server_vouches_for_nothing(self):
		with patch.object(journal, "now_ms", return_value=2_000_000):
			self.assertEqual(probe.changed_since(["ToDo"]), {"ToDo": 0})
		with patch.object(journal, "now_ms", return_value=2_090_000):
			self.assertEqual(probe.changed_since(["ToDo"]), {"ToDo": 90_000 - probe.CLOCK_SLACK_MS})

	def test_a_doctype_the_worker_cannot_read_answers_zero_and_a_missing_one_never_changes(self):
		with patch.object(journal, "now_ms", return_value=1_000_000):
			journal.last_changes([])
		frappe.set_user("Guest")
		messages = list(frappe.local.message_log)
		with patch.object(journal, "now_ms", return_value=5_000_000):
			ages = probe.changed_since(["ToDo", "No Such Doctype"])
		self.assertEqual(ages, {"ToDo": 0, "No Such Doctype": 4_000_000 - probe.CLOCK_SLACK_MS})
		self.assertEqual(frappe.local.message_log, messages)

	def test_anything_but_a_list_of_names_asks_nothing(self):
		for junk in ("not json", '{"ToDo": 1}', [1, "", "x" * 200], None):
			self.assertEqual(probe.changed_since(junk), {})
