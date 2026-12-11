"""Hoy (`/crm/hoy`): the shell's landing page and its one batched read."""

import json

import frappe
from frappe import _

from crm.avisos import stream as avisos

LANDING_DEFAULT = "muelle_landing"
HOY_CACHE_TTL = 30
HOY_GEN_KEY = "crm:hoy:page:gen"
AVISOS_LIMIT = 3
FOLLOW_UP_LIMIT = 5
FOLLOW_UP_CAP = 100
FOLLOW_UP_QUEUE = "sin_seguimiento"
TEAM_QUEUE = "vencidos"
TEAM_ROLES = ("Sales Manager", "System Manager")
TEAM_LIMIT = 5
TEAM_CAP = 2000
SALES_CARD = "ventas"
CREDIT_CARD = "credito"


def check_hoy_permission(user: str | None = None) -> bool:
	"""Hoy is every staff account's home; each section re-checks its own source."""
	return avisos.is_enabled(user)


def _require():
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	if not check_hoy_permission():
		frappe.throw(
			_("Hoy is available to staff accounts only. Ask your manager to check your user."),
			frappe.PermissionError,
		)


def _avisos():
	try:
		answer = avisos.stream(view="inbox", limit=AVISOS_LIMIT, actionable=True)
	except frappe.PermissionError:
		frappe.clear_last_message()
		return {"available": False, "reason": None}
	except Exception:
		frappe.logger("crm.hoy").exception("Hoy avisos failed")
		frappe.clear_last_message()
		return {"available": False, "failed": True}
	return {
		"available": True,
		"groups": answer["groups"],
		"total": answer["total"],
		"more": answer["more"],
		"badge": answer["badge"],
	}


def _deal_title(row) -> str:
	person = " ".join(part for part in (row.get("first_name"), row.get("last_name")) if part)
	return row.get("deal_name") or row.get("organization") or person or row.get("mobile_no") or row.name


def _follow_up():
	"""My open deals with no next step: the queue a seller clears first."""
	from crm.api.deal_queues import QUEUES
	from crm.api.list_tokens import resolve_filter_tokens

	if not frappe.has_permission("CRM Deal", "read"):
		return {"available": False, "reason": None}
	queue = next(queue for queue in QUEUES if queue["key"] == FOLLOW_UP_QUEUE)
	filters = resolve_filter_tokens({**queue["filters"], "deal_owner": frappe.session.user})
	# Only sellers: someone who owns no open deal (a technician, a cashier) gets no section.
	if not frappe.get_list(
		"CRM Deal", filters={"status": filters["status"], "deal_owner": frappe.session.user}, limit=1
	):
		return {"available": False, "reason": None}
	meta = frappe.get_meta("CRM Deal")
	wanted = ("deal_name", "organization", "first_name", "last_name", "mobile_no", "status", "modified")
	fields = ["name", *(field for field in wanted if field == "modified" or meta.has_field(field))]
	names = frappe.get_list(
		"CRM Deal", filters=filters, pluck="name", order_by="modified desc", limit=FOLLOW_UP_CAP + 1
	)
	rows = (
		frappe.get_list(
			"CRM Deal",
			filters={"name": ["in", names[:FOLLOW_UP_LIMIT]]},
			fields=fields,
			order_by="modified desc",
		)
		if names
		else []
	)
	return {
		"available": True,
		"count": {"value": min(len(names), FOLLOW_UP_CAP), "capped": len(names) > FOLLOW_UP_CAP},
		"rows": [
			{
				"name": row.name,
				"title": _deal_title(row),
				"status": row.get("status"),
				"modified": str(row.modified),
			}
			for row in rows
		],
		"owner": frappe.session.user,
	}


def _team_overdue():
	"""For managers: open deals whose next step is overdue, counted per owner."""
	from collections import Counter

	from crm.api.deal_queues import QUEUES
	from crm.api.list_tokens import resolve_filter_tokens

	if not set(frappe.get_roles()) & set(TEAM_ROLES) or not frappe.has_permission("CRM Deal", "read"):
		return {"available": False, "reason": None}
	queue = next(queue for queue in QUEUES if queue["key"] == TEAM_QUEUE)
	owners = frappe.get_list(
		"CRM Deal", filters=resolve_filter_tokens(queue["filters"]), pluck="deal_owner", limit=TEAM_CAP + 1
	)
	counts = Counter(owner or "" for owner in owners[:TEAM_CAP])
	names = {
		row.name: row.full_name
		for row in frappe.get_all(
			"User",
			filters={"name": ["in", [owner for owner in counts if owner]]},
			fields=["name", "full_name"],
		)
	}
	return {
		"available": True,
		"count": {"value": min(len(owners), TEAM_CAP), "capped": len(owners) > TEAM_CAP},
		"rows": [
			{"owner": owner, "name": names.get(owner) or owner, "count": count}
			for owner, count in counts.most_common(TEAM_LIMIT)
		],
		"owners": len(counts),
	}


# Resultados could not compute a card Hoy shows: the section offers a retry.
FAILED = {"available": False, "failed": True}


def _resultados_card(key):
	"""Resultados' own card `key` for today (Mercado's board, with the board's per-user cache and generation counter) and the currency: (card, currency), (None, None) when the worker may not read it or it does not apply, and (FAILED, None) when the card failed."""
	from crm.api import money, resultados

	# Nobody the owner keeps the business's money from sees these numbers.
	if money.hidden() or key not in (card for card, _path in resultados._providers()):
		return None, None
	answer = resultados.board(periodo="hoy", compara="anterior", card=key)
	card = next(iter(answer["cards"]), None)
	if card and card.get("retry"):
		return FAILED, None
	if not card or card.get("blocked_reason"):
		return None, None
	return card, answer.get("currency")


def _sales_today():
	"""For the managers who follow sales: what today's tickets charged so far."""
	card, currency = _resultados_card(SALES_CARD)
	if card is FAILED:
		return dict(FAILED)
	if not card:
		return {"available": False, "reason": None}
	# A Mercado older than the split answers only its own total.
	charged = card.get("charged") or {}
	return {
		"available": True,
		"currency": currency,
		"value": charged.get("value", card.get("value")),
		# Yesterday's whole day: context, not a percentage against a day still running.
		"prev": charged.get("prev", card.get("prev")),
		"facts": charged.get("facts") or card.get("facts") or [],
		"attention": card.get("attention"),
		"drill": card.get("drill"),
	}


def _credit_today():
	"""For the same managers: today's sales on a credit provider's credit (Payjoy and the like), what each provider pays the shop later and the sales still missing their credit price."""
	card, currency = _resultados_card(CREDIT_CARD)
	if card is FAILED:
		return dict(FAILED)
	if not card:
		return {"available": False, "reason": None}
	return {
		"available": True,
		"currency": currency,
		"label": card.get("label"),
		"format": card.get("format"),
		"value": card.get("value"),
		"value_label": card.get("value_label"),
		"facts": card.get("facts") or [],
		"items": card.get("items") or [],
		"attention": card.get("attention"),
		"drill": card.get("drill"),
	}


@frappe.whitelist(methods=["GET", "POST"])
def sales_today() -> dict:
	"""Today's sales and credit-sales cards alone, so Hoy paints them without waiting for the rest of the day."""
	_require()
	return {
		"ventas": _section(_sales_today),
		"credito": _section(_credit_today),
	}


def _handover():
	"""«Entrega de turno»: the handover waiting for me and the last one given (crm.handover)."""
	from crm import handover

	return handover.hoy_state()


def _morning():
	"""«Resumen de ayer»: for the owners and managers who get it each morning (crm.morning)."""
	from crm import morning

	if not set(frappe.get_roles()) & set(morning.RECIPIENT_ROLES):
		return {"available": False, "reason": None}
	return {"available": True}


def _section(build):
	try:
		return build()
	except frappe.PermissionError:
		frappe.clear_last_message()
		return {"available": False, "reason": None}
	except Exception:
		frappe.logger("crm.hoy").exception("Hoy section failed")
		frappe.clear_last_message()
		return {"available": False, "failed": True}


def _doco_day():
	try:
		# A doco older than Hoy (crm updated first) leaves those sections off, not the page.
		from doco.workspaces.hoy import today
	except ImportError:
		today = None
	if "doco" not in frappe.get_installed_apps() or today is None:
		off = {"available": False, "reason": None}
		return {"pendientes": off, "agenda": off, "continuar": off}
	return today()


def _use_hoy_cache() -> bool:
	return not frappe.flags.in_test or bool(getattr(frappe.flags, "muelle_test_hoy_cache", False))


def bump_hoy_cache(user: str | None = None) -> None:
	"""Invalidate cached Hoy page for one user or the whole site."""
	try:
		key = f"{HOY_GEN_KEY}:u:{user}" if user else HOY_GEN_KEY
		frappe.cache.incr(frappe.cache.make_key(key))  # nosemgrep: frappe-cache-breaks-multitenancy
	except Exception:
		pass


def invalidate_on_doc_event(doc=None, method=None) -> None:
	"""Doc event hook: bump Hoy (and rail counts) cache when underlying records change."""
	from crm.api import shell

	doctype = getattr(doc, "doctype", None)
	# Personal records only affect their owner/recipient; shared records bump site-wide.
	if doctype == "ToDo":
		users = {u for u in (getattr(doc, "allocated_to", None), getattr(doc, "assigned_by", None)) if u}
		for user in users or (None,):
			bump_hoy_cache(user)
			shell.bump_rail_counts_cache(user)
		return
	if doctype == "Notification Log":
		target = getattr(doc, "for_user", None)
		bump_hoy_cache(target)
		return
	if doctype == "CRM Task":
		users = {u for u in (getattr(doc, "assigned_to", None), getattr(doc, "owner", None)) if u}
		for user in users or (None,):
			bump_hoy_cache(user)
			shell.bump_rail_counts_cache(user)
		return
	if doctype in ("WhatsApp Message", "Messenger Message", "CRM Deal", "CRM Lead"):
		try:
			from doco_marketing.services.inbox.hoy import bump_hoy_cache as bump_reply_queue

			bump_reply_queue()
		except Exception:
			pass
	if doctype in ("CRM Deal", "CRM Lead"):
		try:
			from crm.api.dashboard import bump_dashboard_cache

			bump_dashboard_cache()
		except Exception:
			pass
	bump_hoy_cache()
	shell.bump_rail_counts_cache()


def _hoy_gen(user: str) -> str:
	site_gen = int(
		frappe.cache.get(frappe.cache.make_key(HOY_GEN_KEY))
		or 0  # nosemgrep: frappe-cache-breaks-multitenancy
	)
	user_gen = int(
		frappe.cache.get(
			frappe.cache.make_key(f"{HOY_GEN_KEY}:u:{user}")
		)  # nosemgrep: frappe-cache-breaks-multitenancy
		or 0
	)
	return f"{site_gen}:{user_gen}"


def _hoy_cache_key(user: str) -> str:
	from crm.api.shell import scope_hash

	return f"crm:hoy:page:v1:{scope_hash(user)}:{frappe.utils.nowdate()}:{_hoy_gen(user)}"


def _hoy_llego():
	"""«Hoy llegó» folded into the batched Hoy read so the page skips a second round trip."""
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.docoutils.assistant.ronda.api import hoy_llego
	except ImportError:
		return None
	try:
		return hoy_llego()
	except frappe.PermissionError:
		frappe.clear_last_message()
		return {"available": False}
	except Exception:
		frappe.logger("crm.hoy").exception("Hoy llego failed")
		frappe.clear_last_message()
		return {"available": False}


def _hoy_hecho_solo():
	"""«Hecho solo» folded into the batched Hoy read so the page skips a third round trip."""
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.docoutils.assistant.autonomia.api import hecho_solo
	except ImportError:
		return None
	try:
		return hecho_solo(dias=1)
	except frappe.PermissionError:
		frappe.clear_last_message()
		return {"rows": []}
	except Exception:
		frappe.logger("crm.hoy").exception("Hoy hecho_solo failed")
		frappe.clear_last_message()
		return {"rows": []}


def cached_page() -> dict | None:
	"""Warm cached Hoy page for inline HTML boot (crm.www.crm), or None on a miss."""
	if frappe.session.user == "Guest" or not _use_hoy_cache():
		return None
	try:
		if not check_hoy_permission():
			return None
		cached = frappe.cache.get_value(_hoy_cache_key(frappe.session.user), user=frappe.session.user)
		return json.loads(cached) if cached is not None else None
	except Exception:
		frappe.clear_last_message()
		return None


@frappe.whitelist()
def page(fresh: int = 0) -> dict:
	"""Everything Hoy shows, in one round trip, scoped to the signed-in user."""
	_require()
	user = frappe.session.user
	use_cache = _use_hoy_cache()
	cache_key = _hoy_cache_key(user) if use_cache else None
	if cache_key and not frappe.utils.cint(fresh):
		cached = frappe.cache.get_value(cache_key, user=user)
		if cached is not None:
			return json.loads(cached)
	day = _doco_day()
	day["avisos"] = _avisos()
	day["seguimiento"] = _section(_follow_up)
	day["equipo"] = _section(_team_overdue)
	day["ventas"] = _section(_sales_today)
	day["credito"] = _section(_credit_today)
	day["turno"] = _section(_handover)
	day["resumen"] = _section(_morning)
	llego = _hoy_llego()
	if llego is not None:
		day["llego"] = llego
	hecho = _hoy_hecho_solo()
	if hecho is not None:
		day["hecho_solo"] = hecho
	day["landing"] = frappe.defaults.get_user_default(LANDING_DEFAULT) or ""
	if cache_key and not any(isinstance(section, dict) and section.get("failed") for section in day.values()):
		frappe.cache.set_value(
			cache_key, json.dumps(day, default=str), user=user, expires_in_sec=HOY_CACHE_TTL
		)
	return day


def dedicated_app():
	"""The SPA this worker's puesto works in (POS, Taller), or None."""
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.workspaces.hoy import dedicated_app as resolve
	except ImportError:
		return None
	try:
		return resolve()
	except Exception:
		frappe.logger("crm.hoy").exception("Hoy landing lookup failed")
		frappe.clear_last_message()
		return None


def landing_choices():
	"""Where Muelle may open for this worker: Hoy, or another module they have."""
	from crm.api.shell import MODULE_KEYS, _hosted, _ventas

	providers = {**_hosted(), "ventas": _ventas}
	keys = []
	for key in MODULE_KEYS:
		provider = providers.get(key)
		if key == "hoy" or key == "avisos" or not provider:
			continue
		try:
			answer = provider()
		except frappe.PermissionError:
			continue
		# A module whose owning app is absent answers nothing at all (Resultados
		# without Mercado or Taller): it is not a choice, and it must not keep the
		# worker from choosing where Muelle opens.
		if answer and answer.get("enabled"):
			keys.append(key)
	return keys


def saved_landing():
	"""The worker's own choice of where Muelle opens, while they still have that module."""
	key = frappe.defaults.get_user_default(LANDING_DEFAULT) or ""
	if key == "hoy":
		return key
	return key if key and key in landing_choices() else ""


@frappe.whitelist(methods=["POST"])
def save_landing(key: str = "") -> dict:
	"""Remember where Muelle opens for me: Hoy, another module I have, or the default."""
	_require()
	key = (key or "").strip()
	if key and key != "hoy" and key not in landing_choices():
		frappe.throw(_("Choose a section you can open."))
	if key:
		frappe.defaults.set_user_default(LANDING_DEFAULT, key)
	else:
		frappe.defaults.clear_user_default(LANDING_DEFAULT)
	from crm.api.shell import bump_boot_cache

	bump_hoy_cache(frappe.session.user)
	bump_boot_cache(frappe.session.user)
	return {"landing": key}


def root_landing():
	"""Where `/crm` (and the installed app's start) opens, or None for the Ventas root."""
	chosen = saved_landing()
	if chosen == "ventas":
		return None
	if chosen:
		return f"/crm/{chosen}"
	spa = dedicated_app()
	if spa:
		return spa
	return "/crm/hoy" if check_hoy_permission() else None
