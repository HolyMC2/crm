"""Pure tests for shop sales backfill batch validation and receipt summarization."""

import importlib.util
import pathlib
import types
import unittest

_rules_path = pathlib.Path(__file__).resolve().parent / "services" / "backfill_rules.py"
_spec = importlib.util.spec_from_file_location("crm_backfill_rules", _rules_path)
R = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(R)

STAGES = ("Nuevo", "Contactado", "Cotizado", "Negociación", "Ganado", "Perdido")


class TestShopSalesBackfillPure(unittest.TestCase):
	def test_clamp_batch_size_defaults_and_bounds(self):
		self.assertEqual(R.clamp_batch_size(None), R.DEFAULT_API_BATCH)
		self.assertEqual(R.clamp_batch_size(""), R.DEFAULT_API_BATCH)
		self.assertEqual(R.clamp_batch_size("150"), 150)
		self.assertEqual(R.clamp_batch_size(500), 500)
		for bad in (0, -5, 501, True, False, "abc"):
			with self.assertRaises(ValueError):
				R.clamp_batch_size(bad)

	def test_summarize_batch_tracks_remaining_stage_counts_and_blocked(self):
		planned = [
			types.SimpleNamespace(name="D-1", from_status="New Lead", to_status="Nuevo", blocked=False),
			types.SimpleNamespace(name="D-2", from_status="Quote Sent", to_status="Cotizado", blocked=False),
			types.SimpleNamespace(name="D-3", from_status="Quote Sent", to_status="Cotizado", blocked=False),
			types.SimpleNamespace(name="D-4", from_status="Mystery", to_status=None, blocked=True),
		]
		receipt = R.summarize_batch(
			planned,
			planned[:2],
			stages=STAGES,
			at="2026-12-25 01:00:00",
			by="owner@example.com",
			pipeline="shop-sales",
		)
		self.assertEqual(receipt["moved"], 2)
		self.assertEqual(receipt["remaining"], 1)
		self.assertFalse(receipt["done"])
		self.assertEqual(receipt["skipped_blocked"], 1)
		self.assertEqual(receipt["to_stage"]["Nuevo"], 1)
		self.assertEqual(receipt["to_stage"]["Cotizado"], 1)
		self.assertEqual(receipt["blocked"], [{"name": "D-4", "from": "Mystery"}])

		final = R.summarize_batch(
			planned[:1],
			planned[:1],
			stages=STAGES,
			at="2026-12-25 01:00:02",
			by="owner@example.com",
			pipeline="shop-sales",
		)
		self.assertTrue(final["done"])
		self.assertEqual(final["remaining"], 0)
