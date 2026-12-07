"""One read per record page (crm.api.record_page): Deal 360 and the contact record.

Each part is the endpoint the page used to call, run as the same user: a user who
cannot read a part gets that part refused (`ok: False`), never the whole page, and
never more than the endpoint itself answers.
"""

import re
from pathlib import Path
from unittest.mock import patch

import frappe
from frappe.client import get_value

from crm.api import record_page
from crm.tests.test_deals import DealsListTestCase


def reads_by(page, method, **args):
	return [
		r
		for r in page["reads"]
		if r["method"] == method and all(r["args"].get(k) == v for k, v in args.items())
	]


class SqlCount:
	def __init__(self):
		self.count = 0

	def __enter__(self):
		original = frappe.db.__class__.sql
		counter = self

		def counting(db, *args, **kwargs):
			counter.count += 1
			return original(db, *args, **kwargs)

		self.patch = patch.object(frappe.db.__class__, "sql", counting)
		self.patch.start()
		return self

	def __exit__(self, *exc):
		self.patch.stop()


class TestDealPage(DealsListTestCase):
	def setUp(self):
		super().setUp()
		self.leads: list[str] = []
		self.lead_perms: list[dict] = []

	def tearDown(self):
		frappe.set_user("Administrator")
		self.restore_lead_perms()
		for name in self.leads:
			frappe.delete_doc("CRM Lead", name, force=True, ignore_missing=True)
		super().tearDown()

	def seller_deal(self, **values):
		user = self.make_user("Sales User")
		name = self.make_deal(**values)
		frappe.db.set_value("CRM Deal", name, "deal_owner", user, update_modified=False)
		return user, name

	def make_lead(self) -> str:
		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "ZZ Record Page"})
		lead.flags.ignore_permissions = True
		lead.insert()
		self.leads.append(lead.name)
		return lead.name

	def refuse_leads_to_sellers(self):
		"""Real permissions: Custom DocPerm rows replace CRM Lead's standard ones, without the sellers'."""
		from frappe.permissions import setup_custom_perms

		self.created_custom = setup_custom_perms("CRM Lead")
		for row in frappe.get_all(
			"Custom DocPerm",
			filters={"parent": "CRM Lead", "role": ["in", ["Sales User", "Sales Manager"]]},
			fields=["*"],
		):
			self.lead_perms.append(row)
			frappe.db.delete("Custom DocPerm", {"name": row.name})
		frappe.clear_cache(doctype="CRM Lead")

	def restore_lead_perms(self):
		if getattr(self, "created_custom", False):
			frappe.db.delete("Custom DocPerm", {"parent": "CRM Lead"})
		else:
			for row in self.lead_perms:
				frappe.get_doc({**row, "doctype": "Custom DocPerm"}).db_insert()
		if self.lead_perms or getattr(self, "created_custom", False):
			frappe.clear_cache(doctype="CRM Lead")

	def test_each_read_is_its_endpoints_answer_with_its_arguments(self):
		user, name = self.seller_deal()
		frappe.set_user(user)
		page = record_page.deal(name)
		self.assertEqual(page["state"], "ok")
		header = reads_by(
			page, "frappe.client.get_value", doctype="CRM Deal", fieldname=record_page.DEAL_FIELDS
		)
		self.assertEqual(len(header), 1)
		self.assertTrue(header[0]["ok"])
		self.assertEqual(header[0]["data"], get_value("CRM Deal", record_page.DEAL_FIELDS, name))
		overview = reads_by(page, "frappe.client.get_value", fieldname=record_page.OVERVIEW_FIELDS)
		self.assertEqual(
			overview[0]["args"],
			{"doctype": "CRM Deal", "filters": name, "fieldname": record_page.OVERVIEW_FIELDS},
		)
		amounts = reads_by(page, "crm.pipeline.api.get_deal_amounts")
		self.assertEqual(amounts[0]["args"], {"names": [name]})
		self.assertTrue(amounts[0]["ok"])
		for read in page["reads"]:
			self.assertEqual(set(read) - {"data", "denied", "failed", "off"}, {"method", "args", "ok"})

	def test_a_user_who_cannot_read_the_deal_gets_no_part_of_it(self):
		_, name = self.seller_deal()
		frappe.set_user(self.make_user(None))
		self.assertEqual(record_page.deal(name), {"state": "denied", "reads": []})

	def test_a_missing_deal_says_so(self):
		frappe.set_user(self.make_user("Sales User"))
		self.assertEqual(record_page.deal("CRM-DEAL-zz-missing"), {"state": "missing", "reads": []})

	def test_a_refused_part_is_refused_alone_and_the_page_stays(self):
		lead = self.make_lead()
		user, name = self.seller_deal(lead=lead)
		self.refuse_leads_to_sellers()
		frappe.set_user(user)
		page = record_page.deal(name)
		self.assertEqual(page["state"], "ok")
		lead_read = reads_by(page, "frappe.client.get_value", doctype="CRM Lead")
		self.assertEqual(len(lead_read), 1)
		self.assertFalse(lead_read[0]["ok"])
		self.assertTrue(lead_read[0]["denied"])
		self.assertNotIn("data", lead_read[0])
		self.assertTrue(reads_by(page, "crm.pipeline.api.get_deal_amounts")[0]["ok"])

	def test_a_failing_part_never_sinks_the_page(self):
		user, name = self.seller_deal()
		frappe.set_user(user)
		with patch("crm.pipeline.queries.stages.deal_amounts", side_effect=RuntimeError("boom")):
			page = record_page.deal(name)
		self.assertEqual(page["state"], "ok")
		amounts = reads_by(page, "crm.pipeline.api.get_deal_amounts")[0]
		self.assertEqual((amounts["ok"], amounts.get("failed")), (False, True))
		self.assertTrue(reads_by(page, "frappe.client.get_value", fieldname=record_page.DEAL_FIELDS)[0]["ok"])

	def test_parts_pick_groups(self):
		user, name = self.seller_deal()
		frappe.set_user(user)
		page = record_page.deal(name, parts="record")
		methods = {r["method"] for r in page["reads"]}
		self.assertNotIn("crm.pipeline.api.get_pipelines", methods)
		self.assertIn("crm.api.conversation_threads.list_for_reference", methods)

	def test_sql_count_is_bounded(self):
		user, name = self.seller_deal()
		frappe.set_user(user)
		record_page.deal(name)  # warm the caches, as a worker's second request is
		with SqlCount() as sql:
			record_page.deal(name)
		self.assertLessEqual(sql.count, 160)

	def test_the_frontend_asks_with_the_same_fields(self):
		source = (Path(__file__).resolve().parents[2] / "frontend/src/utils/recordPage.js").read_text()

		def js_list(name):
			body = re.search(rf"export const {name} = \[(.*?)\]", source, re.S).group(1)
			return re.findall(r"'([^']+)'", body)

		self.assertEqual(js_list("DEAL_HEADER_FIELDS"), record_page.DEAL_FIELDS)
		self.assertEqual(js_list("DEAL_OVERVIEW_FIELDS"), record_page.OVERVIEW_FIELDS)
		self.assertEqual(js_list("LEAD_HEADER_FIELDS"), record_page.LEAD_FIELDS)


class TestContactPage(DealsListTestCase):
	def setUp(self):
		super().setUp()
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("the contact record page reads Contactos (doco)")
		contact = frappe.get_doc({"doctype": "Contact", "first_name": "ZZ Record Page"})
		contact.insert(ignore_permissions=True)
		self.contact = contact.name

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.delete_doc("Contact", self.contact, force=True, ignore_missing=True)
		super().tearDown()

	def test_the_record_group_carries_the_record_and_its_reads(self):
		page = record_page.contact("contact", self.contact, parts="record")
		self.assertEqual(page["state"], "ok")
		record = reads_by(page, "doco.contactos.api.get_record")[0]
		self.assertTrue(record["ok"])
		self.assertEqual(record["args"], {"source": "contact", "name": self.contact})
		statuses = [r["args"]["status"] for r in reads_by(page, "doco.contactos.api.list_followups")]
		self.assertEqual(statuses, ["Closed", "Cancelled"])
		self.assertFalse(reads_by(page, "crm.api.documentos.timeline"))

	def test_the_rest_group_never_waits_for_the_record(self):
		page = record_page.contact("contact", self.contact, parts="rest")
		methods = [r["method"] for r in page["reads"]]
		self.assertNotIn("doco.contactos.api.get_record", methods)
		self.assertIn("crm.api.documentos.timeline", methods)
		self.assertIn("crm.api.correo.hilo", methods)

	def test_a_user_without_access_gets_no_record_and_no_data(self):
		frappe.set_user(self.make_user(None))
		self.assertEqual(record_page.contact("contact", self.contact, parts="record")["reads"], [])
		rest = record_page.contact("contact", self.contact, parts="rest")
		for read in rest["reads"]:
			self.assertTrue(not read["ok"] or not read.get("data"), read["method"])

	def test_sql_count_is_bounded(self):
		record_page.contact("contact", self.contact)
		with SqlCount() as sql:
			record_page.contact("contact", self.contact)
		self.assertLessEqual(sql.count, 260)
