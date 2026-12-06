"""What a thread message says about a picture or document doco read (conversation_threads.media_reading),
and that a site without doco's reading fields asks for none of them."""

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
