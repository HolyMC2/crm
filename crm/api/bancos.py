"""Bancos y catálogo de cuentas in the shell (Shell SPEC §6 DD19, session D11)."""

import json
import re
from datetime import timedelta

import frappe
from frappe import _
from frappe.utils import add_months, cint, flt, get_first_day, get_last_day, getdate, today

from crm import bancos_cuadre as cuadre_math
from crm.api import money
from crm.bancos_words import (
	RETIRED_DETAIL,
	REVIEW_STATES,
	UNLINKED_STATE,
	account_display,
	connection_detail,
	connection_kind,
	connection_name,
	connection_state,
	last4,
	movement_words,
	natural_sign,
	parse_amount,
	root_word,
	voucher_word,
)
from crm.tenant_locale import company_currency
from crm.utils import buscar
from crm.utils.doctypes import doctype_exists

CONTADOR = "erpnext_mexico_compliance"
SYNCFY = "syncfy_connector"
PAGE = 50
# What ERPNext's own engine links a movement to here: payments, journal entries and paid purchases
# (a Purchase Invoice paid from the account is its own payment). Where Contador owns reconciliation,
# its list decides instead (`_matchable`).
MATCHABLE = ("Payment Entry", "Journal Entry", "Purchase Invoice")
# What a Contador from before it published its own list (bank_automation.VOUCHERS) confirms from here.
CONTADOR_BEFORE_VOUCHERS = ("Payment Entry", "Journal Entry")
# ERPNext's discovery of paid purchases has no date filter; only rows inside the window are kept.
UNDATED = ("Purchase Invoice",)
OPEN_INVOICE = {"deposit": "Sales Invoice", "withdrawal": "Purchase Invoice"}
PERIODOS = ("mes", "mes-pasado", "anio", "todo")
ROOT_ORDER = {"Asset": 0, "Liability": 1, "Equity": 2, "Income": 3, "Expense": 4}
# Ways out of a refusal that the phone knows how to offer. Contador names more
# (go_close, compare, history, search_month…); those belong to its own desk, so the
# sheet passes through only what it can actually do here.
KNOWN_ACTIONS = ("request_authorization", "request_review")


def _erpnext():
	return "erpnext" in frappe.get_installed_apps() and doctype_exists("Bank Account")


def _blocked():
	modules = frappe.get_all("Block Module", filters={"parent": frappe.session.user}, pluck="module")
	return "Accounts" in modules


def _may(doctype, ptype="read", doc=None):
	"""A capability flag for the screen, never a gate."""
	# nosemgrep: unchecked-frappe-permission-call
	return bool(frappe.has_permission(doctype, ptype, doc))


def get_capabilities():
	"""What this worker may do here; the module is on when they read Bank Account or Account."""
	if not _erpnext():
		return {"enabled": False, "reason": "Este sitio no lleva contabilidad.", "capabilities": {}}
	if frappe.session.user == "Guest" or _blocked():
		return {"enabled": False, "reason": "Pide a tu encargado acceso a Bancos.", "capabilities": {}}
	if money.hidden():
		# The owner keeps the money from this person (Equipo): every endpoint here refuses.
		return {"enabled": False, "reason": money.reason(), "capabilities": {}}
	bancos = _may("Bank Account")
	saldos = _may("GL Entry")
	# ERPNext lets sellers and cashiers read Account (for their pickers); the catalog with
	# balances is for who also reads the ledger, so the account names alone do not open it.
	catalogo = saldos and _may("Account")
	live = _syncfy_environment()
	conectados = _syncfy_readable(live)
	return {
		"enabled": bancos or catalogo,
		"reason": None if (bancos or catalogo) else "Pide a tu encargado acceso a Bancos.",
		"capabilities": {
			"bancos": bancos,
			"catalogo": catalogo,
			"saldos": saldos,
			"movimientos": _may("Bank Transaction"),
			"conciliar": _may("Bank Transaction", "write"),
			"crear_cuenta": _may("Account", "create"),
			# Bancos conectados (syncfy_connector, retired): who reads the bank logins and what
			# they brought (also while the connector is off), and who may act on them in the
			# connector's own Desk forms while it runs (its endpoints check the roles again).
			"conectados": conectados,
			"conectar": bool(live) and conectados and _syncfy_manager(),
			# Avisos del banco: phones and alert mails feed the accounts (emc checks again).
			"avisos": bancos and _avisos(),
			# Statements by mail and uploaded statements: Contador's Bancos, Fuentes tab.
			"estados": bancos and _bank_automation(),
		},
	}


def check_bancos_permission():
	return bool(get_capabilities().get("enabled"))


def _require():
	answer = get_capabilities()
	if not answer["enabled"]:
		frappe.throw(answer["reason"], frappe.PermissionError)
	return answer["capabilities"]


def _company(company=None):
	company = (
		company
		or frappe.defaults.get_user_default("company")
		or frappe.defaults.get_global_default("company")
	)
	if (
		not company
		or not frappe.db.exists("Company", company)
		or not frappe.has_permission("Company", "read", company)
	):
		frappe.throw(_("No tienes acceso a esta empresa."), frappe.PermissionError)
	return company


def _empresas(current):
	"""Companies to switch between: the ones with a bank account the worker reads, and theirs."""
	names = set(frappe.get_list("Bank Account", filters={"is_company_account": 1}, pluck="company"))
	names.add(current)
	return sorted(
		name
		for name in names
		if name and frappe.db.exists("Company", name) and frappe.has_permission("Company", "read", name)
	)


def _syncfy_config():
	"""syncfy_connector's config module where the connector is installed here, else None."""
	if SYNCFY not in frappe.get_installed_apps() or not doctype_exists("Syncfy Connection"):
		return None
	try:
		from syncfy_connector import config
	except ImportError:
		return None
	return config


def _syncfy_environment():
	"""«Sandbox» / «Production» when syncfy_connector is installed and on here, else None."""
	config = _syncfy_config()
	return config.environment() if config and config.is_enabled() else None


def _syncfy_history():
	"""The environment whose logins this site keeps, on or off; None without the connector."""
	config = _syncfy_config()
	if not config:
		return None
	try:
		return config.environment()
	except Exception:
		frappe.clear_last_message()
		return None


def _syncfy_readable(live=None):
	"""Whether this person sees the bank logins: they read Syncfy Connection, and the connector runs here or left logins behind (its history stays readable once it is off)."""
	environment = live or _syncfy_history()
	if not environment or not _may("Syncfy Connection"):
		return False
	return bool(live) or bool(frappe.db.exists("Syncfy Connection", {"environment": environment}))


def _bank_automation():
	"""Contador's bank automation (erpnext_mexico_compliance): statements by mail or uploaded, and the bank's notices."""
	if CONTADOR not in frappe.get_installed_apps() or not doctype_exists("Conexion Bancaria"):
		return False
	try:
		from erpnext_mexico_compliance import entitlements
		from erpnext_mexico_compliance.utils.permissions import OPERADOR_FISCAL
	except ImportError:
		return False
	return bool(entitlements.allows("bank_automation")) and bool(
		set(frappe.get_roles()) & set(OPERADOR_FISCAL)
	)


def _avisos():
	"""Avisos del banco (erpnext_mexico_compliance): movements from the phone's bank apps and the bank's alert mails, part of the bank automation."""
	return doctype_exists("Aviso Bancario") and _bank_automation()


def _syncfy_manager():
	try:
		from syncfy_connector.services.permissions import MANAGE_ROLES
	except ImportError:
		return False
	return bool(set(MANAGE_ROLES) & set(frappe.get_roles()))


def _abbr(company):
	return frappe.get_cached_value("Company", company, "abbr") or ""


def _gl_sums(accounts, to_date=None):
	"""debit - credit per leaf account, in each account's currency (callers filtered the names)."""
	if not accounts or not frappe.has_permission("GL Entry", "read"):
		return {}
	condition = " AND posting_date <= %(to)s" if to_date else ""
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		"SELECT account, SUM(debit_in_account_currency - credit_in_account_currency) "
		f"FROM `tabGL Entry` WHERE account IN %(accounts)s AND is_cancelled = 0{condition} "
		"GROUP BY account",
		{"accounts": tuple(accounts), "to": to_date},
	)
	return {account: flt(total, 2) for account, total in rows}


def _party_names(pairs):
	"""{(party_type, party): display name} for Customer, Supplier and Employee."""
	fields = {"Customer": "customer_name", "Supplier": "supplier_name", "Employee": "employee_name"}
	out = {}
	by_type = {}
	for party_type, party in pairs:
		if party_type in fields and party:
			by_type.setdefault(party_type, set()).add(party)
	for party_type, names in by_type.items():
		for row in frappe.get_all(
			party_type, filters={"name": ["in", list(names)]}, fields=["name", fields[party_type]]
		):
			out[(party_type, row.name)] = row.get(fields[party_type]) or row.name
	return out


def _voucher_labels(vouchers):
	"""{(doctype, name): {word, party, payment_type}} for the vouchers the worker can read."""
	out = {}
	pes = [name for doctype, name in vouchers if doctype == "Payment Entry"]
	if pes:
		for row in frappe.get_list(
			"Payment Entry",
			filters={"name": ["in", pes]},
			fields=["name", "payment_type", "party_type", "party", "party_name", "mode_of_payment"],
		):
			out[("Payment Entry", row.name)] = {
				"word": voucher_word("Payment Entry", row.payment_type),
				"party": row.party_name or row.party or "",
				"payment_type": row.payment_type,
			}
	jes = [name for doctype, name in vouchers if doctype == "Journal Entry"]
	if jes:
		for row in frappe.get_list(
			"Journal Entry", filters={"name": ["in", jes]}, fields=["name", "title", "user_remark"]
		):
			out[("Journal Entry", row.name)] = {
				"word": voucher_word("Journal Entry"),
				# A journal's title is often an account name («Servicios públicos - GD»).
				"party": re.sub(r" - [A-Z0-9_]{1,8}$", "", row.title)
				if row.title and row.title != row.name
				else (row.user_remark or "")[:80],
				"payment_type": None,
			}
	for doctype, party_field in (
		("Sales Invoice", "customer_name"),
		("POS Invoice", "customer_name"),
		("Purchase Invoice", "supplier_name"),
	):
		names = [name for kind, name in vouchers if kind == doctype]
		if names and frappe.has_permission(doctype, "read"):
			for row in frappe.get_list(
				doctype, filters={"name": ["in", names]}, fields=["name", party_field]
			):
				out[(doctype, row.name)] = {
					"word": voucher_word(doctype),
					"party": row.get(party_field) or "",
					"payment_type": None,
				}
	return out


def _bank_accounts(company):
	return frappe.get_list(
		"Bank Account",
		filters={"company": company, "is_company_account": 1, "disabled": 0},
		fields=[
			"name",
			"account_name",
			"bank",
			"account",
			"bank_account_no",
			"iban",
			"mask",
			"is_credit_card",
			"last_integration_date",
		],
		order_by="account_name asc",
		limit_page_length=0,
	)


def _bank_side_balances(names):
	"""syncfy_connector keeps the balance the bank reported and when; read-only, and only while the connector runs (once it is off that balance only gets older and would fake a difference)."""
	if (
		not names
		or not _syncfy_environment()
		or not doctype_exists("Syncfy Account")
		or not frappe.has_permission("Syncfy Account", "read")
	):
		return {}
	out = {}
	for row in frappe.get_list(
		"Syncfy Account",
		filters={"bank_account": ["in", names], "is_disabled": 0},
		fields=["bank_account", "balance", "balance_at", "currency"],
		order_by="balance_at desc",
	):
		out.setdefault(row.bank_account, {"amount": flt(row.balance, 2), "at": str(row.balance_at or "")})
	return out


def _bank_figure(synced, card):
	"""The bank's balance for the screen (a card's as what is owed) and bank - books."""
	if not synced:
		return None
	return {**synced, "amount": cuadre_math.bank_figure(synced.get("amount"), bool(card))}


def _difference(bank_balance, balance):
	return cuadre_math.difference(bank_balance["amount"] if bank_balance else None, balance)


def _pending_counts(names):
	"""{bank account: {n, last}} of movements still to reconcile; None when unreadable."""
	if not frappe.has_permission("Bank Transaction", "read"):
		return None
	if not names:
		return {}
	rows = frappe.get_list(
		"Bank Transaction",
		filters={"bank_account": ["in", names], "docstatus": 1, "unallocated_amount": [">", 0]},
		fields=["bank_account", {"COUNT": "name", "as": "n"}, {"MAX": "date", "as": "last"}],
		group_by="bank_account",
	)
	return {row.bank_account: {"n": cint(row.n), "last": str(row.last or "")} for row in rows}


@frappe.whitelist()
def cuentas(company: str | None = None) -> dict:
	"""Bank, card and cash accounts as cards, with the total of what is in them."""
	can = _require()
	company = _company(company)
	currency = company_currency(company)
	abbr = _abbr(company)
	banks = _bank_accounts(company) if can["bancos"] else []
	ledgers = [row.account for row in banks if row.account]
	readable_ledgers = set(
		frappe.get_list("Account", filters={"name": ["in", ledgers]}, pluck="name") if ledgers else []
	)
	# Bank and cash ledgers with no Bank Account record still hold money (cajas, Mercado Pago).
	others = (
		frappe.get_list(
			"Account",
			filters={
				"company": company,
				"is_group": 0,
				"disabled": 0,
				"account_type": ["in", ["Bank", "Cash"]],
				"name": ["not in", ledgers or [""]],
			},
			fields=["name", "account_name", "account_type", "account_currency"],
			limit_page_length=0,
		)
		if can["catalogo"]
		else []
	)
	sums = _gl_sums([*readable_ledgers, *(row.name for row in others)], today())
	pending = _pending_counts([row.name for row in banks])
	synced = _bank_side_balances([row.name for row in banks])
	recent = _recent_ledgers([row.name for row in others])
	cards = []
	for row in banks:
		balance = sums.get(row.account, 0.0) if row.account in readable_ledgers and can["saldos"] else None
		account_currency = (
			frappe.get_cached_value("Account", row.account, "account_currency") if row.account else None
		) or currency
		if row.is_credit_card and balance is not None:
			balance = -balance  # a card shows what is owed on it
		bank_balance = _bank_figure(synced.get(row.name), row.is_credit_card)
		cards.append(
			{
				"cuenta": row.name,
				"kind": "tarjeta" if row.is_credit_card else "banco",
				"label": row.account_name or row.name,
				"bank": row.bank or "",
				"last4": last4(row.bank_account_no or row.iban or row.mask),
				"ledger": row.account,
				"currency": account_currency,
				"balance": balance,
				"bank_balance": bank_balance,
				"diferencia": _difference(bank_balance, balance),
				"pending": (pending.get(row.name) or {}).get("n", 0) if pending is not None else None,
				"reconcilable": True,
			}
		)
	for row in others:
		balance = sums.get(row.name, 0.0) if can["saldos"] else None
		# Leave out empty, idle ledgers (old test cajas): no balance and no entry in 90 days.
		if not balance and row.name not in recent:
			continue
		cards.append(
			{
				"cuenta": row.name,
				"kind": "efectivo" if row.account_type == "Cash" else "banco",
				"label": account_display(row.account_name or row.name, abbr),
				"bank": "",
				"last4": "",
				"ledger": row.name,
				"currency": row.account_currency or currency,
				"balance": balance,
				"bank_balance": None,
				"diferencia": None,
				"pending": None,
				"reconcilable": False,
			}
		)
	order = {"banco": 0, "tarjeta": 1, "efectivo": 2}
	cards.sort(key=lambda card: (order[card["kind"]], -(abs(card["balance"] or 0)), card["label"]))
	total = sum(
		card["balance"] or 0
		for card in cards
		if card["kind"] != "tarjeta" and card["currency"] == currency and card["balance"] is not None
	)
	return {
		"company": company,
		"empresas": _empresas(company),
		"currency": currency,
		"as_of": today(),
		"total": flt(total, 2) if can.get("saldos") else None,
		"pending": sum(card["pending"] or 0 for card in cards),
		"cards": cards,
		"can": can,
		"engine": "contador" if _contador_module() else "erpnext",
	}


def _recent_ledgers(accounts):
	if not accounts or not frappe.has_permission("GL Entry", "read"):
		return set()
	since = add_months(getdate(today()), -3)
	return set(
		frappe.get_list(
			"GL Entry",
			filters={"account": ["in", accounts], "is_cancelled": 0, "posting_date": [">=", since]},
			pluck="account",
			distinct=True,
			limit_page_length=0,
		)
	)


def _resolve(cuenta):
	"""A Bank Account name, or a ledger Account (cash, wallets) the worker reads."""
	if frappe.db.exists("Bank Account", cuenta):
		bank = frappe.get_doc("Bank Account", cuenta)
		bank.check_permission("read")
		return bank, bank.account
	if frappe.db.exists("Account", cuenta):
		account = frappe.get_doc("Account", cuenta)
		account.check_permission("read")
		if account.is_group:
			frappe.throw(_("Elige una cuenta, no un grupo."))
		return None, account.name
	frappe.throw(_("No encontramos esa cuenta."), frappe.DoesNotExistError)


def _header(bank, ledger):
	account = frappe.get_cached_doc("Account", ledger) if ledger else None
	company = (bank.company if bank else None) or (account.company if account else None)
	readable = bool(ledger) and _may("Account", "read", ledger)
	balance = _gl_sums([ledger], today()).get(ledger, 0.0) if readable and _may("GL Entry") else None
	if bank and bank.is_credit_card and balance is not None:
		balance = -balance
	counts = _pending_counts([bank.name]) if bank else None
	pending = (counts.get(bank.name) or {}).get("n", 0) if counts is not None else None
	synced = (
		_bank_figure(_bank_side_balances([bank.name]).get(bank.name), bank.is_credit_card) if bank else None
	)
	feed = _feed_of(bank.name) if bank else None
	return {
		"cuenta": bank.name if bank else ledger,
		"kind": ("tarjeta" if bank.is_credit_card else "banco")
		if bank
		else ("efectivo" if account and account.account_type == "Cash" else "banco"),
		"label": (bank.account_name or bank.name)
		if bank
		else account_display(account.account_name, _abbr(company)),
		"bank": bank.bank if bank else "",
		"last4": last4(bank.bank_account_no or bank.iban or bank.mask) if bank else "",
		"ledger": ledger,
		"ledger_label": account_display(account.account_name, _abbr(company)) if account else "",
		"company": company,
		"currency": (account.account_currency if account else None) or company_currency(company),
		"balance": balance,
		"bank_balance": synced,
		"diferencia": _difference(synced, balance),
		"pending": pending,
		"reconcilable": bool(bank),
		"conexion": feed,
	}


@frappe.whitelist()
def cuenta(cuenta: str) -> dict:
	"""One account's hero: balances, what is left to reconcile, and what the worker may do."""
	can = _require()
	bank, ledger = _resolve(cuenta)
	return {
		"header": _header(bank, ledger),
		"can": can,
		"engine": "contador" if _contador_module() else "erpnext",
	}


# syncfy_connector keeps one Syncfy Connection per login (a bank, a card, the SAT) and one
# Syncfy Account per account behind it. These reads shape them for the shell, which only
# reads them (Syncfy is retired): while the connector is off a login is history, with no
# step. Nothing here calls Syncfy.

CONNECTION_FIELDS = [
	"name",
	"title",
	"institution",
	"kind",
	"status",
	"status_message",
	"is_twofa",
	"can_sync",
	"dt_ready",
	"dt_refresh",
	"last_pulled_at",
	"fiscal_lane",
	"company",
	"username_masked",
]


def _connection_row(row, accounts=None, live=True):
	state = connection_state(row.status, bool(row.is_twofa), live)
	bank, user = connection_name(row.title, row.username_masked, row.kind)
	return {
		"name": row.name,
		"title": row.title or row.institution or connection_kind(row.kind),
		# The shell names a login by its bank and adds who logs in where two need telling apart.
		"bank": bank,
		"user": user,
		"kind": row.kind or "Other",
		"kind_word": connection_kind(row.kind),
		"status": row.status,
		"word": state["word"],
		"tone": state["tone"],
		"step": state["step"],
		"detail": connection_detail(
			row.status, _(row.status_message) if row.status_message else "", state["word"], bool(row.is_twofa)
		)
		if live
		else RETIRED_DETAIL,
		"asks_code": bool(row.is_twofa) and live,
		# Syncfy's cool-down after a sync: «Sincronizar ahora» waits until then.
		"ready_at": str(row.dt_ready or "") if live and not row.can_sync else "",
		"refreshed_at": str(row.dt_refresh or ""),
		"pulled_at": str(row.last_pulled_at or ""),
		"feeds_contador": bool(row.fiscal_lane),
		"company": row.company,
		"accounts": accounts or [],
	}


def _waiting(accounts):
	"""{syncfy account: {"revisar": n, "sin_enlazar": n}} of movements that wait for the person."""
	if not accounts or not frappe.has_permission("Syncfy Transaction", "read"):
		return {}
	rows = frappe.get_list(
		"Syncfy Transaction",
		filters={"account": ["in", accounts], "lane_status": ["in", [*REVIEW_STATES, UNLINKED_STATE]]},
		fields=["account", "lane_status", {"COUNT": "name", "as": "n"}],
		group_by="account, lane_status",
		limit_page_length=0,
	)
	out = {}
	for row in rows:
		key = "sin_enlazar" if row.lane_status == UNLINKED_STATE else "revisar"
		counts = out.setdefault(row.account, {"revisar": 0, "sin_enlazar": 0})
		counts[key] += cint(row.n)
	return out


def _syncfy_accounts(connections):
	"""{connection: [account rows]} with the Bank Account each one feeds, in the worker's words."""
	if not connections:
		return {}
	rows = frappe.get_list(
		"Syncfy Account",
		filters={"connection": ["in", connections], "is_disabled": 0},
		fields=[
			"name",
			"connection",
			"account_label",
			"account_name",
			"number_masked",
			"account_type",
			"currency",
			"balance",
			"balance_at",
			"bank_account",
			"lane",
			"conexion_bancaria",
		],
		order_by="account_label asc",
		limit_page_length=500,
	)
	stopped = _contador_stopped([r.conexion_bancaria for r in rows if r.lane == "Contador"])
	banks = {
		row.name: row
		for row in (
			frappe.get_list(
				"Bank Account",
				filters={"name": ["in", [r.bank_account for r in rows if r.bank_account]]},
				fields=["name", "account_name"],
			)
			if any(r.bank_account for r in rows)
			else []
		)
	}
	waiting = _waiting([r.name for r in rows])
	out = {}
	for row in rows:
		bank = banks.get(row.bank_account)
		out.setdefault(row.connection, []).append(
			{
				"name": row.name,
				"label": row.account_label or row.account_name or "",
				"last4": last4(row.number_masked),
				"type": row.account_type or "",
				"currency": row.currency or "",
				"balance": flt(row.balance, 2) if row.balance is not None else None,
				"balance_at": str(row.balance_at or ""),
				# The Bank Account it feeds, when the worker can open it (else only that it is linked).
				"cuenta": bank.name if bank else None,
				"cuenta_label": (bank.account_name or bank.name) if bank else "",
				"linked": bool(row.bank_account),
				"contador": row.lane == "Contador",
				# Contador stopped taking it (paused, or the person who linked it left):
				# linking it again re-authorizes it as the manager who does it.
				"relink": row.lane == "Contador" and row.conexion_bancaria in stopped,
				"waiting": waiting.get(row.name, {"revisar": 0, "sin_enlazar": 0}),
			}
		)
	return out


def _contador_stopped(names):
	"""Contador sources (Conexion Bancaria) that no longer collect: paused, or authorized by a user who is no longer active."""
	names = [n for n in set(names) if n]
	if not names or not doctype_exists("Conexion Bancaria"):
		return set()
	rows = frappe.get_all(
		"Conexion Bancaria", filters={"name": ["in", names]}, fields=["name", "enabled", "authorized_by"]
	)
	users = {r.authorized_by for r in rows if r.authorized_by}
	active = set(
		frappe.get_all("User", filters={"name": ["in", list(users)], "enabled": 1}, pluck="name")
		if users
		else []
	)
	known = {r.name for r in rows}
	return {r.name for r in rows if not r.enabled or r.authorized_by not in active} | (set(names) - known)


@frappe.whitelist()
def conexiones(company: str | None = None) -> dict:
	"""The company's bank, card and SAT logins: each one's state, the step that settles it and its accounts."""
	can = _require()
	company = _company(company)
	live = _syncfy_environment()
	environment = live or _syncfy_history()
	if not environment or not can.get("conectados"):
		return {"enabled": bool(live), "company": company, "conexiones": [], "can": can}
	rows = frappe.get_list(
		"Syncfy Connection",
		filters={"company": company, "environment": environment},
		fields=CONNECTION_FIELDS,
		order_by="modified desc",
		limit_page_length=50,
	)
	accounts = _syncfy_accounts([row.name for row in rows])
	out = [_connection_row(row, accounts.get(row.name), live=bool(live)) for row in rows]
	order = {"needs": 0, "busy": 1, "wait": 1, "ok": 2, "off": 3}
	out.sort(key=lambda c: order.get(c["tone"], 2))
	return {
		"enabled": bool(live),
		"environment": environment,
		"company": company,
		"conexiones": out,
		"can": can,
	}


def _review_rows(accounts):
	"""Held and removed movements of these Syncfy accounts (rows of `_syncfy_accounts`)."""
	if not accounts or not frappe.has_permission("Syncfy Transaction", "read"):
		return []
	contador = {a["name"] for a in accounts if a.get("contador")}
	rows = frappe.get_list(
		"Syncfy Transaction",
		filters={
			"account": ["in", [a["name"] for a in accounts]],
			"lane_status": ["in", list(REVIEW_STATES)],
		},
		fields=[
			"name",
			"account",
			"transaction_date",
			"description",
			"amount",
			"currency",
			"lane_status",
			"lane_message",
			"bank_transaction",
		],
		order_by="transaction_date desc",
		limit_page_length=PAGE,
	)
	out = []
	for row in rows:
		amount = flt(row.amount, 2)
		words = movement_words(row.description, None, amount)
		out.append(
			{
				"name": row.name,
				"account": row.account,
				"date": str(row.transaction_date or ""),
				"title": words["title"],
				"detail": words["detail"],
				"amount": amount,
				"currency": row.currency or "",
				"removed": row.lane_status == "Removed at source",
				"contador": row.account in contador,
				"reason": _(row.lane_message) if row.lane_message else "",
			}
		)
	return out


@frappe.whitelist()
def conexion(conexion: str) -> dict:
	"""One bank login: its state and step, its accounts with the Bank Account each feeds, and the movements that wait for a decision."""
	can = _require()
	if not can.get("conectados") or not frappe.db.exists("Syncfy Connection", conexion):
		frappe.throw(_("We could not find that bank connection."), frappe.DoesNotExistError)
	doc = frappe.get_doc("Syncfy Connection", conexion)
	doc.check_permission("read")
	_company(doc.company)
	row = frappe._dict({field: doc.get(field) for field in CONNECTION_FIELDS})
	accounts = _syncfy_accounts([doc.name]).get(doc.name, [])
	revisar = _review_rows(accounts)
	# A movement Contador held is reviewed there, by someone with its fiscal role.
	held_by_contador = any(r["contador"] and not r["removed"] for r in revisar)
	live = bool(_syncfy_environment())
	return {
		"conexion": {**_connection_row(row, accounts, live=live), "enabled": live},
		"revisar": revisar,
		"can": {**can, "contador": bool(held_by_contador and _fiscal_role())},
	}


def _feed_of(bank_account):
	"""The login that feeds a Bank Account, for its hero: state, step and what waits."""
	if not bank_account or not _syncfy_environment() or not _may("Syncfy Account"):
		return None
	account = frappe.get_list(
		"Syncfy Account",
		filters={"bank_account": bank_account, "is_disabled": 0},
		fields=["name", "connection"],
		limit_page_length=1,
	)
	if not account:
		return None
	rows = frappe.get_list(
		"Syncfy Connection",
		filters={"name": account[0].connection},
		fields=CONNECTION_FIELDS,
		limit_page_length=1,
	)
	if not rows:
		return None
	out = _connection_row(rows[0])
	out["waiting"] = _waiting([account[0].name]).get(account[0].name, {"revisar": 0, "sin_enlazar": 0})
	return out


@frappe.whitelist()
def movimientos(
	cuenta: str,
	vista: str = "banco",
	filtro: str = "",
	q: str = "",
	start: int = 0,
	limit: int = PAGE,
) -> dict:
	"""Movements of one account, newest first: the bank's (vista=banco) or the books' (libros)."""
	_require()
	bank, ledger = _resolve(cuenta)
	start, limit = max(0, cint(start)), min(max(1, cint(limit) or PAGE), 100)
	if vista == "banco" and bank:
		return _bank_movements(bank, filtro, q, start, limit)
	return _book_movements(ledger, filtro, q, start, limit, bank=bank)


def _bank_movements(bank, filtro, q, start, limit):
	if not frappe.has_permission("Bank Transaction", "read"):
		return {"rows": [], "next": None, "readable": False}
	filters = [
		["bank_account", "=", bank.name],
		["docstatus", "=", 1],
	]
	if filtro == "entradas":
		filters.append(["deposit", ">", 0])
	elif filtro == "salidas":
		filters.append(["withdrawal", ">", 0])
	elif filtro == "pendientes":
		filters.append(["unallocated_amount", ">", 0])
	or_filters = None
	q = (q or "").strip()
	if q:
		amount = parse_amount(q)
		if amount is not None:
			or_filters = [["deposit", "=", amount], ["withdrawal", "=", amount]]
		else:
			or_filters = buscar.or_filters(
				"Bank Transaction", ["description", "reference_number", "bank_party_name", "party"], q
			)
	rows = frappe.get_list(
		"Bank Transaction",
		filters=filters,
		or_filters=or_filters,
		fields=[
			"name",
			"date",
			"deposit",
			"withdrawal",
			"unallocated_amount",
			"allocated_amount",
			"description",
			"reference_number",
			"party_type",
			"party",
			"bank_party_name",
			"currency",
			"status",
		],
		order_by="date desc, creation desc",
		limit_start=start,
		limit_page_length=limit + 1,
	)
	more = len(rows) > limit
	rows = rows[:limit]
	names = [row.name for row in rows]
	links = (
		frappe.get_all(
			"Bank Transaction Payments",
			filters={"parent": ["in", names], "parenttype": "Bank Transaction"},
			fields=["parent", "payment_document", "payment_entry", "allocated_amount"],
			order_by="idx asc",
		)
		if names
		else []
	)
	labels = _voucher_labels({(link.payment_document, link.payment_entry) for link in links})
	parties = _party_names({(row.party_type, row.party) for row in rows})
	matched = {}
	for link in links:
		label = labels.get((link.payment_document, link.payment_entry))
		matched.setdefault(link.parent, []).append(
			{
				"doctype": link.payment_document,
				"name": link.payment_entry,
				"word": (label or {}).get("word") or voucher_word(link.payment_document),
				"party": (label or {}).get("party") or "",
				"payment_type": (label or {}).get("payment_type"),
				"amount": flt(link.allocated_amount, 2),
				"readable": bool(label),
			}
		)
	out = []
	for row in rows:
		amount = flt(row.deposit, 2) - flt(row.withdrawal, 2)
		words = movement_words(
			row.description,
			parties.get((row.party_type, row.party)) or row.bank_party_name,
			amount,
		)
		remaining = flt(row.unallocated_amount, 2)
		out.append(
			{
				"name": row.name,
				"date": str(row.date),
				"amount": amount,
				"currency": row.currency,
				"title": words["title"],
				"detail": words["detail"],
				"reference": row.reference_number or "",
				"remaining": remaining,
				"state": "pendiente"
				if remaining > 0 and not matched.get(row.name)
				else ("parcial" if remaining > 0 else "conciliado"),
				"matches": matched.get(row.name, []),
			}
		)
	return {"rows": out, "next": start + limit if more else None, "readable": True, "vista": "banco"}


def _book_movements(ledger, filtro, q, start, limit, bank=None):
	if not ledger or not frappe.has_permission("GL Entry", "read"):
		return {"rows": [], "next": None, "readable": False, "vista": "libros"}
	frappe.has_permission("Account", "read", ledger, throw=True)
	filters = [["account", "=", ledger], ["is_cancelled", "=", 0]]
	if filtro == "entradas":
		filters.append(["debit_in_account_currency", ">", 0])
	elif filtro == "salidas":
		filters.append(["credit_in_account_currency", ">", 0])
	elif filtro == "sin_banco" and bank and frappe.has_permission("Bank Transaction", "read"):
		# Book entries since the bank's movements run unbroken, linked to none of them (Cuadre).
		from crm.api.bancos_cuadre import unlinked_vouchers

		names = unlinked_vouchers(ledger, bank.name)
		if names is not None:
			filters.append(["voucher_no", "in", names or [""]])
	q = (q or "").strip()
	or_filters = None
	if q:
		amount = parse_amount(q)
		if amount is not None:
			or_filters = [
				["debit_in_account_currency", "=", amount],
				["credit_in_account_currency", "=", amount],
			]
		else:
			or_filters = buscar.or_filters("GL Entry", ["voucher_no", "party", "remarks"], q)
	return _ledger_rows(ledger, filters, or_filters, start, limit, natural=False)


def _ledger_rows(ledger, filters, or_filters, start, limit, natural=True, root_type=None, closing=None):
	rows = frappe.get_list(
		"GL Entry",
		filters=filters,
		or_filters=or_filters,
		fields=[
			"name",
			"posting_date",
			"debit_in_account_currency as debit",
			"credit_in_account_currency as credit",
			"voucher_type",
			"voucher_no",
			"party_type",
			"party",
			"remarks",
			"account",
		],
		order_by="posting_date desc, creation desc",
		limit_start=start,
		limit_page_length=limit + 1,
	)
	more = len(rows) > limit
	rows = rows[:limit]
	parties = _party_names({(row.party_type, row.party) for row in rows})
	labels = _voucher_labels({(row.voucher_type, row.voucher_no) for row in rows})
	sign = natural_sign(root_type) if natural else 1
	running = closing
	out = []
	for row in rows:
		amount = flt(row.debit, 2) - flt(row.credit, 2)
		label = labels.get((row.voucher_type, row.voucher_no)) or {}
		party = parties.get((row.party_type, row.party)) or label.get("party") or ""
		out.append(
			{
				"name": row.name,
				"date": str(row.posting_date),
				"amount": flt(amount * sign, 2),
				"debit": flt(row.debit, 2),
				"credit": flt(row.credit, 2),
				"title": party or label.get("word") or voucher_word(row.voucher_type),
				"detail": label.get("word") or voucher_word(row.voucher_type),
				"voucher": {
					"doctype": row.voucher_type,
					"name": row.voucher_no,
					"payment_type": label.get("payment_type"),
				},
				"balance": flt(running, 2) if running is not None else None,
				"account": row.account,
			}
		)
		if running is not None:
			running -= amount * sign
	return {
		"rows": out,
		"next": start + limit if more else None,
		"readable": True,
		"vista": "libros",
		"carry": flt(running, 2) if running is not None else None,
	}


def _contador_module():
	"""Contador's bank service when it owns reconciliation on this site, else None."""
	if CONTADOR not in frappe.get_installed_apps():
		return None
	try:
		from erpnext_mexico_compliance import entitlements
		from erpnext_mexico_compliance.fiscal import bank_automation
	except ImportError:
		return None
	return bank_automation if entitlements.allows("bank_automation") else None


def _matchable(contador=None):
	"""What a movement can be linked to: the list of the engine that links it (Contador's where it owns reconciliation; an older Contador without one, what it confirmed before)."""
	if contador:
		return tuple(getattr(contador, "VOUCHERS", None) or CONTADOR_BEFORE_VOUCHERS)
	return MATCHABLE


def _linkable(ledger, entries, contador=None):
	"""Which unlinked book entries on a bank ledger the linking engine can propose for a movement: `entries` are (doctype, name, amount), the ledger's signed amount (money in positive). Contador judges its own; ERPNext's engine proposes a paid purchase only against a charge and in the ledger's currency."""
	if contador and hasattr(contador, "linkable"):
		return set(contador.linkable(ledger, entries))
	matchable = _matchable(contador)
	out = {(doctype, name) for doctype, name, _amount in entries if doctype in matchable}
	purchases = sorted(name for doctype, name in out if doctype == "Purchase Invoice")
	if not purchases:
		return out
	company, currency = frappe.get_cached_value("Account", ledger, ["company", "account_currency"]) or (
		None,
		None,
	)
	currency = currency or (company_currency(company) if company else None)
	fits = set(
		frappe.get_all(
			"Purchase Invoice", filters={"name": ["in", purchases], "currency": currency}, pluck="name"
		)
	)
	for doctype, name, amount in entries:
		if doctype == "Purchase Invoice" and (flt(amount, 2) >= 0 or name not in fits):
			out.discard((doctype, name))
	return out


def _fiscal_role():
	try:
		from erpnext_mexico_compliance.utils.permissions import has_fiscal_role
	except ImportError:
		return False
	return has_fiscal_role()


def _transaction(name):
	doc = frappe.get_doc("Bank Transaction", name)
	doc.check_permission("read")
	if doc.docstatus != 1:
		frappe.throw(_("Este movimiento no está confirmado."))
	return doc


def _movement(doc):
	parties = _party_names({(doc.party_type, doc.party)})
	amount = flt(doc.deposit, 2) - flt(doc.withdrawal, 2)
	words = movement_words(
		doc.description, parties.get((doc.party_type, doc.party)) or doc.bank_party_name, amount
	)
	bank = (
		frappe.db.get_value(
			"Bank Account",
			doc.bank_account,
			["account_name", "bank", "bank_account_no", "iban", "mask"],
			as_dict=True,
		)
		or {}
	)
	return {
		"name": doc.name,
		"cuenta": doc.bank_account,
		"account_label": bank.get("account_name") or doc.bank_account,
		"last4": last4(bank.get("bank_account_no") or bank.get("iban") or bank.get("mask")),
		"company": doc.company,
		"date": str(doc.date),
		"amount": amount,
		"currency": doc.currency,
		"title": words["title"],
		"detail": words["detail"],
		"description": doc.description or "",
		"reference": doc.reference_number or "",
		"remaining": flt(doc.unallocated_amount, 2),
		"direction": "deposit" if amount > 0 else "withdrawal",
	}


def _matches(doc):
	labels = _voucher_labels({(row.payment_document, row.payment_entry) for row in doc.payment_entries})
	out = []
	for row in doc.payment_entries:
		label = labels.get((row.payment_document, row.payment_entry))
		out.append(
			{
				"doctype": row.payment_document,
				"name": row.payment_entry,
				"word": (label or {}).get("word") or voucher_word(row.payment_document),
				"party": (label or {}).get("party") or "",
				"payment_type": (label or {}).get("payment_type"),
				"amount": flt(row.allocated_amount, 2),
				"readable": bool(label),
				"created_here": row.get("reconciliation_type") == "Voucher Created",
			}
		)
	return out


def _enrich(candidates):
	labels = _voucher_labels({(row["doctype"], row["name"]) for row in candidates})
	for row in candidates:
		label = labels.get((row["doctype"], row["name"])) or {}
		row["word"] = label.get("word") or voucher_word(row["doctype"])
		row["party"] = label.get("party") or row.get("party") or ""
		row["payment_type"] = label.get("payment_type")
	return candidates


def _native_candidates(doc, scope):
	from erpnext.accounts.doctype.bank_reconciliation_tool.bank_reconciliation_tool import get_linked_payments

	from crm.bancos_words import reference_key

	# ERPNext and Contador both look ±7 days around the movement; «month» widens to its month.
	date = getdate(doc.date)
	start, end = date - timedelta(days=7), date + timedelta(days=7)
	if scope == "month":
		start, end = min(start, get_first_day(date)), max(end, get_last_day(date))
	remaining = flt(doc.unallocated_amount, 2)
	rows = (
		get_linked_payments(doc.name, ["payment_entry", "journal_entry", "purchase_invoice"], start, end)
		or []
	)
	out, seen = [], set()
	for row in rows:
		identity = (row.get("doctype"), row.get("name"))
		if identity[0] not in MATCHABLE or identity in seen:
			continue
		if identity[0] in UNDATED and not (
			row.get("posting_date") and start <= getdate(row.get("posting_date")) <= end
		):
			continue
		if not frappe.has_permission(identity[0], "read", identity[1]):
			continue
		seen.add(identity)
		amount = flt(row.get("paid_amount"), 2)
		exact = (
			amount == remaining
			and bool(reference_key(doc.reference_number))
			and (reference_key(doc.reference_number) == reference_key(row.get("reference_no")))
		)
		out.append(
			{
				"doctype": identity[0],
				"name": identity[1],
				"posting_date": str(row.get("posting_date") or ""),
				"amount": str(amount),
				"reference_number": row.get("reference_no") or "",
				"exact": exact,
				"apply_amount": str(min(amount, remaining)),
				"reason": "Referencia e importe exactos; misma cuenta."
				if exact
				else (
					"Mismo importe y misma cuenta. Confirma la referencia."
					if amount == remaining
					else "Misma cuenta; el importe es distinto, compáralo antes de confirmar."
				),
				"rank": cint(row.get("rank")),
			}
		)
	out.sort(key=lambda row: (not row["exact"], -row["rank"], row["posting_date"]))
	exact = [row for row in out if row["exact"]]
	if len(exact) == 1:
		exact[0]["suggested"] = True
	elif not exact:
		same = [row for row in out if flt(row["amount"]) == remaining]
		if len(same) == 1:
			same[0]["suggested"] = True
	return out


ROUNDING = 1.0  # how far ERPNext's rounded total may sit from the exact one


def _owed_matches(row, remaining):
	"""What the invoice still owes is this movement's amount, or the invoice was rounded and its exact total is (a card or a transfer moves money to the cent)."""
	owed = flt(row.outstanding_amount, 2)
	if abs(owed - remaining) < 0.005:
		return True
	return bool(
		flt(row.rounding_adjustment)
		and abs(owed - flt(row.rounded_total, 2)) < 0.005
		and abs(flt(row.grand_total, 2) - remaining) < 0.005
	)


def _open_invoices(doc, remaining):
	"""Open invoices for exactly this amount (or a rounded invoice whose exact total it is) in the movement's currency: register their payment from here (a draft)."""
	if remaining <= 0 or not frappe.has_permission("Payment Entry", "create"):
		return []
	direction = "deposit" if flt(doc.deposit) > 0 else "withdrawal"
	doctype = OPEN_INVOICE[direction]
	if not frappe.has_permission(doctype, "read"):
		return []
	doc_currency = (
		doc.currency
		or (
			frappe.get_cached_value(
				"Account",
				frappe.db.get_value("Bank Account", doc.bank_account, "account"),
				"account_currency",
			)
			if doc.bank_account
			else None
		)
		or company_currency(doc.company)
	)
	if not doc_currency:
		return []
	party = "customer_name" if doctype == "Sales Invoice" else "supplier_name"
	rows = frappe.get_list(
		doctype,
		filters={
			"company": doc.company,
			"docstatus": 1,
			"currency": doc_currency,
			"outstanding_amount": ["between", [remaining - ROUNDING - 0.005, remaining + ROUNDING + 0.005]],
		},
		fields=[
			"name",
			party + " as party",
			"due_date",
			"posting_date",
			"outstanding_amount",
			"currency",
			"party_account_currency",
			"grand_total",
			"rounded_total",
			"rounding_adjustment",
		],
		order_by="due_date asc",
		limit_page_length=20,
	)
	return [
		{
			"doctype": doctype,
			"name": row.name,
			"party": row.party or "",
			"due_date": str(row.due_date or ""),
			"amount": flt(row.outstanding_amount, 2),
			"currency": row.currency,
		}
		for row in rows
		if row.currency == doc_currency
		and (not row.get("party_account_currency") or row.party_account_currency == doc_currency)
		and _owed_matches(row, remaining)
	][:5]


def _to_the_cent(pe, moved):
	"""A payment of a rounded invoice moves what the bank moved, to the cent; the rounding goes to the company's round-off account, so the invoice ends paid and the payment matches the movement."""
	comp_currency = company_currency(pe.company)
	paid_from_currency = getattr(pe, "paid_from_account_currency", None)
	paid_to_currency = getattr(pe, "paid_to_account_currency", None)
	if (
		not comp_currency
		or not paid_from_currency
		or not paid_to_currency
		or paid_from_currency != paid_to_currency
		or paid_from_currency != comp_currency
	):
		return
	owed = flt(pe.paid_amount if pe.payment_type == "Pay" else pe.received_amount, 2)
	diff = flt(moved - owed, 2)
	if not diff or abs(diff) > ROUNDING:
		return
	round_off, cost_center = frappe.get_cached_value(
		"Company", pe.company, ["round_off_account", "round_off_cost_center"]
	)
	if not round_off:
		return
	pe.paid_amount = pe.received_amount = moved
	pe.base_paid_amount = pe.base_received_amount = moved
	pe.append(
		"deductions",
		{
			"account": round_off,
			"cost_center": cost_center or frappe.get_cached_value("Company", pe.company, "cost_center"),
			"amount": diff if pe.payment_type == "Pay" else -diff,
		},
	)


@frappe.whitelist()
def movimiento(bank_transaction: str, scope: str = "near") -> dict:
	"""A bank movement with its suggested match, other candidates and what the worker may do."""
	_require()
	if scope not in ("near", "month"):
		scope = "near"
	doc = _transaction(bank_transaction)
	movement = _movement(doc)
	remaining = movement["remaining"]
	contador = _contador_module()
	blocked, candidates = [], []
	can = {"conciliar": False, "deshacer": False, "crear_pago": False, "gasto": False}
	engine = "erpnext"
	if contador:
		engine = "contador"
		if not _fiscal_role():
			blocked.append(
				{
					"code": "read_only",
					"message": "Puedes ver este movimiento, pero conciliar es del área de contabilidad. "
					"Pide al responsable que lo revise.",
				}
			)
		else:
			detail = contador.get_movement(doc.company, doc.name, scope)
			candidates = [
				{
					key: row.get(key)
					for key in (
						"doctype",
						"name",
						"posting_date",
						"amount",
						"reference_number",
						"exact",
						"outside_window",
						"reason",
						"apply_amount",
						"fingerprint",
						"suggested",
					)
				}
				for row in detail.get("candidates") or []
			]
			# «actions» is Contador's way out of a refusal (request_authorization,
			# request_review, …). Dropping it left the read-only worker at a dead end.
			blocked = [
				{
					"code": row.get("code"),
					"message": row.get("message"),
					"actions": [a for a in (row.get("actions") or []) if a in KNOWN_ACTIONS],
				}
				for row in detail.get("blocked") or []
			]
			flags = detail.get("can") or {}
			can["conciliar"] = bool(flags.get("operate"))
			can["deshacer"] = bool(flags.get("undo"))
	elif remaining > 0:
		candidates = _native_candidates(doc, scope)
		can["conciliar"] = _may("Bank Transaction", "write", doc)
		if not candidates:
			blocked.append(
				{
					"code": "no_candidates",
					"message": "No encontramos un pago o póliza en estas fechas."
					if scope == "near"
					else "No encontramos un pago o póliza en el mes del movimiento.",
				}
			)
	if not contador:
		can["deshacer"] = _may("Bank Transaction", "write", doc) and any(
			row.reconciliation_type != "Voucher Created" for row in doc.payment_entries
		)
	drafts = _drafts_for(doc) if remaining > 0 else []
	# A draft made here is the next step; offering the invoice again would make a second one.
	exact = any(row.get("exact") for row in candidates)
	invoices = _open_invoices(doc, remaining) if not (exact or drafts) else []
	can["crear_pago"] = bool(invoices)
	can["gasto"] = (
		remaining > 0
		and movement["direction"] == "withdrawal"
		and bool(_may("Purchase Invoice", "create") or _may("Journal Entry", "create"))
	)
	return {
		"movement": movement,
		"candidates": _enrich(candidates),
		"invoices": invoices,
		"matches": _matches(doc),
		"drafts": drafts,
		"blocked": blocked,
		"can": can,
		"scope": scope,
		"engine": engine,
	}


def _result(doc_name, ok=True, message=None, code=None):
	doc = frappe.get_doc("Bank Transaction", doc_name)
	return {
		"ok": ok,
		"code": code,
		"message": message,
		"remaining": flt(doc.unallocated_amount, 2),
		"state": "conciliado"
		if flt(doc.unallocated_amount) <= 0
		else ("parcial" if doc.payment_entries else "pendiente"),
		"matches": _matches(doc),
	}


@frappe.whitelist(methods=["POST"])
def conciliar(
	bank_transaction: str,
	doctype: str,
	name: str,
	fingerprint: str | None = None,
	apply_amount: str | None = None,
	request_id: str | None = None,
	scope: str = "near",
) -> dict:
	"""Link the movement to an existing payment, journal entry or paid purchase the worker saw proposed."""
	_require()
	contador = _contador_module()
	if doctype not in _matchable(contador) or not name:
		frappe.throw(_("Solo se concilian pagos, pólizas o compras pagadas existentes."))
	doc = _transaction(bank_transaction)
	if any(row.payment_document == doctype and row.payment_entry == name for row in doc.payment_entries):
		return _result(doc.name)  # already linked: the same tap twice is a no-op
	if contador:
		answer = contador.confirm_movement(
			doc.company,
			doc.name,
			doctype,
			name,
			fingerprint or "",
			apply_amount or "0",
			request_id=request_id,
			scope=scope if scope in ("near", "month") else "near",
		)
		if isinstance(answer, dict) and answer.get("ok") is False:
			return _result(doc.name, ok=False, message=answer.get("message"), code=answer.get("code"))
		return _result(doc.name)
	doc.check_permission("write")
	current = next(
		(
			row
			for row in _native_candidates(doc, scope if scope in ("near", "month") else "near")
			if (row["doctype"], row["name"]) == (doctype, name)
		),
		None,
	)
	if not current:
		return _result(
			doc.name,
			ok=False,
			code="not_candidate",
			message="Ese pago ya no es un candidato para este movimiento. Actualiza la propuesta.",
		)
	if apply_amount is not None and flt(apply_amount, 2) != flt(current["apply_amount"], 2):
		return _result(
			doc.name,
			ok=False,
			code="changed",
			message="El importe cambió; revisa la propuesta antes de confirmar.",
		)
	from erpnext.accounts.doctype.bank_reconciliation_tool.bank_reconciliation_tool import reconcile_vouchers

	savepoint = "crm_bancos_conciliar"
	frappe.db.savepoint(savepoint)
	try:
		reconcile_vouchers(
			doc.name,
			json.dumps(
				[{"payment_doctype": doctype, "payment_name": name, "amount": flt(current["apply_amount"])}]
			),
		)
	except frappe.ValidationError as exc:
		frappe.db.rollback(save_point=savepoint)
		return _result(doc.name, ok=False, code="blocked", message=frappe.utils.strip_html(str(exc)))
	return _result(doc.name)


def _with_detail(answer, bank_transaction, scope):
	"""With the sheet's `scope`, a write answers the movement as «movimiento» reads it under `detail`, so the sheet needs no second call."""
	if scope:
		answer["detail"] = movimiento(bank_transaction, scope)
	return answer


@frappe.whitelist(methods=["POST"])
def deshacer(
	bank_transaction: str, doctype: str | None = None, name: str | None = None, scope: str | None = None
) -> dict:
	"""Undo a link: Contador's audited undo, or ERPNext's unlink of one matched voucher."""
	_require()
	doc = _transaction(bank_transaction)
	contador = _contador_module()
	if contador:
		answer = contador.undo_movement(doc.company, doc.name)
		if isinstance(answer, dict) and answer.get("ok") is False:
			return _with_detail(
				_result(doc.name, ok=False, message=answer.get("message"), code=answer.get("code")),
				doc.name,
				scope,
			)
		return _with_detail(_result(doc.name), doc.name, scope)
	doc.check_permission("write")
	rows = [
		row
		for row in doc.payment_entries
		if (not doctype or (row.payment_document, row.payment_entry) == (doctype, name))
		and row.reconciliation_type != "Voucher Created"
	]
	if not rows:
		return _with_detail(
			_result(
				doc.name,
				ok=False,
				code="undo_unsafe",
				message="No hay un vínculo que se pueda deshacer aquí.",
			),
			doc.name,
			scope,
		)
	for row in rows:
		doc.remove_payment_entry(row)
	doc.save()
	return _with_detail(_result(doc.name), doc.name, scope)


def _lock_conflict(exc) -> bool:
	"""MariaDB 11.8 snapshot isolation (1020), lock wait (1205), deadlock (1213), or Frappe timeout/deadlock."""
	if isinstance(exc, frappe.QueryTimeoutError | frappe.QueryDeadlockError):
		return True
	for err in (exc, getattr(exc, "__cause__", None), getattr(exc, "__context__", None)):
		code = err.args[0] if getattr(err, "args", None) else None
		if code in (1020, 1205, 1213):
			return True
	return bool(frappe.db.is_deadlocked(exc) or frappe.db.is_timedout(exc))


def _retry_on_conflict(fn, attempts: int = 4):
	for attempt in range(attempts):
		try:
			return fn()
		except Exception as exc:
			if not _lock_conflict(exc) or attempt == attempts - 1:
				raise
			frappe.db.rollback()
			frappe.clear_messages()


@frappe.whitelist(methods=["POST"])
def crear_pago(bank_transaction: str, invoice_doctype: str, invoice: str, scope: str | None = None) -> dict:
	"""A draft cobro/pago of an open invoice for this movement: same bank, date and reference."""
	_require()
	if invoice_doctype not in OPEN_INVOICE.values():
		frappe.throw(_("Elige una factura de cliente o de proveedor."))

	def _run():
		frappe.db.get_value("Bank Transaction", bank_transaction, "name", for_update=True)
		doc = _transaction(bank_transaction)
		remaining = flt(doc.unallocated_amount, 2)
		if _drafts_for(doc):
			frappe.throw(_("Ya hay un cobro o pago en borrador para este movimiento: confírmalo o revísalo."))
		if not any(row["name"] == invoice for row in _open_invoices(doc, remaining)):
			frappe.throw(_("Esa factura ya no está abierta por este importe."))
		from erpnext.accounts.doctype.payment_entry.payment_entry import get_payment_entry

		ledger = frappe.db.get_value("Bank Account", doc.bank_account, "account")
		pe = get_payment_entry(invoice_doctype, invoice, bank_account=ledger, reference_date=doc.date)
		pe.posting_date = doc.date
		pe.reference_no = doc.reference_number or doc.name
		pe.reference_date = doc.date
		pe.bank_account = doc.bank_account
		_to_the_cent(pe, remaining)
		pe.insert()
		return {"doctype": "Payment Entry", "name": pe.name, "payment_type": pe.payment_type}

	return _with_detail(_retry_on_conflict(_run), bank_transaction, scope)


@frappe.whitelist(methods=["POST"])
def confirmar_pago(bank_transaction: str, payment_entry: str, scope: str | None = None) -> dict:
	"""Confirm (submit) the draft cobro/pago made here for this movement, then show its match."""
	_require()

	def _run():
		frappe.db.get_value("Payment Entry", payment_entry, "name", for_update=True)
		doc = _transaction(bank_transaction)
		pe = frappe.get_doc("Payment Entry", payment_entry)
		pe.check_permission("submit")
		same_movement = pe.bank_account == doc.bank_account and pe.reference_no in (
			doc.reference_number,
			doc.name,
		)
		if pe.docstatus == 1 and same_movement:
			return movimiento(doc.name, scope or "near")
		if pe.docstatus != 0 or not same_movement:
			frappe.throw(_("Ese cobro no es el borrador de este movimiento."))
		pe.submit()
		return movimiento(doc.name, scope or "near")

	return _retry_on_conflict(_run)


def _drafts_for(doc):
	"""Draft cobros/pagos made from this movement (same bank account and reference), newest first."""
	if not frappe.has_permission("Payment Entry", "read"):
		return []
	refs = [ref for ref in (doc.reference_number, doc.name) if ref]
	rows = frappe.get_list(
		"Payment Entry",
		filters={"docstatus": 0, "bank_account": doc.bank_account, "reference_no": ["in", refs]},
		fields=["name", "payment_type", "party_name", "paid_amount", "posting_date"],
		order_by="creation desc",
		limit_page_length=3,
	)
	return [
		{
			"doctype": "Payment Entry",
			"name": row.name,
			"word": voucher_word("Payment Entry", row.payment_type),
			"party": row.party_name or "",
			"payment_type": row.payment_type,
			"amount": flt(row.paid_amount, 2),
			"can_submit": _may("Payment Entry", "submit", row.name),
		}
		for row in rows
	]


def _account_fields():
	fields = [
		"name",
		"account_name",
		"account_number",
		"is_group",
		"root_type",
		"account_type",
		"account_currency",
		"parent_account",
		"lft",
		"rgt",
		"company",
	]
	meta = frappe.get_meta("Account")
	for extra in ("mx_codigo_agrupador", "muelle_sat_agrupador"):
		if meta.has_field(extra):
			fields.append(extra)
	return fields


def _agrupador_words(codes):
	"""{code: description} from Contador's SAT catalogue, when installed."""
	codes = [code for code in codes if code]
	if not codes or not doctype_exists("SAT Codigo Agrupador"):
		return {}
	rows = frappe.get_all(
		"SAT Codigo Agrupador",
		filters={"codigo": ["in", codes]},
		fields=["name", "codigo", "descripcion"],
	)
	out = {row.codigo: row.descripcion for row in rows}
	out.update({row.name: row.descripcion for row in rows})
	return out


def _tree_sums(nodes, from_date=None, to_date=None, fy_start=None):
	"""Per node (group or leaf): opening, debit, credit in company currency, over its subtree."""
	if not nodes or not frappe.has_permission("GL Entry", "read"):
		return {}
	names = tuple(node.name for node in nodes)
	params = {"names": names, "from": from_date, "to": to_date, "fy": fy_start}
	in_period = []
	if from_date:
		in_period.append("g.posting_date >= %(from)s")
	if to_date:
		in_period.append("g.posting_date <= %(to)s")
	period = " AND ".join(in_period) or "1=1"
	before = "g.posting_date < %(from)s" if from_date else "0=1"
	before_fy = "g.posting_date < %(from)s AND g.posting_date >= %(fy)s" if from_date and fy_start else before
	rows = frappe.db.sql(  # nosemgrep: frappe-sql-format-injection
		f"""
		SELECT c.name,
			SUM(CASE WHEN {before} THEN g.debit - g.credit ELSE 0 END) AS opening,
			SUM(CASE WHEN {before_fy} THEN g.debit - g.credit ELSE 0 END) AS opening_fy,
			SUM(CASE WHEN {period} THEN g.debit ELSE 0 END) AS debit,
			SUM(CASE WHEN {period} THEN g.credit ELSE 0 END) AS credit
		FROM `tabAccount` c
		JOIN `tabAccount` a ON a.company = c.company AND a.lft >= c.lft AND a.rgt <= c.rgt
		JOIN `tabGL Entry` g ON g.account = a.name AND g.is_cancelled = 0
		WHERE c.name IN %(names)s
		GROUP BY c.name
		""",
		params,
		as_dict=True,
	)
	return {row.name: row for row in rows}


def _node(row, sums, words, abbr, children=None):
	sign = natural_sign(row.root_type)
	total = sums.get(row.name)
	balance = None
	if total is not None:
		balance = flt((flt(total.opening) + flt(total.debit) - flt(total.credit)) * sign, 2)
	elif frappe.has_permission("GL Entry", "read"):
		balance = 0.0
	code = row.get("mx_codigo_agrupador") or row.get("muelle_sat_agrupador") or ""
	return {
		"name": row.name,
		"label": account_display(row.account_name, abbr),
		"number": row.account_number or "",
		"group": bool(row.is_group),
		"root_type": row.root_type,
		"root_word": root_word(row.root_type),
		"account_type": row.account_type or "",
		"currency": row.account_currency,
		"balance": balance,
		"agrupador": {"code": code, "words": words.get(code) or ""} if code else None,
		"children": children,
	}


@frappe.whitelist()
def catalogo(company: str | None = None, parent: str | None = None, q: str = "") -> dict:
	"""One level of the chart of accounts (roots, or a group's children) with balances, or a search."""
	can = _require()
	if not can["catalogo"]:
		frappe.throw(_("Pide a tu encargado acceso al catálogo de cuentas."), frappe.PermissionError)
	header = None
	if parent:
		group = frappe.get_doc("Account", parent)
		group.check_permission("read")
		company = group.company
	company = _company(company)
	abbr = _abbr(company)
	fields = _account_fields()
	q = (q or "").strip()
	if q:
		rows = frappe.get_list(
			"Account",
			filters={"company": company, "disabled": 0},
			or_filters=buscar.or_filters("Account", ["account_name", "account_number", "name"], q),
			fields=fields,
			order_by="lft asc",
			limit_page_length=40,
		)
	else:
		rows = frappe.get_list(
			"Account",
			filters={"company": company, "disabled": 0, "parent_account": parent or ["is", "not set"]},
			fields=fields,
			order_by="lft asc",
			limit_page_length=0,
		)
	nodes = list(rows)
	if parent:
		group_row = frappe.get_list("Account", filters={"name": parent}, fields=fields)
		nodes += group_row
	sums = _tree_sums(nodes, None, today())  # balances as of today, as a bank app shows them
	words = _agrupador_words(
		{row.get("mx_codigo_agrupador") or row.get("muelle_sat_agrupador") for row in nodes}
	)
	counts = {}
	groups = [row.name for row in rows if row.is_group]
	if groups:
		for row in frappe.get_list(
			"Account",
			filters={"parent_account": ["in", groups], "disabled": 0},
			fields=["parent_account", {"COUNT": "name", "as": "n"}],
			group_by="parent_account",
		):
			counts[row.parent_account] = cint(row.n)
	items = []
	for row in rows:
		node = _node(row, sums, words, abbr, children=counts.get(row.name, 0) if row.is_group else None)
		if q:
			node["path"] = _path_text(row.parent_account, abbr)
		items.append(node)
	if not parent and not q:
		# The roots in the order an accountant reads them: Activo, Pasivo, Capital, Ingresos, Gastos.
		items.sort(key=lambda node: ROOT_ORDER.get(node.get("root_type"), len(ROOT_ORDER)))
	if parent and group_row:
		header = _node(group_row[0], sums, words, abbr, children=len(rows))
		header["path"] = _ancestors(group_row[0].parent_account, abbr)
	return {
		"company": company,
		"empresas": _empresas(company),
		"currency": company_currency(company),
		"header": header,
		"rows": items,
		"can": {
			**can,
			"crear_cuenta": bool(can.get("crear_cuenta") and parent),
		},
	}


def _ancestors(parent, abbr):
	out = []
	while parent and len(out) < 12:
		row = frappe.db.get_value("Account", parent, ["name", "account_name", "parent_account"], as_dict=True)
		if not row or not frappe.has_permission("Account", "read", row.name):
			break
		out.insert(0, {"name": row.name, "label": account_display(row.account_name, abbr)})
		parent = row.parent_account
	return out


def _path_text(parent, abbr):
	return " › ".join(step["label"] for step in _ancestors(parent, abbr)[-2:])


def _period(periodo):
	day = getdate(today())
	if periodo == "mes":
		return get_first_day(day), day
	if periodo == "mes-pasado":
		first = get_first_day(add_months(day, -1))
		return first, get_last_day(first)
	if periodo == "todo":
		return None, day
	return day.replace(month=1, day=1), day


def _fiscal_year_start(company, date):
	if not date:
		return None
	try:
		from erpnext.accounts.utils import get_fiscal_year

		return get_fiscal_year(date, company=company)[1]
	except Exception:
		return date.replace(month=1, day=1)


@frappe.whitelist()
def cuenta_contable(account: str, periodo: str = "anio", start: int = 0, carry: str | None = None) -> dict:
	"""One account's Mayor: opening, cargos, abonos, closing for the period, and its movements."""
	can = _require()
	if periodo not in PERIODOS:
		periodo = "anio"
	doc = frappe.get_doc("Account", account)
	doc.check_permission("read")
	abbr = _abbr(doc.company)
	from_date, to_date = _period(periodo)
	pnl = doc.root_type in ("Income", "Expense")
	fy = _fiscal_year_start(doc.company, from_date) if pnl else None
	row = frappe.get_list("Account", filters={"name": doc.name}, fields=_account_fields())[0]
	sums = _tree_sums([row], from_date, to_date, fy)
	words = _agrupador_words({row.get("mx_codigo_agrupador") or row.get("muelle_sat_agrupador")})
	node = _node(row, _tree_sums([row], None, today()), words, abbr)
	node["path"] = _ancestors(doc.parent_account, abbr)
	sign = natural_sign(doc.root_type)
	total = sums.get(doc.name)
	mayor = None
	if total is not None or frappe.has_permission("GL Entry", "read"):
		opening = flt((total.opening_fy if pnl and total else (total.opening if total else 0)) * sign, 2)
		debit = flt(total.debit if total else 0, 2)
		credit = flt(total.credit if total else 0, 2)
		mayor = {
			"opening": opening,
			"debit": debit,
			"credit": credit,
			"closing": flt(opening + (debit - credit) * sign, 2),
			"from": str(from_date or ""),
			"to": str(to_date),
		}
	movements = {"rows": [], "next": None, "readable": False}
	if frappe.has_permission("GL Entry", "read"):
		if doc.is_group:
			leaves = frappe.get_list(
				"Account",
				filters={
					"company": doc.company,
					"lft": [">=", doc.lft],
					"rgt": ["<=", doc.rgt],
					"is_group": 0,
				},
				pluck="name",
				limit_page_length=0,
			)
		else:
			leaves = [doc.name]
		filters = [
			["account", "in", leaves or [""]],
			["is_cancelled", "=", 0],
			["posting_date", "<=", to_date],
		]
		if from_date:
			filters.append(["posting_date", ">=", from_date])
		closing = flt(carry) if carry not in (None, "") else (mayor or {}).get("closing")
		movements = _ledger_rows(
			doc.name,
			filters,
			None,
			max(0, cint(start)),
			PAGE,
			natural=True,
			root_type=doc.root_type,
			closing=closing,
		)
	return {
		"account": node,
		"company": doc.company,
		"currency": doc.account_currency or company_currency(doc.company),
		"periodo": periodo,
		"mayor": mayor,
		"movements": movements,
		"can": can,
	}


@frappe.whitelist()
def balanza(company: str | None = None, periodo: str = "mes", parent: str | None = None) -> dict:
	"""Balanza de comprobación for one level of the tree: opening, cargos, abonos and closing."""
	can = _require()
	if not can["catalogo"]:
		frappe.throw(_("Pide a tu encargado acceso al catálogo de cuentas."), frappe.PermissionError)
	if not can["saldos"]:
		frappe.throw(_("Pide a tu encargado acceso a los saldos contables."), frappe.PermissionError)
	if periodo not in PERIODOS:
		periodo = "mes"
	if parent:
		group = frappe.get_doc("Account", parent)
		group.check_permission("read")
		company = group.company
	company = _company(company)
	abbr = _abbr(company)
	from_date, to_date = _period(periodo)
	fy = _fiscal_year_start(company, from_date)
	rows = frappe.get_list(
		"Account",
		filters={"company": company, "disabled": 0, "parent_account": parent or ["is", "not set"]},
		fields=_account_fields(),
		order_by="lft asc",
		limit_page_length=0,
	)
	if not parent:
		rows.sort(key=lambda row: ROOT_ORDER.get(row.root_type, len(ROOT_ORDER)))
	sums = _tree_sums(rows, from_date, to_date, fy)
	out, totals = [], {"debit": 0.0, "credit": 0.0}
	for row in rows:
		total = sums.get(row.name)
		if not total:
			continue
		pnl = row.root_type in ("Income", "Expense")
		sign = natural_sign(row.root_type)
		opening = flt((total.opening_fy if pnl else total.opening) * sign, 2)
		debit, credit = flt(total.debit, 2), flt(total.credit, 2)
		closing = flt(opening + (debit - credit) * sign, 2)
		if not (opening or debit or credit):
			continue
		totals["debit"] += debit
		totals["credit"] += credit
		out.append(
			{
				"name": row.name,
				"label": account_display(row.account_name, abbr),
				"number": row.account_number or "",
				"group": bool(row.is_group),
				"root_word": root_word(row.root_type),
				"opening": opening,
				"debit": debit,
				"credit": credit,
				"closing": closing,
			}
		)
	header = None
	if parent:
		header = {
			"name": group.name,
			"label": account_display(group.account_name, abbr),
			"path": _ancestors(group.parent_account, abbr),
		}
	return {
		"company": company,
		"empresas": _empresas(company),
		"currency": company_currency(company),
		"periodo": periodo,
		"from": str(from_date or ""),
		"to": str(to_date),
		"header": header,
		"rows": out,
		"totals": {
			"debit": flt(totals["debit"], 2),
			"credit": flt(totals["credit"], 2),
			"balanced": abs(totals["debit"] - totals["credit"]) < 0.01,
		},
	}


@frappe.whitelist(methods=["POST"])
def crear_cuenta(
	parent: str,
	account_name: str,
	is_group: int = 0,
	account_number: str | None = None,
	account_type: str | None = None,
) -> dict:
	"""A child account under a group; Frappe's create permission (Accounts Manager) decides."""
	_require()
	group = frappe.get_doc("Account", parent)
	group.check_permission("read")
	if not group.is_group:
		frappe.throw(_("Solo se agregan cuentas dentro de un grupo."))
	account_name = re.sub(r"\s+", " ", (account_name or "")).strip()
	if not account_name:
		frappe.throw(_("Escribe el nombre de la cuenta."))
	doc = frappe.get_doc(
		{
			"doctype": "Account",
			"account_name": account_name,
			"account_number": (account_number or "").strip() or None,
			"parent_account": group.name,
			"company": group.company,
			"is_group": 1 if cint(is_group) else 0,
			"account_type": account_type or None,
			"root_type": group.root_type,
			"report_type": group.report_type,
			"account_currency": group.account_currency,
		}
	)
	doc.insert()
	return {"name": doc.name, "label": account_display(doc.account_name, _abbr(doc.company))}
