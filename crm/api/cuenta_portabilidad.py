"""Account portability: free external accountant seats and zero-lock-in data export manifest."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any
from urllib.parse import quote, urlencode

try:
	import frappe
	from frappe import _
except ImportError:
	frappe = None

	def _(text: str, lang: str | None = None, context: str | None = None) -> str:
		return text


ALLOWED_ROLES = frozenset({"System Manager", "Mi Plan"})
DEFAULT_EXTERNAL_ACCOUNTANT_ROLES = ("Contador Externo", "Despacho")
SYSTEM_NON_BILLABLE_USERS = frozenset({"administrator", "guest"})

PORTABLE_DATASETS = (
	{
		"key": "customers",
		"label_msgid": "Customers",
		"doctype": "Customer",
		"doctypes": ("Customer",),
		"formats": ("csv", "json"),
	},
	{
		"key": "suppliers",
		"label_msgid": "Suppliers",
		"doctype": "Supplier",
		"doctypes": ("Supplier",),
		"formats": ("csv", "json"),
	},
	{
		"key": "items",
		"label_msgid": "Products",
		"doctype": "Item",
		"doctypes": ("Item",),
		"formats": ("csv", "json"),
	},
	{
		"key": "invoices",
		"label_msgid": "Invoices",
		"doctype": "Sales Invoice",
		"doctypes": ("Sales Invoice", "Purchase Invoice"),
		"formats": ("csv", "json"),
	},
	{
		"key": "journal_entries",
		"label_msgid": "Journal entries",
		"doctype": "Journal Entry",
		"doctypes": ("Journal Entry", "GL Entry"),
		"formats": ("csv", "json"),
	},
	{
		"key": "bank_transactions",
		"label_msgid": "Bank transactions",
		"doctype": "Bank Transaction",
		"doctypes": ("Bank Transaction",),
		"formats": ("csv", "json"),
	},
)


def _whitelist(fn):
	if frappe is not None and hasattr(frappe, "whitelist"):
		return frappe.whitelist()(fn)
	return fn


def _field(obj: Any, key: str, default: Any = None) -> Any:
	if isinstance(obj, Mapping):
		return obj.get(key, default)
	return getattr(obj, key, default)


def _non_negative_int(value: Any) -> int:
	try:
		return max(0, int(value or 0))
	except (TypeError, ValueError):
		return 0


def _is_enabled(user: Any) -> bool:
	enabled = _field(user, "enabled", True)
	if isinstance(enabled, str):
		return enabled.strip().lower() not in {"0", "false", "no", "disabled"}
	return bool(enabled)


def _extract_roles(user: Any) -> list[str]:
	raw_roles = _field(user, "roles")
	if raw_roles is None:
		single = _field(user, "role")
		raw_roles = [single] if single else []
	if isinstance(raw_roles, str):
		return [part.strip() for part in raw_roles.split(",") if part.strip()]
	roles: list[str] = []
	if isinstance(raw_roles, Iterable):
		for entry in raw_roles:
			if isinstance(entry, Mapping):
				role_name = entry.get("role") or entry.get("name") or ""
			else:
				role_name = getattr(entry, "role", entry)
			text = str(role_name or "").strip()
			if text and text not in roles:
				roles.append(text)
	return roles


def _user_id(user: Any, index: int) -> str:
	for key in ("email", "name", "user", "id"):
		val = _field(user, key)
		if val:
			return str(val).strip()
	return f"user-{index + 1}"


def _translate_dataset_label(key: str) -> str:
	labels = {
		"customers": _("Customers", context="Cuenta"),
		"suppliers": _("Suppliers", context="Cuenta"),
		"items": _("Products", context="Cuenta"),
		"invoices": _("Invoices", context="Cuenta"),
		"journal_entries": _("Journal entries", context="Cuenta"),
		"bank_transactions": _("Bank transactions", context="Cuenta"),
	}
	return labels.get(key, key)


def count_accountant_seats(
	users: Iterable[Any],
	*,
	external_accountant_roles: Iterable[str] = DEFAULT_EXTERNAL_ACCOUNTANT_ROLES,
) -> dict[str, Any]:
	"""Count active billable seats and free unlimited external accountant seats."""
	role_tuple = tuple(str(role).strip() for role in external_accountant_roles if str(role or "").strip())
	free_roles = frozenset(role.lower() for role in role_tuple)

	billable_users: list[str] = []
	external_users: list[dict[str, Any]] = []
	inactive_seats = 0
	seen_ids: set[str] = set()

	for idx, user in enumerate(users or ()):
		uid = _user_id(user, idx)
		uid_key = uid.lower()
		if uid_key in SYSTEM_NON_BILLABLE_USERS or uid_key in seen_ids:
			continue
		seen_ids.add(uid_key)

		user_type = str(_field(user, "user_type", "System User") or "System User").strip().lower()
		if not _is_enabled(user) or user_type == "website user":
			inactive_seats += 1
			continue

		roles = _extract_roles(user)
		matched_roles = [role for role in roles if role.lower() in free_roles]
		explicit_external = bool(_field(user, "is_external_accountant", False))
		if explicit_external or matched_roles:
			full_name = str(_field(user, "full_name") or uid).strip()
			external_users.append(
				{
					"email": uid,
					"full_name": full_name,
					"roles": matched_roles or list(role_tuple[:1]),
				}
			)
		else:
			billable_users.append(uid)

	billable_count = len(billable_users)
	external_count = len(external_users)
	return {
		"billable_seats": billable_count,
		"external_accountant_seats": external_count,
		"total_active_seats": billable_count + external_count,
		"inactive_seats": inactive_seats,
		"billable_users": billable_users,
		"external_accountant_users": external_users,
		"external_accountant_roles": list(role_tuple),
		"external_accountant_seat_price": 0.0,
		"unlimited": True,
		"badge": _("0 cost / unlimited firm seats", context="Cuenta"),
	}


def build_dataset_urls(doctype: str, title: str | None = None) -> dict[str, str]:
	"""Build standard Frappe/ERPNext CSV and JSON export URLs for a DocType."""
	query = urlencode(
		{
			"doctype": doctype,
			"file_format_type": "CSV",
			"title": title or doctype,
		}
	)
	csv_url = f"/api/method/frappe.desk.reportview.export_query?{query}"
	json_url = f"/api/resource/{quote(doctype, safe='')}?limit_page_length=0"
	return {"csv": csv_url, "json": json_url}


def build_portable_export_manifest(
	tenant_name: str,
	*,
	counts: Mapping[str, int] | None = None,
	accessible_doctypes: set[str] | None = None,
) -> dict[str, Any]:
	"""Build the zero-lock-in portable export catalog with counts and standard download links."""
	tenant = str(tenant_name or "muelle").strip() or "muelle"
	count_map = counts or {}
	entries: list[dict[str, Any]] = []

	for spec in PORTABLE_DATASETS:
		key = spec["key"]
		doctype = spec["doctype"]
		label = _translate_dataset_label(key)
		available = True if accessible_doctypes is None else doctype in accessible_doctypes
		record_count = _non_negative_int(count_map.get(key, 0)) if available else 0
		urls = build_dataset_urls(doctype, title=label)
		entries.append(
			{
				"key": key,
				"label": label,
				"doctype": doctype,
				"doctypes": list(spec["doctypes"]),
				"formats": list(spec["formats"]),
				"record_count": record_count,
				"available": available,
				"csv_url": urls["csv"] if available else "",
				"json_url": urls["json"] if available else "",
				"downloads": urls if available else {},
			}
		)

	available_entries = [entry for entry in entries if entry["available"]]
	return {
		"tenant": tenant,
		"manifest_version": "1.0",
		"open_formats_only": True,
		"lock_in_fee": 0.0,
		"entries": entries,
		"available_count": len(available_entries),
		"estimated_records": sum(entry["record_count"] for entry in available_entries),
	}


def _require_owner_permission() -> None:
	if not frappe:
		raise RuntimeError("Frappe context is required")
	user = getattr(getattr(frappe, "session", None), "user", None)
	if not user or user == "Guest":
		frappe.throw(
			_("Sign in as an administrator to view account portability."),
			frappe.PermissionError,
		)
	roles = set(frappe.get_roles(user) or ())
	if not (roles & ALLOWED_ROLES):
		frappe.throw(
			_("Only administrators can view account portability."),
			frappe.PermissionError,
		)


def _table_exists(doctype: str) -> bool:
	return bool(frappe.db.exists("DocType", doctype))


def _can_read(doctype: str) -> bool:
	# nosemgrep: unchecked-frappe-permission-call
	return bool(frappe.has_permission(doctype, "read"))


def _can_export(doctype: str) -> bool:
	# nosemgrep: unchecked-frappe-permission-call
	return bool(frappe.has_permission(doctype, "export"))


def _load_users() -> list[dict[str, Any]]:
	if not _table_exists("User") or not _can_read("User"):
		return []
	users = frappe.get_list(
		"User",
		filters={"name": ["not in", ["Administrator", "Guest"]]},
		fields=["name", "email", "full_name", "enabled", "user_type"],
		order_by="full_name asc",
		limit_page_length=0,
	)
	if not users:
		return []
	user_ids = [
		str(_field(row, "name") or _field(row, "email") or "").strip()
		for row in users
		if _field(row, "name") or _field(row, "email")
	]
	roles_by_user: dict[str, list[str]] = {}
	if user_ids and _table_exists("Has Role"):
		role_rows = frappe.get_all(
			"Has Role",
			filters={"parent": ["in", user_ids], "parenttype": "User"},
			fields=["parent", "role"],
			limit_page_length=0,
		)
		for row in role_rows or ():
			parent = str(_field(row, "parent") or "").strip()
			role = str(_field(row, "role") or "").strip()
			if parent and role:
				roles_by_user.setdefault(parent, []).append(role)
	enriched: list[dict[str, Any]] = []
	for row in users:
		uid = str(_field(row, "name") or _field(row, "email") or "").strip()
		email = str(_field(row, "email") or uid).strip()
		enriched.append(
			{
				"name": uid,
				"email": email,
				"full_name": str(_field(row, "full_name") or email).strip(),
				"enabled": _field(row, "enabled", 1),
				"user_type": _field(row, "user_type", "System User"),
				"roles": roles_by_user.get(uid, []),
			}
		)
	return enriched


def _count_doctype(doctype: str) -> int:
	if not _table_exists(doctype) or not _can_read(doctype):
		return 0
	rows = frappe.get_list(doctype, fields=[{"COUNT": "name", "as": "total"}])
	if not rows:
		return 0
	return _non_negative_int(_field(rows[0], "total", 0))


def _load_export_metrics() -> tuple[dict[str, int], set[str]]:
	counts: dict[str, int] = {}
	accessible: set[str] = set()
	for spec in PORTABLE_DATASETS:
		primary = spec["doctype"]
		if _table_exists(primary) and _can_read(primary) and _can_export(primary):
			accessible.add(primary)
			counts[spec["key"]] = sum(_count_doctype(dt) for dt in spec["doctypes"])
		else:
			counts[spec["key"]] = 0
	return counts, accessible


@_whitelist
def get_portabilidad() -> dict[str, Any]:
	"""Return free external accountant seat breakdown and zero-lock-in export manifest."""
	_require_owner_permission()
	users = _load_users()
	counts, accessible = _load_export_metrics()
	site_name = str(getattr(getattr(frappe, "local", None), "site", None) or "muelle").strip() or "muelle"
	return {
		"accountant_seats": count_accountant_seats(users),
		"export_manifest": build_portable_export_manifest(
			site_name,
			counts=counts,
			accessible_doctypes=accessible,
		),
	}
