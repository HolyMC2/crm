"""The server-translation guard (check_server_translations.py), on a throwaway tree."""

import contextlib
import importlib.util
import io
import json
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location(
	"check_server_translations", SCRIPTS / "check_server_translations.py"
)
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)

CATALOG = """msgid ""
msgstr ""
"Language: es_ES\\n"

msgid "Choose a valid lead."
msgstr "Elige un prospecto válido."

msgctxt "farewell"
msgid "Bye"
msgstr "Adiós"

#, fuzzy
msgid "Draft"
msgstr "Borrador"

msgid ""
"A long "
"message"
msgstr ""
"Un mensaje "
"largo"
# no blank line before the next entries
msgid "Saved."
msgstr "Guardado."
msgctxt "Productos"
msgid "Group"
msgstr "Grupo"
msgid "Open"
msgstr "Abrir"
"""


class ServerTranslationGuardTests(unittest.TestCase):
	def setUp(self):
		self.tmp = tempfile.TemporaryDirectory()
		self.addCleanup(self.tmp.cleanup)
		self.root = Path(self.tmp.name)
		self.catalog = self.root / "es.po"
		self.catalog.write_text(CATALOG, encoding="utf-8")
		self.baseline = self.root / "baseline.json"
		self.baseline.write_text("[]\n", encoding="utf-8")
		self.source(
			"crm/api/leads.py",
			'from frappe import _\n\n_("Choose a valid lead.")\n_("Bye", context="farewell")\n_("A long message")\n',
		)

	def source(self, relative, text):
		path = self.root / relative
		path.parent.mkdir(parents=True, exist_ok=True)
		path.write_text(text, encoding="utf-8")

	def run_guard(self, *argv):
		out = io.StringIO()
		with contextlib.redirect_stdout(out):
			rc = guard.main(
				list(argv), root=self.root, catalog_path=self.catalog, baseline_path=self.baseline
			)
		return rc, out.getvalue()

	def test_translated_messages_pass(self):
		self.assertEqual(self.run_guard(), (0, ""))

	def test_a_new_message_without_msgstr_fails_with_its_line(self):
		self.source("crm/api/deals.py", 'from frappe import _\n\n\n_("Deal not found.")\n')
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("crm/api/deals.py:4: no es-MX msgstr in crm/locale/es.po for 'Deal not found.'", out)

	def test_a_context_falls_back_to_the_plain_entry_but_not_the_reverse(self):
		self.source(
			"crm/api/more.py",
			'from frappe import _\n\n_("Choose a valid lead.", None, "Leads")\n_("Open", context="Tabs")\n_("Bye")\n',
		)
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertEqual(out.count("no es-MX msgstr"), 1)
		self.assertIn("for 'Bye'", out)

	def test_fuzzy_is_untranslated(self):
		self.source("crm/api/more.py", 'from frappe import _\n\n_("Draft")\n')
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("for 'Draft'", out)

	def test_entries_without_a_blank_line_between_them_keep_their_own_key(self):
		self.source(
			"crm/api/more.py",
			'from frappe import _\n\n_("Saved.")\n_("Group", context="Productos")\n_("Open")\n',
		)
		self.assertEqual(self.run_guard(), (0, ""))

	def test_frappe_dot_underscore_is_read_too(self):
		self.source("crm/api/more.py", 'import frappe\n\nfrappe._("Deal not found.")\n')
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("crm/api/more.py:3: no es-MX msgstr", out)

	def test_tests_patches_and_built_messages_are_not_read(self):
		for relative in ("crm/tests/test_x.py", "crm/patches/v1/fix.py", "crm/api/test_y.py"):
			self.source(relative, 'from frappe import _\n\n_("Only in a test")\n')
		self.source("crm/api/built.py", 'from frappe import _\n\nname = "x"\n_(f"Hello {name}")\n_(name)\n')
		self.assertEqual(self.run_guard(), (0, ""))

	def test_the_baseline_only_shrinks(self):
		self.source("crm/api/deals.py", 'from frappe import _\n\n_("Deal not found.")\n')
		self.baseline.write_text(json.dumps([[None, "Deal not found."], [None, "Choose a valid lead."]]))
		rc, out = self.run_guard()
		self.assertEqual(rc, 1)
		self.assertIn("1 message(s) in baseline.json have a msgstr now or left the code", out)
		self.assertEqual(self.run_guard("--prune")[0], 0)
		self.assertEqual(json.loads(self.baseline.read_text()), [[None, "Deal not found."]])
		self.source("crm/api/later.py", 'from frappe import _\n\n_("Another one")\n')
		self.run_guard("--prune")
		self.assertEqual(json.loads(self.baseline.read_text()), [[None, "Deal not found."]])
		self.assertEqual(self.run_guard()[0], 1)


if __name__ == "__main__":
	unittest.main()
