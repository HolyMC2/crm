"""Salas rules without a bench: settings parsing, who a record names, previews, mentions."""

from unittest import TestCase

from crm.salas import rules

FIELDS = [
	{"fieldname": "technician", "fieldtype": "Link", "options": "User", "label": "Technician"},
	{"fieldname": "received_by", "fieldtype": "Link", "options": "Employee", "label": "Received By"},
	{"fieldname": "qc_by", "fieldtype": "Link", "options": "User", "label": "Checked By", "read_only": 1},
	{"fieldname": "customer", "fieldtype": "Link", "options": "Customer", "label": "Customer"},
	{
		"fieldname": "status",
		"fieldtype": "Select",
		"options": "Received\nIn Repair\nDelivered\nCancelled",
		"label": "Status",
	},
	{"fieldname": "is_closed", "fieldtype": "Check", "label": "Closed"},
	{"fieldname": "notes", "fieldtype": "Text", "label": "Notes"},
]


class TestSalasRules(TestCase):
	def test_lists_split_and_join(self):
		self.assertEqual(rules.split_list("a, b\nc\n\na"), ["a", "b", "c"])
		self.assertEqual(rules.join_list(["x", "y", "x", ""]), "x\ny")
		self.assertEqual(rules.member_fields("technician\nbad field\n_assign\n1x"), ["technician", "_assign"])

	def test_member_options_come_from_user_and_employee_links(self):
		options = rules.member_field_options(FIELDS)
		names = [o["fieldname"] for o in options]
		self.assertEqual(names[:2], ["_assign", "owner"])
		self.assertIn("technician", names)
		self.assertIn("received_by", names)
		self.assertNotIn("customer", names)
		kinds = {o["fieldname"]: o["kind"] for o in options}
		self.assertEqual(kinds["technician"], "user")
		self.assertEqual(kinds["received_by"], "employee")

	def test_suggestions_are_metadata_only(self):
		# the people it names by choice, not the ones it stamps (qc_by is read-only)
		self.assertEqual(rules.suggested_members(FIELDS), ["_assign", "technician", "received_by"])
		self.assertIn("qc_by", [o["fieldname"] for o in rules.member_field_options(FIELDS)])
		self.assertEqual(rules.suggested_rule(FIELDS), ("status", ["Delivered", "Cancelled"]))
		no_status = [f for f in FIELDS if f["fieldname"] != "status"]
		self.assertEqual(rules.suggested_rule(no_status), ("", []))
		self.assertEqual(rules.suggested_rule(no_status, submittable=True), ("docstatus", ["2"]))
		spanish = [{"fieldname": "status", "fieldtype": "Select", "options": "Abierta\nEntregada\nCancelada"}]
		self.assertEqual(rules.suggested_rule(spanish), ("status", ["Entregada", "Cancelada"]))

	def test_closed_options(self):
		options = {o["fieldname"]: o for o in rules.closed_field_options(FIELDS, submittable=True)}
		self.assertEqual(options["docstatus"]["options"], ["2"])
		self.assertEqual(options["status"]["options"], ["Received", "In Repair", "Delivered", "Cancelled"])
		self.assertEqual(options["is_closed"]["options"], ["1"])
		self.assertNotIn("notes", options)

	def test_is_closed(self):
		self.assertTrue(rules.is_closed("Delivered", ["Delivered", "Cancelled"]))
		self.assertFalse(rules.is_closed("In Repair", ["Delivered"]))
		self.assertTrue(rules.is_closed(1, ["1"]))
		self.assertTrue(rules.is_closed(2, ["2"]))
		self.assertFalse(rules.is_closed(None, ["1"]))
		self.assertFalse(rules.is_closed("Delivered", []))

	def test_body_is_cleaned_and_capped(self):
		self.assertEqual(rules.clean_body("  hola\x00\x07 mundo\r\n "), "hola mundo")
		self.assertEqual(rules.clean_body("a\tb\nc"), "a\tb\nc")
		self.assertEqual(len(rules.clean_body("x" * 5000)), rules.BODY_MAX)

	def test_preview(self):
		self.assertEqual(rules.preview("  la\n pantalla  llegó "), "la pantalla llegó")
		self.assertEqual(rules.preview("", files=2), "📎")
		self.assertEqual(rules.preview(""), "")
		long = rules.preview("y" * 300)
		self.assertEqual(len(long), rules.PREVIEW_MAX)
		self.assertTrue(long.endswith("…"))

	def test_mentions_reach_only_other_active_members(self):
		members = {"ana@x", "beto@x", "carla@x"}
		self.assertEqual(
			rules.mention_targets(["beto@x", "zoe@x", "ana@x", "beto@x", 3, "carla@x"], members, "ana@x"),
			["beto@x", "carla@x"],
		)
		self.assertEqual(rules.mention_targets(None, members, "ana@x"), [])

	def test_archive_days_in_range(self):
		self.assertEqual(rules.archive_days("3"), 3)
		self.assertEqual(rules.archive_days(-4), 0)
		self.assertEqual(rules.archive_days(10_000), rules.ARCHIVE_DAYS_MAX)
		self.assertEqual(rules.archive_days("x"), rules.ARCHIVE_DAYS_DEFAULT)

	def test_file_kind(self):
		self.assertEqual(rules.file_kind("foto.JPG"), "image")
		self.assertEqual(rules.file_kind("nota.webm", "audio/webm"), "audio")
		self.assertEqual(rules.file_kind("clip.mov"), "video")
		self.assertEqual(rules.file_kind("factura.pdf"), "file")
		self.assertEqual(rules.file_kind("sin-extension"), "file")
