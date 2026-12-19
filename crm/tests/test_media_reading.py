"""What a thread message says about a picture or document doco read (conversation_threads.media_reading), the card an app draws for it (a proof's check, only for whom the app allows), and that a site without doco's reading fields asks for none of them."""

import unittest
from unittest.mock import patch

import frappe

from crm.api import conversation_threads as api


class TestMediaReading(unittest.TestCase):
	def test_a_read_proof_carries_its_line(self):
		row = frappe._dict(
			doco_lectura_estado="Listo",
			doco_lectura_tipo="comprobante_pago",
			doco_lectura="comprobante de pago, $600.00,  BBVA — en revisión",
		)
		self.assertEqual(
			api.media_reading(row),
			{
				"media_state": "Listo",
				"media_kind": "comprobante_pago",
				"media_label": "comprobante de pago, $600.00, BBVA — en revisión",
			},
		)

	def test_a_skipped_or_failed_read_has_no_line_but_says_so(self):
		for state in ("Omitido:linea", "Error:lectura"):
			got = api.media_reading(frappe._dict(doco_lectura_estado=state, doco_lectura="viejo"))
			self.assertEqual((got["media_state"], got["media_label"]), (state, None))

	def test_a_message_nobody_read(self):
		self.assertEqual(
			api.media_reading(frappe._dict()), {"media_state": None, "media_kind": None, "media_label": None}
		)

	def test_a_queue_row_previews_what_the_reading_found(self):
		self.assertEqual(
			api.preview_text({"content": "Imagen", "media_label": "Foto del equipo: pantalla estrellada"}),
			"Foto del equipo: pantalla estrellada",
		)
		self.assertEqual(api.preview_text({"content": "Imagen", "media_label": None}), "Imagen")

	def test_without_doco_the_fields_are_not_asked_for(self):
		with patch.object(frappe.db, "has_column", return_value=False):
			self.assertEqual(api._reading_fields("WhatsApp Message"), [])
		with patch.object(frappe.db, "has_column", return_value=True):
			self.assertEqual(api._reading_fields("Messenger Message"), list(api.READING))

	def test_a_read_proof_carries_the_card_its_app_draws_in_one_call(self):
		calls = []

		def cards(doctype, names):
			calls.append((doctype, names))
			return {"m2": {"name": "CPG-1", "monto": 600}}

		messages = [
			{"id": "m1", "media_state": None},
			{"id": "m2", "media_state": "Listo"},
			{"id": "m3", "media_state": "Omitido:linea"},
			{"id": "m4", "media_state": "Listo"},
		]
		with (
			patch.object(frappe, "get_hooks", return_value=["app.cards"]),
			patch.object(frappe, "get_attr", return_value=cards),
		):
			api.with_media_cards("WhatsApp Message", messages, "id")
		self.assertEqual(calls, [("WhatsApp Message", ["m2", "m4"])])
		self.assertEqual(messages[1]["media_card"], {"name": "CPG-1", "monto": 600})
		self.assertEqual([m for m in messages if "media_card" in m], [messages[1]])

	def test_whom_the_app_gives_no_card_gets_no_amount_and_a_failing_app_breaks_no_thread(self):
		messages = [{"name": "m1", "doco_lectura_estado": "Listo"}]
		with (
			patch.object(frappe, "get_hooks", return_value=["app.cards"]),
			patch.object(frappe, "get_attr", return_value=lambda doctype, names: {}),
		):
			api.with_media_cards("WhatsApp Message", messages, "name")
		self.assertNotIn("media_card", messages[0])

		def broken(doctype, names):
			raise RuntimeError("down")

		with (
			patch.object(frappe, "get_hooks", return_value=["app.cards"]),
			patch.object(frappe, "get_attr", return_value=broken),
			patch.object(frappe, "log_error") as logged,
		):
			api.with_media_cards("WhatsApp Message", messages, "name")
		self.assertNotIn("media_card", messages[0])
		# the app's path names the entry; the traceback stays its message
		logged.assert_called_once_with(title="crm_media_cards app.cards")
