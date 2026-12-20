"""Hoy «Tratos sin seguimiento»: my open deals with no next step, in the one Hoy read."""

import datetime
import json
from contextlib import ExitStack
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, getdate, now_datetime, nowdate

from crm import handover, morning
from crm.api import handover as handover_api
from crm.api import hoy, resultados
from crm.api import morning as morning_api
from crm.tests.test_deals import DealsListTestCase, terminal_status


class TestHoyFollowUp(DealsListTestCase):
	def seller(self) -> str:
		user = self.make_user("Sales User")
		frappe.set_user(user)
		return user

	def own(self, user, **values) -> str:
		frappe.set_user("Administrator")
		name = self.make_deal(**values)
		frappe.db.set_value("CRM Deal", name, "deal_owner", user, update_modified=False)
		return name

	def test_lists_my_open_deals_without_a_next_step_only(self):
		user = self.make_user("Sales User")
		missing = self.own(user)
		self.own(user, next_activity_task="CRM-TASK-not-checked", next_activity_at="2099-01-01 10:00:00")
		self.own(user, status=terminal_status("Won"))
		someone_else = self.make_deal()  # Administrator's, without a next step
		frappe.set_user(user)

		section = hoy._follow_up()

		self.assertTrue(section["available"])
		self.assertEqual(section["count"], {"value": 1, "capped": False})
		self.assertEqual([row["name"] for row in section["rows"]], [missing])
		self.assertNotIn(someone_else, [row["name"] for row in section["rows"]])
		self.assertTrue(section["rows"][0]["title"])

	def test_count_is_capped_and_rows_are_limited(self):
		user = self.make_user("Sales User")
		for _ in range(hoy.FOLLOW_UP_LIMIT + 2):
			self.own(user)
		frappe.set_user(user)
		with patch.object(hoy, "FOLLOW_UP_CAP", hoy.FOLLOW_UP_LIMIT + 1):
			section = hoy._follow_up()
		self.assertEqual(section["count"], {"value": hoy.FOLLOW_UP_LIMIT + 1, "capped": True})
		self.assertEqual(len(section["rows"]), hoy.FOLLOW_UP_LIMIT)

	def test_no_section_for_someone_who_owns_no_open_deal(self):
		self.seller()
		self.assertEqual(hoy._follow_up(), {"available": False, "reason": None})

	def test_page_carries_the_section_and_a_failure_never_sinks_hoy(self):
		user = self.make_user("Sales User")
		self.own(user)
		frappe.set_user(user)
		with patch.object(hoy, "check_hoy_permission", return_value=True):
			self.assertTrue(hoy.page()["seguimiento"]["available"])
			with patch.object(hoy, "_follow_up", side_effect=RuntimeError("boom")):
				page = hoy.page(fresh=1)
		self.assertEqual(page["seguimiento"], {"available": False, "failed": True})
		self.assertIn("avisos", page)


class TestHoyTeamOverdue(DealsListTestCase):
	def overdue(self, owner):
		from frappe.utils import add_days, nowdate

		frappe.set_user("Administrator")
		name = self.make_deal(
			next_activity_task="CRM-TASK-not-checked", next_activity_at=f"{add_days(nowdate(), -2)} 10:00:00"
		)
		frappe.db.set_value("CRM Deal", name, "deal_owner", owner, update_modified=False)
		return name

	def test_managers_see_overdue_steps_per_owner(self):
		seller = self.make_user("Sales User")
		self.overdue(seller)
		self.overdue(seller)
		self.overdue(None)
		self.make_deal(next_activity_task="CRM-TASK-x", next_activity_at="2099-01-01 10:00:00")
		frappe.set_user(self.make_user("Sales Manager"))
		section = hoy._team_overdue()
		self.assertTrue(section["available"])
		mine = {row["owner"]: row["count"] for row in section["rows"]}
		self.assertEqual(mine.get(seller), 2)
		self.assertGreaterEqual(mine.get(""), 1)

	def test_sellers_do_not_get_the_team_section(self):
		frappe.set_user(self.make_user("Sales User"))
		self.assertEqual(hoy._team_overdue(), {"available": False, "reason": None})


CARD_PATH = "crm.tests.test_hoy.ventas"

CREDIT_PATH = "crm.tests.test_hoy.credito"

ANSWER = {}


def ventas(ctx):
	"""A stand-in Ventas provider: records the query it was asked and answers ANSWER."""
	ANSWER["ctx"] = ctx
	if "raise" in ANSWER:
		raise ANSWER["raise"]
	return dict(ANSWER["card"]) if ANSWER.get("card") is not None else None


def credito(ctx):
	"""A stand-in Credito provider answering ANSWER["credit"]."""
	ANSWER["credit_ctx"] = ctx
	return dict(ANSWER["credit"]) if ANSWER.get("credit") is not None else None


CARD = {
	"label": "Sales",
	"format": "money",
	"value": 1520.5,
	"prev": 980.0,
	"delta_pct": 55.2,
	"facts": [
		{"label": "Without VAT", "value": 1310.78, "format": "money"},
		{"label": "Tickets", "value": 12, "format": "count"},
	],
	"attention": {"label": "1 cancelled · $200.00", "drill": {"path": "/crm/resultados/documentos"}},
	"drill": {"label": "See sales", "path": "/crm/resultados/documentos", "query": {"periodo": "hoy"}},
}

# Resultados counts a Payjoy phone at 3510 (469 down + 3041 Payjoy pays later);
# the tickets charged 2654.
SPLIT = {
	**CARD,
	"value": 5695.0,
	"prev": 4280.0,
	"charged": {
		"value": 2654.0,
		"prev": 4280.0,
		"facts": [
			{"label": "Without VAT", "value": 2287.93, "format": "money"},
			{"label": "Tickets", "value": 12, "format": "count"},
		],
	},
}

CREDIT = {
	"key": "credito",
	"label": "Credit sales",
	"format": "money",
	"value": 3041.0,
	"value_label": "Payjoy pays later",
	"facts": [
		{"label": "Sales", "value": 1, "format": "count"},
		{"label": "Down payments", "value": 469.0, "format": "money"},
	],
	"items": [
		{
			"name": "ACC-SINV-1",
			"label": "Valeria · Payjoy",
			"value": 3041.0,
			"format": "money",
			"href": "/crm/resultados/documento/Sales%20Invoice/ACC-SINV-1",
			"provider": "Payjoy",
			"customer": "Valeria",
			"price": 3900.0,
			"charged": 469.0,
			"pays": 3041.0,
			"missing_price": False,
		}
	],
	"attention": None,
	"drill": {
		"label": "See credit sales",
		"path": "/crm/resultados/documentos",
		"query": {"tipo": "credito"},
	},
}


class TestHoySales(IntegrationTestCase):
	def setUp(self):
		ANSWER.clear()
		# A fresh generation: no card cached by another test answers this one.
		frappe.cache.incr(frappe.cache.make_key(resultados.GEN_KEY))
		hoy.bump_hoy_cache()
		self.providers = patch.object(resultados, "_providers", return_value=[("ventas", CARD_PATH)])
		self.providers.start()
		self.addCleanup(self.providers.stop)

	def test_shows_todays_ventas_card_with_yesterday_as_context(self):
		ANSWER["card"] = CARD
		section = hoy._sales_today()
		self.assertEqual(ANSWER["ctx"]["periodo"], "hoy")
		self.assertEqual(ANSWER["ctx"]["compara"], "anterior")
		self.assertTrue(section["available"])
		self.assertEqual(section["value"], 1520.5)
		self.assertEqual(section["prev"], 980.0)
		self.assertEqual(section["facts"], CARD["facts"])
		self.assertEqual(section["drill"], CARD["drill"])
		self.assertEqual(section["attention"], CARD["attention"])
		# A percentage against a day still running is not shown on Hoy.
		self.assertNotIn("delta_pct", section)

	def test_todays_sales_are_what_the_tickets_charged(self):
		ANSWER["card"] = SPLIT
		section = hoy._sales_today()
		self.assertEqual((section["value"], section["prev"]), (2654.0, 4280.0))
		self.assertEqual(section["facts"], SPLIT["charged"]["facts"])

	def test_credit_section_is_the_credito_card_for_today(self):
		providers = [("ventas", CARD_PATH), ("credito", CREDIT_PATH)]
		with patch.object(resultados, "_providers", return_value=providers):
			ANSWER["credit"] = CREDIT
			section = hoy._credit_today()
			self.assertEqual(ANSWER["credit_ctx"]["periodo"], "hoy")
			self.assertTrue(section["available"])
			self.assertEqual(
				{
					key: section[key]
					for key in ("label", "format", "value", "value_label", "facts", "items", "drill")
				},
				{
					key: CREDIT[key]
					for key in ("label", "format", "value", "value_label", "facts", "items", "drill")
				},
			)
			# A site without credit providers: the card does not apply, no section.
			frappe.cache.incr(frappe.cache.make_key(resultados.GEN_KEY))
			ANSWER["credit"] = None
			self.assertEqual(hoy._credit_today(), {"available": False, "reason": None})
			frappe.cache.incr(frappe.cache.make_key(resultados.GEN_KEY))
			ANSWER["credit"] = CREDIT
			from crm.api import money

			with patch.object(money, "hidden", return_value=True):
				self.assertEqual(hoy._credit_today(), {"available": False, "reason": None})
			with patch.object(hoy, "check_hoy_permission", return_value=True):
				self.assertTrue(hoy.page()["credito"]["available"])
		# Without a Credito provider (an older Mercado) there is no section.
		self.assertEqual(hoy._credit_today(), {"available": False, "reason": None})

	def test_no_section_when_the_card_is_blocked_or_does_not_apply(self):
		ANSWER["card"] = {"key": "ventas", "blocked_reason": "Managers only"}
		self.assertEqual(hoy._sales_today(), {"available": False, "reason": None})
		frappe.cache.incr(frappe.cache.make_key(resultados.GEN_KEY))
		ANSWER["card"] = None
		self.assertEqual(hoy._sales_today(), {"available": False, "reason": None})

	def test_no_section_and_no_resultados_when_the_owner_keeps_the_money(self):
		"""Equipo «Ve el dinero del negocio» off: no «Ventas de hoy», no Resultados, not even by URL."""
		from crm.api import money

		ANSWER["card"] = CARD
		with patch.object(money, "hidden", return_value=True):
			self.assertEqual(hoy._sales_today(), {"available": False, "reason": None})
			self.assertNotIn("ctx", ANSWER)
			answer = resultados.get_capabilities()
			self.assertFalse(answer["enabled"])
			self.assertEqual(answer["reason"], money.reason())
			self.assertFalse(resultados.check_resultados_permission())
			with self.assertRaises(frappe.PermissionError):
				resultados.board(periodo="hoy")
		self.assertTrue(hoy._sales_today()["available"])

	def test_a_failing_money_hook_hides_the_money(self):
		from crm.api import money

		with patch.object(frappe, "get_hooks", return_value=["crm.tests.test_hoy.no_such_hook"]):
			self.assertTrue(money.hidden("someone@example.com"))
		with patch.object(frappe, "get_hooks", return_value=[]):
			self.assertFalse(money.hidden("someone@example.com"))

	def test_no_section_without_a_ventas_provider(self):
		with patch.object(resultados, "_providers", return_value=[]):
			self.assertEqual(hoy._sales_today(), {"available": False, "reason": None})

	def test_a_failing_card_is_a_failed_section_never_a_failed_page(self):
		ANSWER["raise"] = RuntimeError("boom")
		with patch.object(frappe, "log_error"):
			self.assertEqual(hoy._sales_today(), {"available": False, "failed": True})
			with (
				patch.object(hoy, "check_hoy_permission", return_value=True),
				patch.object(hoy, "_sales_today", side_effect=RuntimeError("boom")),
			):
				page = hoy.page()
		self.assertEqual(page["ventas"], {"available": False, "failed": True})
		self.assertIn("avisos", page)

	def test_sales_today_returns_sales_cards_with_single_card_flag(self):
		ANSWER["card"] = CARD
		with patch.object(hoy, "check_hoy_permission", return_value=True):
			out = hoy.sales_today()
		self.assertTrue(out["ventas"]["available"])
		self.assertEqual(out["ventas"]["value"], CARD["value"])
		self.assertIn("credito", out)
		self.assertTrue(ANSWER["ctx"].get("single_card"))


GLOBAL_SUMMARY = {
	"company": "Tienda",
	"currency": "MXN",
	"periodicidad": "week",
	"periodicidad_etiqueta": "Semanal",
	"automatica": False,
	"actual": {"desde": "2026-12-07", "hasta": "2026-12-13", "count": 9, "total": 2100.0, "cerrado": None},
	"vencidos": [
		{"desde": "2026-12-01", "hasta": "2026-12-06", "count": 42, "total": 12345.5, "cerrado": None},
		{"desde": "2026-11-23", "hasta": "2026-11-29", "count": 3, "total": 348.0, "cerrado": "Declarado"},
	],
	"vencidos_periodos": 2,
	"vencidos_count": 45,
	"vencidos_total": 12693.5,
	"to": "/contador/global?company=Tienda&year=2026&month=12&desde=2026-12-01&hasta=2026-12-06",
	"por_revisar": {"count": 0, "to": None},
}


GLOBAL_OFF = {"available": False, "reason": None}


class TestHoyGlobalInvoice(IntegrationTestCase):
	"""«Factura global» on Hoy: what the fiscal app answers, and nothing without it."""

	def fiscal_app(self, answer=None, error=None, installed=True, module=True):
		"""The fiscal app as this site would have it: installed or not, with or without the summary read."""
		import sys
		import types

		calls = []

		def resumen():
			calls.append(frappe.session.user)
			if error:
				raise error
			return answer

		apps = [app for app in frappe.get_installed_apps() if app != hoy.FISCAL_APP]
		if installed:
			apps.append(hoy.FISCAL_APP)
		package = types.ModuleType(hoy.FISCAL_APP)
		fiscal = types.ModuleType(f"{hoy.FISCAL_APP}.fiscal")
		package.__path__, fiscal.__path__ = [], []
		modules = {hoy.FISCAL_APP: package, f"{hoy.FISCAL_APP}.fiscal": fiscal}
		# None in sys.modules makes the import raise ImportError: a fiscal app older than the card.
		modules[f"{hoy.FISCAL_APP}.fiscal.global_resumen"] = (
			types.SimpleNamespace(resumen=resumen) if module else None
		)
		for patcher in (
			patch.object(frappe, "get_installed_apps", return_value=apps),
			patch.dict(sys.modules, modules),
		):
			patcher.start()
			self.addCleanup(patcher.stop)
		return calls

	def test_no_section_and_no_import_without_the_fiscal_app(self):
		calls = self.fiscal_app(GLOBAL_SUMMARY, installed=False)
		self.assertEqual(hoy._global_invoice(), GLOBAL_OFF)
		self.assertEqual(calls, [])

	def test_a_fiscal_app_older_than_the_card_leaves_it_off(self):
		self.fiscal_app(module=False)
		self.assertEqual(hoy._global_invoice(), GLOBAL_OFF)

	def test_the_section_is_what_the_fiscal_app_answers(self):
		self.fiscal_app(GLOBAL_SUMMARY)
		self.assertEqual(
			hoy._global_invoice(),
			{
				"available": True,
				"currency": "MXN",
				"automatic": False,
				"due": {
					"from": "2026-12-01",
					"to": "2026-12-06",
					"count": 42,
					"total": 12345.5,
					"closed": False,
				},
				"due_periods": 2,
				"current": {
					"from": "2026-12-07",
					"to": "2026-12-13",
					"count": 9,
					"total": 2100.0,
					"closed": False,
				},
				"href": GLOBAL_SUMMARY["to"],
				"review": {"count": 0, "href": None},
			},
		)

	def test_a_global_invoice_that_waits_for_a_person_comes_with_its_link(self):
		to = "/contador/global?company=Tienda&year=2026&month=12&attempt=GFA-9"
		self.fiscal_app({**GLOBAL_SUMMARY, "por_revisar": {"count": 2, "to": to}})
		self.assertEqual(hoy._global_invoice()["review"], {"count": 2, "href": to})
		# A fiscal app that does not say it yet: nothing to review.
		older = {key: value for key, value in GLOBAL_SUMMARY.items() if key != "por_revisar"}
		self.fiscal_app(older)
		self.assertEqual(hoy._global_invoice()["review"], {"count": 0, "href": None})

	def test_nothing_due_keeps_the_period_in_progress(self):
		self.fiscal_app({**GLOBAL_SUMMARY, "vencidos": [], "vencidos_periodos": 0, "automatica": True})
		section = hoy._global_invoice()
		self.assertIsNone(section["due"])
		self.assertTrue(section["automatic"])
		self.assertEqual(section["current"]["count"], 9)

	def test_no_section_when_the_fiscal_app_answers_nothing_or_refuses(self):
		self.fiscal_app(None)
		self.assertEqual(hoy._global_invoice(), GLOBAL_OFF)
		self.fiscal_app(error=frappe.PermissionError("no"))
		self.assertEqual(hoy._global_invoice(), GLOBAL_OFF)

	def test_a_link_off_the_site_is_dropped(self):
		for to in ("https://example.com/contador", "//example.com/contador", "contador/global", None, 7):
			self.fiscal_app({**GLOBAL_SUMMARY, "to": to, "por_revisar": {"count": 1, "to": to}})
			section = hoy._global_invoice()
			self.assertIsNone(section["href"], to)
			self.assertEqual(section["review"], {"count": 1, "href": None}, to)

	def test_nobody_the_owner_keeps_the_money_from_sees_it(self):
		from crm.api import money

		calls = self.fiscal_app(GLOBAL_SUMMARY)
		with patch.object(money, "hidden", return_value=True):
			self.assertEqual(hoy._global_invoice(), GLOBAL_OFF)
		self.assertEqual(calls, [])

	def test_a_failing_fiscal_app_leaves_the_card_off_and_the_page_whole(self):
		self.fiscal_app(error=RuntimeError("boom"))
		hoy.bump_hoy_cache()
		with patch.object(hoy, "check_hoy_permission", return_value=True):
			page = hoy.page(fresh=1)
		self.assertEqual(page["factura_global"], hoy.FAILED)
		self.assertIsNone(hoy.cached_page())
		self.assertIn("avisos", page)

	def test_the_page_carries_the_section(self):
		self.fiscal_app(GLOBAL_SUMMARY)
		hoy.bump_hoy_cache()
		with patch.object(hoy, "check_hoy_permission", return_value=True):
			page = hoy.page(fresh=1)
		self.assertTrue(page["factura_global"]["available"])
		self.assertEqual(page["factura_global"]["due"]["count"], 42)


def row(key, attention=True, title="Algo"):
	return {"key": key, "title": title, "value": "3", "detail": "", "to": "/x", "attention": attention}


class TestMorning(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.users = []
		self.settings = patch.object(handover, "_stored", return_value={})
		self.settings.start()
		self.addCleanup(self.settings.stop)
		self.paths = patch.object(morning, "_paths", return_value=[])
		self.paths.start()
		self.addCleanup(self.paths.stop)

	def tearDown(self):
		frappe.set_user("Administrator")
		for user in self.users:
			frappe.db.delete("Notification Log", {"for_user": user})
			frappe.cache.delete_value(f"{morning.SENT_KEY}:{user}:{morning.yesterday()}")
			frappe.delete_doc("User", user, force=True, ignore_missing=True)
		super().tearDown()

	def owner(self, signed_in=True):
		email = f"zz-manana-{frappe.generate_hash(length=6)}@example.invalid"
		doc = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": "Dueña",
				"send_welcome_email": 0,
				"roles": [{"role": "Sales Manager"}],
			}
		)
		doc.flags.no_welcome_mail = True
		doc.insert(ignore_permissions=True)
		if signed_in:
			frappe.db.set_value("User", email, "last_login", frappe.utils.now(), update_modified=False)
		self.users.append(email)
		return email

	def test_it_goes_to_managers_who_sign_in_and_see_the_money(self):
		owner = self.owner()
		integration = self.owner(signed_in=False)
		staff = self.owner()
		with patch("crm.api.money.hidden", side_effect=lambda user=None: user == staff):
			found = morning.recipients()
		self.assertIn(owner, found)
		self.assertNotIn(integration, found)
		self.assertNotIn(staff, found)

	def test_a_provider_that_fails_costs_only_its_rows(self):
		def broken(day):
			raise RuntimeError("boom")

		with (
			patch.object(morning, "_paths", return_value=["a", "b"]),
			patch.object(morning, "_load", side_effect=[broken, lambda day: [row("taller.vencidos")]]),
			patch.object(morning, "_sales", return_value=[]),
			patch.object(morning, "_follow_ups", return_value=[]),
			patch.object(morning, "_approvals", return_value=[]),
		):
			self.assertEqual([r["key"] for r in morning.rows()], ["taller.vencidos"])

	def test_the_notice_says_sales_and_what_needs_attention_once_a_day(self):
		user = self.owner()
		found = [row("ventas", attention=False, title="Ventas de ayer"), row("a"), row("b")]
		found[0].update(value="$12,400", amount=12400.0)
		with patch.object(morning, "rows", return_value=found):
			self.assertTrue(morning.send(user, morning.yesterday()))
			self.assertFalse(morning.send(user, morning.yesterday()))
		notices = frappe.get_all("Notification Log", filters={"for_user": user}, fields=["subject"])
		self.assertEqual(len(notices), 1)
		self.assertIn("$12,400", notices[0].subject)
		self.assertIn("2", notices[0].subject)

	def test_nothing_to_say_sends_nothing(self):
		user = self.owner()
		quiet = [{**row("ventas", attention=False), "value": "$0", "amount": 0.0}]
		with patch.object(morning, "rows", return_value=quiet):
			self.assertFalse(morning.send(user, morning.yesterday()))
		self.assertFalse(frappe.get_all("Notification Log", filters={"for_user": user}))

	def test_it_goes_out_only_at_the_owners_hour_and_when_on(self):
		with (
			patch.object(morning, "recipients", return_value=["x@example.invalid"]),
			patch.object(morning, "send") as send,
		):
			at = datetime.datetime.combine(getdate(nowdate()), datetime.time(9, 5))
			with patch.object(morning, "now_datetime", return_value=at):
				morning.send_due()
				self.assertFalse(send.called)
				self.settings.stop()
				with patch.object(handover, "_stored", return_value={"morning_hour": 9}):
					morning.send_due()
					self.assertTrue(send.called)
					send.reset_mock()
				with patch.object(handover, "_stored", return_value={"morning_hour": 9, "morning": False}):
					morning.send_due()
					self.assertFalse(send.called)
				self.settings.start()

	def test_the_hour_is_one_of_the_offered_ones(self):
		with patch("frappe.db.set_single_value"):
			saved = handover.save_settings({"morning_hour": 7})
			self.assertEqual(saved["morning_hour"], 7)
			with self.assertRaises(frappe.ValidationError):
				handover.save_settings({"morning_hour": 3})

	def test_the_summary_is_kept_for_minutes_per_person_and_day_and_its_settings_live(self):
		from crm.utils import read_cache

		owner = self.owner()
		other = self.owner()
		built = []

		def rows(day):
			built.append((frappe.session.user, day))
			return [{"key": "ventas", "title": "Ventas de ayer", "value": str(len(built))}]

		frappe.set_user(owner)
		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(morning, "rows", side_effect=rows),
			patch.object(read_cache, "keep", wraps=read_cache.keep) as keep,
		):
			first = morning_api.summary()
			with patch.object(handover, "_stored", return_value={"morning_hour": 9}):
				second = morning_api.summary()
			# Hoy's idle read and the sheet's read at the tap share one computation.
			self.assertEqual(len(built), 1)
			self.assertEqual(second["rows"], first["rows"])
			# The rows count what is still open: the copy lasts minutes, not the day.
			self.assertLessEqual(keep.call_args.args[3], 10 * 60)
			# The owner's choices are always as they are now.
			self.assertEqual(first["settings"]["morning_hour"], 8)
			self.assertEqual(second["settings"]["morning_hour"], 9)
			frappe.set_user(other)
			morning_api.summary()
			self.assertEqual(len(built), 2)
			frappe.set_user(owner)
			# A new day is a new summary.
			with patch.object(morning, "yesterday", return_value=getdate(nowdate())):
				morning_api.summary()
			self.assertEqual(len(built), 3)

	def test_yesterday_is_the_day_before_in_site_time(self):
		self.assertEqual(morning.yesterday(), getdate(add_days(nowdate(), -1)))

	def test_a_resultados_fact_reads_in_words(self):
		self.assertEqual(
			morning._fact_text({"label": "Tickets", "value": 14.0, "format": "count"}, "MXN"), "Tickets 14"
		)
		self.assertIn(
			"10,690", morning._fact_text({"label": "Sin IVA", "value": 10690, "format": "money"}, "MXN")
		)
		self.assertEqual(morning._fact_text("ya en palabras", "MXN"), "ya en palabras")


class HandoverCase(IntegrationTestCase):
	def setUp(self):
		super().setUp()
		frappe.set_user("Administrator")
		self.users = []
		self.closer = self.user("cierra")
		self.next = self.user("abre")
		self.settings = patch.object(handover, "_stored", return_value={})
		self.settings.start()
		self.addCleanup(self.settings.stop)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.db.delete("CRM Shift Note", {"handed_by": ["in", self.users]})
		frappe.db.delete("ToDo", {"allocated_to": ["in", self.users]})
		frappe.db.delete("CRM Task", {"assigned_to": ["in", self.users]})
		for user in self.users:
			frappe.delete_doc("User", user, force=True, ignore_missing=True)
		super().tearDown()

	def user(self, label):
		email = f"zz-turno-{label}-{frappe.generate_hash(length=6)}@example.invalid"
		doc = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": label.title(),
				"send_welcome_email": 0,
				"roles": [{"role": "Sales User"}],
			}
		)
		doc.flags.no_welcome_mail = True
		doc.insert(ignore_permissions=True)
		self.users.append(email)
		return email

	def todo(self, user, text, days=0):
		return frappe.get_doc(
			{
				"doctype": "ToDo",
				"description": text,
				"allocated_to": user,
				"date": add_days(nowdate(), days),
				"status": "Open",
			}
		).insert(ignore_permissions=True)

	def task(self, user, title, days):
		due = datetime.datetime.combine(getdate(add_days(nowdate(), days)), datetime.time(11, 0))
		return frappe.get_doc(
			{"doctype": "CRM Task", "title": title, "status": "Todo", "assigned_to": user, "due_date": due}
		).insert(ignore_permissions=True)


class TestHandoverSections(HandoverCase):
	def test_the_closer_sees_their_open_pendientes_and_tomorrows_follow_ups(self):
		self.todo(self.closer, "Llamar al proveedor de pantallas")
		self.todo(self.closer, "Mañana no cuenta", days=1)
		self.task(self.closer, "Confirmar recogida", days=0)
		self.task(self.next, "Avisar equipo listo", days=1)
		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]):
			built = {section["key"]: section for section in handover.sections()}
		mine = [row["title"] for row in built["pendientes"]["rows"]]
		self.assertIn("Llamar al proveedor de pantallas", mine)
		self.assertIn("Confirmar recogida", mine)
		self.assertNotIn("Mañana no cuenta", mine)
		self.assertIn("Avisar equipo listo", built["manana"]["rows"][0]["title"])

	def test_undated_work_and_owner_marks_are_not_handed_over(self):
		undated = self.todo(self.closer, "Algún día")
		frappe.db.set_value("ToDo", undated.name, "date", None)
		mark = self.todo(self.closer, "Asignación para CRM Deal X")
		if frappe.get_meta("ToDo").has_field(handover.OWNER_ASSIGNMENT):
			frappe.db.set_value("ToDo", mark.name, handover.OWNER_ASSIGNMENT, 1)
		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]):
			built = {section["key"]: section for section in handover.sections()}
		titles = [row["title"] for row in built.get("pendientes", {}).get("rows", [])]
		self.assertNotIn("Algún día", titles)
		if frappe.get_meta("ToDo").has_field(handover.OWNER_ASSIGNMENT):
			self.assertNotIn("Asignación para CRM Deal X", titles)

	def test_a_todo_with_notes_hands_over_its_title_only(self):
		self.todo(self.closer, "<p>Enviar cotización a Ana</p><p>Precio con descuento de mayoreo</p>")
		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]):
			built = {section["key"]: section for section in handover.sections()}
		titles = [row["title"] for row in built["pendientes"]["rows"]]
		self.assertIn("Enviar cotización a Ana", titles)

	def test_an_app_that_fails_costs_only_its_own_section(self):
		self.todo(self.closer, "Cerrar caja")
		frappe.set_user(self.closer)

		def broken(user):
			raise RuntimeError("boom")

		with (
			patch.object(handover, "_paths", return_value=["tests.broken"]),
			patch.object(handover, "_load", return_value=broken),
		):
			built = handover.sections()
		self.assertEqual([section["key"] for section in built], ["pendientes"])


class TestHandingOver(HandoverCase):
	def test_the_next_person_sees_the_note_until_they_say_got_it(self):
		self.todo(self.closer, "Cobrar a Juan el anticipo")
		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]):
			given = handover.hand_over("El proveedor viene a las 11")
		self.assertTrue(given["message"])
		self.assertIsNone(handover.pending_for(self.closer))
		frappe.set_user(self.next)
		pending = handover.hoy_state()["pending"]
		self.assertEqual(pending["note"], "El proveedor viene a las 11")
		self.assertEqual(pending["by"], self.closer)
		self.assertTrue(pending["when"])
		self.assertIn("Cobrar a Juan el anticipo", json.dumps(pending["sections"], ensure_ascii=False))
		handover.acknowledge(pending["name"])
		self.assertIsNone(handover.hoy_state()["pending"])

	def test_a_retry_of_the_same_request_writes_one_note(self):
		frappe.set_user(self.closer)
		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(handover, "_paths", return_value=[]),
		):
			first = handover_api.hand_over("El proveedor viene a las 11", request_id="r-1")
			# The answer carries Hoy's «Turno» section with the note just given.
			self.assertEqual(first["turno"]["last"]["name"], first["last"]["name"])
			again = handover_api.hand_over("El proveedor viene a las 11", request_id="r-1")
			self.assertEqual(again["last"]["name"], first["last"]["name"])
			self.assertEqual(frappe.db.count("CRM Shift Note", {"handed_by": self.closer}), 1)
			# Switched off since, the retry still answers with the note it wrote.
			with patch.object(handover, "_stored", return_value={"handover": False}):
				late = handover.hand_over("El proveedor viene a las 11", request_id="r-1")
			self.assertEqual(late["last"]["name"], first["last"]["name"])
			handover_api.hand_over("Otra nota", request_id="r-2")
			self.assertEqual(frappe.db.count("CRM Shift Note", {"handed_by": self.closer}), 2)
		# Another person's same request id is another request.
		frappe.set_user(self.next)
		with patch.object(handover, "_paths", return_value=[]):
			theirs = handover.hand_over("", request_id="r-1")
		self.assertNotEqual(theirs["last"]["name"], first["last"]["name"])

	def test_a_copy_of_the_request_that_began_before_the_first_saved_answers_with_its_note(self):
		from crm.fcrm.doctype.crm_shift_note.crm_shift_note import CRMShiftNote

		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]):
			first = handover.hand_over("nota", request_id="r-1")["last"]["name"]
		real_exists = frappe.db.exists
		rollbacks = []

		def exists(dt, dn=None, *args, **kwargs):
			# Until it rolls back, the second copy reads from before the first one saved.
			if dt == handover.DOCTYPE and dn == first and not rollbacks:
				return None
			return real_exists(dt, dn, *args, **kwargs)

		def at_once(*more):
			rollbacks.clear()
			stack = ExitStack()
			for each in (
				patch.object(handover, "_paths", return_value=[]),
				patch.object(frappe.db, "exists", side_effect=exists),
				patch.object(frappe.db, "rollback", side_effect=lambda *a, **k: rollbacks.append(1)),
				*more,
			):
				stack.enter_context(each)
			return stack

		# Its insert finds the name taken and Frappe names it again: that note goes.
		with at_once():
			again = handover.hand_over("nota", request_id="r-1")
		self.assertEqual(again["last"]["name"], first)
		self.assertEqual(rollbacks, [1])
		# Snapshot isolation refuses the insert instead.
		with at_once(patch.object(CRMShiftNote, "insert", side_effect=frappe.QueryDeadlockError)):
			again = handover.hand_over("nota", request_id="r-1")
			self.assertEqual(again["last"]["name"], first)
			# A deadlock of its own, with no note saved, still fails.
			with self.assertRaises(frappe.QueryDeadlockError):
				handover.hand_over("nota", request_id="r-2")

	def test_got_it_twice_is_got_it_once_and_answers_with_the_turno(self):
		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]):
			given = handover.hand_over("nota")
		frappe.set_user(self.next)
		name = given["last"]["name"]
		with patch.object(hoy, "check_hoy_permission", return_value=True):
			answer = handover_api.acknowledge(name)
			handover_api.acknowledge(name)
		self.assertIsNone(answer["turno"]["pending"])
		seen = json.loads(frappe.db.get_value("CRM Shift Note", name, "seen_by"))
		self.assertEqual(seen.count(self.next), 1)

	def test_a_handover_older_than_a_day_is_not_shown(self):
		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]):
			given = handover.hand_over("")
		frappe.db.set_value(
			"CRM Shift Note",
			given["last"]["name"],
			"handed_at",
			now_datetime() - datetime.timedelta(hours=handover.VISIBLE_HOURS + 1),
		)
		frappe.set_user(self.next)
		self.assertIsNone(handover.hoy_state()["pending"])

	def test_the_owner_can_switch_it_off(self):
		self.settings.stop()
		with patch.object(handover, "_stored", return_value={"handover": False}):
			frappe.set_user(self.closer)
			self.assertFalse(handover.hoy_state()["available"])
			with self.assertRaises(frappe.ValidationError):
				handover.hand_over("nota")
			with self.assertRaises(frappe.PermissionError):
				handover.save_settings({"handover": True})
		self.settings.start()

	def test_a_note_has_a_length_limit(self):
		frappe.set_user(self.closer)
		with patch.object(handover, "_paths", return_value=[]), self.assertRaises(frappe.ValidationError):
			handover.hand_over("x" * (handover.NOTE_LIMIT + 1))


class TestHoyPageCache(IntegrationTestCase):
	def setUp(self):
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		hoy.bump_hoy_cache()

	def tearDown(self):
		hoy.bump_hoy_cache()
		frappe.set_user(self.previous_user)

	def test_page_caches_per_user_and_invalidates_on_fresh_or_bump(self):
		calls = {"count": 0}
		off = {"available": False, "reason": None}

		def fake_day():
			calls["count"] += 1
			return {"pendientes": off, "agenda": off, "continuar": off, "marker": calls["count"]}

		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_doco_day", side_effect=fake_day),
			patch.object(hoy, "_avisos", return_value=off),
			patch.object(hoy, "_follow_up", return_value=off),
			patch.object(hoy, "_team_overdue", return_value=off),
			patch.object(hoy, "_sales_today", return_value=off),
			patch.object(hoy, "_credit_today", return_value=off),
			patch.object(hoy, "_handover", return_value=off),
			patch.object(hoy, "_hoy_llego", return_value={"available": False}),
			patch.object(hoy, "_hoy_hecho_solo", return_value={"rows": []}),
		):
			first = hoy.page()
			second = hoy.page()
			self.assertEqual(calls["count"], 1)
			self.assertEqual(first["marker"], 1)
			self.assertEqual(second["marker"], 1)
			self.assertEqual(hoy.cached_page()["marker"], 1)
			# fresh=1 bypasses the cache and refreshes it
			third = hoy.page(fresh=1)
			self.assertEqual(calls["count"], 2)
			self.assertEqual(third["marker"], 2)
			# bump invalidates immediately
			hoy.bump_hoy_cache("Administrator")
			self.assertIsNone(hoy.cached_page())
			fourth = hoy.page()
			self.assertEqual(calls["count"], 3)
			self.assertEqual(fourth["marker"], 3)

	@staticmethod
	def keeping_off():
		"""Every section of the day but «Continuar», off, without a source of its own."""
		off = {"available": False, "reason": None}
		return (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_doco_day", return_value={"pendientes": off, "agenda": off}),
			patch.object(hoy, "_avisos", return_value=off),
			patch.object(hoy, "_follow_up", return_value=off),
			patch.object(hoy, "_team_overdue", return_value=off),
			patch.object(hoy, "_sales_today", return_value=off),
			patch.object(hoy, "_credit_today", return_value=off),
			patch.object(hoy, "_global_invoice", return_value=off),
			patch.object(hoy, "_handover", return_value=off),
			patch.object(hoy, "_hoy_llego", return_value=None),
			patch.object(hoy, "_hoy_hecho_solo", return_value=None),
		)

	def test_continuar_has_its_own_copy_dropped_with_the_page(self):
		built = {"count": 0}

		def build():
			built["count"] += 1
			return {"available": True, "items": [], "sources": [], "marker": built["count"]}

		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_doco_continuar", return_value=build),
		):
			first = hoy.continuar()
			self.assertEqual(first["continuar"]["marker"], 1)
			self.assertEqual(hoy.continuar(), first)
			self.assertEqual(hoy.continuar(fresh=1)["continuar"]["marker"], 2)
			# A change that drops the page's copy drops this one too.
			hoy.bump_hoy_cache("Administrator")
			self.assertEqual(hoy.continuar()["continuar"]["marker"], 3)
			self.assertEqual(built["count"], 3)

	def test_a_failed_continuar_is_never_kept(self):
		def boom():
			raise RuntimeError("boom")

		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_doco_continuar", return_value=boom),
		):
			self.assertEqual(hoy.continuar(), {"continuar": {"available": False, "failed": True}})
		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_doco_continuar", return_value=lambda: {"available": True, "items": []}),
		):
			self.assertTrue(hoy.continuar()["continuar"]["available"])

	def test_without_doco_continuar_is_off(self):
		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_doco_continuar", return_value=None),
		):
			self.assertEqual(hoy.continuar(), {"continuar": {"available": False, "reason": None}})

	def test_the_day_carries_continuar_only_from_its_kept_copy(self):
		kept = {"available": True, "items": [], "sources": []}
		patches = self.keeping_off()
		for each in patches:
			each.start()
		self.addCleanup(lambda: [each.stop() for each in reversed(patches)])
		with patch.object(hoy, "_doco_continuar", return_value=lambda: kept):
			self.assertNotIn("continuar", hoy.page())
			self.assertNotIn("continuar", hoy.cached_page())
			hoy.continuar()
			self.assertEqual(hoy.page()["continuar"], kept)
			self.assertEqual(hoy.cached_page()["continuar"], kept)
			# A fresh day leaves it to «Continuar»'s own fresh read.
			self.assertNotIn("continuar", hoy.page(fresh=1))

	def test_the_avisos_section_reads_alone(self):
		section = {"available": True, "groups": [], "total": 0, "more": False, "badge": {}}
		with (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_avisos", return_value=section),
		):
			self.assertEqual(hoy.avisos_section(), {"avisos": section})
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			hoy.avisos_section()
		with self.assertRaises(frappe.AuthenticationError):
			hoy.continuar()

	def test_a_change_drops_the_copies_again_once_committed(self):
		from frappe.utils import CallbackManager

		from crm.utils import read_cache

		def generation():
			return read_cache.generation(hoy.HOY_GEN_KEY, "Administrator")

		committed = CallbackManager()
		with patch.object(frappe.db, "after_commit", committed):
			before = generation()
			hoy.bump_hoy_cache("Administrator")
			changed = generation()
			committed.run()
		# A read between the change and its commit kept old rows under `changed`.
		self.assertNotEqual(before, changed)
		self.assertNotEqual(changed, generation())

	def test_the_day_leaves_continuar_to_its_own_read(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("doco is not installed on this site")
		asked = []

		def today(**kwargs):
			asked.append(kwargs)
			return {}

		with patch("doco.workspaces.hoy.today", side_effect=today):
			with patch.object(hoy, "_doco_continuar", return_value=lambda: {}):
				hoy._doco_day()
			with patch.object(hoy, "_doco_continuar", return_value=None):
				# A doco older than «Continuar»'s own read answers it with the day.
				hoy._doco_day()
		self.assertEqual(asked, [{"continuar": False}, {}])


class TestHoyOneSource(IntegrationTestCase):
	"""«Continuar»'s one-provider read: after its own action, a source is read alone."""

	HOOK = "doco_hoy_sources"

	def setUp(self):
		self.previous_user = frappe.session.user
		frappe.set_user("Administrator")
		frappe.cache.delete_value(hoy.SOURCE_PATHS)
		hoy.bump_hoy_cache("Administrator")
		self.asked = []

	def tearDown(self):
		frappe.cache.delete_value(hoy.SOURCE_PATHS)
		hoy.bump_hoy_cache("Administrator")
		frappe.set_user(self.previous_user)

	def hooks(self, providers, whole=None):
		"""The site's Hoy source hooks answered by `providers` (path → its source), and the whole section."""
		real_hooks = frappe.get_hooks
		real_attr = frappe.get_attr

		def provider(path):
			def answer(limit=5):
				self.asked.append(path)
				return providers[path]

			return answer

		def build():
			self.asked.append("whole")
			return whole or {"available": True, "items": [], "sources": []}

		module = type(
			"Sources", (), {"HOOK": self.HOOK, "ROW_LIMIT": 5, "_clean": staticmethod(lambda s, limit: s)}
		)
		return (
			patch.object(hoy, "check_hoy_permission", return_value=True),
			patch.object(hoy, "_doco_sources", return_value=module),
			patch.object(hoy, "_doco_continuar", return_value=build),
			patch.object(
				frappe,
				"get_hooks",
				side_effect=lambda hook=None, *a, **k: list(providers)
				if hook == self.HOOK
				else real_hooks(hook, *a, **k),
			),
			patch.object(
				frappe,
				"get_attr",
				side_effect=lambda path: provider(path) if path in providers else real_attr(path),
			),
		)

	def started(self, patches):
		for each in patches:
			each.start()
		self.addCleanup(lambda: [each.stop() for each in reversed(patches)])

	def test_reads_only_its_app_hooks_then_only_its_own(self):
		repairs = {
			"key": "taller.unassigned_repairs",
			"label": "Reparaciones sin asignar",
			"count": 3,
			"rows": [],
		}
		self.started(
			self.hooks(
				{
					"doco.compras.hoy_source": {"key": "doco.compras", "label": "Compras", "count": 1},
					"taller.api.hoy.unassigned_repairs": repairs,
					"taller.services.consultas.hoy_source": {
						"key": "taller.consultas",
						"label": "C",
						"count": 1,
					},
				}
			)
		)
		answer = hoy.continuar(provider="taller.unassigned_repairs")
		self.assertEqual(answer, {"provider": "taller.unassigned_repairs", "source": repairs})
		self.assertEqual(self.asked, ["taller.api.hoy.unassigned_repairs"])
		self.asked.clear()
		hoy.continuar(provider="taller.unassigned_repairs")
		self.assertEqual(self.asked, ["taller.api.hoy.unassigned_repairs"])

	def test_a_source_with_nothing_now_is_none(self):
		providers = {
			"taller.api.hoy.unassigned_repairs": {
				"key": "taller.unassigned_repairs",
				"label": "R",
				"count": 1,
			}
		}
		self.started(self.hooks(providers))
		hoy.continuar(provider="taller.unassigned_repairs")
		providers["taller.api.hoy.unassigned_repairs"] = None
		self.asked.clear()
		self.assertIsNone(hoy.continuar(provider="taller.unassigned_repairs")["source"])
		self.assertEqual(self.asked, ["taller.api.hoy.unassigned_repairs"])

	def test_a_source_that_is_no_hook_comes_from_the_whole_section(self):
		archivos = {"key": "doco.archivos", "label": "Archivos", "count": 2, "rows": []}
		whole = {"available": True, "items": [], "sources": [archivos]}
		self.started(self.hooks({"taller.api.hoy.unassigned_repairs": None}, whole=whole))
		self.assertEqual(hoy.continuar(provider="doco.archivos")["source"], archivos)
		self.assertEqual(self.asked, ["whole"])
		self.asked.clear()
		self.assertIsNone(hoy.continuar(provider="nadie.nada")["source"])

	def test_the_kept_copy_never_brings_back_what_the_action_changed(self):
		def repairs(*names):
			rows = [{"name": name} for name in names]
			return {"key": "taller.unassigned_repairs", "label": "R", "count": len(rows), "rows": rows}

		providers = {"taller.api.hoy.unassigned_repairs": repairs("R-1", "R-2")}
		whole = {"available": True, "items": [], "sources": [repairs("R-1", "R-2")]}
		self.started([*self.hooks(providers, whole=whole), *TestHoyPageCache.keeping_off()])
		hoy.continuar()
		self.assertEqual(hoy.page()["continuar"], whole)
		# R-1 is assigned: its Repair Order save drops no kept copy.
		providers["taller.api.hoy.unassigned_repairs"] = repairs("R-2")
		whole["sources"] = [repairs("R-2")]
		self.assertEqual(hoy.continuar(provider="taller.unassigned_repairs")["source"], repairs("R-2"))
		self.assertNotIn("continuar", hoy.page())
		self.assertNotIn("continuar", hoy.cached_page())
		self.asked.clear()
		self.assertEqual(hoy.continuar()["continuar"]["sources"], [repairs("R-2")])
		self.assertEqual(self.asked, ["whole"])

	def test_a_guest_is_refused(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			hoy.continuar(provider="taller.unassigned_repairs")
