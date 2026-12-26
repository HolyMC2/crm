"""Self-contained CRM test fixtures for Resultados sales cards (works with or without Mercado)."""

from __future__ import annotations

import re

import frappe
from frappe.permissions import add_permission
from frappe.utils import add_days, nowdate

from crm.resultados_sales import scope as sales_scope

READER_ROLE = "Resultados Test Invoice Reader"
SALES_MANAGER = "resultados-sm@example.invalid"
SUPERVISOR = "resultados-supervisor@example.invalid"
ACCOUNTANT = "resultados-accounts@example.invalid"
CASHIER = "resultados-cashier@example.invalid"
SHOP_A, SHOP_B = "Resultados Tienda A", "Resultados Tienda B"
PROFILE_A, PROFILE_B = "Resultados Caja A", "Resultados Caja B"
TEST_ITEM = "RESULTADOS-TEST-ITEM"
TEST_CUSTOMER = "Resultados Test Customer"


def pick_company() -> str:
	company = frappe.db.get_single_value(
		"Global Defaults", "default_company"
	) or frappe.defaults.get_global_default("company")
	if company and frappe.db.exists("Company", company):
		return company
	found = frappe.get_all("Company", pluck="name", limit_page_length=1)
	if found:
		return found[0]
	return make_company("Resultados Test")


def make_company(label: str) -> str:
	name = f"Resultados {label} Co"
	if frappe.db.exists("Company", name):
		return name
	abbr = "".join(ch for ch in label.upper() if ch.isalnum())[:4] or "RT"
	if frappe.db.exists("Company", {"abbr": abbr}):
		abbr = f"R{frappe.generate_hash(length=3).upper()}"
	doc = frappe.get_doc(
		{
			"doctype": "Company",
			"company_name": name,
			"abbr": abbr,
			"default_currency": frappe.defaults.get_global_default("currency") or "MXN",
			"country": "Mexico",
		}
	)
	doc.flags.ignore_permissions = True
	doc.insert()
	return doc.name


def ensure_user(email: str, roles: list[str]) -> str:
	if not frappe.db.exists("User", email):
		doc = frappe.get_doc(
			{
				"doctype": "User",
				"email": email,
				"first_name": email.split("@")[0],
				"send_welcome_email": 0,
				"user_type": "System User",
				"enabled": 1,
				"roles": [{"role": r} for r in roles],
			}
		)
		doc.flags.ignore_permissions = True
		doc.insert()
	else:
		user = frappe.get_doc("User", email)
		existing = {r.role for r in user.roles}
		missing = [r for r in roles if r not in existing]
		if missing:
			for role in missing:
				user.append("roles", {"role": role})
			user.flags.ignore_permissions = True
			user.save()
	return email


def ensure_customer() -> str:
	if frappe.db.exists("Customer", "_Test Customer"):
		return "_Test Customer"
	if frappe.db.exists("Customer", TEST_CUSTOMER):
		return TEST_CUSTOMER
	group = frappe.db.get_value("Customer Group", {"is_group": 0}, "name") or "All Customer Groups"
	territory = frappe.db.get_value("Territory", {"is_group": 0}, "name") or "All Territories"
	doc = frappe.get_doc(
		{
			"doctype": "Customer",
			"customer_name": TEST_CUSTOMER,
			"customer_type": "Individual",
			"customer_group": group,
			"territory": territory,
		}
	)
	doc.flags.ignore_permissions = True
	doc.insert()
	return doc.name


def ensure_item() -> str:
	existing = frappe.db.get_value("Item", {"is_stock_item": 0, "has_serial_no": 0, "disabled": 0}, "name")
	if existing:
		return existing
	if frappe.db.exists("Item", TEST_ITEM):
		return TEST_ITEM
	group = frappe.db.get_value("Item Group", {"is_group": 0}, "name") or "All Item Groups"
	doc = frappe.get_doc(
		{
			"doctype": "Item",
			"item_code": TEST_ITEM,
			"item_name": "Resultados Test Item",
			"item_group": group,
			"stock_uom": "Nos",
			"is_stock_item": 0,
		}
	)
	doc.flags.ignore_permissions = True
	doc.insert()
	return doc.name


def _ensure_warehouse(name: str) -> str:
	company = pick_company()
	existing = frappe.db.get_value("Warehouse", {"warehouse_name": name, "company": company}, "name")
	if existing:
		return existing
	doc = frappe.get_doc({"doctype": "Warehouse", "warehouse_name": name, "company": company, "is_group": 0})
	doc.flags.ignore_permissions = True
	doc.insert()
	return doc.name


def ensure_pos_profile(name: str, warehouse_name: str | None = None) -> str:
	company = pick_company()
	currency = (
		frappe.get_cached_value("Company", company, "default_currency")
		or frappe.defaults.get_global_default("currency")
		or "MXN"
	)
	if _has_mercado_shops():
		if frappe.db.exists("POS Profile", name):
			doc = frappe.get_doc("POS Profile", name)
		else:
			doc = frappe.new_doc("POS Profile")
			doc.set("__newname", name)
			doc.company = company
			doc.currency = currency
		doc.warehouse = None
		doc.disabled = 0
		doc.flags.ignore_validate = True
		doc.flags.ignore_mandatory = True
		doc.flags.ignore_links = True
		doc.save(ignore_permissions=True) if not doc.is_new() else doc.insert(ignore_permissions=True)
		return doc.name
	if frappe.db.exists("POS Profile", name):
		return name
	warehouse = _ensure_warehouse(warehouse_name or name)
	write_off_account = (
		frappe.db.get_value(
			"Account", {"company": company, "report_type": "Profit and Loss", "is_group": 0}, "name"
		)
		or frappe.db.get_value("Account", {"company": company, "root_type": "Expense", "is_group": 0}, "name")
		or frappe.db.get_value("Account", {"company": company, "is_group": 0}, "name")
	)
	write_off_cc = frappe.db.get_value("Cost Center", {"company": company, "is_group": 0}, "name")
	mop = (
		frappe.db.get_value("Mode of Payment Account", {"company": company}, "parent")
		or frappe.db.get_value("Mode of Payment", {"enabled": 1, "type": "Cash"}, "name")
		or "Cash"
	)
	if not frappe.db.exists("Mode of Payment Account", {"parent": mop, "company": company}):
		cash_acc = frappe.db.get_value(
			"Account",
			{"company": company, "account_type": ["in", ["Cash", "Bank"]], "is_group": 0},
			"name",
		)
		if cash_acc and frappe.db.exists("Mode of Payment", mop):
			mop_doc = frappe.get_doc("Mode of Payment", mop)
			mop_doc.append("accounts", {"company": company, "default_account": cash_acc})
			mop_doc.flags.ignore_permissions = True
			mop_doc.save()
	doc = frappe.get_doc(
		{
			"doctype": "POS Profile",
			"__newname": name,
			"name": name,
			"company": company,
			"warehouse": warehouse,
			"customer": ensure_customer(),
			"currency": currency,
			"write_off_account": write_off_account,
			"write_off_cost_center": write_off_cc,
			"payments": [{"mode_of_payment": mop, "default": 1}],
		}
	)
	doc.flags.ignore_permissions = True
	doc.insert()
	return doc.name


def _ensure_reader_role() -> None:
	if not frappe.db.exists("Role", READER_ROLE):
		frappe.get_doc({"doctype": "Role", "role_name": READER_ROLE, "desk_access": 1}).insert(
			ignore_permissions=True
		)
	if not frappe.db.exists(
		"Custom DocPerm", {"parent": "Sales Invoice", "role": READER_ROLE, "permlevel": 0}
	):
		add_permission("Sales Invoice", READER_ROLE, 0, "read")
	frappe.clear_cache(doctype="Sales Invoice")


def _has_mercado_shops() -> bool:
	return sales_scope.mercado_installed() and bool(frappe.db.exists("DocType", "Mercado Shop"))


def _has_pos_stores() -> bool:
	return bool(frappe.db.exists("DocType", "POS Store"))


def _pos_store_name(label: str) -> str:
	return frappe.db.get_value("POS Store", {"store_name": label}, "name") or label


def shop_a() -> str:
	if _has_mercado_shops():
		return SHOP_A
	if _has_pos_stores():
		return _pos_store_name(SHOP_A)
	return PROFILE_A


def shop_b() -> str:
	if _has_mercado_shops():
		return SHOP_B
	if _has_pos_stores():
		return _pos_store_name(SHOP_B)
	return PROFILE_B


def _ensure_shop(name: str, profile: str) -> None:
	warehouse = frappe.db.get_value("POS Profile", profile, "warehouse") or _ensure_warehouse(name)
	if _has_mercado_shops():
		if not frappe.db.exists("Mercado Shop", name):
			frappe.get_doc(
				{
					"doctype": "Mercado Shop",
					"shop_id": name,
					"shop_name": name,
					"status": "Active",
					"company": pick_company(),
					"default_warehouse": warehouse,
					"pos_profiles": [{"pos_profile": profile}],
				}
			).insert(ignore_permissions=True)
		return
	if frappe.db.exists("DocType", "POS Store") and not frappe.db.exists("POS Store", {"store_name": name}):
		store_code = re.sub(r"[^A-Za-z0-9_-]+", "-", name).strip("-")[:32] or "RES-STORE"
		doc = frappe.get_doc(
			{
				"doctype": "POS Store",
				"store_code": store_code,
				"store_name": name,
				"company": pick_company(),
				"profiles": [{"pos_profile": profile}],
				"warehouses": [{"warehouse": warehouse}],
			}
		)
		doc.flags.ignore_permissions = True
		doc.insert()


def _grant(user: str, shop: str) -> None:
	if _has_mercado_shops():
		if not frappe.db.exists("Mercado Access", {"user": user, "shop": shop}):
			frappe.get_doc(
				{
					"doctype": "Mercado Access",
					"user": user,
					"shop": shop,
					"enabled": 1,
					"level": "Shop Manager",
				}
			).insert(ignore_permissions=True)
		return
	if frappe.db.exists("DocType", "POS Store Assignment"):
		store_id = _pos_store_name(shop)
		if not frappe.db.exists("POS Store Assignment", {"user": user, "store": store_id, "enabled": 1}):
			doc = frappe.get_doc(
				{
					"doctype": "POS Store Assignment",
					"user": user,
					"scope_type": "Store",
					"store": store_id,
					"company": pick_company(),
					"enabled": 1,
				}
			)
			doc.flags.ignore_permissions = True
			doc.insert()
		return
	profile = PROFILE_A if shop in (SHOP_A, PROFILE_A) else PROFILE_B if shop in (SHOP_B, PROFILE_B) else shop
	if frappe.db.exists("POS Profile", profile) and not frappe.db.exists(
		"POS Profile User", {"parent": profile, "user": user}
	):
		pos_doc = frappe.get_doc("POS Profile", profile)
		pos_doc.append("applicable_for_users", {"user": user})
		pos_doc.flags.ignore_permissions = True
		pos_doc.save()


def make_sale(profile: str, rate: float, days_ago: int = 0):
	"""A submitted counter sale attributed to `profile`'s shop, through the native controller."""
	company = pick_company()
	warehouse = None
	if _has_mercado_shops() and frappe.db.exists("DocType", "Mercado Shop POS Profile"):
		shop = frappe.db.get_value("Mercado Shop POS Profile", {"pos_profile": profile}, "parent")
		if shop:
			warehouse = frappe.db.get_value("Mercado Shop", shop, "default_warehouse")
	if not warehouse:
		warehouse = frappe.db.get_value("POS Profile", profile, "warehouse")
	company_currency = (
		frappe.get_cached_value("Company", company, "default_currency")
		or frappe.defaults.get_global_default("currency")
		or "MXN"
	)
	doc = frappe.get_doc(
		{
			"doctype": "Sales Invoice",
			"company": company,
			"currency": company_currency,
			"conversion_rate": 1,
			"customer": ensure_customer(),
			"pos_profile": profile,
			"set_warehouse": warehouse,
			"set_posting_time": 1,
			"posting_date": add_days(nowdate(), -days_ago),
			"due_date": add_days(nowdate(), -days_ago),
			"items": [{"item_code": ensure_item(), "qty": 1, "rate": rate, "warehouse": warehouse}],
		}
	)
	doc.flags.ignore_permissions = True
	doc.insert()
	doc.submit()
	return doc


def _invalidate_mercado_scope() -> None:
	for dotted in (
		"doco.tiendas.scope.invalidate_scope_cache",
		"mercado.services.scope.invalidate_scope_cache",
	):
		try:
			frappe.get_attr(dotted)()
			return
		except Exception:
			continue
	frappe.local._mercado_scope = None


def ensure_resultados_fixtures() -> None:
	"""Two shops/registers, a sales manager, a shop-A supervisor, an accountant, and a cashier."""
	frappe.set_user("Administrator")  # nosemgrep: frappe-setuser -- test fixture setup
	_ensure_reader_role()
	ensure_user(SALES_MANAGER, ["Sales Manager", READER_ROLE])
	ensure_user(SUPERVISOR, ["Sales Manager", READER_ROLE])
	ensure_user(ACCOUNTANT, ["Sales Manager", "Accounts User"])
	ensure_user(CASHIER, ["Sales User"])
	if _has_mercado_shops():
		frappe.db.set_single_value("Stock Settings", "auto_insert_price_list_rate_if_missing", 0)
		frappe.clear_document_cache("Stock Settings", "Stock Settings")
	ensure_pos_profile(PROFILE_A, SHOP_A)
	ensure_pos_profile(PROFILE_B, SHOP_B)
	_ensure_shop(SHOP_A, PROFILE_A)
	_ensure_shop(SHOP_B, PROFILE_B)
	for user in (SALES_MANAGER, ACCOUNTANT):
		_grant(user, SHOP_A)
		_grant(user, SHOP_B)
	_grant(SUPERVISOR, SHOP_A)
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- fixture rows visible across test transactions
	_invalidate_mercado_scope()


def cleanup_resultados_fixtures() -> None:
	"""Remove fixture shops so Stock Settings / scope state stays clean for later test classes."""
	shops = [SHOP_A, SHOP_B]
	store_ids = (
		frappe.get_all("POS Store", filters={"store_name": ["in", shops]}, pluck="name")
		if frappe.db.table_exists("POS Store")
		else []
	)
	for doctype, field, values in (
		("Mercado Access", "shop", shops),
		("Mercado Shop Member", "parent", shops),
		("Mercado Shop POS Profile", "parent", shops),
		("Mercado Setting Override", "parent", shops),
		("Mercado Shop", "name", shops),
		("POS Store Assignment", "store", store_ids),
		("POS Store Profile", "parent", store_ids),
		("POS Store Warehouse", "parent", store_ids),
		("POS Store", "name", store_ids),
	):
		if values and frappe.db.table_exists(doctype):
			frappe.db.delete(doctype, {field: ["in", values]})
	if frappe.db.table_exists("POS Profile User"):
		frappe.db.delete("POS Profile User", {"parent": ["in", [PROFILE_A, PROFILE_B]]})
	frappe.db.commit()  # nosemgrep: frappe-manual-commit -- undoes the fixture's own commit
	_invalidate_mercado_scope()
