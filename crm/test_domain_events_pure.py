# Copyright (c) 2026, Doco and contributors
"""Pure unit tests for CRM hook-only domain event emission (zero doco dependency)."""

from __future__ import annotations

import ast
import importlib
import sys
import types
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).resolve().with_name("domain_events.py")


def _make_stub():
	stub = types.ModuleType("frappe")
	stub.flags = types.SimpleNamespace(in_migrate=False, in_install=False)
	stub.session = types.SimpleNamespace(user="vendedor@example.com")
	stub.hooks = []
	stub.attrs = {}
	stub.errors = []
	stub.status_types = {"Ganado": "Won", "Perdido": "Lost", "En curso": "Ongoing"}
	stub.get_hooks = lambda name: stub.hooks if name == "muelle_domain_event_sink" else []
	stub.get_attr = lambda path: stub.attrs[path]
	stub.log_error = lambda **kw: stub.errors.append(kw)
	stub.db = types.SimpleNamespace(
		get_value=lambda dt, name, field: stub.status_types.get(name) if dt == "CRM Deal Status" else None
	)
	utils = types.ModuleType("frappe.utils")
	utils.flt = lambda v: float(v or 0.0)
	return stub, utils


class FakeDoc(dict):
	def __init__(self, doctype, name, *, before_status=None, **fields):
		super().__init__(**fields)
		self.doctype = doctype
		self.name = name
		self._before = FakeDoc(doctype, name, status=before_status) if before_status is not None else None

	def get_doc_before_save(self):
		return self._before


class TestCRMDomainEvents(unittest.TestCase):
	def setUp(self):
		self.stub, self.utils = _make_stub()
		self._saved = {k: sys.modules.get(k) for k in ("frappe", "frappe.utils", "crm.domain_events")}
		sys.modules["frappe"] = self.stub
		sys.modules["frappe.utils"] = self.utils
		sys.modules.pop("crm.domain_events", None)
		self.mod = importlib.import_module("crm.domain_events")

	def tearDown(self):
		for key, original in self._saved.items():
			if original is None:
				sys.modules.pop(key, None)
			else:
				sys.modules[key] = original

	def test_zero_cross_app_imports(self):
		tree = ast.parse(MODULE_PATH.read_text(encoding="utf-8"))
		for node in ast.walk(tree):
			if isinstance(node, ast.Import):
				for alias in node.names:
					self.assertFalse(alias.name.startswith("doco"))
			elif isinstance(node, ast.ImportFrom) and node.module:
				self.assertFalse(node.module.startswith("doco"))

	def test_noop_without_doco_and_fail_open_on_sink_exception(self):
		lead = FakeDoc("CRM Lead", "LEAD-1", lead_name="Laura")
		self.assertEqual(self.mod.on_lead_insert(lead), 0)

		self.stub.hooks = ["broken.sink"]
		self.stub.attrs = {"broken.sink": lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("boom"))}
		self.assertEqual(self.mod.on_lead_insert(lead), 0)
		self.assertEqual(len(self.stub.errors), 1)

	def test_deal_won_lost_and_lead_created_events(self):
		events = []
		self.stub.hooks = ["sink.emit"]
		self.stub.attrs = {"sink.emit": lambda ev, **kw: events.append((ev, kw))}

		lead = FakeDoc("CRM Lead", "LEAD-9", lead_name="Jorge", source="WhatsApp", status="New")
		won = FakeDoc(
			"CRM Deal",
			"DEAL-1",
			status="Ganado",
			before_status="En curso",
			organization_name="Taller Sol",
			deal_value=4500,
			currency="MXN",
		)
		won_repeat = FakeDoc("CRM Deal", "DEAL-1", status="Ganado", before_status="Ganado")
		lost = FakeDoc(
			"CRM Deal",
			"DEAL-2",
			status="Perdido",
			before_status="En curso",
			organization_name="Comercial Luna",
			lost_reason="Precio",
		)

		self.assertEqual(self.mod.on_lead_insert(lead), 1)
		self.assertEqual(self.mod.on_deal_update(won), 1)
		self.assertEqual(self.mod.on_deal_update(won_repeat), 0)
		self.assertEqual(self.mod.on_deal_update(lost), 1)

		self.assertEqual([e[0] for e in events], ["lead.created", "deal.won", "deal.lost"])
		self.assertEqual(events[1][1]["amount"], 4500.0)
		self.assertEqual(events[2][1]["meta"]["lost_reason"], "Precio")


if __name__ == "__main__":
	unittest.main()
