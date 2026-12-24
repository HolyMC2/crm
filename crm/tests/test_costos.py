"""A cost never reaches who may not see it, whatever a page asks a list or a record for. Which field is a cost is the hiding app's word, so here a ToDo's priority is one."""

import json
from unittest import TestCase, skipIf
from unittest.mock import patch

try:
	import frappe
	from frappe.tests import IntegrationTestCase

	from crm.api import doc, documentos, exportar, list_export, whatsapp

	HAS_FRAPPE = True
except ImportError:
	HAS_FRAPPE = False
	IntegrationTestCase = TestCase

COST = "priority"
ANSWERS = {
	"muelle_cost_hidden": ["crm.tests.test_costos.is_hidden"],
	"muelle_cost_fields": ["crm.tests.test_costos.cost_fields"],
	"muelle_cost_query": ["crm.tests.test_costos.without_cost"],
}
STATE = {"hidden": False}


def is_hidden(user):
	return STATE["hidden"]


def cost_fields(doctype):
	return frozenset({COST}) if doctype == "ToDo" else frozenset()


def without_cost(doctype, query):
	left = dict(query)
	for key, value in query.items():
		if isinstance(value, dict):
			left[key] = {name: asked for name, asked in value.items() if name != COST}
		elif isinstance(value, list):
			left[key] = [part for part in value if COST not in str(part)]
		elif COST in str(value):
			left.pop(key)
	return left


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestCostos(IntegrationTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		self.addCleanup(frappe.db.rollback)
		self.addCleanup(STATE.update, hidden=False)
		real = frappe.get_hooks
		hooks = patch.object(
			frappe,
			"get_hooks",
			lambda hook=None, *args, **kwargs: ANSWERS.get(hook) or real(hook, *args, **kwargs),
		)
		hooks.start()
		self.addCleanup(hooks.stop)
		self.word = f"costo {frappe.generate_hash(length=8)}"
		self.names = {}
		for level in ("High", "Low", "Medium"):
			todo = frappe.get_doc({"doctype": "ToDo", "description": self.word, COST: level})
			self.names[todo.insert(ignore_permissions=True).name] = level
		self.mine = [["description", "like", f"%{self.word}%"]]
		self.dear = [*self.mine, [COST, "=", "High"]]

	def both(self, ask):
		"""What `ask` answers whoever sees costs, then whoever does not."""
		out = []
		for hidden in (False, True):
			STATE["hidden"] = hidden
			out.append(ask())
		return out

	def test_a_list_has_no_cost_column_condition_or_order(self):
		def names(**asked):
			page = documentos.rows("ToDo", **asked)["rows"]
			return [self.names[row["name"]] for row in page if row["name"] in self.names]

		shown, hidden = self.both(lambda: documentos.rows("ToDo", filters=self.mine, fields=[COST])["rows"])
		self.assertEqual({row["fields"][COST] for row in shown}, {"High", "Low", "Medium"})
		self.assertEqual([row for row in hidden if COST in row["fields"]], [])
		self.assertEqual(len(hidden), 3)
		shown, hidden = self.both(lambda: names(filters=self.dear))
		self.assertEqual((shown, len(hidden)), (["High"], 3))
		up, down = (
			self.both(lambda way=way: names(filters=self.mine, order_by=f"{COST} {way}"))
			for way in ("asc", "desc")
		)
		self.assertEqual(up[0], down[0][::-1])
		self.assertEqual(up[1], down[1])

	def test_neither_do_its_counts(self):
		shown, hidden = self.both(lambda: documentos.counts("ToDo", chips={"caras": self.dear})["caras"])
		self.assertEqual((shown, hidden), (1, 3))
		shown, hidden = self.both(
			lambda: documentos.facets("ToDo", fields={"status": self.dear})["status"]["values"][0]["count"]
		)
		self.assertEqual((shown, hidden), (1, 3))

	def test_the_list_and_the_form_do_not_offer_it(self):
		def offered():
			columns = [col["fieldname"] for col in documentos.floor("ToDo")["columns"]]
			controls = [row["fieldname"] for row in documentos.form("ToDo", fields=[COST])["fields"]]
			return COST in columns, controls

		with patch.object(documentos, "FLOOR_COLUMNS", 20):
			self.assertEqual(self.both(offered), [(True, [COST]), (False, [])])

	def test_a_record_and_its_history_say_none(self):
		name = next(iter(self.names))
		diff = {"changed": [[COST, "Low", "High"], ["status", "Open", "Closed"]]}
		frappe.get_doc(
			{"doctype": "Version", "ref_doctype": "ToDo", "docname": name, "data": json.dumps(diff)}
		).insert(ignore_permissions=True)

		def read():
			record = documentos.record("ToDo", name)
			return {
				"record": record["doc"].get(COST) or None,
				"datos": [row["value"] for row in record["fields"] if row["fieldname"] == COST],
				"parts": documentos.record_parts(frappe.get_doc("ToDo", name))["doc"].get(COST) or None,
				"history": [
					len(event["changes"]) for event in record["activity"]["events"] if event.get("changes")
				],
			}

		shown, hidden = self.both(read)
		self.assertEqual(shown, {"record": "High", "datos": ["High"], "parts": "High", "history": [2]})
		self.assertEqual(hidden, {"record": None, "datos": [], "parts": None, "history": [1]})

	def test_a_copy_starts_without_it_and_is_saved_with_it(self):
		source = {"duplicate": next(iter(self.names))}
		shown, hidden = self.both(lambda: documentos.draft("ToDo", source=source)["doc"].get(COST) or None)
		self.assertEqual((shown, hidden), ("High", None))
		saved = documentos.save("ToDo", values={}, source=source)["name"]
		self.assertEqual(frappe.db.get_value("ToDo", saved, COST), "High")

	def test_the_general_list_neither(self):
		def ask(**asked):
			filters = {"description": ["like", f"%{self.word}%"], **asked.pop("filters", {})}
			return doc.get_data("ToDo", filters=filters, order_by=f"{COST} asc", **asked)

		def listed():
			columns = [{"label": "x", "key": "name"}, {"label": "y", "key": COST}]
			got = ask(columns=columns, rows=["name", COST])
			offered = [field["fieldname"] for field in got["fields"]]
			return (
				len([row for row in got["data"] if COST in row]),
				[col["key"] for col in got["columns"]],
				COST in offered,
			)

		self.assertEqual(self.both(listed), [(3, ["name", COST], True), (0, ["name"], False)])
		dear = {"filters": {COST: "High"}, "rows": ["name"]}
		shown, hidden = self.both(lambda: ask(**dear)["total_count"])
		self.assertEqual((shown, hidden), (1, 3))

		def board():
			columns = [{"name": "High"}, {"name": "Low"}]
			view = {"view_type": "kanban"}
			got = ask(column_field=COST, kanban_columns=columns, kanban_fields=[COST], view=view)
			return [column["column"]["all_count"] for column in got["data"]], got["kanban_fields"]

		self.assertEqual(self.both(board), [([1, 1], [COST]), ([3, 3], [])])

	def test_nor_a_file_with_the_list(self):
		def file():
			header, data = list_export.build_export("ToDo", ["name", COST], filters=self.dear)
			return len(header), len(data)

		self.assertEqual(self.both(file), [(2, 1), (1, 3)])
		shown, hidden = self.both(lambda: exportar._list_args("ToDo", self.dear, None)[2])
		self.assertEqual((shown, hidden), (self.dear, self.mine))

	def test_nor_a_message_that_names_the_field(self):
		self.assertEqual(self.both(lambda: whatsapp._token_allowed("ToDo", COST)), [True, False])

	def test_the_shell_knows_whether_costs_show(self):
		capabilities = self.both(lambda: documentos.get_capabilities("documentos")["capabilities"])
		if not all(capabilities):
			self.skipTest("ERPNext is not installed")
		self.assertEqual([each["costs"] for each in capabilities], [True, False])

	def test_an_answer_that_fails_never_shows_the_cost(self):
		STATE["hidden"] = True
		for hook in ("muelle_cost_fields", "muelle_cost_query"):
			with patch.dict(ANSWERS, {hook: ["crm.tests.test_costos.missing"]}):
				with self.assertRaises(Exception):
					documentos.rows("ToDo", filters=self.dear, fields=[COST])
