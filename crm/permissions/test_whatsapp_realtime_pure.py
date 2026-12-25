"""Pure unit tests for WhatsApp realtime payload metadata, insert/status detection, and scoped single-message reads."""

from __future__ import annotations

import importlib
import importlib.util
import pathlib
import sys
import types
import unittest
from unittest.mock import MagicMock, patch

_ROOT = pathlib.Path(__file__).resolve().parents[2]


class _AttrDict(dict):
	def __getattr__(self, key):
		try:
			return self[key]
		except KeyError as exc:
			raise AttributeError(key) from exc

	def __setattr__(self, key, value):
		self[key] = value

	def __delattr__(self, key):
		try:
			del self[key]
		except KeyError as exc:
			raise AttributeError(key) from exc


def _ensure_frappe_stubs():
	"""Install minimal frappe stubs only when running outside a bench environment."""
	if importlib.util.find_spec("frappe") is not None:
		return None

	saved = {}

	def _put(name, mod):
		saved[name] = sys.modules.get(name)
		sys.modules[name] = mod

	class _PermissionError(Exception):
		pass

	class _DoesNotExistError(Exception):
		pass

	class _ValidationError(Exception):
		pass

	class _TooManyRequestsError(Exception):
		pass

	frappe_mod = types.ModuleType("frappe")
	frappe_mod._ = lambda s: s
	frappe_mod._dict = _AttrDict
	frappe_mod.PermissionError = _PermissionError
	frappe_mod.DoesNotExistError = _DoesNotExistError
	frappe_mod.ValidationError = _ValidationError
	frappe_mod.TooManyRequestsError = _TooManyRequestsError
	frappe_mod.whitelist = lambda *a, **kw: (a[0] if a and callable(a[0]) else (lambda fn: fn))
	frappe_mod.session = _AttrDict(user="sales@example.invalid")
	frappe_mod.local = _AttrDict(message_log=[])
	frappe_mod.db = _AttrDict(
		after_commit=_AttrDict(add=MagicMock()),
		after_rollback=_AttrDict(add=MagicMock()),
		exists=MagicMock(return_value=True),
		get_value=MagicMock(return_value=None),
		get_values=MagicMock(return_value=[]),
		has_column=MagicMock(return_value=True),
	)
	frappe_mod.get_roles = MagicMock(return_value=["Sales User"])
	frappe_mod.get_installed_apps = MagicMock(return_value=["crm", "frappe_whatsapp"])
	frappe_mod.get_all = MagicMock(return_value=[])
	frappe_mod.get_meta = MagicMock()
	frappe_mod.get_hooks = MagicMock(return_value=[])
	frappe_mod.publish_realtime = MagicMock()
	frappe_mod.utils = _AttrDict(escape_html=lambda s: str(s))

	def _throw(msg, exc=None):
		raise (exc or _ValidationError)(msg)

	frappe_mod.throw = _throw
	_put("frappe", frappe_mod)

	frappe_model = types.ModuleType("frappe.model")
	frappe_model.get_permitted_fields = MagicMock(return_value=[])
	_put("frappe.model", frappe_model)

	frappe_perms = types.ModuleType("frappe.permissions")
	frappe_perms.add_permission = MagicMock()
	frappe_perms.update_permission_property = MagicMock()
	frappe_perms.has_permission = MagicMock(return_value=True)
	_put("frappe.permissions", frappe_perms)

	# Package stub for crm.api so importing crm.api.whatsapp avoids crm/api/__init__.py
	# (which pulls BeautifulSoup and frappe.desk helpers unavailable outside a bench).
	crm_api_pkg = types.ModuleType("crm.api")
	crm_api_pkg.__path__ = [str(_ROOT / "crm" / "api")]
	_put("crm.api", crm_api_pkg)

	for mod_name, attrs in (
		("crm.api.costs", {"hidden_fields": lambda *a, **kw: set()}),
		("crm.api.doc", {"_assigned_users_for_document": lambda *a, **kw: []}),
		(
			"crm.api.outbox_bridge",
			{
				"assert_send_account": lambda a: a,
				"person_reply": MagicMock(),
				"native_states": lambda rows: rows,
			},
		),
		("crm.fcrm.doctype.crm_notification.crm_notification", {"notify_user": MagicMock()}),
		("crm.utils.query", {"subquery_sql": lambda q: str(q)}),
	):
		m = types.ModuleType(mod_name)
		for k, v in attrs.items():
			setattr(m, k, v)
		_put(mod_name, m)

	return saved


_STUB_SNAPSHOT = _ensure_frappe_stubs()
frappe = importlib.import_module("frappe")
whatsapp = importlib.import_module("crm.api.whatsapp")
whatsapp_read = importlib.import_module("crm.permissions.whatsapp_read")


class TestWhatsAppRealtimePure(unittest.TestCase):
	def test_is_insert_event_distinguishes_insert_from_status_update(self):
		inserted_by_flag = _AttrDict(
			flags=_AttrDict(in_insert=True),
			get_doc_before_save=lambda: _AttrDict(status="sent"),
		)
		self.assertTrue(whatsapp._is_insert_event(inserted_by_flag))

		inserted_no_before = _AttrDict(
			flags=_AttrDict(in_insert=False),
			get_doc_before_save=lambda: None,
		)
		self.assertTrue(whatsapp._is_insert_event(inserted_no_before))

		status_update = _AttrDict(
			flags=_AttrDict(in_insert=False),
			get_doc_before_save=lambda: _AttrDict(status="sent"),
		)
		self.assertFalse(whatsapp._is_insert_event(status_update))

	def test_on_update_queues_publish_message_with_inserted_flag(self):
		queued = []
		doc_insert = _AttrDict(
			name="WA-101",
			type="Outgoing",
			flags=_AttrDict(in_insert=True),
			get_doc_before_save=lambda: None,
		)
		doc_status = _AttrDict(
			name="WA-101",
			type="Outgoing",
			flags=_AttrDict(in_insert=False),
			get_doc_before_save=lambda: _AttrDict(status="sent"),
		)
		after_commit = _AttrDict(add=lambda fn: queued.append(fn))
		with (
			patch.object(frappe.db, "after_commit", after_commit),
			patch.object(whatsapp, "notify_agent"),
		):
			whatsapp.on_update(doc_insert, "on_update")
			whatsapp.on_update(doc_status, "on_update")

		self.assertEqual(len(queued), 2)
		self.assertEqual(queued[0].args, ("WA-101",))
		self.assertEqual(queued[0].keywords, {"inserted": True})
		self.assertEqual(queued[1].args, ("WA-101",))
		self.assertEqual(queued[1].keywords, {"inserted": False})

	def test_publish_message_emits_scoped_metadata_without_body_and_preserves_hidden_user_id(self):
		msg = _AttrDict(
			name="WA-202",
			type="Incoming",
			status="received",
			whatsapp_account="WA-ACCT-1",
			reference_doctype="CRM Deal",
			reference_name="DEAL-1",
			wa_user_id="US.9876543210",
			message="SUPER-SECRET-BODY",
		)
		msg["from"] = ""
		msg["to"] = ""

		users = [
			_AttrDict(name="allowed@example.invalid"),
			_AttrDict(name="masked_status@example.invalid"),
			_AttrDict(name="denied@example.invalid"),
		]

		def fake_readable(doctype, field, user=None, **_kw):
			if user == "masked_status@example.invalid" and field == "status":
				return False
			return True

		with (
			patch.object(whatsapp_read.ReadScope, "load_message", return_value=msg),
			patch.object(
				whatsapp_read.ReadScope,
				"message",
				side_effect=lambda _row, user=None: user != "denied@example.invalid",
			),
			patch.object(whatsapp_read, "rows", return_value=users),
			patch.object(whatsapp_read, "readable_field", side_effect=fake_readable),
			patch.object(frappe, "publish_realtime") as pub,
		):
			whatsapp_read.publish_message("WA-202", inserted=True)

		self.assertEqual(pub.call_count, 2)
		first_call, second_call = pub.call_args_list
		self.assertEqual(first_call.args[0], "whatsapp_message")
		self.assertEqual(
			first_call.kwargs,
			{"user": "allowed@example.invalid", "room": "user:allowed@example.invalid"},
		)
		self.assertEqual(
			first_call.args[1],
			{
				"name": "WA-202",
				"type": "Incoming",
				"status": "received",
				"inserted": True,
				"reference_doctype": "CRM Deal",
				"reference_name": "DEAL-1",
				"phone": "",
				"user_id": "US.9876543210",
			},
		)
		self.assertNotIn("SUPER-SECRET-BODY", str(first_call.args[1]))
		self.assertEqual(second_call.kwargs["user"], "masked_status@example.invalid")
		self.assertEqual(second_call.args[1]["status"], "")

	def test_get_whatsapp_message_enforces_read_scope_and_enriches_single_row(self):
		meta_row = _AttrDict(
			name="WA-303",
			type="Outgoing",
			status="sent",
			to="5215551234567",
			whatsapp_account="WA-ACCT-1",
			reference_doctype="CRM Deal",
			reference_name="DEAL-1",
		)
		raw_row = _AttrDict(
			name="WA-303",
			type="Outgoing",
			status="sent",
			to="5215551234567",
			message="Hola",
			content_type="text",
			is_reply=0,
		)
		enriched_row = _AttrDict(**raw_row, from_name="You")

		with (
			patch.object(whatsapp, "validate_access"),
			patch.object(frappe, "get_installed_apps", return_value=["crm", "frappe_whatsapp"]),
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(whatsapp_read.ReadScope, "load_message", return_value=meta_row),
			patch.object(whatsapp_read.ReadScope, "message", return_value=False),
		):
			with self.assertRaises(frappe.PermissionError):
				whatsapp.get_whatsapp_message("WA-303")

		with (
			patch.object(whatsapp, "validate_access"),
			patch.object(frappe, "get_installed_apps", return_value=["crm", "frappe_whatsapp"]),
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(whatsapp_read.ReadScope, "load_message", return_value=meta_row),
			patch.object(whatsapp_read.ReadScope, "message", return_value=True),
			patch.object(whatsapp, "_wa_message_fields", return_value=["name", "message"]),
			patch.object(frappe, "get_all", return_value=[raw_row]) as get_all,
			patch.object(whatsapp, "enrich_whatsapp_messages", return_value=[enriched_row]) as enrich,
		):
			out = whatsapp.get_whatsapp_message("WA-303")

		self.assertEqual(out, enriched_row)
		get_all.assert_called_once_with(
			"WhatsApp Message",
			filters={"name": "WA-303"},
			fields=["name", "message"],
			limit_page_length=1,
		)
		enrich.assert_called_once_with([raw_row])

	def test_get_whatsapp_message_enriches_reaction_onto_scoped_target(self):
		reaction_meta = _AttrDict(
			name="WA-REACT-1",
			type="Incoming",
			whatsapp_account="WA-ACCT-1",
		)
		reaction_row = _AttrDict(
			name="WA-REACT-1",
			type="Incoming",
			content_type="reaction",
			message="👍",
			reply_to_message_id="wamid.target",
		)
		target_row = _AttrDict(
			name="WA-TARGET-1",
			type="Outgoing",
			content_type="text",
			message="Listo",
			message_id="wamid.target",
		)
		enriched_target = _AttrDict(**target_row, reaction="👍")

		with (
			patch.object(whatsapp, "validate_access"),
			patch.object(frappe, "get_installed_apps", return_value=["crm", "frappe_whatsapp"]),
			patch.object(frappe.db, "exists", return_value=True),
			patch.object(whatsapp_read.ReadScope, "load_message", return_value=reaction_meta),
			patch.object(whatsapp_read.ReadScope, "message", return_value=True),
			patch.object(whatsapp, "_wa_message_fields", return_value=["name", "message"]),
			patch.object(frappe, "get_all", side_effect=[[reaction_row], [target_row]]),
			patch.object(whatsapp, "enrich_whatsapp_messages", return_value=[enriched_target]) as enrich,
		):
			out = whatsapp.get_whatsapp_message("WA-REACT-1")

		self.assertEqual(out, enriched_target)
		enrich.assert_called_once_with([target_row, reaction_row])


if __name__ == "__main__":
	unittest.main()
