# ci: shell-apis
"""Bancos y catálogo de cuentas (Shell D11): worker words, the entry gate, permissions."""

from types import SimpleNamespace
from unittest import TestCase, skipIf
from unittest.mock import patch

from crm.bancos_routes import is_bancos_path
from crm.bancos_words import (
	RETIRED_DETAIL,
	account_display,
	connection_detail,
	connection_kind,
	connection_name,
	connection_state,
	last4,
	movement_words,
	natural_sign,
	parse_amount,
	reference_key,
	root_word,
	voucher_word,
)

try:
	import frappe
	from frappe.tests import IntegrationTestCase

	from crm.api import bancos

	HAS_FRAPPE = True
except ImportError:  # bench-free run: only the words and path tests
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase


class TestBancosWords(TestCase):
	def test_statement_lines_read_as_a_bank_app(self):
		self.assertEqual(
			movement_words("SPEI RECIBIDOMERCADO PAGO | liquidación 17/ABR | corte 2026-04-20", None, 190),
			{"title": "Transferencia recibida", "detail": "Mercado Pago"},
		)
		self.assertEqual(
			movement_words("COMISION MANEJO DE CUENTA", None, -150),
			{"title": "Comisión del banco", "detail": "Manejo de Cuenta"},  # «DE» stays small
		)
		self.assertEqual(
			movement_words("PAGO REFERENCIADO SAT", None, -900)["title"],
			"Pago al SAT",
		)

	def test_party_leads_and_kind_follows(self):
		self.assertEqual(
			movement_words("SPEI ENVIADO ACME", "Acme Distribuidora", -775),
			{"title": "Acme Distribuidora", "detail": "Transferencia enviada"},
		)
		self.assertEqual(movement_words("", "Acme", 10)["detail"], "Entrada")

	def test_unknown_or_empty_lines(self):
		self.assertEqual(movement_words("ABONO VARIOS", None, 5), {"title": "Abono Varios", "detail": ""})
		self.assertEqual(movement_words("", None, -5), {"title": "Salida", "detail": ""})
		self.assertEqual(movement_words(None, None, 5), {"title": "Entrada", "detail": ""})

	def test_last4_and_display(self):
		self.assertEqual(last4("012180001234569775"), "9775")
		self.assertEqual(last4("**** 3697"), "3697")
		self.assertEqual(last4(None), "")
		self.assertEqual(account_display("BBVA Debito - GD", "GD"), "BBVA Debito")
		self.assertEqual(account_display("Bancos - GDX", "GD"), "Bancos - GDX")
		self.assertEqual(
			account_display("UTILIZACIÓN DE FONDOS (ACTIVOS) - GD", "GD"), "Utilización de fondos (activos)"
		)
		self.assertEqual(account_display("IVA ACREDITABLE - GD", "GD"), "IVA acreditable")
		self.assertEqual(account_display("Mercado Pago Débito"), "Mercado Pago Débito")

	def test_signs_roots_and_vouchers(self):
		self.assertEqual(natural_sign("Asset"), 1)
		self.assertEqual(natural_sign("Expense"), 1)
		self.assertEqual(natural_sign("Liability"), -1)
		self.assertEqual(natural_sign("Income"), -1)
		self.assertEqual(root_word("Equity"), "Capital")
		self.assertEqual(root_word(None), "")
		self.assertEqual(voucher_word("Payment Entry", "Receive"), "Cobro")
		self.assertEqual(voucher_word("Payment Entry", "Pay"), "Pago")
		self.assertEqual(voucher_word("Journal Entry"), "Póliza")
		self.assertEqual(voucher_word("Something Else"), "Documento")

	def test_references_and_amounts(self):
		self.assertEqual(reference_key("0118-220827"), reference_key("118220827"))
		self.assertEqual(parse_amount("$1,500"), 1500.0)
		self.assertEqual(parse_amount("-775.50"), 775.5)
		self.assertEqual(parse_amount("−190"), 190.0)
		self.assertIsNone(parse_amount("0118220827"))
		self.assertIsNone(parse_amount("Mercado Pago"))
		self.assertIsNone(parse_amount(""))


class TestConnectionWords(TestCase):
	"""A bank login reads as its state and the one step that settles it."""

	def test_each_state_names_its_step(self):
		cases = {
			("Connected", False): ("Conectada", "ok", "sync"),
			("Connected", True): ("Conectada", "ok", "code"),  # asks a code on every sync
			("Waiting for code", False): ("Pide un código", "needs", "code"),
			("Needs attention", False): ("Hay que reconectar", "needs", "reconnect"),
			("Error", False): ("No se pudo sincronizar", "needs", "sync"),
			("Institution unavailable", False): ("El banco no responde", "wait", None),
			("Connecting", False): ("Conectando", "busy", None),
			("Retired", False): ("Ya no se puede conectar", "needs", "disconnect"),
			("Disconnected", False): ("Desconectada", "off", "connect"),
		}
		for (status, twofa), (word, tone, step) in cases.items():
			with self.subTest(status=status, twofa=twofa):
				self.assertEqual(connection_state(status, twofa), {"word": word, "tone": tone, "step": step})

	def test_a_login_of_a_connector_that_is_off_is_history_with_no_step(self):
		for status in (
			"Connected",
			"Needs attention",
			"Waiting for code",
			"Error",
			"Disconnected",
			"Retired",
		):
			with self.subTest(status=status):
				self.assertEqual(
					connection_state(status, True, live=False),
					{"word": "Ya no se sincroniza", "tone": "off", "step": None},
				)

	def test_an_unknown_state_waits_instead_of_offering_a_step(self):
		self.assertEqual(connection_state(None)["step"], None)
		self.assertEqual(connection_state("Something new")["tone"], "busy")

	def test_the_hero_detail_does_not_repeat_the_state(self):
		ok = "Conectada. Los movimientos nuevos llegan solos cada día."
		self.assertEqual(
			connection_detail("Connected", ok, "Conectada"), "Los movimientos nuevos llegan solos cada día."
		)
		self.assertEqual(
			connection_detail("Connected", "Conectada, pero sin cuentas.", "Conectada"),
			"Conectada, pero sin cuentas.",
		)
		self.assertEqual(connection_detail("Connected", ok, "Conectada", is_twofa=True), "")
		refused = "La institución rechazó el acceso."
		self.assertEqual(connection_detail("Needs attention", refused, "Hay que reconectar"), refused)
		kept = "Desconectada. Los movimientos descargados y sus documentos se conservan."
		self.assertEqual(
			connection_detail("Disconnected", kept, "Desconectada"),
			"Los movimientos descargados y sus documentos se conservan.",
		)
		asked = "La institución pidió un código de un solo uso. Abre Reconectar y escríbelo."
		self.assertEqual(
			connection_detail("Waiting for code", asked, "Pide un código"),
			"La institución pidió un código de un solo uso.",
		)

	def test_kinds_in_words(self):
		self.assertEqual(connection_kind("Tax"), "SAT")
		self.assertEqual(connection_kind("Wallet"), "Monedero")
		self.assertEqual(connection_kind(None), "Institución")

	def test_login_names_by_bank_and_user(self):
		self.assertEqual(connection_name("Acme Bank · t**t", "t**t"), ("Acme Bank", "usuario t**t"))
		self.assertEqual(
			connection_name("SAT · EKU9003173C9", "EKU9003173C9", kind="Tax"), ("SAT", "RFC EKU9003173C9")
		)
		# A title the connector built without the user, or none at all.
		self.assertEqual(connection_name("BBVA", ""), ("BBVA", ""))
		self.assertEqual(connection_name("", "a**a", "Bank"), ("Banco", "usuario a**a"))
		self.assertEqual(connection_name("", "", kind="Wallet"), ("Monedero", ""))


class TestBancosPaths(TestCase):
	def test_gate_accepts_bancos_pages(self):
		for path in (
			"/crm/bancos",
			"/crm/bancos/",
			"/crm/bancos/cuenta/BBVA%20Debito%20-%20BBVA%20Mexico",
			"/crm/bancos/conexion/6aef85a1317ff811d1205171",
			"/crm/bancos/catalogo",
			"/crm/bancos/catalogo/Bancos%20-%20GD",
			"/crm/bancos/balanza",
			"/crm/bancos/balanza?periodo=mes",
			"/crm/bancos/deudas",
			"/crm/bancos/a-donde-va",
			"/crm/bancos/colchon",
			"/crm/bancos/por-explicar",
		):
			with self.subTest(path=path):
				self.assertTrue(is_bancos_path(path))

	def test_gate_rejects_other_and_external_paths(self):
		for path in (
			"/crm",
			"/crm/bancosx",
			"/crm/bancos/cuenta",
			"/crm/bancos/cuenta/a/b",
			"/crm/bancos/conexion",
			"/crm/bancos/conexion/a/b",
			"/crm/bancos/catalogo/a/b",
			"//evil.invalid/crm/bancos",
			"https://evil.invalid/crm/bancos",
			"/crm/bancos\\evil",
			None,
		):
			with self.subTest(path=path):
				self.assertFalse(is_bancos_path(path))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestSyncfyRetired(TestCase):
	"""Syncfy retired: off, the logins it left stay readable as history and nothing acts on them."""

	def config(self, on):
		return SimpleNamespace(is_enabled=lambda: on, environment=lambda: "Production")

	def test_off_with_history_keeps_it_readable(self):
		with (
			patch.object(bancos, "_syncfy_config", return_value=self.config(False)),
			patch.object(bancos, "_may", return_value=True),
			patch.object(frappe.db, "exists", return_value=True),
		):
			self.assertIsNone(bancos._syncfy_environment())
			self.assertTrue(bancos._syncfy_readable())

	def test_off_without_history_or_without_the_role_shows_nothing(self):
		with patch.object(bancos, "_syncfy_config", return_value=self.config(False)):
			with (
				patch.object(bancos, "_may", return_value=True),
				patch.object(frappe.db, "exists", return_value=False),
			):
				self.assertFalse(bancos._syncfy_readable())
			with (
				patch.object(bancos, "_may", return_value=False),
				patch.object(frappe.db, "exists", return_value=True),
			):
				self.assertFalse(bancos._syncfy_readable())
		with patch.object(bancos, "_syncfy_config", return_value=None):
			self.assertFalse(bancos._syncfy_readable())

	def test_off_the_stale_bank_balance_is_not_used(self):
		with patch.object(bancos, "_syncfy_config", return_value=self.config(False)):
			self.assertEqual(bancos._bank_side_balances(["BBVA Debito - X"]), {})

	def test_a_login_read_while_off_carries_no_step_cool_down_or_code(self):
		row = frappe._dict(
			name="SYF-1",
			title="BBVA · a**a",
			institution=None,
			kind="Bank",
			status="Needs attention",
			status_message="Reconnect",
			is_twofa=1,
			can_sync=0,
			dt_ready="2026-12-01 10:00:00",
			dt_refresh=None,
			last_pulled_at=None,
			fiscal_lane=0,
			company="X",
			username_masked="a**a",
		)
		out = bancos._connection_row(row, live=False)
		self.assertEqual((out["word"], out["tone"], out["step"]), ("Ya no se sincroniza", "off", None))
		self.assertEqual(out["detail"], RETIRED_DETAIL)
		self.assertEqual((out["asks_code"], out["ready_at"]), (False, ""))
		self.assertNotIn("credential", out)


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestBancosAccess(IntegrationTestCase):
	"""Frappe permissions are the wall: a worker without accounting roles is refused."""

	USER = "bancos-sin-roles@example.com"

	def setUp(self):
		frappe.set_user("Administrator")
		if not bancos._erpnext():
			self.skipTest("ERPNext is not installed")
		if not frappe.db.exists("User", self.USER):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": self.USER,
					"first_name": "Sin roles",
					"send_welcome_email": 0,
				}
			).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.set_user("Administrator")

	def test_manager_sees_the_module(self):
		answer = bancos.get_capabilities()
		self.assertTrue(answer["enabled"])
		self.assertTrue(answer["capabilities"]["bancos"])
		self.assertTrue(answer["capabilities"]["catalogo"])

	def test_worker_without_roles_is_refused(self):
		frappe.set_user(self.USER)
		answer = bancos.get_capabilities()
		self.assertFalse(answer["enabled"])
		self.assertTrue(answer["reason"])
		self.assertFalse(bancos.check_bancos_permission())
		with self.assertRaises(frappe.PermissionError):
			bancos.cuentas()
		with self.assertRaises(frappe.PermissionError):
			bancos.catalogo()

	def test_a_manager_the_owner_keeps_the_money_from_is_refused(self):
		"""Equipo «Ve el dinero del negocio» off closes Bancos on every endpoint, whatever the roles."""
		from crm.api import money

		with patch.object(money, "hidden", return_value=True):
			answer = bancos.get_capabilities()
			self.assertFalse(answer["enabled"])
			self.assertEqual(answer["reason"], money.reason())
			self.assertEqual(answer["capabilities"], {})
			with self.assertRaises(frappe.PermissionError):
				bancos.cuentas()
		self.assertTrue(bancos.get_capabilities()["enabled"])

	def test_seller_reading_account_names_is_still_refused(self):
		"""ERPNext lets a Sales User read Account (pickers); that alone does not open Bancos."""
		user = frappe.get_doc("User", self.USER)
		user.add_roles("Sales User")
		try:
			frappe.set_user(self.USER)
			answer = bancos.get_capabilities()
			self.assertFalse(answer["capabilities"]["catalogo"])
			self.assertEqual(answer["enabled"], answer["capabilities"]["bancos"])
		finally:
			frappe.set_user("Administrator")
			user.remove_roles("Sales User")

	def test_catalogo_lists_roots_of_a_company(self):
		company = frappe.db.get_value("Company", {}, "name")
		if not company:
			self.skipTest("No company on this site")
		answer = bancos.catalogo(company=company)
		self.assertIsInstance(answer, dict)
