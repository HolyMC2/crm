"""Hoy (`/crm/hoy`): the shell's landing page and its one batched read."""

from functools import partial

import frappe
from frappe import _

from crm.avisos import stream as avisos
from crm.utils import read_cache

LANDING_DEFAULT = "muelle_landing"
HOY_CACHE_TTL = 30
# «Continuar» has its own copy, dropped with the page's (the same generation).
CONTINUAR_CACHE_TTL = 30
HOY_GEN_KEY = "crm:hoy:page:gen"
# «Continuar»'s source keys → the `doco_hoy_sources` hook that answers each, learned as they answer.
SOURCE_PATHS = "crm:hoy:source_paths"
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
# The app that keeps the tax invoices; without it Hoy has no «Factura global».
FISCAL_APP = "erpnext_mexico_compliance"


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


def _site_path(value) -> str | None:
	"""A link to another app of this site, or None for anything that leaves it."""
	path = value if isinstance(value, str) else ""
	return path if path.startswith("/") and not path.startswith("//") else None


def _period(period) -> dict | None:
	if not isinstance(period, dict):
		return None
	return {
		"from": period.get("desde"),
		"to": period.get("hasta"),
		"count": frappe.utils.cint(period.get("count")),
		"total": frappe.utils.flt(period.get("total")),
		"closed": bool(period.get("cerrado")),
	}


def _global_invoice():
	"""«Factura global»: the public sales the fiscal app still has without a tax invoice, by the shop's period, and its global invoices that wait for a person. Off where that app is not installed, for whoever it answers nothing to (no fiscal role, a company that does not stamp, nothing waiting) and for whoever the owner keeps the money from."""
	from crm.api import money

	off = {"available": False, "reason": None}
	if FISCAL_APP not in frappe.get_installed_apps() or money.hidden():
		return off
	try:
		from erpnext_mexico_compliance.fiscal.global_resumen import resumen
	except ImportError:
		# A fiscal app older than this card.
		return off
	try:
		card = resumen()
	except frappe.PermissionError:
		frappe.clear_last_message()
		return off
	except Exception:
		frappe.logger("crm.hoy").exception("Hoy global invoice failed")
		frappe.clear_last_message()
		return dict(FAILED)
	if not card:
		return off
	due = card.get("vencidos") or []
	review = card.get("por_revisar") if isinstance(card.get("por_revisar"), dict) else {}
	return {
		"available": True,
		"currency": card.get("currency"),
		"automatic": bool(card.get("automatica")),
		"due": _period(due[0]) if due else None,
		"due_periods": frappe.utils.cint(card.get("vencidos_periodos")),
		"current": _period(card.get("actual")),
		"href": _site_path(card.get("to")),
		"review": {"count": frappe.utils.cint(review.get("count")), "href": _site_path(review.get("to"))},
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


def _doco_continuar():
	"""doco's own «Continuar» read, or None where doco is missing or older than it."""
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.workspaces.hoy import continuar as build
	except ImportError:
		return None
	return build


def _doco_day():
	try:
		# A doco older than Hoy (crm updated first) leaves those sections off, not the page.
		from doco.workspaces.hoy import today
	except ImportError:
		today = None
	if "doco" not in frappe.get_installed_apps() or today is None:
		off = {"available": False, "reason": None}
		return {"pendientes": off, "agenda": off, "continuar": off}
	# «Continuar» waits on every app's sources: it has its own read (continuar()). A doco
	# older than that read answers it with the day.
	return today(continuar=False) if _doco_continuar() else today()


def bump_hoy_cache(user: str | None = None) -> None:
	"""Drop the cached Hoy page of one user, or of everyone on the site."""
	read_cache.bump(HOY_GEN_KEY, user)
	# A read between the change and its commit kept the old rows under the new generation:
	# drop them again once the change is visible, so a live read never gets them.
	frappe.db.after_commit.add(partial(read_cache.bump, HOY_GEN_KEY, user))


def _people(doc, *fields) -> set:
	"""Who the record names in `fields`, now and before this save (a reassignment leaves the first person's list too)."""
	before = doc.get_doc_before_save()
	return {row.get(field) for row in (doc, before) if row for field in fields} - {None, ""}


def invalidate_on_doc_event(doc, method=None) -> None:
	"""Doc event: a changed record drops the cached Hoy page and rail counts that show it."""
	from crm.api import shell

	doctype = doc.doctype
	# A personal record shows only to its people; a shared one drops everyone's copy.
	if doctype == "Notification Log":
		bump_hoy_cache(doc.for_user or None)
		return
	personal = {"ToDo": ("allocated_to", "assigned_by"), "CRM Task": ("assigned_to", "owner")}
	if doctype in personal:
		for user in _people(doc, *personal[doctype]) or (None,):
			bump_hoy_cache(user)
			shell.bump_rail_counts_cache(user)
		return
	if doctype in ("CRM Deal", "CRM Lead"):
		from crm.api.dashboard import bump_dashboard_cache

		bump_dashboard_cache()
	bump_hoy_cache()
	shell.bump_rail_counts_cache()


def _hoy_cache_key(user: str) -> str:
	from crm.api.shell import scope_hash

	return f"crm:hoy:page:v1:{scope_hash(user)}:{frappe.utils.nowdate()}:{read_cache.generation(HOY_GEN_KEY, user)}"


def _continuar_cache_key(page_key: str) -> str:
	"""«Continuar»'s copy sits beside the page's: the same scope, day and generation."""
	return page_key.replace("crm:hoy:page:", "crm:hoy:continuar:", 1)


def _with_kept_continuar(day: dict, page_key: str, user: str) -> dict:
	"""The day with «Continuar» when its copy is kept, so a repeated read needs no second round trip."""
	if "continuar" in day:
		return day
	kept = read_cache.read(_continuar_cache_key(page_key), user)
	return {**day, **kept} if kept else day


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
	"""The cached Hoy page for the page's HTML (crm.www.crm), with «Continuar» only when its own copy is kept too, or None when there is none to reuse."""
	user = frappe.session.user
	if user == "Guest" or not check_hoy_permission():
		return None
	page_key = _hoy_cache_key(user)
	cached = read_cache.read(page_key, user)
	return _with_kept_continuar(cached, page_key, user) if cached is not None else None


def _doco_sources():
	"""doco's Hoy sources module (its `doco_hoy_sources` hooks), or None where doco is missing or older."""
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.workspaces import sources
	except ImportError:
		return None
	return sources


def _hook_source(sources, path):
	"""(answered, source) of one `doco_hoy_sources` hook as «Continuar» shows it; a failing hook has not answered."""
	try:
		return True, sources._clean(frappe.get_attr(path)(limit=sources.ROW_LIMIT), sources.ROW_LIMIT)
	except Exception:
		frappe.logger("crm.hoy").exception("Hoy source %s failed", path)
		frappe.clear_last_message()
		return False, None


def _one_source(key: str):
	"""«Continuar»'s source `key` alone: its own hook, known from an earlier read or among its app's hooks, else the whole section. None when it has nothing for this person now."""
	sources = _doco_sources()
	paths = (frappe.get_hooks(sources.HOOK) or []) if sources else []
	known = frappe.cache.hget(SOURCE_PATHS, key)
	if known in paths:
		answered, source = _hook_source(sources, known)
		if answered and (source is None or source["key"] == key):
			return source
	app = key.split(".", 1)[0]
	for path in paths:
		if path == known or path.split(".", 1)[0] != app:
			continue
		_, source = _hook_source(sources, path)
		if source:
			frappe.cache.hset(SOURCE_PATHS, source["key"], path)
			if source["key"] == key:
				return source
	# doco's own sources (such as «Archivos») are no hook: the whole section answers.
	build = _doco_continuar()
	whole = _section(build) if build else {}
	return next((source for source in whole.get("sources") or [] if source.get("key") == key), None)


@frappe.whitelist(methods=["GET", "POST"])
def continuar(fresh: int = 0, provider: str = "") -> dict:
	"""«Continuar» alone (work in progress other apps own), read beside the day so the rest of Hoy paints first. A copy up to CONTINUAR_CACHE_TTL seconds old answers unless `fresh` is set. With `provider`, that source alone, read after its own action: {provider, source}, and the kept copy dropped."""
	_require()
	user = frappe.session.user
	cache_key = _continuar_cache_key(_hoy_cache_key(user))
	if provider:
		source = _one_source(str(provider))
		# The kept copy still shows the source before its action (a Repair Order save drops no
		# copy): the next read without `fresh` builds «Continuar» again instead.
		frappe.cache.delete_value(cache_key, user=user)
		return read_cache.plain({"provider": provider, "source": source})
	if not frappe.utils.cint(fresh):
		cached = read_cache.read(cache_key, user)
		if cached is not None:
			return cached
	build = _doco_continuar()
	answer = read_cache.plain(
		{"continuar": _section(build) if build else {"available": False, "reason": None}}
	)
	if not answer["continuar"].get("failed"):
		read_cache.keep(cache_key, user, answer, CONTINUAR_CACHE_TTL)
	return answer


@frappe.whitelist(methods=["GET", "POST"])
def avisos_section() -> dict:
	"""«Avisos que piden acción» alone: an avisos change re-reads this section, not the whole day."""
	_require()
	return {"avisos": _avisos()}


@frappe.whitelist()
def page(fresh: int = 0) -> dict:
	"""Everything Hoy shows but «Continuar» (its own read, carried here when its copy is kept), scoped to the signed-in user. A copy up to HOY_CACHE_TTL seconds old answers unless `fresh` is set."""
	_require()
	user = frappe.session.user
	cache_key = _hoy_cache_key(user)
	if not frappe.utils.cint(fresh):
		cached = read_cache.read(cache_key, user)
		if cached is not None:
			return _with_kept_continuar(cached, cache_key, user)
	day = _doco_day()
	day["avisos"] = _avisos()
	day["seguimiento"] = _section(_follow_up)
	day["equipo"] = _section(_team_overdue)
	day["ventas"] = _section(_sales_today)
	day["credito"] = _section(_credit_today)
	day["factura_global"] = _global_invoice()
	day["turno"] = _section(_handover)
	day["resumen"] = _section(_morning)
	llego = _hoy_llego()
	if llego is not None:
		day["llego"] = llego
	hecho = _hoy_hecho_solo()
	if hecho is not None:
		day["hecho_solo"] = hecho
	day["landing"] = frappe.defaults.get_user_default(LANDING_DEFAULT) or ""
	day = read_cache.plain(day)
	if not any(isinstance(section, dict) and section.get("failed") for section in day.values()):
		read_cache.keep(cache_key, user, day, HOY_CACHE_TTL)
	# A fresh read leaves «Continuar» to its own fresh read: a kept copy would answer it older.
	return day if frappe.utils.cint(fresh) else _with_kept_continuar(day, cache_key, user)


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
