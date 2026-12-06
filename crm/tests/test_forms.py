"""A Published WhatsApp Flow as a person's reply through the core outbox.

Same fixtures as test_outbox (no live requests, no committed fixtures). Only the
`test_outbox_flow_*` cases are this module's own; run them with --test.
"""

import json
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase

from crm.api import flow_messages, form_links
from crm.api import form as F
from crm.api import outbox as api
from crm.api.outbox_policy import requires_window
from crm.forms import settings as form_settings
from crm.forms import wiring
from crm.tests import test_outbox


def make_form(route, document_type="CRM Lead", **kw):
	"""Create a CRM form (native Web Form) and return its name."""
	payload = {"title": kw.pop("title", "Test Form"), "route": route, "document_type": document_type}
	payload.update(kw)
	return F.save_form(name=None, form=payload)["name"]


class TestFormAPI(IntegrationTestCase):
	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.flags.in_web_form = False
		frappe.form_dict.pop("web_form", None)
		frappe.db.rollback()

	# ---- field picker ----

	def test_get_form_fields_returns_mappable_and_excludes_breaks(self):
		"""The picker returns collectible fields (first_name) and drops
		layout/no-value fields (Section Break) and unsupported types (Link)."""
		fields = F.get_form_fields("CRM Lead")
		names = {f["fieldname"] for f in fields}
		types = {f["fieldtype"] for f in fields}
		self.assertIn("first_name", names)
		self.assertNotIn("Section Break", types)
		self.assertNotIn("Column Break", types)
		# status is a Link — not collectible on a public form
		self.assertNotIn("status", names)

	def test_get_form_fields_rejects_unsupported_doctype(self):
		with self.assertRaises(frappe.ValidationError):
			F.get_form_fields("User")

	# ---- create / read config + seeding ----

	def test_new_lead_form_seeds_default_layout(self):
		"""A brand-new Lead form is seeded with a contact-capture layout and a
		hidden Status field with a default."""
		name = make_form("seed-lead")
		cfg = F.get_form_config(name)

		visible = [
			f["fieldname"] for f in cfg["fields"] if f["fieldtype"] not in ("Section Break", "Column Break")
		]
		self.assertEqual(visible, ["first_name", "email", "last_name", "phone"])
		# section + column break markers are present
		self.assertIn("Section Break", [f["fieldtype"] for f in cfg["fields"]])
		self.assertIn("Column Break", [f["fieldtype"] for f in cfg["fields"]])
		# first_name is mandatory on Lead
		first = next(f for f in cfg["fields"] if f["fieldname"] == "first_name")
		self.assertTrue(first["reqd"])
		# hidden Status seeded with a non-empty default
		hidden = {h["fieldname"]: h for h in cfg["hidden_fields"]}
		self.assertIn("status", hidden)
		self.assertTrue(hidden["status"]["default"])

	def test_new_deal_form_seeds_organization(self):
		name = make_form("seed-deal", document_type="CRM Deal")
		cfg = F.get_form_config(name)
		visible = [
			f["fieldname"] for f in cfg["fields"] if f["fieldtype"] not in ("Section Break", "Column Break")
		]
		self.assertIn("organization_name", visible)
		hidden = {h["fieldname"] for h in cfg["hidden_fields"]}
		self.assertIn("status", hidden)

	def test_save_form_persists_edits(self):
		name = make_form("edit-me")
		F.save_form(
			name=name,
			form={
				"title": "Edited",
				"route": "edit-me",
				"document_type": "CRM Lead",
				"description": "hello",
				"submit_button_label": "Go",
				"fields": [{"fieldname": "first_name", "label": "Name", "fieldtype": "Data", "reqd": 1}],
				"hidden_fields": [],
			},
		)
		cfg = F.get_form_config(name)
		self.assertEqual(cfg["title"], "Edited")
		self.assertEqual(cfg["description"], "hello")
		self.assertEqual(cfg["submit_button_label"], "Go")
		self.assertEqual([f["fieldname"] for f in cfg["fields"]], ["first_name"])

	def test_redirect_url_round_trips(self):
		name = make_form("redir")
		F.save_form(
			name=name,
			form={
				"title": "R",
				"route": "redir",
				"document_type": "CRM Lead",
				"redirect_url": "https://example.com/thanks",
				"fields": [],
				"hidden_fields": [],
			},
		)
		self.assertEqual(F.get_form_config(name)["redirect_url"], "https://example.com/thanks")
		self.assertEqual(frappe.db.get_value("Web Form", name, "success_url"), "https://example.com/thanks")

	# ---- publish guard ----

	def test_publish_blocked_when_hidden_default_missing(self):
		name = make_form("pub-guard")
		with self.assertRaises(frappe.ValidationError):
			F.save_form(
				name=name,
				form={
					"title": "P",
					"route": "pub-guard",
					"document_type": "CRM Lead",
					"published": 1,
					"fields": [{"fieldname": "first_name", "fieldtype": "Data", "reqd": 1}],
					"hidden_fields": [{"fieldname": "status", "fieldtype": "Link", "default": ""}],
				},
			)

	def test_set_published_blocked_when_hidden_default_missing(self):
		name = make_form("setpub-guard")
		# stuff a hidden field with a blank default, still a draft
		F.save_form(
			name=name,
			form={
				"title": "P",
				"route": "setpub-guard",
				"document_type": "CRM Lead",
				"published": 0,
				"fields": [{"fieldname": "first_name", "fieldtype": "Data", "reqd": 1}],
				"hidden_fields": [{"fieldname": "status", "fieldtype": "Link", "default": ""}],
			},
		)
		with self.assertRaises(frappe.ValidationError):
			F.set_published(name, 1)

	# ---- submission enrichment ----

	def test_enrichment_stamps_source_and_hidden_default_on_web_form_insert(self):
		"""A Lead created through the web-form path — the framework's accept() sets
		`in_web_form` and puts the form name in form_dict — is stamped
		Source = Web Form and gets its hidden Status default applied by the
		before_insert hook (enrich_form_submission)."""
		name = make_form("enrich-lead")  # seeds a hidden Status field with a default

		frappe.flags.in_web_form = True
		frappe.form_dict["web_form"] = name
		lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Ada", "email": "wf-test-ada@test.invalid"}
		).insert(ignore_permissions=True)

		self.assertEqual(lead.source, "Web Form")
		self.assertTrue(lead.status)  # hidden Status default applied

	def test_enrichment_skipped_without_web_form_flag(self):
		"""Outside the web-form path, the hook is a no-op — a normally created Lead
		is not stamped with the Web Form source."""
		lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Bob", "email": "wf-test-bob@test.invalid"}
		).insert(ignore_permissions=True)
		self.assertNotEqual(lead.source, "Web Form")

	def test_hidden_defaults_ignored_when_form_targets_other_doctype(self):
		"""A submission referencing a form for a different doctype must not pull in
		that form's hidden defaults — guards against a spoofed `web_form` param."""
		deal_form = make_form("spoof-deal", document_type="CRM Deal")  # seeds Status = Qualification

		frappe.flags.in_web_form = True
		frappe.form_dict["web_form"] = deal_form  # a Deal form, but we insert a Lead
		lead = frappe.get_doc(
			{"doctype": "CRM Lead", "first_name": "Eve", "email": "wf-test-eve@test.invalid"}
		).insert(ignore_permissions=True)

		# "Qualification" is a Deal status; the guard must keep it off the Lead
		self.assertNotEqual(lead.status, "Qualification")

	# ---- field conditional logic ----

	def test_save_form_persists_field_conditional_rules(self):
		"""depends_on / mandatory_depends_on / read_only_depends_on authored per field in
		the builder are stored on the Web Form fields and returned by get_form_config, so
		the public page can honour them (same model as the framework's Web Form)."""
		name = make_form(
			"dep-rules",
			fields=[
				{"fieldname": "organization", "fieldtype": "Data"},
				{"fieldname": "website", "fieldtype": "Data", "depends_on": "eval:doc.organization"},
				{
					"fieldname": "phone",
					"fieldtype": "Data",
					"mandatory_depends_on": 'eval:doc.organization == "Acme"',
				},
				{
					"fieldname": "last_name",
					"fieldtype": "Data",
					"read_only_depends_on": "eval:doc.first_name",
				},
			],
			hidden_fields=[],
		)
		by = {f.fieldname: f for f in frappe.get_doc("Web Form", name).web_form_fields}
		self.assertEqual(by["website"].depends_on, "eval:doc.organization")
		self.assertEqual(by["phone"].mandatory_depends_on, 'eval:doc.organization == "Acme"')
		self.assertEqual(by["last_name"].read_only_depends_on, "eval:doc.first_name")
		self.assertFalse(by["organization"].depends_on)

		cfg = {f["fieldname"]: f for f in F.get_form_config(name)["fields"]}
		self.assertEqual(cfg["website"]["depends_on"], "eval:doc.organization")
		self.assertEqual(cfg["phone"]["mandatory_depends_on"], 'eval:doc.organization == "Acme"')
		self.assertEqual(cfg["last_name"]["read_only_depends_on"], "eval:doc.first_name")

	# ---- layout persistence ----

	def test_save_without_fields_key_preserves_layout(self):
		"""An update that omits `fields` (e.g. a settings-only save) keeps the existing
		layout instead of wiping it."""
		name = make_form("keep-layout")
		before = len(F.get_form_config(name)["fields"])
		self.assertTrue(before)  # seeded layout exists

		F.save_form(name=name, form={"title": "Renamed", "route": "keep-layout", "document_type": "CRM Lead"})

		self.assertEqual(len(F.get_form_config(name)["fields"]), before)

	# ---- field allowlist ----

	def test_save_form_rejects_denied_field(self):
		"""A payload can't map an internal field the picker excludes."""
		name = make_form("denied-field")
		with self.assertRaises(frappe.ValidationError):
			F.save_form(
				name=name,
				form={
					"title": "D",
					"route": "denied-field",
					"document_type": "CRM Lead",
					"fields": [{"fieldname": "converted", "fieldtype": "Check"}],
					"hidden_fields": [],
				},
			)

	def test_save_form_rejects_layout_break_shadowing_a_field(self):
		"""A break skips the catalog check, so it must not name a real field."""
		name = make_form("break-shadow")
		with self.assertRaises(frappe.ValidationError):
			F.save_form(
				name=name,
				form={
					"title": "B",
					"route": "break-shadow",
					"document_type": "CRM Lead",
					"fields": [{"fieldname": "converted", "fieldtype": "Section Break"}],
					"hidden_fields": [],
				},
			)

	def test_save_form_rejects_unknown_hidden_field(self):
		"""Only the system-managed mandatory fields may be hidden fields."""
		name = make_form("hidden-denied")
		with self.assertRaises(frappe.ValidationError):
			F.save_form(
				name=name,
				form={
					"title": "H",
					"route": "hidden-denied",
					"document_type": "CRM Lead",
					"fields": [{"fieldname": "first_name", "fieldtype": "Data"}],
					"hidden_fields": [{"fieldname": "converted", "fieldtype": "Check", "default": "1"}],
				},
			)

	def test_save_form_takes_fieldtype_from_catalog(self):
		"""fieldtype and options come from the doctype, not the payload."""
		name = make_form(
			"spoof-type",
			fields=[{"fieldname": "first_name", "fieldtype": "Attach", "options": "User"}],
			hidden_fields=[],
		)
		stored = frappe.get_doc("Web Form", name).web_form_fields[0]
		self.assertEqual(stored.fieldname, "first_name")
		self.assertEqual(stored.fieldtype, "Data")
		self.assertFalse(stored.options)

	# ---- draft dry-run ----

	def test_test_submit_validates_but_creates_nothing(self):
		name = make_form("dry-run")
		before = frappe.db.count("CRM Lead")
		res = F.test_submit_form(name, {"first_name": "Dry"})
		self.assertTrue(res["test"])
		self.assertEqual(frappe.db.count("CRM Lead"), before)
		# still enforces required
		with self.assertRaises(frappe.ValidationError):
			F.test_submit_form(name, {})

	# ---- scope ----

	def test_non_crm_web_form_is_out_of_scope(self):
		"""A Web Form from another module that happens to target CRM Lead must not be
		listed, read, published, or deleted through the CRM forms API."""
		other = frappe.get_doc(
			{
				"doctype": "Web Form",
				"title": "Other App Form",
				"route": "other-app-form",
				"doc_type": "CRM Lead",
				"module": "Core",  # not FCRM
				"is_standard": 0,
				"web_form_fields": [{"fieldname": "first_name", "fieldtype": "Data", "label": "First Name"}],
			}
		).insert(ignore_permissions=True)

		self.assertNotIn(other.name, [f["name"] for f in F.list_forms()])
		with self.assertRaises(frappe.ValidationError):
			F.get_form_config(other.name)
		with self.assertRaises(frappe.ValidationError):
			F.set_published(other.name, 1)
		with self.assertRaises(frappe.ValidationError):
			F.delete_form(other.name)

	# ---- permissions ----

	def test_non_manager_cannot_manage_forms(self):
		# a user without CRM-manager roles, to exercise the permission gate — created
		# in-transaction (no commit) so tearDown's rollback cleans it up
		if not frappe.db.exists("User", "sales-user@example.com"):
			frappe.get_doc(
				{
					"doctype": "User",
					"email": "sales-user@example.com",
					"first_name": "Sales",
					"roles": [{"role": "Sales User"}],
				}
			).insert(ignore_permissions=True)
		frappe.set_user("sales-user@example.com")
		with self.assertRaises(frappe.PermissionError):
			F.list_forms()
		with self.assertRaises(frappe.PermissionError):
			F.save_form(name=None, form={"title": "X", "route": "nope", "document_type": "CRM Lead"})


def make_user(email, role="Sales User"):
	if not frappe.db.exists("User", email):
		frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0],
				"send_welcome_email": 0,
				"roles": [{"role": role}],
			}
		).insert(ignore_permissions=True)
	return email


def submit(form_name, values, utm=None, consent=False):
	"""Insert the target record the way the public page's accept() call does."""
	doc_type = frappe.db.get_value("Web Form", form_name, "doc_type")
	frappe.flags.in_web_form = True
	frappe.form_dict["web_form"] = form_name
	frappe.form_dict["crm_utm"] = frappe.as_json(utm or {})
	frappe.form_dict["crm_consent"] = 1 if consent else 0
	try:
		return frappe.get_doc({"doctype": doc_type, **values}).insert(ignore_permissions=True)
	finally:
		frappe.flags.in_web_form = False
		for key in ("web_form", "crm_utm", "crm_consent"):
			frappe.form_dict.pop(key, None)


class TestFormWiring(IntegrationTestCase):
	# the custom fields come from crm.install.add_web_form_custom_fields (after_migrate)

	def tearDown(self):
		frappe.set_user("Administrator")
		frappe.flags.in_web_form = False
		for key in ("web_form", "crm_utm", "crm_consent"):
			frappe.form_dict.pop(key, None)
		frappe.db.rollback()

	# ---- templates ----

	def test_templates_listed_with_fields(self):
		templates = F.get_form_templates()
		keys = [t["key"] for t in templates]
		self.assertEqual(keys, ["contact", "quote", "visit", "promo"])
		self.assertTrue(all(t["fields"] for t in templates))

	def test_create_from_template_prefills_and_makes_route_unique(self):
		first = F.create_form(template="contact", title="Contact test", route="wf-contact-test")
		second = F.create_form(template="contact", title="Contact test", route="wf-contact-test")
		self.assertNotEqual(first["route"], second["route"])
		self.assertTrue(second["route"].startswith("wf-contact-test-"))

		cfg = F.get_form_config(first["name"])
		visible = [f["fieldname"] for f in cfg["fields"] if f["fieldtype"] not in F.LAYOUT_BREAKS]
		self.assertIn("first_name", visible)
		self.assertIn("mobile_no", visible)
		self.assertIn("crm_form_message", visible)
		self.assertEqual(cfg["settings"]["template"], "contact")
		self.assertTrue(cfg["settings"]["language"])
		self.assertIn("{business}", cfg["description"])

	def test_promo_template_turns_on_consent(self):
		cfg = F.get_form_config(F.create_form(template="promo", route="wf-promo-test")["name"])
		self.assertTrue(cfg["settings"]["consent_enabled"])
		self.assertTrue(cfg["settings"]["consent_text"])

	def test_blank_form_seeds_contact_layout(self):
		cfg = F.get_form_config(F.create_form(document_type="CRM Deal", route="wf-blank-deal")["name"])
		self.assertEqual(cfg["document_type"], "CRM Deal")
		self.assertTrue(cfg["fields"])

	def test_duplicate_copies_everything_as_draft(self):
		name = F.create_form(template="quote", route="wf-dup-src")["name"]
		F.set_published(name, 1)
		copy = F.duplicate_form(name)
		src, dup = F.get_form_config(name), F.get_form_config(copy["name"])
		self.assertEqual(dup["published"], 0)
		self.assertNotEqual(dup["route"], src["route"])
		self.assertEqual([f["fieldname"] for f in dup["fields"]], [f["fieldname"] for f in src["fields"]])
		self.assertEqual(dup["settings"]["template"], "quote")

	# ---- settings ----

	def test_settings_reject_inactive_assignee(self):
		inactive = make_user("wf-inactive@example.com")
		frappe.db.set_value("User", inactive, "enabled", 0)
		with self.assertRaises(frappe.ValidationError):
			form_settings.clean({"assign_mode": "user", "assign_to": inactive}, "CRM Lead")

	def test_settings_require_assignee_in_user_mode(self):
		with self.assertRaises(frappe.ValidationError):
			form_settings.clean({"assign_mode": "user"}, "CRM Lead")

	def test_settings_drop_unknown_keys_and_keep_existing(self):
		out = form_settings.clean({"bogus": 1, "notify_mode": "digest"}, "CRM Lead", {"template": "visit"})
		self.assertNotIn("bogus", out)
		self.assertEqual(out["template"], "visit")
		self.assertEqual(out["notify_mode"], "digest")

	def test_publish_needs_a_field(self):
		name = F.create_form(document_type="CRM Lead", route="wf-empty")["name"]
		cfg = F.get_form_config(name)
		with self.assertRaises(frappe.ValidationError):
			F.save_form(
				name,
				{
					**cfg,
					"fields": [f for f in cfg["fields"] if f["fieldtype"] in F.LAYOUT_BREAKS],
					"published": 1,
				},
			)

	# ---- submission wiring ----

	def test_submission_links_form_assigns_and_leaves_a_note(self):
		agent = make_user("wf-agent@example.com")
		name = F.create_form(template="contact", route="wf-wired")["name"]
		cfg = F.get_form_config(name)
		F.save_form(name, {**cfg, "settings": {"assign_mode": "user", "assign_to": agent}})

		lead = submit(
			name,
			{"first_name": "Ana", "mobile_no": "5550000001", "crm_form_message": "Need a repair"},
			utm={"utm_source": "instagram", "utm_medium": "social", "bogus": "x"},
		)
		self.assertEqual(lead.crm_web_form, name)
		self.assertEqual(lead.source, "Web Form")
		self.assertEqual(lead.lead_owner, agent)
		if lead.meta.has_field("utm_source"):
			self.assertEqual(lead.utm_source, "instagram")
		note = frappe.get_all(
			"Comment",
			filters={"reference_doctype": "CRM Lead", "reference_name": lead.name, "comment_type": "Info"},
			pluck="content",
		)
		self.assertTrue(any("Need a repair" in (c or "") for c in note))
		# the assignee is told, credited to the form rather than to "Guest"
		todo = frappe.get_all(
			"ToDo", filters={"reference_name": lead.name, "allocated_to": agent}, pluck="name"
		)
		self.assertTrue(todo)

	def test_the_form_credit_is_written_in_the_assignees_language(self):
		agent = make_user("wf-agent-es@example.com")
		frappe.db.set_value("User", agent, "language", "es")
		frappe.clear_cache(user=agent)
		name = F.create_form(template="contact", title="Contact us", route="wf-wired-es")["name"]
		cfg = F.get_form_config(name)
		F.save_form(name, {**cfg, "settings": {"assign_mode": "user", "assign_to": agent}})

		# Tag each translation with the language it was asked in: a test site may carry no
		# compiled crm catalog, so the Spanish words themselves are not what this checks.
		def tagged(message, lang=None, context=None):
			return f"[{lang}] {message}"

		with patch.object(wiring, "_", side_effect=tagged):
			lead = submit(name, {"first_name": "Eva", "mobile_no": "5550000009", "crm_form_message": "Hola"})
		texts = frappe.get_all(
			"CRM Notification",
			filters={"to_user": agent, "type": "Assignment", "reference_name": lead.name},
			pluck="notification_text",
		)
		self.assertTrue(texts)
		self.assertTrue(all("[es] Form «Contact us»" in (t or "") for t in texts), texts)

	def test_watchers_get_an_in_app_notification(self):
		watcher = make_user("wf-watcher@example.com")
		name = F.create_form(template="contact", route="wf-watch")["name"]
		cfg = F.get_form_config(name)
		F.save_form(name, {**cfg, "settings": {"notify_users": [watcher]}})
		lead = submit(name, {"first_name": "Leo", "mobile_no": "5550000002", "crm_form_message": "Hi"})
		rows = frappe.get_all(
			"CRM Notification",
			filters={"to_user": watcher, "type": "Form", "notification_type_doc": lead.name},
			pluck="name",
		)
		self.assertTrue(rows)

	def test_digest_mode_skips_instant_notification(self):
		watcher = make_user("wf-digest@example.com")
		name = F.create_form(template="contact", route="wf-digest")["name"]
		cfg = F.get_form_config(name)
		F.save_form(name, {**cfg, "settings": {"notify_users": [watcher], "notify_mode": "digest"}})
		lead = submit(name, {"first_name": "Max", "mobile_no": "5550000003", "crm_form_message": "Hi"})
		self.assertFalse(
			frappe.db.exists("CRM Notification", {"to_user": watcher, "notification_type_doc": lead.name})
		)

	def test_spoofed_form_for_other_doctype_is_ignored(self):
		deal_form = F.create_form(document_type="CRM Deal", route="wf-spoof")["name"]
		frappe.flags.in_web_form = True
		frappe.form_dict["web_form"] = deal_form
		lead = frappe.get_doc({"doctype": "CRM Lead", "first_name": "Zed"}).insert(ignore_permissions=True)
		self.assertFalse(lead.get("crm_web_form"))

	def test_utm_is_sanitized(self):
		frappe.form_dict["crm_utm"] = frappe.as_json({"utm_source": "x" * 400, "evil": "1", "utm_term": 5})
		utm = wiring.request_utm()
		self.assertEqual(len(utm["utm_source"]), wiring.MAX_UTM_LENGTH)
		self.assertNotIn("evil", utm)
		self.assertNotIn("utm_term", utm)
		frappe.form_dict["crm_utm"] = "not json"
		self.assertEqual(wiring.request_utm(), {})

	# ---- test submission ----

	def test_test_submission_reports_and_rolls_back(self):
		agent = make_user("wf-tester@example.com")
		name = F.create_form(template="contact", route="wf-test-run")["name"]
		cfg = F.get_form_config(name)
		F.save_form(name, {**cfg, "settings": {"assign_mode": "user", "assign_to": agent}})
		before = frappe.db.count("CRM Lead")
		report = F.run_test_submission(
			name, {"first_name": "Tess", "mobile_no": "5550000004", "crm_form_message": "Test"}
		)
		self.assertTrue(report["ok"], report)
		self.assertTrue(report["rolled_back"])
		self.assertEqual(report["record"]["owner"], agent)
		self.assertEqual(report["assignment"]["how"], "form")
		self.assertTrue(report["comment"])
		self.assertEqual(frappe.db.count("CRM Lead"), before)
		self.assertFalse(frappe.db.exists("CRM Lead", report["record"]["name"]))
		# the form itself survives the rollback
		self.assertTrue(frappe.db.exists("Web Form", name))

	def test_test_submission_reports_missing_required(self):
		name = F.create_form(template="contact", route="wf-test-missing")["name"]
		report = F.run_test_submission(name, {"first_name": "No phone"})
		self.assertFalse(report["ok"])
		self.assertTrue(report["error"])

	# ---- stats, submissions, share ----

	def test_stats_and_submissions_follow_the_form(self):
		name = F.create_form(template="contact", route="wf-stats")["name"]
		submit(name, {"first_name": "One", "mobile_no": "5550000005", "crm_form_message": "a"})
		submit(name, {"first_name": "Two", "mobile_no": "5550000006", "crm_form_message": "b"})
		row = next(f for f in F.list_forms() if f["name"] == name)
		self.assertEqual(row["stats"]["total"], 2)
		self.assertEqual(row["stats"]["last_7_days"], 2)
		self.assertTrue(row["stats"]["last_submission"])
		subs = F.get_form_submissions(name)
		self.assertEqual([r["title"] for r in subs["rows"]], ["Two", "One"])

	def test_qr_only_for_the_forms_own_link(self):
		name = F.create_form(template="contact", route="wf-qr")["name"]
		svg = F.get_form_qr(name, "https://example.com/crm-form/wf-qr?utm_source=flyer")
		self.assertIn("<svg", svg)
		with self.assertRaises(frappe.ValidationError):
			F.get_form_qr(name, "https://evil.example/phish")
		with self.assertRaises(frappe.ValidationError):
			F.get_form_qr(name, "javascript:alert(1)//crm-form/wf-qr")

	# ---- doco_marketing follow-up (only when the addon is installed) ----

	def test_campaign_enrollment_through_the_engine(self):
		if not form_settings.marketing_installed():
			self.skipTest("doco_marketing not installed")
		campaign = frappe.get_doc(
			{
				"doctype": "CRM Campaign",
				"title": "WF test follow-up",
				"type": "whatsapp",
				"status": "Active",
				"enrollment_trigger": "manual",
				"steps": [{"step_type": "wait", "wait_hours": 720}],
			}
		).insert(ignore_permissions=True)
		name = F.create_form(template="promo", route="wf-campaign")["name"]
		cfg = F.get_form_config(name)
		F.save_form(name, {**cfg, "settings": {"campaign": campaign.name}})
		lead = submit(
			name,
			{"first_name": "Cam", "mobile_no": "5550000007"},
			utm={"utm_source": "flyer", "utm_medium": "print"},
			consent=True,
		)
		self.assertTrue(
			frappe.db.exists("CRM Campaign Enrollment", {"campaign": campaign.name, "lead": lead.name})
		)
		touch = frappe.get_all(
			"CRM Touchpoint",
			filters={"reference_name": lead.name, "event": "form_submit"},
			fields=["utm_source", "channel"],
		)
		self.assertEqual(touch[0].utm_source, "flyer")
		self.assertTrue(
			frappe.db.exists(
				"Marketing Consent Log", {"source_form": "crm-form:wf-campaign", "action": "Grant"}
			)
		)
		# no send is queued by enrollment itself
		self.assertFalse(frappe.db.exists("Marketing Send Log", {"campaign": campaign.name}))

	# ---- forms made outside the builder (Desk) ----

	def test_desk_made_form_is_flagged_and_duplicates_clean(self):
		desk = frappe.get_doc(
			{
				"doctype": "Web Form",
				"title": "WF desk made",
				"route": "wf-desk-made",
				"doc_type": "CRM Deal",
				"module": "FCRM",
				"is_standard": 0,
				"web_form_fields": [
					{"fieldname": "first_name", "fieldtype": "Data", "label": "First Name"},
					{
						"fieldname": "contacts",
						"fieldtype": "Table",
						"label": "Contacts",
						"options": "CRM Contacts",
					},
					{
						"fieldname": "status",
						"fieldtype": "Link",
						"label": "Status",
						"options": "CRM Deal Status",
					},
				],
			}
		).insert(ignore_permissions=True)
		cfg = F.get_form_config(desk.name)
		self.assertEqual(set(cfg["incompatible_fields"]), {"Contacts", "Status"})
		row = next(f for f in F.list_forms() if f["name"] == desk.name)
		self.assertEqual(row["incompatible_fields"], 2)

		copy = F.get_form_config(F.duplicate_form(desk.name)["name"])
		self.assertEqual(copy["incompatible_fields"], [])
		self.assertEqual(
			[f["fieldname"] for f in copy["fields"] if f["fieldtype"] not in F.LAYOUT_BREAKS], ["first_name"]
		)
		self.assertIn("status", {h["fieldname"] for h in copy["hidden_fields"]})
		# the original stays exactly as it was
		self.assertEqual(len(frappe.get_doc("Web Form", desk.name).web_form_fields), 3)

	def test_consent_text_defaults_to_the_forms_language(self):
		name = F.create_form(template="contact", route="wf-consent-lang")["name"]
		cfg = F.get_form_config(name)
		F.save_form(name, {**cfg, "settings": {"language": "es", "consent_enabled": 1, "consent_text": ""}})
		es = F.get_form_config(name)
		self.assertEqual(
			es["settings"]["consent_text"],
			frappe._("Yes, send me offers and news from {business} on WhatsApp.", lang="es"),
		)
		self.assertEqual(es["default_consent_text"], es["settings"]["consent_text"])
		# a promo form created in Spanish starts with the Spanish opt-in text
		promo = F.get_form_config(F.create_form(template="promo", route="wf-promo-es", language="es")["name"])
		self.assertEqual(promo["settings"]["consent_text"], es["settings"]["consent_text"])


class TestFlowMessages(test_outbox.TestOutbox):
	def flow(self, status="Published", flow_id="123456789", account=None):
		# Plain WhatsApp Flow rows: only the doctype, not a companion builder, is required.
		frappe.set_user("Administrator")
		doc = frappe.get_doc(
			{
				"doctype": "WhatsApp Flow",
				"flow_name": "Flow " + uuid4().hex[:8],
				"whatsapp_account": account or self.account.name,
				"category": "LEAD_GENERATION",
				"screens": [{"screen_id": "SCREEN_A", "screen_title": "Quote", "terminal": 1}],
				"fields": [
					{
						"screen": "SCREEN_A",
						"field_name": "first_name",
						"field_type": "TextInput",
						"label": "Name",
						"required": 1,
						"enabled": 1,
					}
				],
			}
		).insert(ignore_permissions=True)
		frappe.db.set_value("WhatsApp Flow", doc.name, {"status": status, "flow_id": flow_id})
		frappe.set_user(self.users["one"])
		return doc.name

	def queue_flow(self, flow, request_id=None, body="Fill in the quote"):
		return api.queue_flow_message(
			self.doc.name,
			2,
			request_id or uuid4().hex,
			{"flow": flow, "body": body, "token_prefix": "wf1.abc"},
		)

	def test_outbox_flow_freezes_one_interactive_flow_and_replays_exactly(self):
		flow = self.flow()
		request = uuid4().hex
		first = self.queue_flow(flow, request_id=request)
		self.assertEqual(self.queue_flow(flow, request_id=request)["name"], first["name"])
		intent = api._load(first["name"])
		payload = json.loads(intent.payload)
		parameters = payload["interactive"]["action"]["parameters"]
		self.assertEqual(payload["interactive"]["type"], "flow")
		self.assertEqual(parameters["flow_id"], "123456789")
		self.assertTrue(parameters["flow_token"].startswith("wf1.abc."))
		self.assertEqual(parameters["flow_action_payload"], {"screen": "SCREEN_A"})
		self.assertEqual((intent.origin, intent.purpose, intent.state), ("Human", "manual", "Queued"))
		# A flow is not a template: the 24h customer window applies.
		self.assertTrue(requires_window(intent))
		with self.assertRaises(frappe.ValidationError):
			self.queue_flow(flow, request_id=request, body="Different")

	def test_outbox_flow_carries_the_choices_its_send_lists(self):
		flow = self.flow()
		data = {"slots": [{"id": "2026-10-09T16:00:00Z", "title": "Jue 9 oct 10:00"}]}
		result = api.queue_flow_message(
			self.doc.name,
			2,
			uuid4().hex,
			{"flow": flow, "body": "Agenda", "token_prefix": "cita", "data": data},
		)
		parameters = json.loads(api._load(result["name"]).payload)["interactive"]["action"]["parameters"]
		self.assertEqual(parameters["flow_action_payload"], {"screen": "SCREEN_A", "data": data})
		with self.assertRaises(frappe.ValidationError):
			api.queue_flow_message(
				self.doc.name, 2, uuid4().hex, {"flow": flow, "body": "Agenda", "data": ["not", "a", "dict"]}
			)

	def test_outbox_flow_evidence_only_after_provider_acceptance(self):
		flow = self.flow()
		name = self.queue_flow(flow)["name"]
		token = json.loads(api._load(name).payload)["interactive"]["action"]["parameters"]["flow_token"]
		self.assertIsNone(flow_messages.sent_with_token(token, self.peer))
		intent, _send = self.dispatch(name)
		self.assertEqual(intent.state, "Accepted", intent.reason_code)
		evidence = flow_messages.sent_with_token(token, self.peer)
		self.assertEqual((evidence.name, evidence.conversation), (name, self.doc.name))
		self.assertIsNone(flow_messages.sent_with_token(token, "5215550100111"))
		self.assertIsNone(flow_messages.sent_with_token(token + "x", self.peer))

	def test_outbox_flow_requires_published_flow_of_this_account(self):
		with self.assertRaises(frappe.ValidationError):
			self.queue_flow(self.flow(status="Draft", flow_id=None))
		frappe.set_user("Administrator")
		other = frappe.get_doc(
			{
				"doctype": "WhatsApp Account",
				"account_name": self.prefix + uuid4().hex[:8],
				"phone_id": "97" + str(int(uuid4().hex[:12], 16)),
				"status": "Active",
				"mode": "Demo",
				"is_default_incoming": 0,
				"is_default_outgoing": 0,
			}
		).insert()
		with self.assertRaises(frappe.ValidationError):
			self.queue_flow(self.flow(account=other.name))
		self.assertEqual(frappe.db.count(api.DOCTYPE, {"conversation": self.doc.name}), 0)

	def test_outbox_flow_form_link_is_additive_metadata(self):
		frappe.set_user("Administrator")
		# Any existing record: linking is metadata on this rolled-back conversation only.
		lead = frappe._dict(name=frappe.get_all("CRM Lead", pluck="name", limit=1)[0])
		generation = frappe.db.get_value("CRM Conversation", self.doc.name, "generation")
		self.assertIn(self.doc.name, form_links.whatsapp_conversations("+52 1 " + self.peer[-10:]))
		self.assertTrue(form_links.link(self.doc.name, "CRM Lead", lead.name, source="form:test"))
		self.assertTrue(form_links.link(self.doc.name, "CRM Lead", lead.name, source="form:test"))
		links = json.loads(frappe.db.get_value("CRM Conversation", self.doc.name, "context_links"))
		self.assertEqual([(r["doctype"], r["name"]) for r in links].count(("CRM Lead", lead.name)), 1)
		self.assertEqual(frappe.db.get_value("CRM Conversation", self.doc.name, "generation"), generation)
