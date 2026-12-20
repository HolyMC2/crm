# ci: shell-apis
"""Bancos y catálogo de cuentas (Shell D11): worker words, the entry gate, permissions."""

import json
import uuid
from types import SimpleNamespace
from unittest import TestCase, skipIf
from unittest.mock import patch

from crm.bancos_cuadre import agrees, breakdown, difference, feed_run, months_without, natural, pair, to_asset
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
	from frappe.utils import add_days, today

	from crm.api import bancos, bancos_cuadre

	HAS_FRAPPE = True
except ImportError:  # bench-free run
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
			"/crm/bancos/estados",
			"/crm/bancos/estados?vista=balance",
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

	def test_a_company_without_a_currency_reads_the_sites_and_never_a_made_up_peso(self):
		company = frappe.defaults.get_global_default("company") or frappe.get_all("Company", pluck="name")[0]
		currency = frappe.db.get_value("Company", company, "default_currency")
		site = frappe.db.get_default("currency")
		self.addCleanup(frappe.clear_document_cache, "Company", company)
		self.addCleanup(frappe.db.set_value, "Company", company, "default_currency", currency)
		self.addCleanup(frappe.db.set_default, "currency", site)
		frappe.db.set_value("Company", company, "default_currency", None)
		frappe.clear_document_cache("Company", company)
		for default, expected in (("COP", "COP"), (None, None)):
			with self.subTest(default=default):
				frappe.db.set_default("currency", default)
				self.assertEqual(bancos.cuentas(company)["currency"], expected)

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


def bt(name, day, amount):
	return {"name": name, "date": day, "amount": amount}


def gl(name, day, amount, doctype="Payment Entry", matchable=True):
	return {"doctype": doctype, "name": name, "date": day, "amount": amount, "matchable": matchable}


def effects(result):
	return {line["key"]: line["effect"] for line in result["lines"]}


class TestSigns(TestCase):
	def test_a_card_is_owed_whatever_sign_the_bank_uses(self):
		self.assertEqual(to_asset(-6647.69, card=True), -6647.69)
		self.assertEqual(to_asset(6647.69, card=True), -6647.69)
		self.assertEqual(to_asset(4663.09, card=False), 4663.09)
		self.assertIsNone(to_asset(None, card=True))
		self.assertEqual(natural(-6647.69, card=True), 6647.69)
		self.assertEqual(natural(0.0, card=True), 0.0)

	def test_difference_and_agreement(self):
		self.assertEqual(difference(4663.09, -2082.0), 6745.09)
		self.assertIsNone(difference(None, 10))
		self.assertTrue(agrees(difference(100.004, 100)))
		self.assertFalse(agrees(difference(100.02, 100)))
		self.assertFalse(agrees(None))


class TestPairs(TestCase):
	def test_same_amount_closest_dates_first_one_to_one(self):
		bank = [bt("B1", "2026-11-10", -620), bt("B2", "2026-11-11", -620)]
		books = [gl("P1", "2026-11-11", -620), gl("P2", "2026-11-03", -620), gl("P3", "2026-11-25", -620)]
		pairs = pair(bank, books)
		# B1 still reaches P2 (7 days); P3 is out of everyone's window.
		self.assertEqual([(b["name"], g["name"]) for b, g in pairs], [("B1", "P2"), ("B2", "P1")])

	def test_monthly_equal_amounts_pair_month_with_month(self):
		bank = [bt(f"B{m}", f"2026-{m:02d}-05", -9000) for m in (8, 9, 10)]
		books = [gl(f"P{m}", f"2026-{m:02d}-04", -9000) for m in (10, 8, 9)]
		self.assertEqual(
			[(b["name"], g["name"]) for b, g in pair(bank, books)],
			[("B8", "P8"), ("B9", "P9"), ("B10", "P10")],
		)

	def test_outside_the_window_or_another_amount_or_not_matchable_stays_apart(self):
		bank = [bt("B1", "2026-11-10", -620)]
		self.assertEqual(pair(bank, [gl("P1", "2026-11-18", -620)]), [])
		self.assertEqual(pair(bank, [gl("P1", "2026-11-10", -621)]), [])
		self.assertEqual(pair(bank, [gl("P1", "2026-11-10", 620)]), [])
		self.assertEqual(pair(bank, [gl("SI1", "2026-11-10", -620, "Sales Invoice", matchable=False)]), [])

	def test_cents_compare_exactly(self):
		bank = [bt("B1", "2026-11-10", 0.1 + 0.2)]
		self.assertEqual(len(pair(bank, [gl("P1", "2026-11-10", 0.3)])), 1)


class TestMonths(TestCase):
	def test_months_with_no_bank_movement(self):
		self.assertEqual(
			months_without({"2026-09", "2026-11"}, "2026-09-02", "2026-11-16"),
			["2026-10"],
		)
		self.assertEqual(months_without(set(), "2026-12-30", "2027-01-02"), ["2026-12", "2027-01"])
		self.assertEqual(months_without(set(), None, "2026-11-16"), [])


class TestFeedRun(TestCase):
	def test_the_run_starts_after_the_last_empty_month(self):
		# BBVA débito on doco: a March-April statement, nothing May-August, the feed since 2 Sep.
		months = {
			"2026-03": "2026-03-21",
			"2026-04": "2026-04-01",
			"2026-09": "2026-09-02",
			"2026-10": "2026-10-01",
			"2026-11": "2026-11-03",
		}
		run = feed_run(months, "2026-11-16")
		self.assertEqual(run["start"], "2026-09-02")
		self.assertEqual(run["first"], "2026-03-21")
		self.assertEqual(run["holes"], ["2026-05", "2026-06", "2026-07", "2026-08"])
		self.assertFalse(run["behind"])

	def test_a_statement_account_one_month_late_is_not_behind(self):
		run = feed_run({"2026-09": "2026-09-01", "2026-10": "2026-10-02"}, "2026-11-16")
		self.assertEqual(run["start"], "2026-09-01")
		self.assertEqual(run["holes"], ["2026-11"])
		self.assertFalse(run["behind"])

	def test_an_older_last_movement_is_behind(self):
		run = feed_run({"2026-07": "2026-07-03", "2026-08": "2026-08-01"}, "2026-11-16")
		self.assertTrue(run["behind"])
		self.assertEqual(run["holes"], ["2026-09", "2026-10", "2026-11"])
		self.assertTrue(feed_run({"2025-12": "2025-12-01"}, "2026-02-10")["behind"])
		self.assertFalse(feed_run({"2025-12": "2025-12-01"}, "2026-01-10")["behind"])

	def test_no_movements(self):
		self.assertEqual(
			feed_run({}, "2026-11-16"), {"start": None, "first": None, "holes": [], "behind": False}
		)


class TestBreakdown(TestCase):
	def test_the_lines_add_up_to_the_difference(self):
		# Bank: 940 before S; since S B0 -300 (linked to its payment), B1 -200, B2 +900 and a
		# held connection movement +80. Books: 1,000 before S; since S the payment of B0, a
		# supplier payment P1 not linked yet (the same money as B1) and a sale booked here by
		# mistake (P9).
		result = breakdown(
			card=False,
			bank=940.0 - 300.0 - 200.0 + 900.0 + 80.0,
			books=1000.0 - 300.0 - 200.0 + 50.0,
			start="2026-09-02",
			books_before=1000.0,
			bank_total=-300.0 - 200.0 + 900.0,
			pending=[bt("B1", "2026-09-10", -200.0), bt("B2", "2026-09-12", 900.0)],
			book_only=[gl("P1", "2026-09-09", -200.0), gl("P9", "2026-09-20", 50.0, "Journal Entry")],
			conexion=80.0,
			conexion_count=1,
		)
		lines = effects(result)
		self.assertEqual(result["difference"], 870.0)
		self.assertEqual(lines["pares"], 0.0)
		self.assertEqual(lines["solo_banco"], 900.0)
		self.assertEqual(lines["solo_libros"], -50.0)
		self.assertEqual(lines["conexion"], 80.0)
		self.assertEqual(lines["antes"], -60.0)
		self.assertEqual(result["opening"], {"bank": 940.0, "books": 1000.0})
		self.assertNotIn("otros", lines)  # nothing left unexplained
		self.assertEqual(round(sum(lines.values()), 2), result["difference"])
		self.assertEqual([(b["name"], g["name"]) for b, g in result["pairs"]], [("B1", "P1")])
		self.assertEqual([row["name"] for row in result["only_bank"]], ["B2"])
		self.assertEqual([row["name"] for row in result["only_books"]], ["P9"])

	def test_a_card_reads_as_owed(self):
		# Owed 6,647.69 at the bank, nothing in the books, 16 charges and payments since S.
		result = breakdown(
			card=True,
			bank=to_asset(-6647.69, card=True),
			books=0.0,
			start="2026-09-01",
			books_before=0.0,
			bank_total=-9919.36,
			pending=[bt("C1", "2026-09-05", -9919.36)],
		)
		lines = effects(result)
		self.assertEqual(result["bank"], 6647.69)
		self.assertEqual(result["books"], 0.0)
		self.assertEqual(result["difference"], 6647.69)
		self.assertEqual(lines["solo_banco"], 9919.36)  # charges the books do not have: more owed
		# Before S the bank had the card 3,271.67 in favour; the books say nothing was owed.
		self.assertEqual(lines["antes"], -3271.67)
		self.assertEqual(round(sum(lines.values()), 2), result["difference"])

	def test_links_with_another_amount_are_left_as_otros(self):
		# B0 (-300) linked to an entry of -290 on this ledger.
		result = breakdown(
			card=False, bank=700.0, books=710.0, start="2026-09-01", books_before=1000.0, bank_total=-300.0
		)
		lines = effects(result)
		self.assertEqual(lines["otros"], -10.0)
		self.assertNotIn("antes", lines)  # 1000 before S on both sides
		self.assertEqual(round(sum(lines.values()), 2), result["difference"])

	def test_without_a_bank_figure_the_lines_still_show(self):
		result = breakdown(
			card=False,
			books=-27824.49,
			start="2026-10-01",
			pending=[bt("B1", "2026-10-03", 500.0)],
			book_only=[gl("P1", "2026-10-03", 500.0)],
		)
		self.assertIsNone(result["difference"])
		self.assertFalse(result["agrees"])
		self.assertEqual([line["key"] for line in result["lines"]], ["pares"])
		self.assertIsNone(result["opening"])

	def test_an_account_with_no_bank_movements(self):
		result = breakdown(card=False, bank=125556.0, books=125556.0)
		self.assertTrue(result["agrees"])
		self.assertEqual(result["lines"], [])
		self.assertIsNone(result["start"])
		typed = breakdown(card=False, bank=1000.0, books=-27824.49)
		self.assertEqual(effects(typed), {"faltan": 28824.49})

	def test_behind_leaves_the_remainder_as_faltan(self):
		result = breakdown(
			card=False,
			bank=500.0,
			books=100.0,
			start="2026-07-01",
			books_before=0.0,
			bank_total=100.0,
			pending=[bt("B1", "2026-07-02", 60.0)],
			behind=True,
		)
		lines = effects(result)
		self.assertEqual(lines, {"solo_banco": 60.0, "faltan": 340.0})
		self.assertIsNone(result["opening"])
		self.assertEqual(round(sum(lines.values()), 2), result["difference"])


class TestCuadreSite(IntegrationTestCase):
	"""One bank account with an opening, a pair, a bank-only and a books-only movement."""

	def setUp(self):
		if not HAS_FRAPPE:
			self.skipTest("needs a site")
		frappe.set_user("Administrator")
		if not bancos._erpnext():
			self.skipTest("ERPNext is not installed")
		self.company = frappe.db.get_value("Company", {}, "name")
		if not self.company:
			self.skipTest("No company on this site")
		self.abbr = frappe.get_cached_value("Company", self.company, "abbr")
		self.currency = frappe.get_cached_value("Company", self.company, "default_currency")
		tag = uuid.uuid4().hex[:6]
		self.ledger = self._ledger(f"Cuadre {tag}")
		self.other = self._ledger(f"Cuadre otra {tag}")
		bank = "Cuadre Test Bank"
		if not frappe.db.exists("Bank", bank):
			frappe.get_doc({"doctype": "Bank", "bank_name": bank}).insert()
		self.bank_account = (
			frappe.get_doc(
				{
					"doctype": "Bank Account",
					"account_name": f"Cuadre {tag}",
					"bank": bank,
					"account": self.ledger,
					"company": self.company,
					"is_company_account": 1,
				}
			)
			.insert()
			.name
		)
		start = add_days(today(), -5)
		self.start = start
		self.opening = self._je(add_days(start, -1), 1000)  # books before the bank's movements
		self.b1 = self._bt(start, 500, "SPEI RECIBIDO CLIENTE")
		self.je2 = self._je(start, 500)  # the same money as b1, not linked yet
		self.b2 = self._bt(add_days(start, 1), -200, "COMISION MANEJO DE CUENTA")  # only in the bank
		self.je3 = self._je(add_days(start, 2), 50)  # only in the books

	def tearDown(self):
		frappe.set_user("Administrator")

	def _ledger(self, name):
		parent = frappe.db.get_value(
			"Account", {"company": self.company, "is_group": 1, "account_type": "Bank"}, "name"
		) or frappe.db.get_value(
			"Account", {"company": self.company, "is_group": 1, "root_type": "Asset"}, "name"
		)
		return (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": name,
					"parent_account": parent,
					"company": self.company,
					"account_type": "Bank",
					"account_currency": self.currency,
				}
			)
			.insert()
			.name
		)

	def _je(self, date, amount):
		doc = frappe.get_doc(
			{
				"doctype": "Journal Entry",
				"voucher_type": "Journal Entry",
				"company": self.company,
				"posting_date": date,
				"accounts": [
					{"account": self.ledger, "debit_in_account_currency": amount},
					{"account": self.other, "credit_in_account_currency": amount},
				],
			}
		).insert()
		doc.submit()
		return doc.name

	def _bt(self, date, amount, description):
		doc = frappe.get_doc(
			{
				"doctype": "Bank Transaction",
				"company": self.company,
				"bank_account": self.bank_account,
				"date": date,
				"deposit": amount if amount > 0 else 0,
				"withdrawal": -amount if amount < 0 else 0,
				"currency": self.currency,
				"description": description,
			}
		).insert()
		doc.submit()
		return doc.name

	def test_the_difference_splits_into_its_reasons(self):
		# The bank says 1,200: 900 before the first movement, +500, -200.
		answer = bancos_cuadre.cuadre(self.bank_account, saldo_banco="1,200")
		self.assertEqual(answer["bank_source"], "escrito")
		self.assertEqual(answer["bank"], 1200.0)
		self.assertEqual(answer["books"], 1550.0)
		self.assertEqual(answer["difference"], -350.0)
		self.assertEqual(answer["start"], str(self.start))
		effects = {line["key"]: line["effect"] for line in answer["lines"]}
		self.assertEqual(effects, {"pares": 0.0, "solo_banco": -200.0, "solo_libros": -50.0, "antes": -100.0})
		self.assertEqual(answer["opening"], {"bank": 900.0, "books": 1000.0})
		[found] = answer["pairs"]
		self.assertEqual(found["movimiento"]["name"], self.b1)
		self.assertEqual(
			(found["registro"]["doctype"], found["registro"]["name"]), ("Journal Entry", self.je2)
		)
		self.assertTrue(found["ligable"])
		self.assertEqual([row["name"] for row in answer["only_bank"]], [self.b2])
		self.assertEqual([row["name"] for row in answer["only_books"]], [self.je3])

	def test_without_a_bank_figure_the_reasons_still_show(self):
		answer = bancos_cuadre.cuadre(self.bank_account)
		self.assertIsNone(answer["bank"])
		self.assertIsNone(answer["difference"])
		self.assertEqual({line["key"] for line in answer["lines"]}, {"pares", "solo_banco", "solo_libros"})

	def test_a_typed_balance_that_is_not_a_number_is_refused(self):
		with self.assertRaises(frappe.ValidationError):
			bancos_cuadre.cuadre(self.bank_account, saldo_banco="mucho")

	def test_books_without_a_bank_movement(self):
		rows = bancos.movimientos(self.bank_account, vista="libros", filtro="sin_banco")["rows"]
		names = {row["voucher"]["name"] for row in rows}
		self.assertIn(self.je2, names)
		self.assertIn(self.je3, names)
		self.assertNotIn(self.opening, names)  # before the bank's movements: history

	def test_ligar_links_what_the_engine_proposes(self):
		pairs = [
			{"movimiento": self.b1, "doctype": "Journal Entry", "name": self.je2},
			{"movimiento": self.b2, "doctype": "Journal Entry", "name": self.je3},
		]
		answer = bancos_cuadre.ligar(self.bank_account, json.dumps(pairs))
		self.assertNotIn("identificador", json.dumps(answer, ensure_ascii=False))
		# b2 (-200) and je3 (+50) are no pair: no engine proposes it.
		self.assertIn(self.b2, [row["movimiento"] for row in answer["rechazados"]])
		self.assertTrue(all(row["message"] for row in answer["rechazados"]))
		if bancos._contador_module():
			# Contador decides with its own review and period rules; whatever it refuses
			# comes back in words and leaves the movement as it was.
			linked = self.b1 in [row["movimiento"] for row in answer["ligados"]]
			remaining = frappe.db.get_value("Bank Transaction", self.b1, "unallocated_amount")
			self.assertEqual(remaining, 0 if linked else 500)
			return
		self.assertEqual([row["movimiento"] for row in answer["ligados"]], [self.b1])
		self.assertEqual(frappe.db.get_value("Bank Transaction", self.b1, "unallocated_amount"), 0)
		after = bancos_cuadre.cuadre(self.bank_account, saldo_banco="1200")
		self.assertEqual(after["pairs"], [])
		self.assertEqual(after["difference"], -350.0)  # linking moves no money

	def _paid_purchase(self, date, amount, is_return=False, paid=True):
		"""A purchase paid from the account (is_paid): the charge's own record in the books, no Payment Entry; its return puts the money back; unpaid, an open invoice."""
		tag = uuid.uuid4().hex[:6]
		supplier = (
			frappe.get_doc(
				{
					"doctype": "Supplier",
					"supplier_name": f"Cuadre proveedor {tag}",
					"supplier_group": frappe.db.get_value("Supplier Group", {"is_group": 0}, "name"),
				}
			)
			.insert()
			.name
		)
		item = (
			frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": f"CUADRE-SERV-{tag}",
					"item_name": f"Cuadre servicio {tag}",
					"is_stock_item": 0,
					"item_group": frappe.db.get_value("Item Group", {"is_group": 0}, "name"),
					"stock_uom": "Nos",
				}
			)
			.insert()
			.name
		)
		expense = frappe.get_cached_value(
			"Company", self.company, "default_expense_account"
		) or frappe.db.get_value(
			"Account", {"company": self.company, "root_type": "Expense", "is_group": 0}, "name"
		)
		doc = frappe.get_doc(
			{
				"doctype": "Purchase Invoice",
				"company": self.company,
				"supplier": supplier,
				"posting_date": date,
				"set_posting_time": 1,
				"update_stock": 0,
				"currency": self.currency,
				"conversion_rate": 1,
				"disable_rounded_total": 1,
				"is_return": int(is_return),
				"items": [
					{
						"item_code": item,
						"qty": -1 if is_return else 1,
						"rate": amount,
						"expense_account": expense,
					}
				],
				**(
					{
						"is_paid": 1,
						"cash_bank_account": self.ledger,
						"paid_amount": -amount if is_return else amount,
					}
					if paid
					else {}
				),
			}
		).insert()
		doc.submit()
		return doc.name

	def _a_paid_purchase_pairs_with_its_charge_and_links(self):
		date = add_days(self.start, 3)
		purchase = self._paid_purchase(date, 80)
		charge = self._bt(date, -80, "COMPRA CON TARJETA PROVEEDOR")
		answer = bancos_cuadre.cuadre(self.bank_account)
		found = next(row for row in answer["pairs"] if row["movimiento"]["name"] == charge)
		self.assertEqual(
			(found["registro"]["doctype"], found["registro"]["name"]), ("Purchase Invoice", purchase)
		)
		self.assertTrue(found["ligable"])
		self.assertEqual(found["registro"]["word"], "Compra")
		self.assertIn(
			purchase,
			[row["name"] for row in bancos_cuadre.unlinked_entries(self.bank_account) if row["matchable"]],
		)
		# Either engine (Contador where it owns reconciliation, else ERPNext's) proposes and links it.
		proposed = bancos.movimiento(charge)["candidates"]
		self.assertIn(("Purchase Invoice", purchase), [(row["doctype"], row["name"]) for row in proposed])
		linked = bancos_cuadre.ligar(
			self.bank_account, [{"movimiento": charge, "doctype": "Purchase Invoice", "name": purchase}]
		)
		self.assertEqual([row["movimiento"] for row in linked["ligados"]], [charge], linked["rechazados"])
		self.assertEqual(frappe.db.get_value("Bank Transaction", charge, "unallocated_amount"), 0)
		self.assertTrue(frappe.db.get_value("Purchase Invoice", purchase, "clearance_date"))

	def _a_paid_purchase_from_another_account_is_not_a_candidate(self):
		date = add_days(self.start, 3)
		self.ledger, mine = self.other, self.ledger
		try:
			elsewhere = self._paid_purchase(date, 80)
		finally:
			self.ledger = mine
		charge = self._bt(date, -80, "COMPRA CON TARJETA PROVEEDOR")
		detail = bancos.movimiento(charge, "month")
		self.assertNotIn(
			("Purchase Invoice", elsewhere), [(row["doctype"], row["name"]) for row in detail["candidates"]]
		)
		answer = bancos.conciliar(charge, "Purchase Invoice", elsewhere, scope="month")
		self.assertFalse(answer["ok"])
		self.assertEqual(frappe.db.get_value("Bank Transaction", charge, "unallocated_amount"), 80)

	def test_a_paid_purchase_pairs_with_its_charge_and_links(self):
		self._a_paid_purchase_pairs_with_its_charge_and_links()

	def test_a_paid_purchase_from_another_account_is_not_a_candidate(self):
		self._a_paid_purchase_from_another_account_is_not_a_candidate()

	def test_with_erpnexts_engine_a_paid_purchase_links_and_one_from_another_account_does_not(self):
		# A site without Contador's bank review reconciles with ERPNext's own engine.
		with patch.object(bancos, "_contador_module", return_value=None):
			self._a_paid_purchase_pairs_with_its_charge_and_links()
			self._a_paid_purchase_from_another_account_is_not_a_candidate()

	def test_a_paid_purchase_return_offers_ligar_only_where_the_engine_proposes_it(self):
		date = add_days(self.start, 3)
		refund = self._paid_purchase(date, 70, is_return=True)
		deposit = self._bt(date, 70, "DEVOLUCION PROVEEDOR")

		def state():
			answer = bancos_cuadre.cuadre(self.bank_account)
			paired = {
				row["movimiento"]["name"]: (
					row["registro"]["doctype"],
					row["registro"]["name"],
					row["ligable"],
				)
				for row in answer["pairs"]
			}
			books = [row["name"] for row in answer["only_books"]]
			ready = [
				row["name"] for row in bancos_cuadre.unlinked_entries(self.bank_account) if row["matchable"]
			]
			return paired.get(deposit), refund in books, refund in ready

		# ERPNext's engine proposes a paid purchase only for a charge: Cuadre offers no «Ligar» for the refund
		# (it stays apart, in the books only) and Doco's Por explicar does not count it as ready.
		with patch.object(bancos, "_contador_module", return_value=None):
			self.assertEqual(state(), (None, True, False))
		if not bancos._contador_module():
			return
		# Contador pairs the return with the refund and links it.
		self.assertEqual(state(), (("Purchase Invoice", refund, True), False, True))
		linked = bancos_cuadre.ligar(
			self.bank_account, [{"movimiento": deposit, "doctype": "Purchase Invoice", "name": refund}]
		)
		self.assertEqual([row["movimiento"] for row in linked["ligados"]], [deposit], linked["rechazados"])
		self.assertEqual(frappe.db.get_value("Bank Transaction", deposit, "unallocated_amount"), 0)

	def test_an_older_contador_without_its_own_list_links_only_payments_and_journal_entries(self):
		older = SimpleNamespace()
		self.assertEqual(bancos._matchable(older), ("Payment Entry", "Journal Entry"))
		entries = [("Journal Entry", "JE-1", 10.0), ("Purchase Invoice", "PINV-1", -10.0)]
		self.assertEqual(bancos._linkable(self.ledger, entries, older), {("Journal Entry", "JE-1")})

	def test_request_ids_are_stable_and_in_contadors_shape(self):
		first = bancos_cuadre._request_id("ACC-BTN-2026-00437", "Payment Entry", "ACC-PAY-2026-00182")
		self.assertEqual(
			first, bancos_cuadre._request_id("ACC-BTN-2026-00437", "Payment Entry", "ACC-PAY-2026-00182")
		)
		self.assertRegex(first, r"^[A-Za-z0-9-]{8,64}$")

	def test_a_link_lost_with_the_transaction_reads_as_refused(self):
		# The engine rolled the whole transaction back (a deadlock): what this call linked
		# before is gone too, so nothing reads as linked.
		from unittest.mock import patch

		pairs = [
			{"movimiento": self.b1, "doctype": "Journal Entry", "name": self.je2},
			{"movimiento": self.b2, "doctype": "Journal Entry", "name": self.je3},
		]
		answers = iter([{"ok": True, "state": "Reconciled"}, {"ok": False, "message": "cambió"}])
		detail = {"can": {"conciliar": True}, "scope": "near"}

		def movimiento(name):
			wanted = self.je2 if name == self.b1 else self.je3
			return {**detail, "candidates": [{"doctype": "Journal Entry", "name": wanted}]}

		def rollback(save_point=None, **kwargs):
			if save_point:
				raise RuntimeError("(1305, SAVEPOINT does not exist)")

		with (
			patch.object(bancos, "movimiento", movimiento),
			patch.object(bancos, "conciliar", lambda *a, **k: next(answers)),
			patch.object(frappe.db, "rollback", rollback),
		):
			answer = bancos_cuadre.ligar(self.bank_account, pairs)
		self.assertEqual(answer["ligados"], [])
		self.assertTrue(answer["perdido"])
		self.assertEqual(
			sorted(row["movimiento"] for row in answer["rechazados"]), sorted([self.b1, self.b2])
		)

	def test_the_sheets_undo_and_draft_answer_the_movement(self):
		"""With the sheet's scope «Deshacer» and «Registrar pago» answer the movement, so the sheet reads nothing after them; doco's callers send none."""
		with patch.object(bancos, "_contador_module", return_value=None):
			self.assertTrue(bancos.conciliar(self.b1, "Journal Entry", self.je2)["ok"])
			undone = bancos.deshacer(self.b1, "Journal Entry", self.je2, scope="near")
			self.assertEqual((undone["ok"], undone["state"], undone["remaining"]), (True, "pendiente", 500.0))
			detail = undone["detail"]
			self.assertEqual(
				(
					detail["movement"]["name"],
					detail["movement"]["remaining"],
					detail["matches"],
					detail["scope"],
				),
				(self.b1, 500.0, [], "near"),
			)
			self.assertIn(
				("Journal Entry", self.je2), [(row["doctype"], row["name"]) for row in detail["candidates"]]
			)
			# a retry after a lost answer: refused, and the movement it answers shows the undo done
			again = bancos.deshacer(self.b1, "Journal Entry", self.je2, scope="near")
			self.assertEqual((again["ok"], again["detail"]["matches"]), (False, []))
			self.assertNotIn("detail", bancos.deshacer(self.b1, "Journal Entry", self.je2))

			date = add_days(self.start, 3)
			invoice = self._paid_purchase(date, 80, paid=False)
			charge = self._bt(date, -80, "PAGO A PROVEEDOR")
			made = bancos.crear_pago(charge, "Purchase Invoice", invoice, scope="near")
			self.assertEqual(made["doctype"], "Payment Entry")
			self.assertEqual([row["name"] for row in made["detail"]["drafts"]], [made["name"]])
			self.assertEqual(made["detail"]["invoices"], [])
			self.assertEqual(made["detail"]["movement"]["remaining"], 80.0)
			with self.assertRaises(frappe.ValidationError):
				bancos.crear_pago(charge, "Purchase Invoice", invoice, scope="near")
			# confirming answers the reach the sheet asked for, not always the near one
			confirmed = bancos.confirmar_pago(charge, made["name"], scope="month")
			self.assertEqual((confirmed["scope"], confirmed["drafts"]), ("month", []))

	def test_a_pair_from_another_account_is_refused(self):
		answer = bancos_cuadre.ligar(
			self.bank_account,
			[{"movimiento": "ACC-BTN-NO-EXISTE", "doctype": "Journal Entry", "name": self.je2}],
		)
		self.assertEqual(answer["ligados"], [])
		self.assertEqual(answer["rechazados"][0]["movimiento"], "ACC-BTN-NO-EXISTE")

	def test_a_worker_without_accounting_roles_is_refused(self):
		user = "cuadre-sin-roles@example.com"
		if not frappe.db.exists("User", user):
			frappe.get_doc(
				{"doctype": "User", "email": user, "first_name": "Sin roles", "send_welcome_email": 0}
			).insert(ignore_permissions=True)
		frappe.set_user(user)
		with self.assertRaises(frappe.PermissionError):
			bancos_cuadre.cuadre(self.bank_account)
		with self.assertRaises(frappe.PermissionError):
			bancos_cuadre.ligar(self.bank_account, "[]")

	def test_bancos_conflict_retry_and_cuadre_lock_conflict_recovery(self):
		attempts = []
		rollbacks = []

		def flaky():
			attempts.append(1)
			if len(attempts) == 1:
				raise RuntimeError(1020, "Record has changed since last read")
			return {"ok": True}

		with patch.object(frappe.db, "rollback", side_effect=lambda *a, **k: rollbacks.append(1)):
			self.assertEqual(bancos._retry_on_conflict(flaky), {"ok": True})
		self.assertEqual(len(attempts), 2)
		self.assertEqual(len(rollbacks), 1)

		pairs = [{"movimiento": self.b1, "doctype": "Journal Entry", "name": self.je2}]
		detail = {
			"can": {"conciliar": True},
			"scope": "near",
			"candidates": [{"doctype": "Journal Entry", "name": self.je2}],
		}

		def fail_lock(*args, **kwargs):
			raise RuntimeError(1020, "Record has changed since last read")

		with (
			patch.object(bancos, "movimiento", lambda name: detail),
			patch.object(bancos, "conciliar", fail_lock),
		):
			answer = bancos_cuadre.ligar(self.bank_account, pairs)
		self.assertEqual(answer["ligados"], [])
		self.assertTrue(answer["perdido"])
		self.assertEqual([row["movimiento"] for row in answer["rechazados"]], [self.b1])

	def test_open_invoices_enforces_exact_currency_equality(self):
		"""BB-P0-5: _open_invoices never proposes a foreign-currency invoice for a company-currency movement."""
		foreign = "USD" if self.currency != "USD" else "EUR"
		if not frappe.db.exists("Currency", foreign):
			frappe.get_doc({"doctype": "Currency", "currency_name": foreign, "enabled": 1}).insert(
				ignore_permissions=True
			)
		elif not frappe.db.get_value("Currency", foreign, "enabled"):
			frappe.db.set_value("Currency", foreign, "enabled", 1)

		tag = uuid.uuid4().hex[:6]
		parent_liab = frappe.db.get_value(
			"Account", {"company": self.company, "is_group": 1, "root_type": "Liability"}, "name"
		)
		payable_fx = (
			frappe.get_doc(
				{
					"doctype": "Account",
					"account_name": f"Payable FX {tag}",
					"parent_account": parent_liab,
					"company": self.company,
					"root_type": "Liability",
					"account_type": "Payable",
					"account_currency": foreign,
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		supplier_fx = (
			frappe.get_doc(
				{
					"doctype": "Supplier",
					"supplier_name": f"Prov FX {tag}",
					"supplier_group": frappe.db.get_value("Supplier Group", {"is_group": 0}, "name"),
					"default_currency": foreign,
					"accounts": [{"company": self.company, "account": payable_fx}],
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		item = (
			frappe.get_doc(
				{
					"doctype": "Item",
					"item_code": f"FX-SERV-{tag}",
					"item_name": f"FX servicio {tag}",
					"is_stock_item": 0,
					"item_group": frappe.db.get_value("Item Group", {"is_group": 0}, "name"),
					"stock_uom": "Nos",
				}
			)
			.insert(ignore_permissions=True)
			.name
		)
		expense = frappe.get_cached_value(
			"Company", self.company, "default_expense_account"
		) or frappe.db.get_value(
			"Account", {"company": self.company, "root_type": "Expense", "is_group": 0}, "name"
		)
		date = add_days(self.start, 3)
		fx_inv = frappe.get_doc(
			{
				"doctype": "Purchase Invoice",
				"company": self.company,
				"supplier": supplier_fx,
				"posting_date": date,
				"set_posting_time": 1,
				"currency": foreign,
				"conversion_rate": 20.0,
				"disable_rounded_total": 1,
				"items": [{"item_code": item, "qty": 1, "rate": 123, "expense_account": expense}],
			}
		).insert(ignore_permissions=True)
		fx_inv.submit()
		mxn_inv = self._paid_purchase(date, 123, paid=False)

		charge = frappe.get_doc("Bank Transaction", self._bt(date, -123, "CARGO PROVEEDOR"))
		found = [row["name"] for row in bancos._open_invoices(charge, 123.0)]
		self.assertNotIn(fx_inv.name, found)
		self.assertIn(mxn_inv, found)

	def test_to_the_cent_multi_currency_guard(self):
		"""BB-P0-5: _to_the_cent never overwrites base_paid_amount/base_received_amount 1:1 on multi-currency PEs."""
		foreign = "USD" if self.currency != "USD" else "EUR"

		class _FakePE(frappe._dict):
			def __init__(self, **kw):
				super().__init__(**kw)
				self.deductions = []

			def append(self, field, row):
				self.deductions.append(row)

		# Case 1: paid_from != paid_to (MXN vs USD)
		pe_cross = _FakePE(
			company=self.company,
			payment_type="Pay",
			paid_from_account_currency=self.currency,
			paid_to_account_currency=foreign,
			paid_amount=100.0,
			received_amount=5.0,
			base_paid_amount=100.0,
			base_received_amount=100.0,
		)
		bancos._to_the_cent(pe_cross, 100.4)
		self.assertEqual(pe_cross.paid_amount, 100.0)
		self.assertEqual(pe_cross.base_paid_amount, 100.0)
		self.assertEqual(pe_cross.base_received_amount, 100.0)
		self.assertEqual(pe_cross.deductions, [])

		# Case 2: both foreign currency (USD == USD != company_currency MXN)
		pe_foreign = _FakePE(
			company=self.company,
			payment_type="Pay",
			paid_from_account_currency=foreign,
			paid_to_account_currency=foreign,
			paid_amount=100.0,
			received_amount=100.0,
			base_paid_amount=2000.0,
			base_received_amount=2000.0,
		)
		bancos._to_the_cent(pe_foreign, 100.4)
		self.assertEqual(pe_foreign.paid_amount, 100.0)
		self.assertEqual(pe_foreign.base_paid_amount, 2000.0)
		self.assertEqual(pe_foreign.base_received_amount, 2000.0)
		self.assertEqual(pe_foreign.deductions, [])

		# Case 3: single company currency (MXN == MXN == company_currency) -> allowed
		pe_local = _FakePE(
			company=self.company,
			payment_type="Pay",
			paid_from_account_currency=self.currency,
			paid_to_account_currency=self.currency,
			paid_amount=100.0,
			received_amount=100.0,
			base_paid_amount=100.0,
			base_received_amount=100.0,
		)
		with patch.object(
			frappe,
			"get_cached_value",
			side_effect=lambda dt, name, field, *a, **k: (
				("Round Off - T", "Main - T")
				if isinstance(field, list)
				else (self.currency if field == "default_currency" else "Main - T")
			),
		):
			bancos._to_the_cent(pe_local, 100.4)
		self.assertEqual(pe_local.paid_amount, 100.4)
		self.assertEqual(pe_local.base_paid_amount, 100.4)
		self.assertEqual(len(pe_local.deductions), 1)
		self.assertEqual(pe_local.deductions[0]["amount"], 0.4)

	def test_book_since_keeps_partially_allocated_voucher_residual(self):
		"""BB-P1-3: _book_since filters by residual (|GL| - SUM(allocated)) >= 0.005 instead of dropping partially allocated vouchers."""
		date = add_days(self.start, 2)
		# Deposit JE of +600 partially allocated by a 250 Bank Transaction -> residual +350
		partial_dep_je = self._je(date, 600)
		bt_part1 = self._bt(date, 250, "ABONO PARCIAL 1")
		frappe.get_doc(
			{
				"doctype": "Bank Transaction Payments",
				"parent": bt_part1,
				"parenttype": "Bank Transaction",
				"parentfield": "payment_entries",
				"payment_document": "Journal Entry",
				"payment_entry": partial_dep_je,
				"allocated_amount": 250,
			}
		).db_insert()

		# Withdrawal JE of -500 partially allocated by a 200 Bank Transaction -> residual -300
		partial_wd_je = frappe.get_doc(
			{
				"doctype": "Journal Entry",
				"voucher_type": "Journal Entry",
				"company": self.company,
				"posting_date": date,
				"accounts": [
					{"account": self.other, "debit_in_account_currency": 500},
					{"account": self.ledger, "credit_in_account_currency": 500},
				],
			}
		).insert()
		partial_wd_je.submit()
		bt_wd1 = self._bt(date, -200, "CARGO PARCIAL 1")
		frappe.get_doc(
			{
				"doctype": "Bank Transaction Payments",
				"parent": bt_wd1,
				"parenttype": "Bank Transaction",
				"parentfield": "payment_entries",
				"payment_document": "Journal Entry",
				"payment_entry": partial_wd_je.name,
				"allocated_amount": 200,
			}
		).db_insert()

		entries = {
			row["name"]: row
			for row in bancos_cuadre._book_since(self.ledger, self.bank_account, self.start, today())
		}
		self.assertIn(partial_dep_je, entries)
		self.assertEqual(entries[partial_dep_je]["amount"], 350.0)
		self.assertIn(partial_wd_je.name, entries)
		self.assertEqual(entries[partial_wd_je.name]["amount"], -300.0)

		# Once the remaining 350 is allocated, the voucher disappears from _book_since
		bt_part2 = self._bt(date, 350, "ABONO PARCIAL 2")
		frappe.get_doc(
			{
				"doctype": "Bank Transaction Payments",
				"parent": bt_part2,
				"parenttype": "Bank Transaction",
				"parentfield": "payment_entries",
				"payment_document": "Journal Entry",
				"payment_entry": partial_dep_je,
				"allocated_amount": 350,
			}
		).db_insert()
		entries_after = {
			row["name"]: row
			for row in bancos_cuadre._book_since(self.ledger, self.bank_account, self.start, today())
		}
		self.assertNotIn(partial_dep_je, entries_after)
		self.assertIn(partial_wd_je.name, entries_after)
