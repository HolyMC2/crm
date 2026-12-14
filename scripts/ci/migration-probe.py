"""Persist synthetic CRM records on the base, verify them after native migration."""

import hashlib
import json
from pathlib import Path

import frappe
from frappe.cache_manager import clear_controller_cache
from frappe.model.base_document import get_controller

# Audited against the image scripts/ci/image.json records (docs/CI.md «Audited migration
# metadata»): what a native migrate of that image deletes and puts back in the same run. These are
# metadata identities, never prefixes or permission to delete business records.
_REPLACEMENTS = {
	# doco.citas.schema.ensure (after_migrate) sets this property again; Property Setter.validate
	# deletes the row it replaces before inserting the same one.
	("Property Setter", "Appointment-customer_email-reqd"): {
		"doctype_or_field": "DocField",
		"doc_type": "Appointment",
		"field_name": "customer_email",
		"property": "reqd",
		"value": "0",
	},
	# Frappe re-imports taller's workspace file over the row taller's workspace_sync saved at
	# install; Workspace.keep_copy_for_restore keeps that edited row as a Deleted Document for the
	# workspace restore page, and workspace_sync reconciles the imported one after migrate.
	("Workspace", "Taller"): {"module": "Repair", "public": 1, "is_hidden": 0, "title": "Taller"},
}
# Frappe generates names for these scheduler rows, so verify their stable method instead.
_REMOVED_SCHEDULE_METHODS = {
	"crm.api.event.trigger_offset_event_notifications",
	"crm.api.outbox.recover_intents",
	"crm.integrations.webhooks.recover",
	"crm.inbox.snooze.wake_due",
	"crm.inbox.waiting.alert_overdue",
}
_LEGACY_CREATION = "2000-01-01 00:00:00"
_OWNER_SOURCES = {
	"frappe": {
		"revision": "2df0425571ebbaed878eabc3edc5b7e7c3327ae0",
		"files": {
			"model/sync.py": "e302481bad3358a51931a9c5c7d73ea2c54958c46aa99977b479c83c906b5037",
			"modules/import_file.py": "0db9c48ce02585c80203cbb0f3794ffce1c52d9378a02996189bfe1f1e0f9c4c",
			"custom/doctype/property_setter/property_setter.py": "bcaca045fbfd4f6c2a33e57b37e33cb11a8cd6f2c8e1c89a0c6608edb128cb6c",
			"desk/doctype/workspace/workspace.py": "eec5ff2a9abc855f2e30c92cb2f2b800bf3e3e48dfd84a6ae9a618b072aec629",
		},
	},
	"doco": {
		"revision": "28466f41816de5cb1387efb1795f0f3094c884db",
		"files": {"citas/schema.py": "b90b41a17da265192539e078d8c7fc5c7eaff656374b2af3d8434421047be25f"},
	},
	"taller": {
		"revision": "ef45f5f1ec9ee93914f8372f67efc78e5e9d062d",
		"files": {
			"repair/workspace_sync.py": "363b7507d2b07d57cfd7e9e4fa27da542a1fa43e5c0eeb456a174bc237cca4fa",
			"repair/workspace/taller/taller.json": "14bb890419cb672d940e74add208b9492673726531f0a25a8cba258b47f04a93",
		},
	},
}


def _owner_sources():
	for app, source in _OWNER_SOURCES.items():
		for relative, expected in source["files"].items():
			actual = hashlib.sha256(Path(frappe.get_app_path(app, relative)).read_bytes()).hexdigest()
			assert actual == expected, f"Re-audit changed metadata owner source: {app}/{relative}"
	return _OWNER_SOURCES


def _metadata_state():
	"""Read only the audited metadata fields; never Deleted Document.data or secrets."""
	state = {}
	for (doctype, name), expected in _REPLACEMENTS.items():
		key = f"{doctype}:{name}"
		state[key] = False
		if frappe.db.exists(doctype, name):
			doc = frappe.get_doc(doctype, name)
			state[key] = {field: doc.get(field) for field in expected} == expected
	return state


def _scheduled_jobs():
	"""Snapshot legacy scheduler rows by stable method because their names are generated."""
	return {
		row["name"]: {"method": row["method"]}
		for row in frappe.get_all(
			"Scheduled Job Type",
			filters={"method": ["in", sorted(_REMOVED_SCHEDULE_METHODS)]},
			fields=["name", "method"],
		)
	}


def _validate_deletions(deletions, before, after, scheduled_jobs=None):
	seen = set()
	for row in deletions:
		identity = (row["deleted_doctype"], row["deleted_name"])
		if identity[0] == "Scheduled Job Type":
			job = (scheduled_jobs or {}).get(identity[1])
			assert job and job["method"] in _REMOVED_SCHEDULE_METHODS, (
				f"Unexpected scheduled job deletion: {identity}"
			)
			assert identity not in seen, f"Repeated deletion: {identity}"
			seen.add(identity)
			continue
		assert identity in _REPLACEMENTS, f"Unexpected migration deletion: {identity}"
		assert identity not in seen, f"Repeated migration deletion: {identity}"
		seen.add(identity)
		key = f"{identity[0]}:{identity[1]}"
		assert before[key], f"Deleted metadata did not match its owner before migration: {identity}"
		assert after[key], f"Canonical metadata replacement missing or changed: {identity}"


def _snapshot_path():
	return Path(frappe.get_site_path("private", "crm-ci-migration.json"))


def _item_groups():
	return frappe.get_all("Item Group", fields=["name", "parent_item_group", "is_group"])


def _seed_erp_root():
	"""Initialize the synthetic BASE as ERPNext setup does, before the snapshot."""
	groups = _item_groups()
	roots = {row["name"] for row in groups if not row["parent_item_group"]}
	assert roots <= {"All Item Groups"}, f"Unexpected base Item Group roots: {sorted(roots)}"
	if not roots:
		assert not groups, "Item Groups exist without a root; do not repair the baseline"
		frappe.get_doc(
			{
				"doctype": "Item Group",
				"item_group_name": "All Item Groups",
				"is_group": 1,
				"parent_item_group": "",
			}
		).insert()
	root = frappe.get_doc("Item Group", "All Item Groups")
	assert root.is_group == 1 and not root.parent_item_group, "Invalid base ERPNext root"


def _validate_item_groups(before, after):
	assert {row["name"] for row in after if not row["parent_item_group"]} == {
		"All Item Groups"
	}, "Migration changed the Item Group root structure"
	current = {row["name"]: row for row in after}
	for original in before:
		name = original["name"]
		assert name in current, f"Migration removed Item Group: {name}"
		assert current[name]["is_group"] == original["is_group"], f"Migration changed Item Group: {name}"
		assert (current[name]["parent_item_group"] or "") == (
			original["parent_item_group"] or ""
		), f"Migration reparented Item Group: {name}"


def seed():
	_seed_erp_root()
	organization = frappe.get_doc(
		{
			"doctype": "CRM Organization",
			"organization_name": "CI Migration Organization",
			"currency": "USD",
			"annual_revenue": 1234.50,
		}
	).insert()
	lead = frappe.get_doc(
		{
			"doctype": "CRM Lead",
			"first_name": "Migration",
			"last_name": "Record",
			"email": "migration@example.invalid",
			"organization": organization.name,
		}
	).insert()
	# Native insert sets creation to now. Date only this synthetic base fixture,
	# then reload the persisted timestamp without changing any global Frappe flags.
	frappe.db.set_value("CRM Lead", lead.name, "creation", _LEGACY_CREATION, update_modified=False)
	lead.reload()
	assert str(lead.creation) == _LEGACY_CREATION, "Historical fixture date was not persisted"
	comment = lead.add_comment("Comment", "Preserve this pre-upgrade activity")
	_snapshot_path().write_text(
		json.dumps(
			{
				"apps": frappe.get_installed_apps(),
				"metadata_owner_sources": _owner_sources(),
				"metadata": _metadata_state(),
				"scheduled_jobs": _scheduled_jobs(),
				"doctypes": frappe.get_all("DocType", pluck="name"),
				"item_groups": _item_groups(),
				"organization": organization.name,
				"lead": lead.name,
				"lead_creation": str(lead.creation),
				"lead_status": lead.status,
				"comment": comment.name,
				"deleted_documents": frappe.get_all("Deleted Document", pluck="name"),
			},
			indent=2,
		)
	)
	print("Persisted base organization, lead and linked activity for migration verification")


def guard():
	"""Check native orphan detection without deleting any DocType, before migration."""
	for rebuild in (False, True):
		if rebuild:
			frappe.clear_cache()
		clear_controller_cache()
		for app in frappe.get_installed_apps():
			if frappe.get_module_list(app) and not frappe.local.app_modules.get(app):
				raise AssertionError(f"Installed app has no mapped modules: {app}")
		overrides = frappe.get_hooks("override_doctype_class", {})
		for doctype in frappe.get_all("DocType", filters={"custom": 0}, pluck="name"):
			if doctype not in overrides:
				get_controller(doctype)  # Import/lookup failures abort before native orphan deletion.
	print("Migration guard passed with both cached and rebuilt module maps")


def verify():
	snapshot = json.loads(_snapshot_path().read_text())
	deletions = frappe.get_all(
		"Deleted Document",
		filters={"name": ["not in", snapshot["deleted_documents"] or [""]]},
		fields=["name", "deleted_doctype", "deleted_name"],
		order_by="creation asc",
	)
	print("Migration deletion audit: " + json.dumps(deletions, default=str), flush=True)
	Path("/results/migration-deletions.json").write_text(json.dumps(deletions, indent=2, default=str))
	assert set(snapshot["apps"]) == set(
		frappe.get_installed_apps()
	), "Installed apps changed during migration"
	missing = set(snapshot["doctypes"]) - set(frappe.get_all("DocType", pluck="name"))
	assert not missing, f"Migration removed DocTypes: {sorted(missing)}"
	assert snapshot["metadata_owner_sources"] == _owner_sources()
	after_metadata = _metadata_state()
	Path("/results/migration-metadata.json").write_text(json.dumps(after_metadata, indent=2))
	_validate_deletions(
		deletions, snapshot["metadata"], after_metadata, snapshot.get("scheduled_jobs", {})
	)
	assert not _scheduled_jobs(), "Legacy CRM scheduled jobs remain beside their dispatcher"
	_validate_item_groups(snapshot["item_groups"], _item_groups())
	organization = frappe.get_doc("CRM Organization", snapshot["organization"])
	assert organization.currency == "USD" and float(organization.annual_revenue) == 1234.50
	lead = frappe.get_doc("CRM Lead", snapshot["lead"])
	assert lead.email == "migration@example.invalid"
	assert str(lead.creation) == snapshot["lead_creation"], "Migration changed the original lead timestamp"
	assert lead.organization == organization.name and lead.status == snapshot["lead_status"]
	comment = frappe.get_doc("Comment", snapshot["comment"])
	assert (comment.reference_doctype, comment.reference_name) == ("CRM Lead", lead.name)
	assert comment.content == "Preserve this pre-upgrade activity"
	# Exercise a real write through the new controller, not only a database read.
	lead.last_name = "Upgraded"
	lead.save()
	assert frappe.get_doc("CRM Lead", lead.name).last_name == "Upgraded"
	print(f"Migration preserved {len(snapshot['doctypes'])} DocTypes, apps, records and activity links")
