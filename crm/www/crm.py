# Copyright (c) 2022, Frappe Technologies Pvt. Ltd. and Contributors
# GNU GPLv3 License. See license.txt

import json
import os
import re
from pathlib import Path
from urllib.parse import quote

import frappe
from frappe import _, get_installed_apps
from frappe.translate import get_translated_doctypes
from frappe.utils import cint, get_system_timezone
from frappe.utils.telemetry import capture
from werkzeug.http import generate_etag
from werkzeug.wrappers import Response

from crm.tenant_locale import country_code

no_cache = 1


def get_context():
	path = frappe.local.request.environ.get("RAW_URI") or frappe.local.request.full_path.rstrip("?")
	neutral, module = _gate(path)
	context = frappe._dict()
	context.boot = get_boot(neutral=neutral, module=module)
	context.translations_version = _translations_version()
	context.translations_query, context.translations_full_query = _translations_queries(
		path, context.translations_version
	)
	context.preload_chunks = _preload_chunks(module if neutral else "ventas", path)
	hoy_page = neutral and module == "hoy" and frappe.session.user != "Guest"
	carried = context.boot.get("muelle_hoy_boot")
	context.prefetch_hoy = bool(hoy_page and not carried)
	# «Continuar» is its own read: it starts with the day's, unless the HTML carries it.
	context.prefetch_hoy_continuar = bool(hoy_page and "continuar" not in (carried or {}))
	if frappe.session.user != "Guest" and not neutral:
		capture("active_site", "crm")
	return context


def _gate(path):
	"""Which boot this path gets, or a redirect to where this worker can continue."""
	from crm.agenda_routes import is_agenda_path
	from crm.api import check_app_permission
	from crm.api.agenda import check_agenda_permission
	from crm.api.archivos import check_archivos_permission
	from crm.api.avisos import check_avisos_permission
	from crm.api.bancos import check_bancos_permission
	from crm.api.cobranza import check_cobranza_permission
	from crm.api.compras import check_compras_permission
	from crm.api.contactos import check_contactos_permission, is_contactos_path
	from crm.api.cuenta import check_cuenta_permission, check_perfil_permission, cuenta_available
	from crm.api.documentos import check_documentos_permission, check_inventario_permission
	from crm.api.encuestas import check_encuestas_permission
	from crm.api.equipo import check_equipo_permission
	from crm.api.garantias import check_garantias_permission
	from crm.api.gastos import check_gastos_permission
	from crm.api.hoy import check_hoy_permission, root_landing
	from crm.api.manual import check_manual_permission
	from crm.api.pendientes import check_pendientes_permission
	from crm.api.productos import check_productos_permission
	from crm.api.resultados import check_resultados_permission
	from crm.api.shell import first_module
	from crm.archivos_routes import is_archivos_path
	from crm.avisos_routes import is_avisos_path
	from crm.bancos_routes import is_bancos_path
	from crm.cobranza_routes import is_cobranza_path
	from crm.compras_routes import is_compras_path
	from crm.contactos_routes import is_contactos_recovery_path
	from crm.cuenta_routes import is_cuenta_path, is_perfil_path
	from crm.documentos_routes import is_documentos_path, is_inventario_path
	from crm.encuestas_routes import is_encuestas_path
	from crm.equipo_routes import is_equipo_path
	from crm.garantias_routes import is_garantias_path
	from crm.gastos_routes import is_gastos_path
	from crm.hoy_routes import is_hoy_path
	from crm.manual_routes import is_manual_path
	from crm.negocio_routes import is_negocio_path
	from crm.pendientes_routes import is_pendientes_path, is_shell_root
	from crm.productos_routes import is_productos_path
	from crm.recibido_routes import is_recibido_path, without_foreign_key
	from crm.resultados_routes import is_resultados_path

	recovery = is_contactos_recovery_path(path)
	hoy = is_hoy_path(path)
	pendientes = is_pendientes_path(path)
	agenda = is_agenda_path(path)
	cobranza = is_cobranza_path(path)
	compras = is_compras_path(path)
	gastos = is_gastos_path(path)
	resultados = is_resultados_path(path)
	garantias = is_garantias_path(path)
	productos = is_productos_path(path)
	encuestas = is_encuestas_path(path)
	equipo = is_equipo_path(path)
	manual = is_manual_path(path)
	avisos = is_avisos_path(path)
	archivos = is_archivos_path(path)
	documentos = is_documentos_path(path)
	inventario = is_inventario_path(path)
	bancos = is_bancos_path(path)
	cuenta = is_cuenta_path(path)
	perfil = is_perfil_path(path)
	recibido = is_recibido_path(path)
	negocio = is_negocio_path(path)
	neutral = (
		recovery
		or hoy
		or pendientes
		or agenda
		or cobranza
		or compras
		or gastos
		or resultados
		or garantias
		or productos
		or encuestas
		or equipo
		or manual
		or avisos
		or archivos
		or documentos
		or inventario
		or bancos
		or cuenta
		or perfil
		or recibido
		or negocio
		or is_contactos_path(path)
	)
	if recibido:
		# Before the sign-in, so its redirect never carries a key another site planted.
		own = without_foreign_key(path, frappe.get_request_header("Sec-Fetch-Site"))
		if own:
			frappe.local.flags.redirect_location = own
			raise frappe.Redirect
	if frappe.session.user == "Guest":
		frappe.local.flags.redirect_location = "/login?redirect-to=" + quote(path, safe="")
		raise frappe.Redirect
	if is_shell_root(path):
		# The installed app (and a bare /crm) opens the worker's own choice, the
		# app their puesto works in, or Hoy; the Ventas root stays for a Ventas choice.
		landing = root_landing()
		if landing:
			frappe.local.flags.redirect_location = landing
			raise frappe.Redirect
	if hoy:
		allowed = check_hoy_permission()
	elif pendientes:
		allowed = check_pendientes_permission()
	elif agenda:
		# Work accounts without Event access still get the shell's guard page (reason,
		# Pedir acceso, Reintentar); the boot itself carries no agenda data.
		allowed = (
			check_agenda_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif cobranza:
		# A work account without Cobranza still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no receivables data.
		allowed = (
			check_cobranza_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif compras:
		# A work account without Compras still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no purchase data.
		allowed = (
			check_compras_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif gastos:
		# A work account without Gastos still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no bill data.
		allowed = (
			check_gastos_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif resultados:
		# A work account without Resultados still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no numbers.
		allowed = (
			check_resultados_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif garantias:
		# A work account without Garantías still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no claim data.
		allowed = (
			check_garantias_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif productos:
		# A work account without Productos still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no product data.
		allowed = (
			check_productos_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif encuestas:
		# A work account without Encuestas still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no customer answers.
		allowed = (
			check_encuestas_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif equipo:
		# A work account outside the owner and managers still gets its guard page
		# (reason, Pedir acceso, Reintentar) from the shell; the boot carries no team data.
		allowed = (
			check_equipo_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif manual:
		# A work account the manual refuses still gets its guard page (reason, Pedir
		# acceso, Reintentar) from the shell; the boot carries no article.
		allowed = (
			check_manual_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif avisos:
		allowed = check_avisos_permission()
	elif archivos:
		# A work account without Archivos still gets its guard page (reason, Pedir acceso,
		# Reintentar) from the shell; the boot carries no evidence.
		allowed = (
			check_archivos_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif documentos:
		# A work account that reads none of these documents still gets its guard page
		# (reason, Pedir acceso, Reintentar) from the shell; the boot carries no document.
		allowed = (
			check_documentos_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif inventario:
		allowed = (
			check_inventario_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif bancos:
		# A work account without Bancos still gets its guard page (reason, Pedir acceso,
		# Reintentar) from the shell; the boot carries no account or balance.
		allowed = (
			check_bancos_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif cuenta:
		# Without doco the site has no plan to show: the page does not exist here.
		if not cuenta_available():
			raise frappe.DoesNotExistError(_("Page not found"))
		# The owner or a «Mi Plan» delegate opens it with or without Ventas; another work
		# account gets the page's own guard (who to ask, Reintentar) and no plan data.
		allowed = (
			check_cuenta_permission()
			or frappe.get_cached_value("User", frappe.session.user, "user_type") == "System User"
		)
	elif perfil:
		# Every staff account edits its own profile; the page reads only its own User. A
		# storefront customer gets the recovery screen, not a shell that cannot boot.
		allowed = check_perfil_permission()
	elif recibido:
		# What came in is on the person's own phone; each place it can go asks its own permission.
		allowed = check_perfil_permission()
	elif negocio:
		# «Ajustes del negocio» and its pages: each one says whom to ask when its own read is refused.
		allowed = check_perfil_permission()
	else:
		allowed = check_contactos_permission() if neutral else check_app_permission()
	if not recovery and not allowed:
		landing = first_module()
		if landing and is_shell_root(path):
			# The installed app (and a bare /crm) opens the first module this worker
			# has; sales access stays a separate grant.
			frappe.local.flags.redirect_location = f"/crm/{landing}"
			raise frappe.Redirect
		if neutral or landing:
			# An authenticated permission-recovery screen exposes no module data; a
			# worker refused one module gets its request/return actions instead of
			# Frappe's dead-end «No permitido» page.
			frappe.local.flags.redirect_location = "/crm/not-permitted?intended=" + quote(path[4:], safe="")
			raise frappe.Redirect
		frappe.throw(
			_("You do not have permission to open this app. Ask your manager for access."),
			frappe.PermissionError,
		)
	for key, matched in (
		("hoy", hoy),
		("pendientes", pendientes),
		("agenda", agenda),
		("cobranza", cobranza),
		("compras", compras),
		("gastos", gastos),
		("resultados", resultados),
		("garantias", garantias),
		("productos", productos),
		("encuestas", encuestas),
		("equipo", equipo),
		("manual", manual),
		("avisos", avisos),
		("archivos", archivos),
		("documentos", documentos),
		("inventario", inventario),
		("bancos", bancos),
		("cuenta", cuenta),
		("perfil", perfil),
		("recibido", recibido),
		("negocio", negocio),
	):
		if matched:
			return neutral, key
	return neutral, "contactos"


@frappe.whitelist(methods=["POST"], allow_guest=True)
def get_context_for_dev():
	if not frappe.conf.developer_mode:
		frappe.throw(_("This method is only meant for developer mode"))
	return get_boot()


@frappe.whitelist(methods=["POST"])
def get_shell_context_for_dev(path: str = "/crm"):
	"""Path-aware development boot for signed-in users (Contactos gets the neutral boot)."""
	if not frappe.conf.developer_mode:
		frappe.throw(_("This method is only meant for developer mode"))
	from crm.agenda_routes import is_agenda_path
	from crm.api import check_app_permission
	from crm.api.contactos import check_contactos_permission, is_contactos_path
	from crm.archivos_routes import is_archivos_path
	from crm.avisos_routes import is_avisos_path
	from crm.bancos_routes import is_bancos_path
	from crm.cobranza_routes import is_cobranza_path
	from crm.compras_routes import is_compras_path
	from crm.contactos_routes import is_contactos_recovery_path
	from crm.cuenta_routes import is_cuenta_path, is_perfil_path
	from crm.documentos_routes import is_documentos_path, is_inventario_path
	from crm.encuestas_routes import is_encuestas_path
	from crm.equipo_routes import is_equipo_path
	from crm.garantias_routes import is_garantias_path
	from crm.gastos_routes import is_gastos_path
	from crm.hoy_routes import is_hoy_path
	from crm.manual_routes import is_manual_path
	from crm.negocio_routes import is_negocio_path
	from crm.pendientes_routes import is_pendientes_path
	from crm.productos_routes import is_productos_path
	from crm.recibido_routes import is_recibido_path
	from crm.resultados_routes import is_resultados_path

	if is_hoy_path(path):
		from crm.api.hoy import check_hoy_permission

		if not check_hoy_permission():
			frappe.throw(_("You do not have permission to open this app."), frappe.PermissionError)
		return get_boot(neutral=True, module="hoy")
	if is_pendientes_path(path):
		from crm.api.pendientes import check_pendientes_permission

		if not check_pendientes_permission():
			frappe.throw(_("You do not have permission to open this app."), frappe.PermissionError)
		return get_boot(neutral=True, module="pendientes")
	if is_agenda_path(path):
		return get_boot(neutral=True, module="agenda")
	if is_cobranza_path(path):
		return get_boot(neutral=True, module="cobranza")
	if is_compras_path(path):
		return get_boot(neutral=True, module="compras")
	if is_gastos_path(path):
		return get_boot(neutral=True, module="gastos")
	if is_resultados_path(path):
		return get_boot(neutral=True, module="resultados")
	if is_garantias_path(path):
		return get_boot(neutral=True, module="garantias")
	if is_productos_path(path):
		return get_boot(neutral=True, module="productos")
	if is_encuestas_path(path):
		return get_boot(neutral=True, module="encuestas")
	if is_equipo_path(path):
		return get_boot(neutral=True, module="equipo")
	if is_archivos_path(path):
		return get_boot(neutral=True, module="archivos")
	if is_manual_path(path):
		return get_boot(neutral=True, module="manual")
	if is_documentos_path(path):
		return get_boot(neutral=True, module="documentos")
	if is_inventario_path(path):
		return get_boot(neutral=True, module="inventario")
	if is_bancos_path(path):
		return get_boot(neutral=True, module="bancos")
	if is_cuenta_path(path):
		from crm.api.cuenta import cuenta_available

		if not cuenta_available():
			frappe.throw(_("Page not found"), frappe.DoesNotExistError)
		return get_boot(neutral=True, module="cuenta")
	if is_perfil_path(path):
		return get_boot(neutral=True, module="perfil")
	if is_recibido_path(path):
		return get_boot(neutral=True, module="recibido")
	if is_negocio_path(path):
		return get_boot(neutral=True, module="negocio")
	if is_avisos_path(path):
		from crm.api.avisos import check_avisos_permission

		if not check_avisos_permission():
			frappe.throw(_("You do not have permission to open this app."), frappe.PermissionError)
		return get_boot(neutral=True, module="avisos")
	recovery = is_contactos_recovery_path(path)
	neutral = recovery or is_contactos_path(path)
	if not recovery and not (check_contactos_permission() if neutral else check_app_permission()):
		frappe.throw(_("You do not have permission to open this app."), frappe.PermissionError)
	return get_boot(neutral=neutral)


def get_boot(neutral=False, module="contactos"):
	boot = frappe._dict(
		{
			"frappe_version": frappe.__version__,
			"installed_apps": list(frappe.get_installed_apps()),
			"default_route": f"/crm/{module}" if neutral else get_default_route(),
			"muelle_module": module if neutral else "ventas",
			"site_name": frappe.local.site,
			"lang": frappe.local.lang,
			# The SPA reads numbers and dates as the shop's country does (utils/tenantFormat.js).
			"country_code": country_code(),
			"socketio_port": frappe.conf.socketio_port,
			"read_only_mode": frappe.flags.read_only,
			"csrf_token": frappe.sessions.get_csrf_token(),
			"setup_complete": cint(frappe.get_system_settings("setup_complete")),
			"sysdefaults": frappe.defaults.get_defaults(),
			"is_demo_site": frappe.conf.get("is_demo_site"),
			"demo_data_created": False if neutral else frappe.db.get_default("crm_demo_data_created") == "1",
			"translated_doctypes": get_translated_doctypes(),
			"timezone": {
				"system": get_system_timezone(),
				"user": frappe.get_cached_value("User", frappe.session.user, "time_zone")
				or get_system_timezone(),
			},
			"state_options": get_state_options(),
			"shell_scope": _shell_scope(),
			# What the shop calls a customer's tax ID (RFC, NIT, RUC…): the deal form's label.
			"tax_id_label": _tax_id_label(),
			# How the shop registers prospects (the Prospectos settings): the forms and pages read it here.
			"prospect_settings": _prospect_settings(),
		}
	)
	if frappe.session.user != "Guest":
		shell_boot = _inline_shell_boot()
		if shell_boot:
			boot["muelle_shell_boot"] = shell_boot
		if neutral and module == "hoy":
			hoy_boot = _inline_hoy_boot()
			if hoy_boot:
				boot["muelle_hoy_boot"] = hoy_boot
	return boot


def _inline_shell_boot():
	from crm.api.shell import boot_for_page

	return boot_for_page()


def _inline_hoy_boot():
	from crm.api.hoy import cached_page

	return cached_page()


_ROUTE_CHUNKS = {
	"hoy": ("Hoy",),
	"pendientes": ("Pendientes",),
	"proyectos": ("Proyectos",),
	"agenda": ("Agenda",),
	"contactos": ("Contactos",),
	"cobranza": ("Cobranza",),
	"compras": ("Compras",),
	"gastos": ("Gastos",),
	"resultados": ("Resultados",),
	"bancos": ("Bancos",),
	"efectivo": ("Efectivo",),
	"productos": ("Productos",),
	"garantias": ("Garantias",),
	"encuestas": ("Encuestas",),
	"equipo": ("Equipo",),
	"archivos": ("Archivos",),
	"manual": ("Manual",),
	"avisos": ("Avisos",),
	"documentos": ("DocumentosHub",),
	"inventario": ("DocumentosHub",),
	"cuenta": ("Cuenta",),
	"perfil": ("Perfil",),
	"recibido": ("Recibido",),
	"ventas": ("CrmRuntime", "VentasFrame"),
}

_VENTAS_SUBROUTE_CHUNKS = (
	("/crm/inbox", "Inbox"),
	("/crm/deals", "DealsView"),
	("/crm/prospectos", "Prospectos"),
	("/crm/dashboard", "Dashboard"),
)

_ALL_PRELOAD_NAMES = (
	"MuelleShell",
	*{name for names in _ROUTE_CHUNKS.values() for name in names},
	"DocumentosSplit",
	*(name for _prefix, name in _VENTAS_SUBROUTE_CHUNKS),
)

_BUILD_FILES_CACHE: dict = {"mtime": None, "chunks": {}}


def _preload_chunks(module: str, path: str = "") -> list[str]:
	"""Modulepreload hints for MuelleShell and the active route chunk(s) so they download in parallel with boot.js."""
	if frappe.session.user == "Guest":
		return []
	try:
		ledger = Path(frappe.get_app_path("crm", "public", "frontend", "build-files.json"))
		mtime = os.path.getmtime(ledger)
	except OSError:
		return []
	if _BUILD_FILES_CACHE["mtime"] != mtime:
		try:
			files = json.loads(ledger.read_text(encoding="utf-8")).get("files") or []
		except (OSError, ValueError):
			return []
		found = {}
		for name in _ALL_PRELOAD_NAMES:
			pat = re.compile(rf"^assets/{name}-[\w-]{{8}}\.js$")
			match = next((f for f in files if pat.match(f)), None)
			if match:
				found[name] = f"/assets/crm/frontend/{match}"
		_BUILD_FILES_CACHE["mtime"] = mtime
		_BUILD_FILES_CACHE["chunks"] = found
	chunks = _BUILD_FILES_CACHE["chunks"]
	wanted = ["MuelleShell"]
	clean_path = (path or "").split("?", 1)[0].split("#", 1)[0].rstrip("/")
	if module in ("documentos", "inventario") and clean_path.count("/") >= 3:
		wanted.append("DocumentosSplit")
	else:
		wanted.extend(_ROUTE_CHUNKS.get(module, ()))
	if module == "ventas":
		for prefix, name in _VENTAS_SUBROUTE_CHUNKS:
			if clean_path == prefix or clean_path.startswith(prefix + "/"):
				wanted.append(name)
				break
	out = []
	for name in wanted:
		href = chunks.get(name)
		if href and href not in out:
			out.append(href)
	return out


def _tax_id_label():
	"""The label this site's Customer gives its tax ID, in the worker's language; empty without ERPNext."""
	if "erpnext" not in frappe.get_installed_apps():
		return ""
	field = frappe.get_meta("Customer").get_field("tax_id")
	return _(field.label) if field and field.label else ""


def _prospect_settings():
	from crm.lead import settings as prospect_settings

	return prospect_settings.get()


@frappe.whitelist(methods=["GET"])
def translations(v: str | None = None, part: str | None = None):
	"""The translations this build uses (crm.shell_dictionary) as a classic script that sets window.translated_messages, or with part=first its small first part, which sets window.translated_messages_first."""
	from crm import shell_dictionary

	current, payload = shell_dictionary.script("first" if part == "first" else "")
	response = Response(payload, mimetype="application/javascript")
	if current and v == current:
		response.headers["Cache-Control"] = "private, max-age=31536000, immutable"
		return response
	response.set_etag(generate_etag(payload))
	response.headers["Cache-Control"] = "private, no-cache"
	return response.make_conditional(frappe.request)


def _translations_version() -> str:
	# An empty version only costs the page the revalidating URL; the page itself still renders.
	from crm import shell_dictionary

	try:
		return shell_dictionary.version()
	except Exception:
		frappe.log_error("crm translations version")
		return ""


# The paths that open the landing route (the router sends / to Hoy): the pages whose first screen
# the first part covers (frontend/scripts/translation-keys.mjs FIRST_ROUTE).
FIRST_ROUTE_PATHS = ("/crm", "/crm/hoy")


def _translations_queries(path: str, version: str) -> tuple[str, str]:
	"""The page's dictionary script query and its data-full query."""
	first = _translations_first_version(path) if version else ""
	if first:
		return f"part=first&v={first}", f"v={version}"
	return f"v={version}", ""


def _translations_first_version(path: str) -> str:
	if (path or "").split("?", 1)[0].split("#", 1)[0].rstrip("/") not in FIRST_ROUTE_PATHS:
		return ""
	from crm import shell_dictionary

	try:
		return shell_dictionary.first_version()
	except Exception:
		frappe.log_error("crm translations first version")
		return ""


def _shell_scope() -> str:
	# The roles+permissions hash the shell keys its saved boot by (crm.api.shell.scope_hash).
	from crm.api.shell import scope_hash

	return scope_hash()


def get_state_options() -> dict[str, list[str]]:
	"""Country -> list of states, so the frontend can render a state dropdown.

	Sourced from India Compliance's own constant when that app is installed, so the
	options stay in sync with the desk. Returns an empty map (state field stays free
	text) on any failure.

	This runs inside ``get_boot``, so it must never raise — a failure here would break
	the whole CRM page load. ``get_installed_apps`` can return `[]` or raise in
	unauthenticated/boot contexts (notably on v15), so the lookup is wrapped defensively.
	"""
	try:
		if "india_compliance" not in get_installed_apps():
			return {}

		from india_compliance.gst_india.constants import INDIAN_STATES

		return {"India": list(INDIAN_STATES)}
	except Exception:
		# Degrade silently to free-text: this runs in boot, so the except branch
		# must not do anything that can itself raise (e.g. logging to a missing dir).
		return {}


def get_default_route():
	return "/crm"
