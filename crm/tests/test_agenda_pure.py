"""Pure unit tests for crm.api.agenda unified search across sources and pendientes."""

import importlib.util
import sys
import types
import unittest
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]


def _make_stub_frappe():
	frappe_mod = types.ModuleType("frappe")

	class PermissionError(Exception):
		pass

	class ValidationError(Exception):
		pass

	def throw(msg, exc=None):
		raise (exc or ValidationError)(msg)

	frappe_mod.PermissionError = PermissionError
	frappe_mod.ValidationError = ValidationError
	frappe_mod.throw = throw
	frappe_mod._ = lambda text: text
	frappe_mod.whitelist = lambda *args, **kwargs: (
		args[0] if args and callable(args[0]) else (lambda fn: fn)
	)
	frappe_mod.session = types.SimpleNamespace(user="recepcion@example.com")
	frappe_mod.get_cached_value = lambda *args, **kwargs: "System User"
	frappe_mod.has_permission = lambda *args, **kwargs: True
	frappe_mod.get_installed_apps = lambda: ["frappe", "crm", "doco"]
	frappe_mod.db = types.SimpleNamespace(get_value=lambda *args, **kwargs: "")
	frappe_mod.get_all = lambda *args, **kwargs: []
	frappe_mod.get_list = lambda *args, **kwargs: []

	utils_mod = types.ModuleType("frappe.utils")
	utils_mod.get_system_timezone = lambda: "America/Mexico_City"
	caching_mod = types.ModuleType("frappe.utils.caching")
	caching_mod.http_cache = lambda *args, **kwargs: (lambda fn: fn)
	utils_mod.caching = caching_mod
	frappe_mod.utils = utils_mod
	return {
		"frappe": frappe_mod,
		"frappe.utils": utils_mod,
		"frappe.utils.caching": caching_mod,
	}


def _load_agenda_module():
	if "frappe" in sys.modules:
		import crm.api.agenda as mod

		return mod, None
	stubs = _make_stub_frappe()
	with patch.dict(sys.modules, stubs):
		if str(ROOT) not in sys.path:
			sys.path.insert(0, str(ROOT))
		buscar_spec = importlib.util.spec_from_file_location(
			"crm.utils.buscar", ROOT / "crm" / "utils" / "buscar.py"
		)
		buscar_mod = importlib.util.module_from_spec(buscar_spec)
		crm_pkg = types.ModuleType("crm")
		crm_pkg.__path__ = [str(ROOT / "crm")]
		utils_pkg = types.ModuleType("crm.utils")
		utils_pkg.__path__ = [str(ROOT / "crm" / "utils")]
		with patch.dict(
			sys.modules,
			{"crm": crm_pkg, "crm.utils": utils_pkg, "crm.utils.buscar": buscar_mod},
		):
			buscar_spec.loader.exec_module(buscar_mod)
			utils_pkg.buscar = buscar_mod
			agenda_spec = importlib.util.spec_from_file_location(
				"crm_agenda_pure_under_test", ROOT / "crm" / "api" / "agenda.py"
			)
			agenda_mod = importlib.util.module_from_spec(agenda_spec)
			agenda_spec.loader.exec_module(agenda_mod)
	return agenda_mod, stubs


AGENDA, _STUBS = _load_agenda_module()


def _doco_stubs(agenda_api, pendientes_api=None, search_fn=None):
	doco_pkg = types.ModuleType("doco")
	doco_agenda_pkg = types.ModuleType("doco.agenda")
	doco_agenda_pkg.api = agenda_api
	modules = {
		"doco": doco_pkg,
		"doco.agenda": doco_agenda_pkg,
		"doco.agenda.api": agenda_api,
	}
	if pendientes_api is not None:
		pend_pkg = types.ModuleType("doco.pendientes")
		pend_pkg.api = pendientes_api
		modules["doco.pendientes"] = pend_pkg
		modules["doco.pendientes.api"] = pendientes_api
	else:
		modules["doco.pendientes"] = None
		modules["doco.pendientes.api"] = None
	if search_fn is not None:
		docoutils_pkg = types.ModuleType("doco.docoutils")
		search_mod = types.ModuleType("doco.docoutils.search")
		search_mod.matches_tokens = search_fn
		docoutils_pkg.search = search_mod
		modules["doco.docoutils"] = docoutils_pkg
		modules["doco.docoutils.search"] = search_mod
	else:
		modules["doco.docoutils"] = None
		modules["doco.docoutils.search"] = None
	return modules


class TestAgendaSearchPure(unittest.TestCase):
	def setUp(self):
		self.fake_frappe = _make_stub_frappe()["frappe"]
		self.frappe_patch = patch.object(AGENDA, "frappe", self.fake_frappe)
		self.frappe_patch.start()
		self.addCleanup(self.frappe_patch.stop)

	def _agenda_api(self, sources_rows, query_many_fn):
		mod = types.ModuleType("doco.agenda.api")
		mod.sources = lambda: {"sources": sources_rows}
		mod.query_many = query_many_fn
		return mod

	def _pendientes_api(self, rows, enabled=True):
		mod = types.ModuleType("doco.pendientes.api")
		mod._bootstrap = lambda include_approvals=False: {"enabled": enabled}
		mod.bootstrap = lambda: {"enabled": enabled}
		mod.queue = lambda **kwargs: {"rows": rows, "has_more": False}
		return mod

	def test_permission_gate_blocks_guest_and_unauthorized(self):
		self.fake_frappe.session = types.SimpleNamespace(user="Guest")
		with self.assertRaises(self.fake_frappe.PermissionError):
			AGENDA.search("Maria")

		self.fake_frappe.session = types.SimpleNamespace(user="recepcion@example.com")
		self.fake_frappe.has_permission = lambda *args, **kwargs: False
		with self.assertRaises(self.fake_frappe.PermissionError):
			AGENDA.search("Maria")

	def test_finds_cita_order_appointment_and_pendiente_regardless_of_word_order(self):
		sources = [
			{"key": "Event", "enabled": True, "timeZone": "America/Mexico_City"},
			{"key": "Taller", "enabled": True, "timeZone": "America/Mexico_City"},
			{"key": "Patient Appointment", "enabled": True, "timeZone": "America/Mexico_City"},
			{"key": "Ausencias", "enabled": False, "reason": "No access"},
		]
		calls = []

		def query_many(keys, start_iso, end_iso):
			calls.append((list(keys), start_iso, end_iso))
			return {
				"results": {
					"Event": {
						"resources": [{"id": "recepcion@example.com", "title": "Recepción"}],
						"events": [
							{
								"id": "EV-10",
								"source": "Event",
								"kind": "cita",
								"title": "Corte · María López",
								"start": "2026-12-20T16:00:00Z",
								"end": "2026-12-20T16:30:00Z",
								"timeZone": "America/Mexico_City",
								"resourceIds": ["recepcion@example.com"],
								"status": "Scheduled",
							}
						],
					},
					"Taller": {
						"resources": [{"id": "tec@example.com", "title": "Carlos Ruiz"}],
						"events": [
							{
								"id": "RO-0042",
								"source": "Taller",
								"kind": "taller",
								"title": "RO-0042 · iPhone 13 · Maria Lopez",
								"start": "2026-12-19T18:00:00Z",
								"end": "2026-12-19T18:30:00Z",
								"timeZone": "America/Mexico_City",
								"resourceIds": ["tec@example.com"],
								"status": "In Repair",
							}
						],
					},
					"Patient Appointment": {
						"resources": [{"id": "PRAC-1", "title": "Dra. Sofía"}],
						"events": [
							{
								"id": "HLC-1",
								"source": "Patient Appointment",
								"title": "Consulta · María López",
								"start": "2026-12-10T15:00:00Z",
								"end": "2026-12-10T15:30:00Z",
								"timeZone": "America/Mexico_City",
								"resourceIds": ["PRAC-1"],
								"status": "Scheduled",
								"practitionerName": "Dra. Sofía",
							}
						],
					},
				}
			}

		pendientes = self._pendientes_api(
			[
				{
					"doctype": "ToDo",
					"name": "TD-77",
					"description": "Confirmar entrega a María López",
					"date": "2026-12-21",
					"time": "10:30",
					"status": "Open",
					"reference_type": "Customer",
					"reference_name": "CUST-1",
					"reference_label": "María López",
				}
			]
		)

		fixed_now = datetime(2026, 12, 18, 18, 0, tzinfo=UTC)
		with (
			patch.dict(sys.modules, _doco_stubs(self._agenda_api(sources, query_many), pendientes)),
			patch.object(AGENDA, "datetime") as mock_dt,
		):
			mock_dt.now.return_value = fixed_now
			mock_dt.combine = datetime.combine
			mock_dt.strptime = datetime.strptime
			mock_dt.fromisoformat = datetime.fromisoformat
			mock_dt.side_effect = lambda *a, **kw: datetime(*a, **kw)
			answer = AGENDA.search("lopez maria", start="2026-12-01", end="2026-12-31")

		self.assertEqual(len(calls), 1)
		self.assertEqual(calls[0][0], ["Event", "Taller", "Patient Appointment"])
		self.assertEqual(answer["timeZone"], "America/Mexico_City")
		# Upcoming nearest-first (RO-0042 Dec 19, EV-10 Dec 20, TD-77 Dec 21), then past (HLC-1 Dec 10).
		self.assertEqual(
			[(row["source"], row["id"]) for row in answer["results"]],
			[
				("Taller", "RO-0042"),
				("Event", "EV-10"),
				("tasks", "ToDo:TD-77"),
				("Patient Appointment", "HLC-1"),
			],
		)
		task_row = answer["results"][2]
		self.assertEqual(task_row["kind"], "task")
		self.assertFalse(task_row["allDay"])
		# 10:30 local in America/Mexico_City (UTC-6) converts to 16:30Z.
		self.assertEqual(task_row["start"], "2026-12-21T16:30:00Z")

	def test_uses_doco_search_matcher_when_installed(self):
		seen_queries = []

		def custom_matcher(query, *texts):
			seen_queries.append(query)
			return any("carlos" in str(t).lower() for t in texts)

		sources = [{"key": "Taller", "enabled": True, "timeZone": "America/Mexico_City"}]
		api = self._agenda_api(
			sources,
			lambda keys, s, e: {
				"results": {
					"Taller": {
						"resources": [{"id": "tec@example.com", "title": "Carlos Ruiz"}],
						"events": [
							{
								"id": "RO-9",
								"source": "Taller",
								"title": "RO-9 · Pantalla",
								"start": "2026-12-20T15:00:00Z",
								"end": "2026-12-20T15:30:00Z",
								"resourceIds": ["tec@example.com"],
								"status": "Open",
							}
						],
					}
				}
			},
		)
		with patch.dict(sys.modules, _doco_stubs(api, None, search_fn=custom_matcher)):
			answer = AGENDA.search("carlos", start="2026-12-01", end="2026-12-31")

		self.assertTrue(seen_queries)
		self.assertEqual([row["id"] for row in answer["results"]], ["RO-9"])

	def test_slices_wide_window_into_chunks_and_deduplicates(self):
		sources = [{"key": "Event", "enabled": True, "timeZone": "America/Mexico_City"}]
		spans = []

		def query_many(keys, start_iso, end_iso):
			spans.append((start_iso, end_iso))
			return {
				"results": {
					"Event": {
						"resources": [],
						"events": [
							{
								"id": "EV-SPAN",
								"source": "Event",
								"title": "Congreso anual",
								"start": "2026-12-20T15:00:00Z",
								"end": "2026-12-21T15:00:00Z",
								"status": "Scheduled",
							}
						],
					}
				}
			}

		with patch.dict(sys.modules, _doco_stubs(self._agenda_api(sources, query_many), None)):
			answer = AGENDA.search("congreso", start="2026-11-01", end="2027-02-28")

		self.assertEqual(len(spans), 3)
		for left_iso, right_iso in spans:
			delta = datetime.fromisoformat(right_iso.replace("Z", "+00:00")) - datetime.fromisoformat(
				left_iso.replace("Z", "+00:00")
			)
			self.assertLessEqual(delta.days, AGENDA.SEARCH_CHUNK_DAYS)
		self.assertEqual(len(answer["results"]), 1)

	def test_raises_when_every_source_fails_instead_of_returning_empty(self):
		sources = [{"key": "Event", "enabled": True, "timeZone": "America/Mexico_City"}]
		api = self._agenda_api(
			sources,
			lambda keys, s, e: {
				"results": {
					"Event": {
						"constraints": [
							{"code": "unavailable", "message": "Calendar unavailable", "severity": "block"}
						]
					}
				}
			},
		)
		with patch.dict(sys.modules, _doco_stubs(api, None)):
			with self.assertRaises(self.fake_frappe.ValidationError) as ctx:
				AGENDA.search("maria", start="2026-12-01", end="2026-12-31")
		self.assertIn("Calendar unavailable", str(ctx.exception))

	def test_short_query_skips_source_calls_and_invalid_range_throws(self):
		called = False

		def fail_if_called(*args, **kwargs):
			nonlocal called
			called = True
			return {"results": {}}

		sources = [{"key": "Event", "enabled": True, "timeZone": "America/Mexico_City"}]
		api = self._agenda_api(sources, fail_if_called)
		with patch.dict(sys.modules, _doco_stubs(api, None)):
			empty = AGENDA.search("a")
			self.assertEqual(empty["results"], [])
			self.assertFalse(called)
			with self.assertRaises(self.fake_frappe.ValidationError):
				AGENDA.search("maria", start="2026-12-31", end="2026-12-01")
			with self.assertRaises(self.fake_frappe.ValidationError):
				AGENDA.search("maria", start="2026-01-01", end="2027-06-01")


if __name__ == "__main__":
	unittest.main()
