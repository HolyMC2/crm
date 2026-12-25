"""One boot call for the Muelle shell."""

import hashlib
import json

import frappe
from frappe import _

from crm.api import money
from crm.api.shell_tiers import (
	ACCOUNTANT_LENS_DEFAULT,
	ACCOUNTANT_LENS_ROLES,
	OPERATION_TIER_DEFAULT,
	OPERATION_TIERS,
	normalize_tier,
	parse_bool_preference,
	resolve_accountant_lens,
	resolve_operation_tier,
)
from crm.utils import buscar, read_cache

# The bar order saved before layouts (0.17.0): read as a personal dock, cleared on save.
MOBILE_SLOTS_DEFAULT = "muelle_mobile_slots"
# Where each place sits: the worker's own layout (user default) or their class's
# layout the owner set (global default, by class). Layouts arrange; they never grant.
LAYOUT_DEFAULT = "muelle_shell_layout"
TEAM_LAYOUTS_DEFAULT = "muelle_shell_layouts"
# A module's own sections (Ventas' lists, Inmobiliaria's homes) arrange the same way,
# one layout per module: the worker's own ({module: layout}) and the owner's per class
# ({module: {class: layout}}). The module names its keys; the server only keeps them.
MODULE_LAYOUTS_DEFAULT = "muelle_module_layouts"
TEAM_MODULE_LAYOUTS_DEFAULT = "muelle_team_module_layouts"
ARRANGED_MODULES = ("ventas", "inmobiliaria")
SECTION_KEY_MAX = 64
SECTIONS_MAX = 64
# Desktop rail width: «expanded» shows each app's name, «collapsed» only icons.
RAIL_DEFAULT = "muelle_rail"
RAIL_STATES = ("expanded", "collapsed")
MODULE_KEYS = (
	"hoy",
	"pendientes",
	"proyectos",
	"agenda",
	"contactos",
	"ventas",
	"cobranza",
	"compras",
	"gastos",
	"resultados",
	"bancos",
	"efectivo",
	"productos",
	"garantias",
	"encuestas",
	"equipo",
	"archivos",
	"manual",
	"documentos",
	"inventario",
	"inmobiliaria",
	"gsm",
	"avisos",
)
# Sibling apps a layout may place (contracts SIBLING_APPS); each shows only where installed.
SIBLING_KEYS = ("scan", "pos", "taller", "clinica", "mercado")
# Shell places that are no module: Tiendas (elevated by the operational tier) and «Al día».
EXTRA_LAYOUT_KEYS = ("tiendas", "aldia")
# What a layout arranges: every module but Hoy (always first) and Avisos (the bell),
# then the sibling apps and elevated shell places.
LAYOUT_KEYS = (
	tuple(key for key in MODULE_KEYS if key not in ("hoy", "avisos")) + SIBLING_KEYS + EXTRA_LAYOUT_KEYS
)
# Hoy plus three, or four places when the worker has no Hoy (contracts MOBILE_SLOTS).
DOCK_MAX = 4
# Bar classes (contracts NavRole); «fallback» is a worker no class matches.
NAV_CLASSES = (
	"vendedor",
	"recepcion",
	"compras",
	"dueno",
	"inmobiliaria",
	"almacen",
	"cajero",
	"contador",
	"fallback",
)
# Doco puesto → phone bottom-nav class (contracts registry NavRole).
NAV_ROLES = {"Cajero": "cajero", "Técnico": "recepcion", "Encargado": "dueno", "Dueño": "dueno"}
# Without a puesto the class comes from the worker's Frappe roles, first match wins
# (DD18: the shell keeps no permission list of its own). A shop owner holds the
# accounting roles; only cashiers hold POS User without a puesto above them.
ROLE_NAV_ROLES = (
	("System Manager", "dueno"),
	# Contador's own role (erpnext_mexico_compliance) names an outside accountant even
	# when they also hold Accounts Manager.
	("Contador", "contador"),
	("Accounts Manager", "dueno"),
	# Doco never gives a Cajero or Técnico accounting roles: whoever holds them keeps the books.
	("Accounts User", "contador"),
	("POS User", "cajero"),
	("Sales User", "vendedor"),
	("Purchase User", "compras"),
	("Stock User", "almacen"),
)
# Module names as the worker reads them, for the reason of a module that could not load.
MODULE_LABELS = {
	"hoy": "Hoy",
	"pendientes": "Pendientes",
	"proyectos": "Proyectos",
	"agenda": "Agenda",
	"contactos": "Contactos",
	"ventas": "Ventas",
	"cobranza": "Cobranza",
	"compras": "Compras",
	"gastos": "Gastos",
	"resultados": "Resultados",
	"bancos": "Bancos",
	"efectivo": "Efectivo",
	"productos": "Productos",
	"garantias": "Garantías",
	"encuestas": "Encuestas",
	"equipo": "Equipo",
	"archivos": "Archivos",
	"manual": "Manual",
	"documentos": "Documentos",
	"inventario": "Inventario",
	"inmobiliaria": "Inmobiliaria",
	"gsm": "Servidor GSM",
	"avisos": "Avisos",
}


def _hoy():
	# Every staff account's home; each Hoy section re-checks its own source.
	from crm.api.hoy import check_hoy_permission

	enabled = check_hoy_permission()
	return {
		"key": "hoy",
		"enabled": enabled,
		"reason": None
		if enabled
		else _("Hoy is available to staff accounts only. Ask your manager to check your user."),
		"capabilities": {"read": enabled},
	}


def _ventas():
	from crm.api import check_app_permission

	enabled = bool(check_app_permission())
	return {
		"key": "ventas",
		"enabled": enabled,
		"reason": None if enabled else _("Ventas is not available for your role."),
		"capabilities": {"read": enabled},
	}


def _contactos():
	try:
		# A doco older than Contactos (crm updated first) leaves the module off, not the shell down.
		from doco.contactos.api import bootstrap
	except ImportError:
		bootstrap = None
	if "doco" not in frappe.get_installed_apps() or bootstrap is None:
		return {
			"key": "contactos",
			"enabled": False,
			"reason": _("Contactos is not installed. Ask your manager to check the app."),
			"capabilities": {},
		}

	capabilities = bootstrap().get("capabilities", {}) or {}
	enabled = bool(capabilities.get("directory"))
	return {
		"key": "contactos",
		"enabled": enabled,
		"reason": None
		if enabled
		else _("You do not have permission to see Contactos. Ask your manager for access and try again."),
		"capabilities": {"read": enabled, "create": bool(capabilities.get("create"))},
	}


def _compras():
	try:
		# Doco owns purchasing; an older doco leaves the module off, not the shell down.
		from doco.workspaces.purchasing import bootstrap
	except ImportError:
		bootstrap = None
	if "doco" not in frappe.get_installed_apps() or bootstrap is None:
		return {
			"key": "compras",
			"enabled": False,
			"reason": _("Compras is not installed. Ask your manager to check the app."),
			"capabilities": {},
		}

	answer = bootstrap() or {}
	capabilities = answer.get("capabilities") or {}
	enabled = bool(capabilities.get("orders"))
	return {
		"key": "compras",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason")
		or _("Ask your manager for permission to read purchase orders, then retry."),
		"capabilities": {"read": enabled, "create": enabled and bool(capabilities.get("create"))},
	}


def _gastos():
	try:
		# Doco owns supplier bills and payments; an older doco leaves the module off, not the shell down.
		from doco.workspaces.payables import bootstrap
	except ImportError:
		bootstrap = None
	if "doco" not in frappe.get_installed_apps() or bootstrap is None:
		return {
			"key": "gastos",
			"enabled": False,
			"reason": _("Gastos is not installed. Ask your manager to check the app."),
			"capabilities": {},
		}

	from crm.api.gastos import can_create_bill

	answer = bootstrap() or {}
	capabilities = answer.get("capabilities") or {}
	# Employees' expenses («De empleados»): a claim-only employee opens Gastos too.
	claims = answer.get("claims") or {}
	bills = bool(answer.get("enabled") and capabilities.get("read"))
	expenses = bool(answer.get("enabled") and claims.get("enabled"))
	enabled = bills or expenses
	return {
		"key": "gastos",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask your manager for permission to read supplier bills, then retry."),
		"capabilities": {
			"read": bills,
			"create": bills and can_create_bill(),
			"submit": bills and bool(capabilities.get("submit")),
			"pay": bills and bool(capabilities.get("pay")),
			"claims": expenses,
			"claim": expenses and bool(claims.get("file") or claims.get("file_for")),
			"decide": expenses and bool(claims.get("decide")),
			"reimburse": expenses and bool(claims.get("reimburse")),
			# The month's budget (Gastos > Presupuesto): Presupuesto's own rights decide.
			"presupuesto": enabled and bool(capabilities.get("presupuesto")),
			"presupuesto_edit": enabled and bool(capabilities.get("presupuesto_edit")),
		},
	}


def _cobranza():
	from crm.api.cobranza import _bootstrap

	# Doco owns receivables; an older doco (or none) leaves the module off, not the shell down.
	bootstrap = _bootstrap() if "doco" in frappe.get_installed_apps() else None
	if bootstrap is None:
		return {
			"key": "cobranza",
			"enabled": False,
			"reason": _("Cobranza is not installed. Ask your manager to check the app."),
			"capabilities": {},
		}

	answer = bootstrap() or {}
	enabled = bool(answer.get("enabled"))
	capabilities = answer.get("capabilities") or {}
	return {
		"key": "cobranza",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask your manager for permission to read sales invoices, then retry."),
		"capabilities": {"read": enabled, "create": enabled and bool(capabilities.get("remind"))},
	}


def _garantias():
	from crm.api.garantias import get_capabilities

	answer = get_capabilities() or {}
	capabilities = answer.get("capabilities") or {}
	enabled = bool(answer.get("enabled"))
	return {
		"key": "garantias",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason")
		or _("Ask your manager for permission to read warranty claims, then retry."),
		"capabilities": {
			"read": enabled,
			"create": enabled and bool(capabilities.get("create")),
			"repair": enabled and bool(capabilities.get("repair")),
		}
		if enabled
		else {},
	}


def _productos():
	try:
		# Doco owns the product services; an older doco leaves the module off, not the shell down.
		from doco.workspaces.products import bootstrap
	except ImportError:
		bootstrap = None
	if "doco" not in frappe.get_installed_apps() or bootstrap is None:
		return {
			"key": "productos",
			"enabled": False,
			"reason": _("Productos is not installed. Ask your manager to check the app."),
			"capabilities": {},
		}

	answer = bootstrap() or {}
	enabled = bool(answer.get("enabled"))
	capabilities = answer.get("capabilities") or {}
	return {
		"key": "productos",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask your manager for permission to read items, then retry."),
		"capabilities": {"read": enabled, "edit": enabled and bool(capabilities.get("edit"))},
	}


def _encuestas():
	from crm.api.encuestas import get_capabilities

	answer = get_capabilities() or {}
	capabilities = answer.get("capabilities") or {}
	enabled = bool(answer.get("enabled"))
	return {
		"key": "encuestas",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask the owner for access to what customers answered, then retry."),
		"capabilities": {
			"read": enabled,
			"follow_up": enabled and bool(capabilities.get("follow_up")),
			"setup": enabled and bool(capabilities.get("setup")),
		}
		if enabled
		else {},
	}


def _resultados():
	# Mercado and Taller own the numbers; without either the module is absent.
	from crm.api.resultados import get_capabilities

	answer = get_capabilities()
	if answer is None:
		return None
	enabled = bool(answer.get("enabled"))
	return {
		"key": "resultados",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask your manager for access to the business results, then retry."),
		"capabilities": {"read": enabled},
	}


def _equipo():
	from crm.api.equipo import get_capabilities

	answer = get_capabilities() or {}
	capabilities = answer.get("capabilities") or {}
	enabled = bool(answer.get("enabled"))
	return {
		"key": "equipo",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Equipo is for the owner and managers of the shop."),
		"capabilities": {
			"read": enabled,
			"hr": enabled and bool(capabilities.get("hr")),
			"create": enabled and bool(capabilities.get("hire")),
			"configure": enabled and bool(capabilities.get("configure")),
		}
		if enabled
		else {},
		# Without HRMS the module stays on; this says why its HR queues are absent.
		"hr_reason": answer.get("hr_reason") if enabled else None,
		"badge": answer.get("badge") if enabled else None,
	}


def _manual():
	# Doco owns the articles; every worker reads the published ones for their puesto.
	from crm.api.manual import get_capabilities

	answer = get_capabilities(full=False) or {}
	capabilities = answer.get("capabilities") or {}
	enabled = bool(answer.get("enabled"))
	return {
		"key": "manual",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask the owner or the manager to check your user, then retry."),
		"capabilities": {
			"read": enabled,
			"write": enabled and bool(capabilities.get("write")),
			# Hoy «Accesos» shows the manual to a reader once something is published.
			"published": enabled and bool(capabilities.get("published")),
		}
		if enabled
		else {},
	}


def _documents_module(key):
	# Neutral modules: on when the worker can read one of their doctypes and their module
	# is not blocked; each documentos call re-checks Frappe permissions.
	from crm.api.documentos import get_capabilities

	answer = get_capabilities(key)
	enabled = bool(answer.get("enabled"))
	return {
		"key": key,
		"enabled": enabled,
		"reason": None if enabled else answer.get("reason"),
		"capabilities": (answer.get("capabilities") or {}) if enabled else {},
	}


def _documentos():
	return _documents_module("documentos")


def _inventario():
	return _documents_module("inventario")


def _bancos():
	# Bancos y catálogo de cuentas (Shell D11, DD19): neutral like Documentos, on for who reads
	# Bank Account or the ledger; every crm.api.bancos call re-checks Frappe permissions.
	from crm.api.bancos import get_capabilities

	answer = get_capabilities()
	enabled = bool(answer.get("enabled"))
	return {
		"key": "bancos",
		"enabled": enabled,
		"reason": None if enabled else answer.get("reason"),
		"capabilities": (answer.get("capabilities") or {}) if enabled else {},
	}


def _avisos():
	# Staff accounts only, independent of Contactos and Ventas; every endpoint re-checks.
	from crm.api.avisos import get_capabilities

	answer = get_capabilities()
	enabled = bool(answer.get("enabled"))
	return {
		"key": "avisos",
		"enabled": enabled,
		"reason": answer.get("reason"),
		"capabilities": {"read": enabled},
		"badge": answer.get("badge"),
	}


def _archivos():
	try:
		# Doco owns the evidence queue; an older doco leaves the module off, not the shell down.
		from doco.docoutils.documents.bandeja import boot as bandeja_boot
	except ImportError:
		bandeja_boot = None
	if "doco" not in frappe.get_installed_apps() or bandeja_boot is None:
		return {
			"key": "archivos",
			"enabled": False,
			"reason": _("Archivos is not installed. Ask your manager to check the app."),
			"capabilities": {},
		}

	answer = bandeja_boot() or {}
	enabled = bool(answer.get("enabled"))
	return {
		"key": "archivos",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason")
		or _("Ask your manager for access to your company's documents, then retry."),
		"capabilities": {"read": enabled, "create": enabled},
	}


def _pendientes():
	try:
		# A doco older than Pendientes (crm updated first) leaves the module off, not the shell down.
		from doco.pendientes.api import bootstrap
	except ImportError:
		bootstrap = None
	if "doco" not in frappe.get_installed_apps() or bootstrap is None:
		return {
			"key": "pendientes",
			"enabled": False,
			"reason": _("Pendientes is not installed. Ask your manager to check the app."),
			"capabilities": {},
		}

	answer = bootstrap() or {}
	enabled = bool(answer.get("enabled"))
	capabilities = answer.get("capabilities") or {}
	return {
		"key": "pendientes",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason")
		or _("Ask your manager for permission to read your pendientes, then retry."),
		"capabilities": {
			"read": enabled,
			"create": enabled and bool(capabilities.get("create")),
			"create_crm": enabled and bool(capabilities.get("create_crm")),
			"team": enabled and bool(capabilities.get("team")),
			# «Por aprobar» / «Esperando respuesta»: only where some owner says they apply.
			"approve": enabled and bool(capabilities.get("approve")),
			"waiting": enabled and bool(capabilities.get("waiting")),
		},
		# The queue's own context: whose work, the site's today and which sources it reads.
		"user": answer.get("user"),
		"full_name": answer.get("full_name"),
		"today": answer.get("today"),
		"sources": answer.get("sources") or {},
	}


def _proyectos():
	"""A named group of pendientes with dates on ERPNext Project (Shell SPEC §7 DE7); doco owns the record and its rows, this answers whether the worker reads projects."""
	try:
		# A doco older than Proyectos leaves the module off, not the shell down.
		from doco.proyectos.api import bootstrap
	except ImportError:
		bootstrap = None
	if "doco" not in frappe.get_installed_apps() or bootstrap is None:
		return {
			"key": "proyectos",
			"enabled": False,
			"reason": _("Proyectos is not installed. Ask your manager to update the app."),
			"capabilities": {},
		}
	answer = bootstrap() or {}
	enabled = bool(answer.get("enabled"))
	capabilities = answer.get("capabilities") or {}
	return {
		"key": "proyectos",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask your manager for permission to read projects, then retry."),
		"capabilities": {
			"read": enabled,
			"create": enabled and bool(capabilities.get("create")),
			"write": enabled and bool(capabilities.get("write")),
			"pendientes": enabled and bool(capabilities.get("pendientes")),
		},
		"today": answer.get("today"),
	}


def _agenda():
	# Doco owns the calendar sources; crm.api.agenda answers which ones this worker may open.
	from crm.api.agenda import get_capabilities

	answer = get_capabilities()
	enabled = bool(answer.get("enabled"))
	return {
		"key": "agenda",
		"enabled": enabled,
		"reason": None
		if enabled
		else answer.get("reason") or _("Ask your manager for permission to read events, then retry."),
		"capabilities": {
			"read": enabled,
			"create": enabled and any(row.get("canCreate") for row in answer.get("sources") or []),
		},
	}


def _inmobiliaria():
	"""The real-estate app's screens (/crm/inmobiliaria): only where the app is installed."""
	if "inmobiliaria" not in frappe.get_installed_apps():
		return None
	try:
		# An inmobiliaria older than its shell screens leaves the module off, not the shell down.
		from inmobiliaria.api.shell import modulo
	except ImportError:
		return {
			"key": "inmobiliaria",
			"enabled": False,
			"reason": _("Ask your manager to update Inmobiliaria to open it here."),
			"capabilities": {},
		}
	answer = modulo() or {}
	enabled = bool(answer.get("enabled"))
	return {
		"key": "inmobiliaria",
		"enabled": enabled,
		"reason": None if enabled else answer.get("reason"),
		"capabilities": (answer.get("capabilities") or {}) if enabled else {},
		"nav_role": answer.get("nav_role") if enabled else None,
	}


def _builtin_providers():
	"""Built-in providers by module key, in boot order. Built per call so a test can patch one."""
	return {
		"hoy": _hoy,
		"contactos": _contactos,
		"ventas": _ventas,
		"pendientes": _pendientes,
		"proyectos": _proyectos,
		"agenda": _agenda,
		"cobranza": _cobranza,
		"compras": _compras,
		"gastos": _gastos,
		"productos": _productos,
		"resultados": _resultados,
		"bancos": _bancos,
		"garantias": _garantias,
		"encuestas": _encuestas,
		"equipo": _equipo,
		"avisos": _avisos,
		"archivos": _archivos,
		"manual": _manual,
		"documentos": _documentos,
		"inventario": _inventario,
		"inmobiliaria": _inmobiliaria,
	}


def _hosted():
	"""Providers of the modules whose screens live in this SPA under /crm/<key>, besides Ventas."""
	return {key: provider for key, provider in _builtin_providers().items() if key != "ventas"}


def _providers():
	"""Built-in providers plus `muelle_shell_modules` hooks from other apps, as (key, provider) pairs in boot order."""
	providers = list(_builtin_providers().items())
	for path in frappe.get_hooks("muelle_shell_modules") or []:
		providers.append((path.rsplit(".", 1)[-1].lstrip("_"), frappe.get_attr(path)))
	return providers


def _unavailable_rules():
	"""What a raising builder means to the worker: (error class, reason code, a new boot may fix it, the reason in worker words)."""
	return (
		(
			frappe.PermissionError,
			"permission",
			True,
			lambda label: _("You do not have access to {0}. Ask {1} for access and try again.").format(
				label, _owner_name() or _("your manager")
			),
		),
		(
			ImportError,
			"missing_app",
			False,
			lambda label: _("This shop does not have {0} yet. Ask support to update the app.").format(label),
		),
		(
			Exception,
			"error",
			True,
			lambda label: _("{0} could not load. Try again; if it keeps failing, tell support.").format(
				label
			),
		),
	)


def _owner_name():
	"""The shop owner's name (puesto Dueño), the person a worker asks for access, or None."""
	if not frappe.get_meta("User").has_field("muelle_puesto"):
		return None
	return frappe.db.get_value("User", {"muelle_puesto": "Dueño", "enabled": 1}, "full_name")


def _unavailable(key, exc):
	"""The entry of a module whose builder raised: logged, off for this boot, with the reason."""
	frappe.log_error(title=f"shell boot {key}")
	code, retry, text = next(
		(code, retry, text) for cls, code, retry, text in _unavailable_rules() if isinstance(exc, cls)
	)
	reason = text(MODULE_LABELS.get(key, key))
	entry = {
		"key": key,
		"state": "unavailable",
		"enabled": False,
		"reason_code": code,
		"reason": reason,
		"reason_text": reason,
		"resolve": None,
		"retry": retry,
		"capabilities": {},
	}
	if "System Manager" in frappe.get_roles():
		entry["detail"] = f"{type(exc).__name__}: {exc}"[:300]
	return entry


def _entry(key, provider):
	"""One module's boot entry."""
	try:
		dto = provider()
	except Exception as exc:
		return _unavailable(key, exc)
	if not dto:
		return None
	dto.setdefault("key", key)
	dto.setdefault("state", "ready" if dto.get("enabled") else "off")
	dto.setdefault("reason_code", None)
	dto.setdefault("reason_text", dto.get("reason"))
	dto.setdefault("resolve", None)
	dto.setdefault("retry", False)
	return dto


def first_module():
	"""The first module (contracts order) this worker can open without Ventas, or None."""
	hosted = _hosted()
	for key in MODULE_KEYS:
		provider = hosted.get(key)
		if provider and (_entry(key, provider) or {}).get("enabled"):
			return key
	return None


def _puesto():
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.erp_experience.puesto import puesto_of
	except ImportError:
		return None
	return puesto_of(frappe.session.user) or None


def nav_role(puesto: str | None, roles: list[str] | set[str], hint: str | None = None) -> str | None:
	"""Bottom-nav class: the Doco puesto when it maps (a shop worker), else a module provider's hint (Inmobiliaria sets one for its own workers, who also hold Sales User), else the first matching role."""
	if puesto and puesto in NAV_ROLES:
		return NAV_ROLES[puesto]
	if hint:
		return hint
	held = set(roles)
	for role, klass in ROLE_NAV_ROLES:
		if role in held:
			return klass
	return None


def _module_nav_hint(modules: dict) -> str | None:
	# A provider may name the bar class of its own workers (`nav_role` on its DTO, only
	# when it is enabled for this user); the first provider that names one wins.
	for dto in modules.values():
		if dto.get("enabled") and dto.get("nav_role"):
			return dto["nav_role"]
	return None


CUSTOM_DOCPERM_CACHE_KEY = "crm:shell:custom_docperm_max"
CUSTOM_DOCPERM_CACHE_TTL = 60
BOOT_CACHE_TTL = 60
BOOT_GEN_KEY = "crm:shell:boot:gen"
RAIL_COUNTS_CACHE_TTL = 45
RAIL_COUNTS_GEN_KEY = "crm:shell:rail_counts:gen"


def invalidate_custom_docperm(*_args, **_kwargs) -> None:
	"""Drop the cached Custom DocPerm timestamp when permissions change."""
	frappe.cache.delete_value(CUSTOM_DOCPERM_CACHE_KEY)


def _custom_docperm_max():
	cached = frappe.cache.get_value(CUSTOM_DOCPERM_CACHE_KEY)
	if cached is not None:
		return cached
	value = str(frappe.db.sql("select max(modified) from `tabCustom DocPerm`")[0][0] or "")
	frappe.cache.set_value(CUSTOM_DOCPERM_CACHE_KEY, value, expires_in_sec=CUSTOM_DOCPERM_CACHE_TTL)
	return value


def bump_boot_cache(user: str | None = None) -> None:
	"""Drop the cached shell boot of one user, or of everyone on the site."""
	read_cache.bump(BOOT_GEN_KEY, user)


def bump_rail_counts_cache(user: str | None = None) -> None:
	"""Drop the cached rail counts of one user, or of everyone on the site."""
	read_cache.bump(RAIL_COUNTS_GEN_KEY, user)


def scope_hash(user: str | None = None) -> str:
	"""Short hash of what shapes this user's shell: roles, puesto, blocked modules, User Permissions, the site's permission rules and whether the owner keeps the money from them."""
	user = user or frappe.session.user
	if not user or user == "Guest":
		return ""
	try:
		user_doc = frappe.get_cached_doc("User", user)
		puesto = (
			getattr(user_doc, "muelle_puesto", None)
			if frappe.get_meta("User").has_field("muelle_puesto")
			else None
		)
		blocked = sorted(user_doc.get_blocked_modules()) if user != "Administrator" else []
		parts = [
			sorted(frappe.get_roles(user)),
			puesto,
			blocked,
			sorted(
				frappe.get_all(
					"User Permission",
					filters={"user": user},
					fields=["allow", "for_value", "applicable_for", "apply_to_all_doctypes"],
					as_list=True,
				)
			),
			_custom_docperm_max(),
			# The owner's «Ve el dinero del negocio» (Bancos, Resultados) for this person.
			money.hidden(user),
		]
	except Exception:
		return ""
	return hashlib.sha1(json.dumps(parts, default=str).encode()).hexdigest()[:12]


def _palette():
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.erp_experience.appearance import site_appearance
	except ImportError:
		return None
	appearance = site_appearance()
	return {
		key: appearance.get(key)
		for key in (
			"accent",
			"accent_light",
			"accent_light_ink",
			"accent_dark",
			"accent_dark_ink",
			"tone",
			"density",
			"adjusted",
		)
	}


def _stored(key: str, parent: str | None = None, preloaded: dict | None = None):
	"""An arrangement as saved: read from the table, not the defaults cache."""
	who = parent or frappe.session.user
	if preloaded is not None:
		return preloaded.get((who, key))
	return frappe.db.get_value("DefaultValue", {"parent": who, "defkey": key}, "defvalue")


def _stored_layouts_map() -> dict:
	"""All personal and team layout defaults for the session user in one query."""
	user = frappe.session.user
	keys = (
		LAYOUT_DEFAULT,
		MOBILE_SLOTS_DEFAULT,
		MODULE_LAYOUTS_DEFAULT,
		TEAM_LAYOUTS_DEFAULT,
		TEAM_MODULE_LAYOUTS_DEFAULT,
		ACCOUNTANT_LENS_DEFAULT,
		OPERATION_TIER_DEFAULT,
	)
	rows = frappe.get_all(
		"DefaultValue",
		filters={"parent": ("in", (user, "__default")), "defkey": ("in", keys)},
		fields=["parent", "defkey", "defvalue"],
	)
	out = {}
	for row in rows:
		out[(row.parent, row.defkey)] = row.defvalue
	return out


def _saved_slots(preloaded: dict | None = None):
	raw = _stored(MOBILE_SLOTS_DEFAULT, preloaded=preloaded)
	try:
		slots = json.loads(raw) if raw else None
	except ValueError:
		return None
	return [key for key in slots if key in MODULE_KEYS] if isinstance(slots, list) else None


def _json_dict(raw) -> dict | None:
	if isinstance(raw, str):
		try:
			raw = json.loads(raw) if raw else None
		except ValueError:
			return None
	return raw if isinstance(raw, dict) else None


def _bar_key(key) -> bool:
	return isinstance(key, str) and key in LAYOUT_KEYS


def _section_key(key) -> bool:
	return isinstance(key, str) and 0 < len(key) <= SECTION_KEY_MAX


def _layout_keys(raw: dict, part: str, known) -> list:
	keys = raw.get(part)
	out = []
	for key in keys if isinstance(keys, list) else []:
		if known(key) and key not in out:
			out.append(key)
	return out[:SECTIONS_MAX]


def _clean_layout(raw, module: str | None = None) -> dict | None:
	"""A layout as {dock, order, hidden}: the bar's known places (or, for a module, its section keys), each once per part, at most DOCK_MAX docked on the bar."""
	raw = _json_dict(raw)
	if raw is None:
		return None
	known = _section_key if module else _bar_key
	dock = _layout_keys(raw, "dock", known)
	if not module:
		dock = dock[:DOCK_MAX]
	return {
		"dock": dock,
		"order": [key for key in _layout_keys(raw, "order", known) if key not in dock],
		"hidden": [key for key in _layout_keys(raw, "hidden", known) if key not in dock],
	}


def _module_param(module: str | None) -> str | None:
	"""None arranges the bar and Más; a module name arranges that module's sections."""
	if not module:
		return None
	if module not in ARRANGED_MODULES:
		frappe.throw(_("This module has no sections to arrange."))
	return module


def _personal_layout(module: str | None = None, preloaded: dict | None = None) -> dict | None:
	if module:
		return _clean_layout(
			(_json_dict(_stored(MODULE_LAYOUTS_DEFAULT, preloaded=preloaded)) or {}).get(module), module
		)
	layout = _clean_layout(_stored(LAYOUT_DEFAULT, preloaded=preloaded))
	if layout:
		return layout
	slots = _saved_slots(preloaded=preloaded)
	if slots:
		return _clean_layout({"dock": slots})
	return None


def _set_personal_layout(module: str | None, layout: dict | None):
	if not module:
		if layout:
			frappe.defaults.set_user_default(LAYOUT_DEFAULT, json.dumps(layout))
		else:
			frappe.defaults.clear_user_default(LAYOUT_DEFAULT)
		frappe.defaults.clear_user_default(MOBILE_SLOTS_DEFAULT)
		return
	mine = _json_dict(_stored(MODULE_LAYOUTS_DEFAULT)) or {}
	if layout:
		mine[module] = layout
	else:
		mine.pop(module, None)
	if mine:
		frappe.defaults.set_user_default(MODULE_LAYOUTS_DEFAULT, json.dumps(mine))
	else:
		frappe.defaults.clear_user_default(MODULE_LAYOUTS_DEFAULT)


def _team_layouts(module: str | None = None, preloaded: dict | None = None) -> dict:
	"""The owner's layout per bar class; a class without one uses the suggested one (the contracts defaults for the bar, the module's own order for its sections)."""
	data = _json_dict(
		_stored(TEAM_MODULE_LAYOUTS_DEFAULT if module else TEAM_LAYOUTS_DEFAULT, "__default", preloaded)
	)
	if data and module:
		data = _json_dict(data.get(module))
	if not data:
		return {}
	return {klass: layout for klass in NAV_CLASSES if (layout := _clean_layout(data.get(klass), module))}


def _set_team_layouts(module: str | None, layouts: dict):
	if not module:
		frappe.defaults.set_global_default(TEAM_LAYOUTS_DEFAULT, json.dumps(layouts))
		return
	every = _json_dict(_stored(TEAM_MODULE_LAYOUTS_DEFAULT, "__default")) or {}
	if layouts:
		every[module] = layouts
	else:
		every.pop(module, None)
	frappe.defaults.set_global_default(TEAM_MODULE_LAYOUTS_DEFAULT, json.dumps(every))


def _layout(klass: str | None, module: str | None = None, preloaded: dict | None = None) -> dict:
	"""Where this worker's places sit, and whose choice that is: their own, their class's (the owner's), or the suggested one (empty parts)."""
	personal = _personal_layout(module, preloaded=preloaded)
	if personal:
		return {**personal, "source": "personal"}
	team = _team_layouts(module, preloaded=preloaded).get(klass or "fallback")
	if team:
		return {**team, "source": "team"}
	return {"dock": [], "order": [], "hidden": [], "source": "default"}


def _module_layouts(klass: str | None, preloaded: dict | None = None) -> dict:
	"""The modules whose sections someone arranged for this worker (their own or their class's); a module left out keeps its suggested order."""
	return {
		module: layout
		for module in ARRANGED_MODULES
		if (layout := _layout(klass, module, preloaded=preloaded))["source"] != "default"
	}


def _staff_classes() -> dict:
	"""Each active staff user's bar class from their puesto and roles."""
	users = frappe.get_all(
		"User",
		filters={"enabled": 1, "user_type": "System User", "name": ("not in", ("Administrator", "Guest"))},
		pluck="name",
	)
	if not users:
		return {}
	roles: dict[str, set] = {}
	for row in frappe.get_all(
		"Has Role", filters={"parenttype": "User", "parent": ("in", users)}, fields=["parent", "role"]
	):
		roles.setdefault(row.parent, set()).add(row.role)
	puestos = {}
	if frappe.get_meta("User").has_field("muelle_puesto"):
		puestos = dict(
			frappe.get_all(
				"User", filters={"name": ("in", users)}, fields=["name", "muelle_puesto"], as_list=True
			)
		)
	return {user: nav_role(puestos.get(user), roles.get(user, ())) or "fallback" for user in users}


def _arranged_their_own(users, module: str | None) -> set:
	"""Who among `users` keeps a layout of their own for the bar (or for `module`)."""
	keys = (MODULE_LAYOUTS_DEFAULT,) if module else (LAYOUT_DEFAULT, MOBILE_SLOTS_DEFAULT)
	rows = frappe.get_all(
		"DefaultValue",
		filters={"defkey": ("in", keys), "parent": ("in", list(users))},
		fields=["parent", "defvalue"],
	)
	if not module:
		return {row.parent for row in rows if row.defvalue}
	return {row.parent for row in rows if module in (_json_dict(row.defvalue) or {})}


def _following(module: str | None = None) -> dict:
	"""How many people follow each class's layout: staff of that class without their own."""
	classes = _staff_classes()
	own = _arranged_their_own(classes, module) if classes else set()
	counts: dict[str, int] = {}
	for user, klass in classes.items():
		if user not in own:
			counts[klass] = counts.get(klass, 0) + 1
	return counts


def _may_arrange_team() -> bool:
	# The owner's call, like Disparadores: System Managers and the dueno class.
	roles = frappe.get_roles()
	return "System Manager" in roles or nav_role(_puesto(), roles) == "dueno"


def _may_change_operation_tier() -> bool:
	"""Owner/admin check for switching the tenant's operational tier."""
	roles = frappe.get_roles()
	if "System Manager" in roles:
		return True
	puesto = _puesto()
	if puesto:
		return puesto == "Dueño"
	return nav_role(None, roles) == "dueno"


def _is_new_small_setup() -> bool:
	"""Fallback heuristic when doco is absent: established sites default to growing."""
	try:
		active_staff = int(
			frappe.db.count(
				"User",
				filters={
					"enabled": 1,
					"user_type": "System User",
					"name": ("not in", ("Administrator", "Guest")),
				},
			)
			or 0
		)
		if active_staff > 3:
			return False
		for doctype in ("Sales Invoice", "Purchase Order", "CRM Deal"):
			if not (frappe.db.exists("DocType", doctype) and frappe.db.table_exists(doctype)):
				continue
			filters = {"docstatus": 1} if doctype != "CRM Deal" else {}
			if frappe.get_all(doctype, filters=filters, limit=1, pluck="name"):
				return False
		return True
	except Exception:
		return False


def _operation_tier(preloaded: dict | None = None) -> str:
	"""Resolved operational tier for this tenant (zero data migration)."""
	if "doco" in frappe.get_installed_apps():
		try:
			from doco.erp_experience.operation_tiers import get_operation_tier

			return get_operation_tier()
		except ImportError:
			frappe.logger("crm.shell").debug(
				"doco.erp_experience.operation_tiers unavailable; using shell defaults"
			)
		except Exception:
			frappe.logger("crm.shell").exception("doco operation_tier read failed; falling back")
			frappe.clear_last_message()
	stored = _stored(OPERATION_TIER_DEFAULT, "__default", preloaded=preloaded)
	try:
		if stored:
			return resolve_operation_tier(stored)
	except ValueError:
		frappe.logger("crm.shell").warning("Invalid stored muelle_operation_tier %r; falling back", stored)
	return resolve_operation_tier(None, is_new_small_setup=_is_new_small_setup())


def _accountant_lens(roles, preloaded: dict | None = None) -> bool:
	"""Resolved per-user Accountant Lens preference (auto-on for Contador / Accounts Manager)."""
	raw = _stored(ACCOUNTANT_LENS_DEFAULT, preloaded=preloaded)
	try:
		return resolve_accountant_lens(raw, roles)
	except ValueError:
		return resolve_accountant_lens(None, roles)


def _saved_rail():
	value = frappe.defaults.get_user_default(RAIL_DEFAULT)
	return value if value in RAIL_STATES else None


def _boot_cache_key(user: str, scope: str) -> str:
	today = frappe.utils.nowdate()
	return f"crm:shell:boot:v1:{scope}:{today}:{read_cache.generation(BOOT_GEN_KEY, user)}"


def _build_boot(scope: str) -> dict:
	modules = {}
	for key, provider in _providers():
		dto = _entry(key, provider)
		if dto:
			modules[dto["key"]] = dto
	if not any(dto.get("enabled") for dto in modules.values()):
		# Nothing opens. When a module failed to load, that is the reason (and a retry
		# may fix it); a refusal only when every module refused.
		unavailable = [dto["reason_text"] for dto in modules.values() if dto["state"] == "unavailable"]
		if unavailable:
			frappe.throw(" ".join(unavailable), title=_("Muelle could not open"))
		frappe.throw(
			_("You do not have permission to open this app. Ask your manager for access."),
			frappe.PermissionError,
		)
	user = (
		frappe.get_cached_value(
			"User", frappe.session.user, ["full_name", "user_image", "time_zone"], as_dict=True
		)
		or {}
	)
	roles = frappe.get_roles()
	puesto = _puesto()
	klass = nav_role(puesto, roles, _module_nav_hint(modules))
	stored_layouts = _stored_layouts_map()
	layout = _layout(klass, preloaded=stored_layouts)
	is_admin = "System Manager" in roles
	arranges_team = is_admin or nav_role(puesto, roles) == "dueno"
	return {
		"user": {
			"name": frappe.session.user,
			"full_name": user.get("full_name"),
			"image": user.get("user_image"),
			"puesto": puesto,
			"nav_role": klass,
			"is_admin": is_admin,
			# Ventas' manager-only lists: the same test as the CRM user list's isManager,
			# so the Más sheet needs no read of every CRM user to show them.
			"manages_sales": is_admin or "Sales Manager" in roles,
			# May set the bar and Más for each puesto (Más > Barra por puesto).
			"arranges_team": arranges_team,
		},
		# What the client keys its boot copy by (also in the page boot as shell_scope).
		"scope": scope,
		"company": frappe.defaults.get_user_default("company"),
		"locale": frappe.local.lang,
		"time_zone": user.get("time_zone") or frappe.utils.get_system_timezone(),
		"currency": frappe.defaults.get_global_default("currency"),
		"palette": _palette(),
		# Where the bar, Más and the rail put each place (the client resolves it with
		# the contracts defaults); mobile_slots is its dock for clients older than 0.17.0.
		"layout": layout,
		"mobile_slots": layout["dock"] or None,
		# The modules whose own sections someone arranged for me ({module: layout});
		# the rest keep the order they ship with.
		"module_layouts": _module_layouts(klass, preloaded=stored_layouts),
		"rail": _saved_rail(),
		# Progressive disclosure: tenant operational tier + per-user Accountant Lens.
		"operation_tier": _operation_tier(preloaded=stored_layouts),
		"accountant_lens": _accountant_lens(roles, preloaded=stored_layouts),
		# What the shop works with (lots, serials, quality, quotes, making things): pages for
		# the rest stay out of the search and the hubs.
		"uses": _uses(),
		# Where Muelle opens for me (Más > Configuración); the client shows
		# «Automático» when the saved module is no longer one of mine.
		"landing": _saved_landing_key(),
		"modules": modules,
		# Mi cuenta's doors and the shell's plan notice: who may open it, and the plan
		# summary doco keeps on this site (never a platform call per boot).
		"account": _account(),
		# Places other apps offer in Más that open outside this SPA (`muelle_more_places`).
		"places": more_places(),
		# Rooms (crm.salas): on or off here and the record types that open one; the
		# unread count loads after the first page (crm.api.salas.status).
		"salas": _salas(),
		# Customers' WhatsApp calls ring on any page: the shell keeps their card ready.
		"whatsapp_calls": _whatsapp_calls(),
		# Active session shop and authorized shops (for the multi-shop picker when >1 shop).
		"shop_context": _shop_context(),
		# Compatibility for the Contactos pages and NotPermitted (one release).
		"sales_access": bool(modules.get("ventas", {}).get("enabled")),
		"capabilities": {"directory": bool(modules.get("contactos", {}).get("enabled"))},
	}


@frappe.whitelist()
def boot(fresh: int = 0):
	"""ShellBoot for the signed-in user: identity, locale, palette and module capabilities. A copy up to BOOT_CACHE_TTL seconds old answers unless `fresh` is set; the SPA sets it after it changed something the boot shows."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	user = frappe.session.user
	scope = scope_hash(user)
	cache_key = _boot_cache_key(user, scope)
	if not frappe.utils.cint(fresh):
		cached = read_cache.read(cache_key, user)
		if cached is not None:
			return cached
	data = read_cache.plain(_build_boot(scope))
	if not any(dto.get("state") == "unavailable" for dto in data["modules"].values()):
		read_cache.keep(cache_key, user, data, BOOT_CACHE_TTL)
	return data


def boot_for_page():
	"""The shell boot for the page's HTML (crm.www.crm), or None: the page still loads and the SPA asks for the boot itself, where a refusal or a failure has its own screen."""
	if frappe.session.user == "Guest":
		return None
	try:
		return boot()
	except frappe.PermissionError:
		frappe.clear_last_message()
		return None
	except Exception:
		frappe.logger("crm.shell").exception("inline shell boot failed")
		frappe.clear_last_message()
		return None


def _uses() -> list[str] | None:
	"""None when it could not be read: the client then hides nothing."""
	try:
		from crm.api.shop_uses import shop_uses

		return shop_uses()
	except Exception:
		frappe.logger("crm.shell").exception("What the shop uses could not load")
		return None


def _whatsapp_calls() -> bool:
	try:
		from crm.integrations.whatsapp_calls.provider import WhatsAppProvider

		return WhatsAppProvider().enabled() and bool(frappe.has_permission("CRM Call Log", "read"))
	except Exception:
		frappe.logger("crm.shell").exception("WhatsApp calls could not load")
		return False


def _shop_context() -> dict | None:
	"""Active session shop and authorized shops for multi-shop workers; None if unavailable."""
	installed = frappe.get_installed_apps() or []
	if "doco" in installed:
		try:
			from doco.erp_experience import tiendas_ajustes

			return tiendas_ajustes.get_shop_context()
		except Exception:
			frappe.logger("crm.shell").exception("Shop context could not load")
			frappe.clear_last_message()
	if "mercado" in installed:
		try:
			raw = frappe.get_attr("mercado.services.scope.get_shop_context")() or {}
			shops = [
				{
					"name": row["name"],
					"label": row.get("shop_name") or row["name"],
					"company": row.get("company") or "",
					"level": row.get("level") or "User",
				}
				for row in (raw.get("shops") or [])
			]
			active = raw.get("active_shop")
			return {
				"active_shop": active,
				"active_label": _("All shops")
				if active == "__all__"
				else next((s["label"] for s in shops if s["name"] == active), ""),
				"shops": shops,
				"can_view_all_shops": len(shops) > 1 or active == "__all__",
				"multi_shop": len(shops) > 1,
				"mode": "mercado",
			}
		except Exception:
			frappe.logger("crm.shell").exception("Mercado shop context could not load")
			frappe.clear_last_message()
	return None


def _salas() -> dict:
	try:
		from crm.salas import settings as salas

		data = salas.get()
	except Exception:
		frappe.logger("crm.shell").exception("Salas settings could not load")
		return {"enabled": False, "doctypes": []}
	return {"enabled": data["enabled"], "doctypes": list(data["types"]) if data["enabled"] else []}


MORE_PLACES_HOOK = "muelle_more_places"
# A place opens a Desk page or another app of this site, never another site.
MORE_PLACE_PREFIXES = ("/desk/", "/app/", "/taller/", "/posapp/", "/clinica/", "/mercado/", "/scan/")
MORE_PLACE_LIMIT = 6


def more_places() -> list[dict]:
	"""The places other apps offer this worker in Más, as `{key, label, icon, href}`."""
	places, seen = [], set()
	for path in frappe.get_hooks(MORE_PLACES_HOOK) or []:
		try:
			place = _clean_place(frappe.get_attr(path)())
		except Exception:
			frappe.logger("crm.shell").exception(f"Más place {path} failed")
			continue
		if place and place["key"] not in seen and place["key"] not in MODULE_KEYS:
			seen.add(place["key"])
			places.append(place)
	return places[:MORE_PLACE_LIMIT]


def _clean_place(place) -> dict | None:
	if not isinstance(place, dict):
		return None
	key, label, href = (str(place.get(field) or "").strip() for field in ("key", "label", "href"))
	icon = str(place.get("icon") or "").strip()
	if not key or not label or len(label) > 40:
		return None
	if not href.startswith(MORE_PLACE_PREFIXES) or "//" in href or "\\" in href:
		return None
	if not icon.startswith("lucide-"):
		icon = "lucide-external-link"
	return {"key": key, "label": label, "icon": icon, "href": href}


def _account() -> dict:
	from crm.api.cuenta import account

	return account()


def _saved_landing_key() -> str:
	"""The raw «Abrir Muelle en» choice; Hoy owns saving it (crm.api.hoy.save_landing)."""
	from crm.api.hoy import LANDING_DEFAULT

	return frappe.defaults.get_user_default(LANDING_DEFAULT) or ""


def _signed_in():
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)


@frappe.whitelist(methods=["POST"])
def save_mobile_slots(slots: str | list):
	"""The bar order from clients older than 0.17.0: the dock of the worker's own layout."""
	_signed_in()
	if isinstance(slots, str):
		slots = json.loads(slots or "[]")
	if not isinstance(slots, list):
		frappe.throw(_("Choose up to four sections for the bar."))
	layout = _personal_layout() or {"order": [], "hidden": []}
	saved = save_layout({**layout, "dock": slots})
	return saved["dock"]


@frappe.whitelist(methods=["POST"])
def save_layout(layout: str | dict, module: str | None = None):
	"""The worker's own bar, Más order and hidden places (Más > Personalizar), or with `module` that module's own sections."""
	_signed_in()
	module = _module_param(module)
	clean = _clean_layout(layout, module)
	if clean is None:
		frappe.throw(_("We could not read that arrangement. Open Customize again and retry."))
	_set_personal_layout(module, clean)
	bump_boot_cache(frappe.session.user)
	return {**clean, "source": "personal"}


@frappe.whitelist(methods=["POST"])
def reset_layout(nav_class: str | None = None, module: str | None = None):
	"""Drop the worker's own layout: back to their puesto's (the client names its boot class; a layout only arranges, so trusting it grants nothing)."""
	_signed_in()
	module = _module_param(module)
	_set_personal_layout(module, None)
	bump_boot_cache(frappe.session.user)
	return _layout(nav_class if nav_class in NAV_CLASSES else None, module)


def _require_team():
	_signed_in()
	if not _may_arrange_team():
		frappe.throw(
			_(
				"Only the owner arranges the bar for each puesto. Ask them, or arrange your own from Más > Customize."
			),
			frappe.PermissionError,
		)


def _team_answer(module: str | None, layouts: dict) -> dict:
	# `following`: per class, the people whose bar (or module) a change there reaches.
	return {"layouts": layouts, "following": _following(module)}


@frappe.whitelist()
def team_layouts(module: str | None = None):
	"""The owner's layout per bar class (Más > Barra por puesto), or per class for one module's sections, with how many people follow each."""
	_require_team()
	module = _module_param(module)
	return _team_answer(module, _team_layouts(module))


@frappe.whitelist(methods=["POST"])
def save_team_layout(nav_class: str, layout: str | dict | None = None, module: str | None = None):
	"""Set (or with no layout, drop) one class's layout. Workers who arranged their own keep it."""
	_require_team()
	module = _module_param(module)
	if nav_class not in NAV_CLASSES:
		frappe.throw(_("Choose a puesto to arrange."))
	layouts = _team_layouts(module)
	clean = _clean_layout(layout, module) if layout else None
	if clean and any(clean.values()):
		layouts[nav_class] = clean
	else:
		layouts.pop(nav_class, None)
	_set_team_layouts(module, layouts)
	bump_boot_cache()
	return _team_answer(module, layouts)


@frappe.whitelist(methods=["POST"])
def reset_team_layouts(module: str | None = None):
	"""Every class back to the suggested layout (the bar, or one module's sections)."""
	_require_team()
	module = _module_param(module)
	_set_team_layouts(module, {})
	bump_boot_cache()
	return _team_answer(module, {})


@frappe.whitelist(methods=["POST"])
def save_rail(state: str):
	"""The user's own desktop rail width: «expanded» (names) or «collapsed» (icons)."""
	_signed_in()
	if state not in RAIL_STATES:
		frappe.throw(_("Choose whether the sidebar shows the app names or only their icons."))
	frappe.defaults.set_user_default(RAIL_DEFAULT, state)
	bump_boot_cache(frappe.session.user)
	return state


@frappe.whitelist(methods=["POST"])
def set_operation_tier(tier: str) -> dict:
	"""Switch the tenant's operational tier in 1 tap (owner/admin only; reversible, zero data loss)."""
	_signed_in()
	if not _may_change_operation_tier():
		frappe.throw(_("Only the owner can change the operation level."), frappe.PermissionError)
	try:
		normalized = normalize_tier(tier)
	except ValueError:
		normalized = None
	if not normalized:
		frappe.throw(_("Choose a valid operation level."))
	saved = normalized
	if "doco" in frappe.get_installed_apps():
		try:
			from doco.erp_experience.operation_tiers import set_operation_tier as doco_set_tier

			saved = doco_set_tier(normalized)
		except ImportError:
			frappe.defaults.set_global_default(OPERATION_TIER_DEFAULT, normalized)
	else:
		frappe.defaults.set_global_default(OPERATION_TIER_DEFAULT, normalized)
	bump_boot_cache()
	return {"operation_tier": saved}


@frappe.whitelist(methods=["POST"])
def set_accountant_lens(enabled: int | bool | str) -> dict:
	"""Toggle the current user's Accountant Lens in 1 tap (works on any operational tier)."""
	_signed_in()
	try:
		value = parse_bool_preference(enabled)
	except ValueError:
		value = None
	if value is None:
		frappe.throw(_("Choose whether Accountant View is on or off."))
	frappe.defaults.set_user_default(ACCOUNTANT_LENS_DEFAULT, "1" if value else "0")
	bump_boot_cache(frappe.session.user)
	return {"accountant_lens": value}


def _ventas_count():
	# doco_marketing owns the conversations; the count is the «Responder» queue.
	if "doco_marketing" not in frappe.get_installed_apps():
		return None
	from crm.api import check_app_permission

	if not check_app_permission():
		return None
	from doco_marketing.api import shell as marketing_shell

	if hasattr(marketing_shell, "unread_messages_count"):
		return {"count": int(marketing_shell.unread_messages_count() or 0), "urgent": False}
	return {"count": int(marketing_shell.get_badge_counts().get("unread_messages") or 0), "urgent": False}


def _count_value(raw) -> int:
	if isinstance(raw, dict):
		return int(raw.get("value") or 0)
	return int(raw or 0)


def _pendientes_count():
	if "doco" not in frappe.get_installed_apps():
		return None
	try:
		from doco.pendientes.api import counts
	except ImportError:
		return None
	found = counts() or {}
	overdue = _count_value(found.get("overdue"))
	return {"count": overdue + _count_value(found.get("today")), "urgent": overdue > 0}


_RAIL_COUNTS = (("ventas", _ventas_count), ("pendientes", _pendientes_count))


def _app_counts():
	"""The other apps' badges on the rail, from their hooks, keyed by the rail place they count for (a sibling app or a module): `muelle_rail_counts = {"taller": "taller.shell.rail_count"}`."""
	hooks = frappe.get_hooks("muelle_rail_counts") or {}
	return tuple(
		(key, lambda path=path: frappe.get_attr(path)())
		for key, paths in hooks.items()
		for path in dict.fromkeys(paths or ())
	)


@frappe.whitelist()
def rail_counts():
	"""What waits in each module, for the desktop rail's badges (like the unread count beside a chat): {module key: {count, urgent}}."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	user = frappe.session.user
	cache_key = (
		f"crm:shell:rail_counts:v1:{scope_hash(user)}:{read_cache.generation(RAIL_COUNTS_GEN_KEY, user)}"
	)
	cached = read_cache.read(cache_key, user)
	if cached is not None:
		return cached
	answer = {}
	for key, read in (*_RAIL_COUNTS, *_app_counts()):
		try:
			found = read()
			if found and int(found.get("count") or 0) > 0:
				mine = answer.setdefault(key, {"count": 0, "urgent": False})
				mine["count"] += int(found["count"])
				mine["urgent"] = mine["urgent"] or bool(found.get("urgent"))
		except frappe.PermissionError:
			frappe.clear_last_message()
		except Exception:
			frappe.logger("crm.shell").exception(f"rail count {key} failed")
			frappe.clear_last_message()
	read_cache.keep(cache_key, user, answer, RAIL_COUNTS_CACHE_TTL)
	return answer


POS_SHIFT = "POS Opening Shift"
# A shift still open this long, and opened on an earlier day, was left open: a
# late close (a shop open past midnight) is not.
CAJA_LEFT_OPEN_HOURS = 16


def _caja_left_open():
	"""The worker's own POS shift opened on an earlier day and still open, or None."""
	if not frappe.db.table_exists(POS_SHIFT):
		return None
	import datetime

	from frappe.utils import get_datetime, now_datetime

	now = now_datetime()
	rows = frappe.get_all(
		POS_SHIFT,
		filters={"user": frappe.session.user, "status": "Open", "docstatus": 1},
		fields=["name", "pos_profile", "period_start_date"],
		order_by="period_start_date asc",
		limit=5,
	)
	for row in rows:
		start = get_datetime(row.period_start_date) if row.period_start_date else None
		if (
			start
			and start.date() < now.date()
			and now - start >= datetime.timedelta(hours=CAJA_LEFT_OPEN_HOURS)
		):
			return {"name": row.name, "pos_profile": row.pos_profile, "since": str(start)}
	return None


@frappe.whitelist()
def bar_status():
	"""What the desktop top bar says about the worker's own things, only while one is off: `caja`, the POS shift they left open from an earlier day ({name, pos_profile, since})."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	try:
		caja = _caja_left_open()
	except Exception:
		frappe.logger("crm.shell").exception("bar status caja failed")
		frappe.clear_last_message()
		caja = None
	return {"caja": caja}


RECENT_LIMIT = 8


@frappe.whitelist(methods=["POST"])
def resolve_recent(records: str | list):
	"""Titles for the palette's recent Contactos records and Ventas deals the user may still read."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	if isinstance(records, str):
		records = json.loads(records or "[]")
	if not isinstance(records, list):
		return []
	enabled = {
		key: bool((_entry(key, provider) or {}).get("enabled"))
		for key, provider in (("contactos", _contactos), ("ventas", _ventas))
	}
	if not any(enabled.values()):
		return []
	access = None
	if enabled["contactos"]:
		from doco.contactos import access

	rows = []
	for record in records[:RECENT_LIMIT]:
		source = record.get("source") if isinstance(record, dict) else None
		name = record.get("name") if isinstance(record, dict) else None
		if not isinstance(source, str) or not isinstance(name, str):
			continue
		if source == "deal":
			if enabled["ventas"]:
				row = _recent_deal(name)
				if row:
					rows.append(row)
			continue
		doctype = access.SOURCES.get(source) if access else None
		if not doctype or not access.available(doctype):
			continue
		if not frappe.db.exists(doctype, name):
			continue
		doc = frappe.get_doc(doctype, name)
		if not doc.has_permission("read"):
			continue
		rows.append({"source": source, "name": name, "title": access.title(doc)})
	return rows


def _recent_deal(name):
	if not frappe.db.exists("CRM Deal", name):
		return None
	doc = frappe.get_doc("CRM Deal", name)
	if not doc.has_permission("read"):
		return None
	from crm.api.palette import deal_title

	# Same title as the palette's deal search, so a recent reads like the hit.
	return {"source": "deal", "name": name, "title": deal_title(doc)}


@frappe.whitelist(methods=["POST"])
def resolve_documents(records: str | list):
	"""Titles for the palette's recent Documentos records the user may still read (E7)."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	if isinstance(records, str):
		records = json.loads(records or "[]")
	if not isinstance(records, list):
		return []
	from crm.api import documentos

	blocked = documentos._blocked_modules()
	rows = []
	for record in records[:RECENT_LIMIT]:
		doctype = record.get("doctype") if isinstance(record, dict) else None
		name = record.get("name") if isinstance(record, dict) else None
		if not isinstance(doctype, str) or not isinstance(name, str):
			continue
		if not documentos.readable(doctype, blocked) or not frappe.db.exists(doctype, name):
			continue
		doc = frappe.get_doc(doctype, name)
		if not doc.has_permission("read"):
			continue
		row = documentos._row(doc, documentos._display(doc.meta))
		row["doctype"] = doctype
		rows.append(row)
	return rows


# ── E7: the palette reaches what Desk reaches (reports, workspaces, forms, pages) ─

DESK_REACH_TTL = 300
DESK_REACH_LIMIT = {"reports": 20, "workspaces": 40}
# Every set the reach caches per user (forget_desk_reach drops them all).
DESK_REACH_KINDS = ("reports", "workspaces", "desk_types", "pages", "dashboards")
# Desk pages no row can open: they need a route argument, or setup already ran.
DESK_PAGES_SKIPPED = frozenset({"print", "dashboard-view", "setup-wizard"})


def _desk_term(search):
	return frappe.utils.cstr(search).strip()[:120]


def _desk_matches(term, *values):
	return not term or buscar.matches(term, *(str(value) for value in values if value))


def _desk_slug(name):
	# Desk's router.slug: lower case, spaces to hyphens.
	return str(name).lower().replace(" ", "-")


def _desk_blocked():
	user = frappe.session.user
	if user == "Administrator":
		return set()
	return set(frappe.get_cached_doc("User", user).get_blocked_modules())


def _desk_cached(kind, build):
	"""Per user, five minutes, re-keyed by scope_hash so a role or permission change shows at once."""
	user = frappe.session.user
	key = f"crm:shell:{kind}:{scope_hash(user)}"
	cached = frappe.cache.get_value(key, user=user)
	if cached:
		return json.loads(cached)
	rows = build()
	frappe.cache.set_value(key, json.dumps(rows, default=str), user=user, expires_in_sec=DESK_REACH_TTL)
	return rows


def forget_desk_reach(user=None):
	"""Tests and fixtures: drop this user's cached Desk reach."""
	user = user or frappe.session.user
	for kind in DESK_REACH_KINDS:
		frappe.cache.delete_value(f"crm:shell:{kind}:{scope_hash(user)}", user=user)


def _report_href(name, info):
	from urllib.parse import quote

	# The awesomebar's routes: a Report Builder report is a view of its list; the rest run as query reports.
	if info.get("report_type") == "Report Builder" and info.get("ref_doctype"):
		return f"/app/{_desk_slug(info['ref_doctype'])}/view/report/{quote(name)}"
	return f"/app/query-report/{quote(name)}"


def _allowed_reports():
	from unidecode import unidecode

	# Desk's own set (roles, Custom Role, disabled = 0, Report read permission), as frappe.boot.user.all_reports.
	allowed = frappe.get_user().get_all_reports() or {}
	if not allowed:
		return []
	blocked = _desk_blocked()
	modules = dict(
		frappe.get_all(
			"Report", filters={"name": ("in", list(allowed))}, fields=["name", "module"], as_list=True
		)
	)
	rows = []
	for name, info in allowed.items():
		if modules.get(name) in blocked:
			continue
		ref = info.get("ref_doctype")
		if ref and not frappe.has_permission(ref, "read"):
			continue
		rows.append(
			{
				"name": name,
				"title": _(name),
				"report_type": info.get("report_type"),
				"ref_doctype": ref,
				"ref_label": _(ref) if ref else "",
				"href": _report_href(name, info),
			}
		)
	rows.sort(key=lambda row: unidecode(row["title"].lower()))
	return rows


@frappe.whitelist()
def reports(search: str | None = None):
	"""Palette «Reportes»: the reports this worker may run, as Desk lists them, by Spanish title or English name, each with the Desk URL that runs it."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	term = _desk_term(search)
	rows = _desk_cached("reports", _allowed_reports)
	# The palette shows a few rows per group: a report named by the term («Kárdex de inventario»
	# for «kardex») comes before the many that only report on that DocType.
	named = [row for row in rows if _desk_matches(term, row["title"], row["name"])]
	about = [row for row in rows if row not in named and term and _desk_matches(term, row["ref_label"])]
	return (named + about)[: DESK_REACH_LIMIT["reports"]]


def _allowed_workspaces():
	from frappe.desk.desktop import get_workspaces

	blocked = _desk_blocked()
	rows = []
	# Desk's own sidebar set: public pages this user's roles reach plus their private pages.
	for page in get_workspaces().get("pages") or []:
		if page.get("is_hidden") or page.get("type") in ("Link", "URL"):
			continue
		if page.get("module") in blocked or page.get("title") == "Welcome Workspace":
			continue
		name = page.get("name")
		slug = _desk_slug(name)
		rows.append(
			{
				"name": name,
				"title": page.get("title") or name,
				"label": page.get("label") or _(name),
				"public": bool(page.get("public")),
				"href": f"/app/{slug}" if page.get("public") else f"/app/private/{slug}",
			}
		)
	return rows


@frappe.whitelist()
def workspaces(search: str | None = None):
	"""Palette «Desk»: the Desk workspaces this worker sees, by label, as Desk links."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	term = _desk_term(search)
	rows = _desk_cached("workspaces", _allowed_workspaces)
	return [row for row in rows if _desk_matches(term, row["label"], row["title"], row["name"])][
		: DESK_REACH_LIMIT["workspaces"]
	]


def _allowed_desk_types():
	"""The types this worker reads that only Desk opens, as the awesomebar offers them: a single's form (Books Assistant Settings, Stock Settings), a tree (Warehouse, Item Group) and a virtual type's list (RQ Job)."""
	from unidecode import unidecode

	readable = set(frappe.get_user().get_can_read())
	if not readable:
		return []
	blocked = _desk_blocked()
	rows = []
	for row in frappe.get_all(
		"DocType",
		filters={"istable": 0},
		or_filters={"issingle": 1, "is_tree": 1, "is_virtual": 1},
		fields=["name", "module", "issingle", "is_tree"],
	):
		if row.name not in readable or row.module in blocked:
			continue
		kind = "single" if row.issingle else "tree" if row.is_tree else "list"
		slug = _desk_slug(row.name)
		rows.append(
			{
				"doctype": row.name,
				"label": _(row.name),
				"module": _(row.module),
				"kind": kind,
				"href": f"/app/{slug}/view/tree" if kind == "tree" else f"/app/{slug}",
			}
		)
	rows.sort(key=lambda row: unidecode(row["label"].lower()))
	return rows


def _allowed_pages():
	"""Desk pages (Role Permissions Manager, Print Format Builder), as frappe.boot.page_info lists them for this worker."""
	from urllib.parse import quote

	from frappe.desk.desk_views import DeskViews
	from unidecode import unidecode

	allowed = DeskViews.get_allowed_pages() or {}
	if not allowed:
		return []
	blocked = _desk_blocked()
	modules = dict(
		frappe.get_all(
			"Page", filters={"name": ("in", list(allowed))}, fields=["name", "module"], as_list=True
		)
	)
	rows = []
	for name, info in allowed.items():
		title = info.get("title")
		if not title or name in DESK_PAGES_SKIPPED or modules.get(name) in blocked:
			continue
		rows.append({"name": name, "title": title, "label": _(title), "href": f"/app/{quote(name)}"})
	rows.sort(key=lambda row: (unidecode(row["label"].lower()), row["name"]))
	return rows


def _allowed_dashboards():
	"""Desk dashboards with a chart or a card this worker may see, as frappe.boot.dashboards."""
	from urllib.parse import quote

	from frappe.desk.desk_views import DeskViews
	from unidecode import unidecode

	names = [row["name"] for row in DeskViews.get_allowed_dashboards() or []]
	if not names:
		return []
	blocked = _desk_blocked()
	modules = dict(
		frappe.get_all("Dashboard", filters={"name": ("in", names)}, fields=["name", "module"], as_list=True)
	)
	rows = [
		{"name": name, "label": _(name), "href": f"/app/dashboard-view/{quote(name)}"}
		for name in names
		if modules.get(name) not in blocked
	]
	rows.sort(key=lambda row: unidecode(row["label"].lower()))
	return rows


@frappe.whitelist()
def palette_reach():
	"""The palette's Desk reach in one read: every report this worker may run, the Desk workspaces, pages and dashboards they see, every list they read and every form, tree or list only Desk opens."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	from crm.api import documentos

	return {
		"reports": _desk_cached("reports", _allowed_reports),
		"workspaces": _desk_cached("workspaces", _allowed_workspaces),
		"lists": documentos.listable_doctypes(),
		"desk_types": _desk_cached("desk_types", _allowed_desk_types),
		"pages": _desk_cached("pages", _allowed_pages),
		"dashboards": _desk_cached("dashboards", _allowed_dashboards),
		# never kept here: a record that changes hands takes its tags along
		"tags": _known_tags(),
	}


def _known_tags():
	"""The tags «#» offers: the ones on a record this worker may read."""
	from crm.permissions.tags import readable_tags

	return sorted(readable_tags()[:TAGS_LIMIT])


# The palette draws five records per provider; a few more are read so unreadable ones can drop out.
PALETTE_RECORDS = 8
PALETTE_TITLE = 140
TAGS_LIMIT = 500
# Types whose records another palette provider already finds (Contactos, Ventas, Productos and
# crm.api.documentos.search): the search below leaves them out, or every hit would show twice.
SEARCHED_ELSEWHERE = frozenset(
	{
		"Contact",
		"Customer",
		"Supplier",
		"CRM Organization",
		"Lead",
		"CRM Lead",
		"Address",
		"CRM Deal",
		"Item",
		"Item Price",
		"Serial No",
		"Batch",
		"Stock Entry",
		"Stock Reconciliation",
	}
)


def _palette_rows(records):
	"""Rows for (doctype, name) pairs the worker may read, as resolve_documents builds them, each with its type's label; the rest are left out."""
	from crm.api import documentos

	blocked = documentos._blocked_modules()
	rows, seen = [], set()
	for doctype, name in records:
		if len(rows) >= PALETTE_RECORDS:
			break
		if (doctype, name) in seen or not documentos.readable(doctype, blocked):
			continue
		seen.add((doctype, name))
		if not frappe.db.exists(doctype, name):
			continue
		doc = frappe.get_doc(doctype, name)
		if not doc.has_permission("read"):
			continue
		row = documentos._row(doc, documentos._display(doc.meta))
		row.pop("fields", None)
		# A task's title is its rich-text description: one plain line of it.
		row["title"] = " ".join(frappe.utils.strip_html(frappe.utils.cstr(row["title"])).split())[
			:PALETTE_TITLE
		]
		row["doctype"] = doctype
		row["label"] = _(doctype)
		rows.append(row)
	return rows


@frappe.whitelist()
def tagged(tag: str | None = None):
	"""Palette «#etiqueta»: the documents that carry a tag and that this worker may read, as the awesomebar's tag search lists them."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	from crm.permissions.tags import tagged_records

	tag = frappe.utils.cstr(tag).strip().lstrip("#").strip()[:140]
	if not tag:
		return []
	return _palette_rows(tagged_records(tag, PALETTE_RECORDS * 4))


def _fulltext_term(text):
	"""Every word of the term as a required prefix for MariaDB's boolean full-text search."""
	import re

	words = [word for word in re.findall(r"\w+", frappe.utils.cstr(text)[:80]) if len(word) >= 3]
	return "* +".join(words[:6])


@frappe.whitelist()
def search_records(q: str | None = None):
	"""Palette «Registros» of every other type: what the awesomebar's «Search for X» finds in Frappe's global search index (an employee, a task, a project, a warehouse), for the types the site lists in Global Search Settings, minus the ones a palette provider already searches."""
	if frappe.session.user == "Guest":
		frappe.throw(_("Sign in to open Muelle."), frappe.AuthenticationError)
	from frappe.desk.doctype.global_search_settings.global_search_settings import (
		get_doctypes_for_global_search,
	)

	from crm.api import documentos

	term = _fulltext_term(q)
	if not term:
		return []
	allowed = set(get_doctypes_for_global_search()) & set(
		frappe.get_user().get_can_read()
	) - SEARCHED_ELSEWHERE - set(documentos.DOCUMENTOS_DOCTYPES)
	if not allowed:
		return []
	return _palette_rows(_index_hits(term, sorted(allowed)))


def _index_hits(term, doctypes):
	"""(doctype, name) of the global search index's best matches for the term among the types."""
	from frappe.query_builder.functions import Match

	index = frappe.qb.Table("__global_search")
	rank = Match(index.content).Against(term)
	found = (
		frappe.qb.from_(index)
		.select(index.doctype, index.name, rank.as_("rank"))
		.where(rank)
		.where(index.doctype.isin(doctypes))
		.orderby("rank", order=frappe.qb.desc)
		.limit(PALETTE_RECORDS * 4)
		.run(as_dict=True)
	)
	return [(row.doctype, row.name) for row in found]
