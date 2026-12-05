"""Persist synthetic CRM records on the base, verify them after native migration.

Each function runs through bench execute, which commits only after it succeeds.
"""

import hashlib
import json
from pathlib import Path

import frappe
from frappe.cache_manager import clear_controller_cache
from frappe.model.base_document import get_controller

# Audited against the immutable image documented in docs/CI.md. These are metadata
# identities, never prefixes or permission to delete business records.
_CARD_NAMES = (
	"Mercado: Conteos activos",
	"Mercado: Tareas de catálogo abiertas",
	"Mercado: Crédito · papelería pendiente",
	"Mercado: Crédito · por conciliar",
)
_CHART_NAME = "Mercado: Cambios de precio por día"
_MP_WORKSPACE = "MercadoPago"
_MP_CARD_NAMES = (
	"MercadoPago: Pendiente de Liquidar",
	"MercadoPago: Sin Conciliar",
	"MercadoPago: Comisiones MTD",
	"MercadoPago: Discrepancias",
)
_REPLACEMENTS = (
	("Workspace", "Escáner"),
	("Workspace", _MP_WORKSPACE),
	*(("Number Card", name) for name in _CARD_NAMES),
	("Dashboard Chart", _CHART_NAME),
)
_OLD_ICON = ("Desktop Icon", "Frappe Framework")
_LEGACY_CREATION = "2000-01-01 00:00:00"
_OWNER_SOURCES = {
	"frappe": {
		"revision": "2df0425571ebbaed878eabc3edc5b7e7c3327ae0",
		"files": {"model/sync.py": "e302481bad3358a51931a9c5c7d73ea2c54958c46aa99977b479c83c906b5037"},
	},
	"scanner_kit": {
		"revision": "0e890800fcbc93a0f75026089ec9dade60c7a750",
		"files": {
			"hooks.py": "0c6344235f2adc0a41f61c1beab63be569a32866ae285910105e624047d2eed3",
			"install.py": "c411ed21c40752955f268c515759084d4db6cdd308d54f985d92c271653e7ea6",
			"desk.py": "87b0dc1a4d09c4b1450777d351275ad7de024f506475e7de168553d7d2d80b80",
			"scanner_kit/workspace/escaner/escaner.json": "2038910ff50cfa05bd7410292b523c1d6d635ae2f7973535f8dab00710a338a8",
		},
	},
	"mercadopago_connector": {
		"revision": "ab5a74584d06840c3d3c648cff00062b49378a67",
		"files": {
			"hooks.py": "8f42fe8a462bd1db4d33d033f72b3d210aab3ada2bb73a4930e0f6f5485132bd",
			"install.py": "5e231856ac40999440a4e47e6d5f0976054617379234b054d51b3e1f24cbf30a",
			"mercadopago_connector/workspace/mercadopago/mercadopago.json": "8f9553878919710071fc65e2b013dc0d12d80e8b3b64d807443eac26dfb34d8b",
		},
	},
	"mercado": {
		"revision": "60af9e76cde3f9681e938fb12b1a9901efad6478",
		"files": {
			"hooks.py": "72ba69e98a7ad657375c73757b98e846903871cfeb1b254fba9210940eefcbec",
			"desk.py": "fa4a04c1137dfae9c2651aad285abd02277570005e4d2b7640e7121a739fa1dc",
			"desk_records.py": "99e14277d928c0e571c56a4e3785afb8812c055e3d6ccde499190cdfaf6c9766",
		},
	},
}


def _owner_sources():
	for app, source in _OWNER_SOURCES.items():
		for relative, expected in source["files"].items():
			actual = hashlib.sha256(Path(frappe.get_app_path(app, relative)).read_bytes()).hexdigest()
			assert actual == expected, f"Re-audit changed metadata owner source: {app}/{relative}"
	return _OWNER_SOURCES


def _metadata_contracts():
	from mercado.desk import _NUMBER_CARDS

	assert tuple(row[0] for row in _NUMBER_CARDS) == _CARD_NAMES
	contracts = {
		("Workspace", "Escáner"): {
			"module": "Scanner Kit",
			"app": "scanner_kit",
			"public": 1,
			"is_hidden": 0,
		},
		("Workspace", _MP_WORKSPACE): {
			"label": _MP_WORKSPACE,
			"module": "MercadoPago Connector",
			"public": 1,
			"is_hidden": 0,
		},
		("Dashboard Chart", _CHART_NAME): {
			"chart_name": _CHART_NAME,
			"chart_type": "Count",
			"document_type": "Mercado Price Change Log",
			"based_on": "creation",
			"filters_json": [],
			"time_interval": "Daily",
			"timespan": "Last Month",
			"timeseries": 1,
			"type": "Line",
			"is_public": 1,
			"module": "Mercado",
		},
	}
	for label, doctype, function, filters, color in _NUMBER_CARDS:
		contracts[("Number Card", label)] = {
			"label": label,
			"type": "Document Type",
			"document_type": doctype,
			"function": function,
			"filters_json": filters,
			"is_public": 1,
			"show_percentage_stats": 0,
			"module": "Mercado",
			"color": color,
		}
	return contracts


def _metadata_state():
	"""Read only the audited metadata fields; never Deleted Document.data or secrets."""
	from frappe.model.sync import check_if_record_exists

	state = {}
	for (doctype, name), expected in _metadata_contracts().items():
		key = f"{doctype}:{name}"
		state[key] = False
		if not frappe.db.exists(doctype, name):
			continue
		doc = frappe.get_doc(doctype, name)
		actual = {field: doc.get(field) for field in expected}
		if "filters_json" in actual:
			actual["filters_json"] = json.loads(actual["filters_json"] or "[]")
		state[key] = actual == expected
		if name == "Escáner":
			state[key] = state[key] and any(row.type == "URL" and row.url == "/scan" for row in doc.shortcuts)
		elif name == _MP_WORKSPACE:
			state[key] = state[key] and set(_MP_CARD_NAMES).issubset(
				{row.number_card_name for row in doc.number_cards}
			)
	workspace = frappe.get_doc("Workspace", "Mercado")
	state["mercado_widget_links"] = (
		workspace.module == "Mercado"
		and workspace.public == 1
		and not workspace.is_hidden
		and set(_CARD_NAMES).issubset({row.number_card_name for row in workspace.number_cards})
		and _CHART_NAME in {row.chart_name for row in workspace.charts}
	)
	icons = frappe.get_all("Desktop Icon", filters={"app": "frappe", "icon_type": "App"}, pluck="name")
	old_file = bool(
		check_if_record_exists("app", frappe.get_app_path("frappe"), "Desktop Icon", _OLD_ICON[1])
	)
	new_file = bool(check_if_record_exists("app", frappe.get_app_path("frappe"), "Desktop Icon", "Framework"))
	state["obsolete_icon_is_duplicate"] = (
		_OLD_ICON[1] in icons and "Framework" in icons and not old_file and new_file
	)
	state["obsolete_icon_absent"] = not frappe.db.exists(*_OLD_ICON)
	state["canonical_icon"] = False
	if "Framework" in icons and new_file:
		icon = frappe.get_doc("Desktop Icon", "Framework")
		state["canonical_icon"] = icon.link == "/desk/build" and not icon.hidden and icon.standard == 1
	return state


def _validate_deletions(deletions, before, after):
	allowed = set(_REPLACEMENTS) | {_OLD_ICON}
	seen = set()
	for row in deletions:
		identity = (row["deleted_doctype"], row["deleted_name"])
		assert identity in allowed, f"Unexpected migration deletion: {identity}"
		assert identity not in seen, f"Repeated migration deletion: {identity}"
		seen.add(identity)
		if identity == _OLD_ICON:
			assert before["obsolete_icon_is_duplicate"], "Old icon was not a source-proven duplicate"
			assert after["obsolete_icon_absent"] and after["canonical_icon"], "Canonical app icon missing"
		else:
			key = f"{identity[0]}:{identity[1]}"
			assert before[key], f"Deleted metadata did not match its owner before migration: {identity}"
			assert after[key], f"Canonical metadata replacement missing or changed: {identity}"
			if identity[0] in {"Number Card", "Dashboard Chart"}:
				assert after["mercado_widget_links"], "Replacement missing from Mercado workspace"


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
	_validate_deletions(deletions, snapshot["metadata"], after_metadata)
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
