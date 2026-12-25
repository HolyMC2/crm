"""The SPA's entry gates: which paths each module's neutral boot opens, the server gate of every module that needs doco, and the boots and entries of Mi cuenta / Mi perfil, Ajustes del negocio, Hoy, Pendientes, Gastos, Equipo and the Manual de la tienda."""

import importlib.util
import sys
import types
from pathlib import Path
from unittest import TestCase, skipIf
from unittest.mock import patch

from crm.agenda_routes import is_agenda_path
from crm.archivos_routes import is_archivos_path
from crm.cobranza_routes import is_cobranza_path
from crm.compras_routes import is_compras_path
from crm.contactos_legacy import translate_view
from crm.contactos_routes import is_contactos_path, is_contactos_recovery_path
from crm.cuenta_routes import is_cuenta_path, is_perfil_path
from crm.encuestas_routes import is_encuestas_path
from crm.equipo_routes import is_equipo_path
from crm.garantias_routes import is_garantias_path
from crm.gastos_routes import is_gastos_path
from crm.hoy_routes import is_hoy_path
from crm.manual_routes import is_manual_path
from crm.negocio_routes import is_negocio_path
from crm.pendientes_routes import is_pendientes_path
from crm.productos_routes import is_productos_path
from crm.recibido_routes import is_recibido_path, without_foreign_key

try:
	import frappe

	from crm.api import equipo as equipo_api
	from crm.api import hoy, shell
	from crm.api.archivos import check_archivos_permission
	from crm.api.cobranza import check_cobranza_permission
	from crm.api.compras import check_compras_permission
	from crm.api.contactos import check_contactos_permission
	from crm.api.encuestas import check_encuestas_permission
	from crm.api.equipo import check_equipo_permission
	from crm.api.garantias import check_garantias_permission
	from crm.api.gastos import can_create_bill, check_gastos_permission, get_capabilities
	from crm.api.manual import check_manual_permission
	from crm.api.manual import get_capabilities as get_capabilities_manual_boot
	from crm.api.pendientes import check_pendientes_permission
	from crm.api.productos import check_productos_permission

	HAS_FRAPPE = True
except ImportError:  # bench-free run
	HAS_FRAPPE = False


# Each SPA entry's path predicate: the paths it opens, and the paths it refuses (sales routes,
# lookalike siblings, nested extras, other hosts, backslashes, None).
ENTRY_PATHS = (
	(
		is_agenda_path,
		(
			"/crm/agenda",
			"/crm/agenda/",
			"/crm/agenda?view=week&date=2026-10-05",
			"/crm/calendar",
		),
		(
			"/crm",
			"/crm/deals",
			"/crm/agenda/extra",
			"/crm/calendar/view",
			"//evil.invalid/crm/agenda",
			"https://evil.invalid/crm/agenda",
			"/crm\\agenda",
			None,
		),
	),
	(
		is_archivos_path,
		(
			"/crm/archivos",
			"/crm/archivos/",
			"/crm/archivos?document=DOC-2026-00001",
			"/crm/archivos?target=Purchase%20Invoice%2FPINV-1&return_to=%2Fdesk%2Fpurchase-invoice%2FPINV-1",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/archivos-other",
			"/crm/archivos/extra",
			"//evil.invalid/crm/archivos",
			"https://evil.invalid/crm/archivos",
			"/crm/archivos\\evil",
			None,
		),
	),
	(
		is_cobranza_path,
		(
			"/crm/cobranza",
			"/crm/cobranza/",
			"/crm/cobranza?segment=promesas&company=Doco&q=ana",
			"/crm/cobranza/cliente/Ana%20P%C3%A9rez?company=Doco",
			"/crm/cobranza/cliente/CUST-0001?done=Payment%20Entry%3AACC-PAY-1&return_to=%2Fposapp%2Fpayments",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/cobranza-otra",
			"/crm/cobranza/factura/SINV-1",
			"/crm/cobranza/cliente/1/extra",
			"//evil.invalid/crm/cobranza",
			"https://evil.invalid/crm/cobranza",
			"/crm/cobranza\\evil",
			None,
		),
	),
	(
		is_compras_path,
		(
			"/crm/compras",
			"/crm/compras/",
			"/crm/compras?segment=por-recibir&q=caja",
			"/crm/compras/nueva?return_to=%2Fposapp%2Fpos",
			"/crm/compras/orden/PUR-ORD-2026-00001",
			"/crm/compras/captura/CAP-2026-00001",
			"/crm/compras/surtido",
			"/crm/compras/surtido?pedido=PC-2026-00001",
			"/crm/compras/solicitud/MAT-MR-2026-00003?return_to=%2Fcrm%2Fpendientes",
			"/crm/compras/descuentos?estado=vencido",
			"/crm/compras/descuento/PRLE-0001",
			"/crm/compras/descuento/nuevo?supplier=Tecnomaxx",
			"/crm/compras/envios?estado=desactivado",
			"/crm/compras/envio/Paqueter%C3%ADa%20local",
			"/crm/compras/envio/nuevo",
			"/crm/compras/factura/ACC-PINV-2026-00077?list=%2Fcompras%3Fsegment%3Dpor-facturar",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/compras-otra",
			"/crm/compras/recepcion/PR-1",
			"/crm/compras/orden/1/extra",
			"/crm/compras/surtido/extra",
			"/crm/compras/surtidos",
			"/crm/compras/descuentos/extra",
			"/crm/compras/descuento/PRLE-0001/extra",
			"/crm/compras/descuento",
			"/crm/compras/envios/extra",
			"/crm/compras/envio",
			"//evil.invalid/crm/compras",
			"https://evil.invalid/crm/compras",
			"/crm/compras\\evil",
			None,
		),
	),
	(
		is_contactos_path,
		(
			"/crm/contactos",
			"/crm/contactos/contact/A%2FB",
			"/crm/contactos/importar",
			"/crm/contacts",
			"/crm/contacts/view/list?view=Private",
			"/crm/contacts/ABC",
			"/crm/organizations/view/list",
			"/crm/organizations/ACME",
		),
		(
			"/crm",
			"/crm/leads/X",
			"/crm/deals/X",
			"/crm/contactos-other",
			"/crm/contactos/contact/X/extra",
			"/crm/contactos/importar/extra",
			"//evil.invalid/crm/contactos",
			"https://evil.invalid/crm/contactos",
			"/crm/contacts\\evil",
		),
	),
	(
		is_cuenta_path,
		(
			"/crm/cuenta",
			"/crm/cuenta/",
			"/crm/cuenta?tab=facturacion",
			"/crm/cuenta?activar=1",
			"/crm/cuenta?tab=resumen&activar=1",
		),
		(
			"/crm/perfil",
			"/crm/perfil/",
			"/crm/perfil?seccion=preferencias",
			"/crm",
			"/crm/cuentas",
			"/crm/cuenta/facturas/INV-1",
			"/crm/perfil/otro",
			"/crm/deals/X",
			"//evil.invalid/crm/cuenta",
			"https://evil.invalid/crm/perfil",
			"/crm/cuenta\\evil",
			None,
		),
	),
	(
		is_recibido_path,
		("/crm/recibido", "/crm/recibido/", "/crm/recibido?c=8f0e", "/crm/recibido?falla=leer"),
		(
			"/crm",
			"/crm/recibidos",
			"/crm/recibido/otro",
			"//evil.invalid/crm/recibido",
			"https://evil.invalid/crm/recibido",
			"/crm\\recibido",
			None,
		),
	),
	(
		is_negocio_path,
		(
			"/crm/negocio",
			"/crm/negocio/",
			"/crm/negocio?ajuste=envios.activo",
			"/crm/negocio/envios",
			"/crm/negocio/envios?parte=cajas",
			"/crm/negocio/terminales/",
		),
		(
			"/crm",
			"/crm/negocios",
			"/crm/negocio/envios/extra",
			"/crm/deals/negocio",
			"//evil.invalid/crm/negocio",
			"https://evil.invalid/crm/negocio/envios",
			"/crm\\negocio",
			None,
		),
	),
	(
		is_perfil_path,
		(
			"/crm/perfil",
			"/crm/perfil/",
			"/crm/perfil?seccion=preferencias",
		),
		(
			"/crm/cuenta",
			"/crm/cuenta/",
			"/crm/cuenta?tab=facturacion",
			"/crm/cuenta?activar=1",
			"/crm/cuenta?tab=resumen&activar=1",
			"/crm",
			"/crm/cuentas",
			"/crm/cuenta/facturas/INV-1",
			"/crm/perfil/otro",
			"/crm/deals/X",
			"//evil.invalid/crm/cuenta",
			"https://evil.invalid/crm/perfil",
			"/crm/cuenta\\evil",
			None,
		),
	),
	(
		is_encuestas_path,
		(
			"/crm/encuestas",
			"/crm/encuestas/",
			"/crm/encuestas?view=todas&bucket=detractor&periodo=90&q=ana",
			"/crm/encuestas?view=seguimiento&mine=1",
			"/crm/encuestas/QA-FB-00001",
			"/crm/encuestas/QA-FB-00001?return_to=%2Fcrm%2Fhoy&return_label=Hoy",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/encuestas-otra",
			"/crm/encuestas/QA-FB-1/extra",
			"//evil.invalid/crm/encuestas",
			"https://evil.invalid/crm/encuestas",
			"/crm/encuestas\\evil",
			None,
		),
	),
	(
		is_equipo_path,
		(
			"/crm/equipo",
			"/crm/equipo/",
			"/crm/equipo?segment=por-revisar",
			"/crm/equipo/persona/HR-EMP-00001",
			"/crm/equipo/persona/HR-EMP-00001?request=HR-LAP-2026-00001&list=%2Fequipo",
			"/crm/equipo/vacaciones",
			"/crm/equipo/vacaciones?employee=HR-EMP-00001",
			"/crm/equipo/organigrama",
			"/crm/equipo/organigrama?persona=HR-EMP-00001&puede=cobrar",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/equipo-otro",
			"/crm/equipo/persona",
			"/crm/equipo/persona/X/extra",
			"/crm/equipo/HR-EMP-1",
			"/crm/equipo/organigrama/X",
			"//evil.invalid/crm/equipo",
			"https://evil.invalid/crm/equipo",
			"/crm/equipo\\evil",
			None,
		),
	),
	(
		is_garantias_path,
		(
			"/crm/garantias",
			"/crm/garantias/",
			"/crm/garantias?segment=en-revision&mine=1&q=pantalla",
			"/crm/garantias?create=1&against_doctype=Repair%20Order&against_name=RO-1",
			"/crm/garantias/SER-WRN-2026-00001",
			"/crm/garantias/SER-WRN-2026-00001?return_to=%2Ftaller%2Forders%2FRO-1",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/garantias-otra",
			"/crm/garantias/SER-WRN-1/extra",
			"//evil.invalid/crm/garantias",
			"https://evil.invalid/crm/garantias",
			"/crm/garantias\\evil",
			None,
		),
	),
	(
		is_gastos_path,
		(
			"/crm/gastos",
			"/crm/gastos/",
			"/crm/gastos?segment=por-registrar&q=renta",
			"/crm/gastos?po=PUR-ORD-2026-00001",
			"/crm/gastos/factura/ACC-PINV-2026-00001",
			"/crm/gastos/captura/CAP-2026-00001",
			"/crm/gastos/factura/ACC-PINV-2026-00001?list=%2Fgastos%3Fchip%3Dvencidas",
			"/crm/gastos?segment=empleados&chip=por-aprobar",
			"/crm/gastos/gasto/HR-EXP-2026-00001",
			"/crm/gastos/gasto/HR-EXP-2026-00001?return_to=%2Fcrm%2Fpendientes",
			"/crm/gastos/presupuesto",
			"/crm/gastos/presupuesto?mes=2026-11&linea=compras%3AFundas",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/gastos-otra",
			"/crm/gastos/pago/ACC-PAY-1",
			"/crm/gastos/factura/1/extra",
			"/crm/gastos/gasto/1/extra",
			"/crm/gastos/presupuesto/extra",
			"/crm/gastos/gasto/",
			"//evil.invalid/crm/gastos",
			"https://evil.invalid/crm/gastos",
			"/crm/gastos\\evil",
			None,
		),
	),
	(
		is_hoy_path,
		(
			"/crm/hoy",
			"/crm/hoy/",
			"/crm/hoy?source=pwa",
		),
		(
			"/crm",
			"/crm/hoyx",
			"/crm/hoy/extra",
			"/crm/deals/hoy",
			"https://evil.example/crm/hoy",
			"//evil.example/crm/hoy",
			"/crm\\hoy",
			None,
		),
	),
	(
		is_manual_path,
		(
			"/crm/manual",
			"/crm/manual/",
			"/crm/manual?q=garant&categoria=Caja&vista=borradores",
			"/crm/manual?lugar=garantias.nueva&return_to=%2Fcrm%2Fgarantias",
			"/crm/manual/nuevo",
			"/crm/manual/nuevo?lugar=caja",
			"/crm/manual/a1b2c3d4e5",
			"/crm/manual/a1b2c3d4e5/editar",
			"/crm/manual/a1b2c3d4e5?return_to=%2Fcrm%2Fhoy&return_label=Hoy",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/manual-otro",
			"/crm/manual/a1b2/editar/extra",
			"/crm/manual/a1b2/borrar",
			"//evil.invalid/crm/manual",
			"https://evil.invalid/crm/manual",
			"/crm/manual\\evil",
			None,
		),
	),
	(
		is_pendientes_path,
		(
			"/crm/pendientes",
			"/crm/pendientes/",
			"/crm/pendientes?segment=today&q=cotizaci%C3%B3n",
			"/crm/pendientes/todo/abc123",
			"/crm/pendientes/crm-task/42?return_to=%2Fcrm%2Fcontactos",
			"/crm/tasks",
			"/crm/tasks/view",
			"/crm/tasks/view/kanban?view=VIEW-1",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/pendientes-other",
			"/crm/pendientes/event/1",
			"/crm/pendientes/todo/1/extra",
			"/crm/tasks/1",
			"//evil.invalid/crm/pendientes",
			"https://evil.invalid/crm/pendientes",
			"/crm/pendientes\\evil",
			None,
		),
	),
	(
		is_productos_path,
		(
			"/crm/productos",
			"/crm/productos/",
			"/crm/productos?vista=sin-precio&q=cable&tienda=Tienda%20Centro",
			"/crm/productos/SKU-0001",
			"/crm/productos/A%20B?accion=precio&lista=Venta&return_to=%2Fapp%2Fmuelle-inventario",
		),
		(
			"/crm",
			"/crm/deals/X",
			"/crm/productos-otra",
			"/crm/productos/SKU/extra",
			"//evil.invalid/crm/productos",
			"https://evil.invalid/crm/productos",
			"/crm/productos\\evil",
			None,
		),
	),
)


class TestEntryPaths(TestCase):
	def test_each_entry_opens_its_own_paths_only(self):
		for predicate, opens, refuses in ENTRY_PATHS:
			for path in opens:
				with self.subTest(entry=predicate.__name__, path=path):
					self.assertTrue(predicate(path))
			for path in refuses:
				with self.subTest(entry=predicate.__name__, path=path):
					self.assertFalse(predicate(path))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestDocoGates(TestCase):
	"""The server gate of every module that needs doco."""

	def test_a_guest_never_calls_doco(self):
		for check in (
			check_archivos_permission,
			check_cobranza_permission,
			check_compras_permission,
			check_contactos_permission,
			check_encuestas_permission,
			check_equipo_permission,
			check_garantias_permission,
			check_gastos_permission,
			check_manual_permission,
			check_pendientes_permission,
			check_productos_permission,
		):
			with (
				self.subTest(gate=check.__module__),
				patch.object(frappe, "session", frappe._dict(user="Guest")),
				patch.object(frappe, "get_installed_apps") as apps,
			):
				self.assertFalse(check())
				apps.assert_not_called()

	def test_without_doco_the_module_is_closed(self):
		for check in (
			check_archivos_permission,
			check_cobranza_permission,
			check_compras_permission,
			check_contactos_permission,
			check_encuestas_permission,
			check_equipo_permission,
			check_garantias_permission,
			check_pendientes_permission,
			check_productos_permission,
		):
			with (
				self.subTest(gate=check.__module__),
				patch.object(frappe, "session", frappe._dict(user="clerk@example.invalid")),
				patch.object(frappe, "get_installed_apps", return_value=["crm"]),
			):
				self.assertFalse(check())


class TestArchivosPaths(TestCase):
	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_older_doco_without_bandeja_denies(self):
		import sys

		with (
			patch.object(frappe, "session", frappe._dict(user="clerk@example.invalid")),
			patch.object(frappe, "get_installed_apps", return_value=["crm", "doco"]),
			patch.dict(sys.modules, {"doco.docoutils.documents.bandeja": None}),
		):
			self.assertFalse(check_archivos_permission())


class TestContactosPaths(TestCase):
	def test_recovery_route_is_only_an_exact_local_screen(self):
		self.assertTrue(is_contactos_recovery_path("/crm/not-permitted?intended=%2Fcontactos"))
		for path in ("/crm/not-permitted/extra", "//evil.invalid/crm/not-permitted", "/crm/deals/X"):
			self.assertFalse(is_contactos_recovery_path(path))
		self.assertFalse(is_contactos_path("/crm/not-permitted"))


class TestContactosLegacy(TestCase):
	def test_keeps_source_and_exact_field_semantics(self):
		result = translate_view(
			"contact",
			{"dt": "Contact", "type": "list", "filters": '{"first_name": ["=", "Ana"]}'},
			{"first_name"},
		)
		self.assertEqual(
			result["filters"], {"source": "contact", "native_filters": [["first_name", "=", "Ana"]]}
		)

	def test_rejects_hidden_or_foreign_fields_instead_of_widening(self):
		for view in (
			{"dt": "Customer"},
			{"dt": "Contact", "filters": {"secret": "x"}},
			{"dt": "Contact", "type": "kanban"},
			{"dt": "Contact", "filters": "invalid"},
		):
			self.assertFalse(translate_view("contact", view, {"first_name"})["supported"])


CUENTA = Path(__file__).resolve().parents[1] / "api" / "cuenta.py"


# Who the shell boots for: staff accounts. A storefront customer is a Website User.
USER_TYPES = {"website@example.test": "Website User"}


class StubFrappe(types.ModuleType):
	def __init__(self, apps, user="owner@example.test"):
		super().__init__("frappe")
		self.apps = apps
		self.session = types.SimpleNamespace(user=user)
		self.logged = []

	def get_installed_apps(self):
		return list(self.apps)

	def get_cached_value(self, doctype, name, field):
		assert (doctype, field) == ("User", "user_type")
		return USER_TYPES.get(name, "System User")

	def logger(self, name):
		return types.SimpleNamespace(exception=lambda message: self.logged.append(message))


def stub_doco(roles, plan=None, fail=False, linked=True, legacy=False):
	"""doco.docoutils.plan_state with the role rule doco ships (PANEL_ROLES); `legacy` is a doco that does not answer `available` yet."""
	module = types.ModuleType("doco.docoutils.plan_state")

	def can_open_plan(user):
		return user == "Administrator" or bool(set(roles.get(user, ())) & {"System Manager", "Mi Plan"})

	def shell_account(user):
		if fail:
			raise RuntimeError("cache down")
		allowed = linked and can_open_plan(user)
		answer = {"cuenta": allowed, "plan": plan if allowed else None}
		return answer if legacy else {**answer, "available": linked}

	module.can_open_plan = can_open_plan
	module.shell_account = shell_account
	doco = types.ModuleType("doco")
	doco.__path__ = []
	docoutils = types.ModuleType("doco.docoutils")
	docoutils.__path__ = []
	docoutils.plan_state = module
	return {"doco": doco, "doco.docoutils": docoutils, "doco.docoutils.plan_state": module}


def older_doco():
	"""A doco from before plan_state: the package imports, the module does not, even when the bench's real doco (or an earlier test) already imported it in this process."""
	doco = types.ModuleType("doco")
	doco.__path__ = []
	docoutils = types.ModuleType("doco.docoutils")
	docoutils.__path__ = []
	return {"doco": doco, "doco.docoutils": docoutils, "doco.docoutils.plan_state": None}


def load_cuenta(frappe_stub, doco_modules):
	modules = {"frappe": frappe_stub, **doco_modules}
	with patch.dict(sys.modules, modules):
		spec = importlib.util.spec_from_file_location("crm_api_cuenta_under_test", CUENTA)
		module = importlib.util.module_from_spec(spec)
		spec.loader.exec_module(module)
	return module, modules


ROLES = {
	"owner@example.test": ["System Manager"],
	"books@example.test": ["Mi Plan"],
	"cashier@example.test": ["POS User", "Employee"],
}


class TestAccountPermissions(TestCase):
	def check(self, user, apps=("frappe", "crm", "doco"), doco=None, method="check_cuenta_permission"):
		stub = StubFrappe(apps, user)
		module, modules = load_cuenta(stub, stub_doco(ROLES) if doco is None else doco)
		with patch.dict(sys.modules, modules):
			return getattr(module, method)()

	def test_owner_and_mi_plan_delegate_open_cuenta_without_ventas(self):
		self.assertTrue(self.check("owner@example.test"))
		self.assertTrue(self.check("books@example.test"))
		self.assertTrue(self.check("Administrator"))

	def test_cashier_and_guest_do_not(self):
		self.assertFalse(self.check("cashier@example.test"))
		self.assertFalse(self.check("Guest"))

	def test_without_doco_there_is_no_cuenta(self):
		self.assertFalse(self.check("owner@example.test", apps=("frappe", "crm")))
		# Installed but older (no plan_state): still no account to open.
		self.assertFalse(self.check("owner@example.test", doco=older_doco()))

	def test_perfil_for_every_staff_account(self):
		for user in ("owner@example.test", "books@example.test", "cashier@example.test"):
			with self.subTest(user=user):
				self.assertTrue(self.check(user, method="check_perfil_permission"))
		self.assertTrue(self.check("cashier@example.test", apps=("crm",), method="check_perfil_permission"))

	def test_no_perfil_for_a_storefront_customer_or_a_guest(self):
		# The shell boot refuses a Website User (no module opens), so the page would never load.
		self.assertFalse(self.check("website@example.test", method="check_perfil_permission"))
		self.assertFalse(self.check("Guest", method="check_perfil_permission"))


PLAN = {"plan": "Pro", "is_trial": True, "trial_days_left": 5, "overdue_count": 0}

CLOSED = {"cuenta": False, "available": False, "plan": None}


class TestAccountBoot(TestCase):
	def account(self, user, apps=("frappe", "crm", "doco"), **doco):
		stub = StubFrappe(apps, user)
		module, modules = load_cuenta(stub, stub_doco(ROLES, plan=PLAN, **doco))
		with patch.dict(sys.modules, modules):
			return module.account(), stub

	def test_owner_gets_the_plan_summary(self):
		answer, _ = self.account("owner@example.test")
		self.assertEqual(answer, {"cuenta": True, "available": True, "plan": PLAN})

	def test_others_get_no_plan_data(self):
		self.assertEqual(
			self.account("cashier@example.test")[0], {"cuenta": False, "available": True, "plan": None}
		)
		self.assertEqual(self.account("Guest")[0], CLOSED)

	def test_a_site_without_a_platform_link_opens_no_account(self):
		# Every relay would refuse there: the doors hide and the page says it has no plan.
		self.assertEqual(self.account("owner@example.test", linked=False)[0], CLOSED)

	def test_a_doco_that_does_not_answer_available_still_opens(self):
		answer, _ = self.account("owner@example.test", legacy=True)
		self.assertEqual(answer, {"cuenta": True, "available": True, "plan": PLAN})

	def test_without_doco_or_on_failure_the_boot_still_answers(self):
		self.assertEqual(self.account("owner@example.test", apps=("crm",))[0], CLOSED)
		answer, stub = self.account("owner@example.test", fail=True)
		self.assertEqual(answer, CLOSED)
		self.assertEqual(stub.logged, ["account boot failed"])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestAccountEntry(TestCase):
	"""The server gate: an owner without Ventas reaches Mi cuenta; anyone reaches Mi perfil."""

	def gate(self, path, cuenta=False, system_user=True, available=True):
		from crm.www import crm as entry

		flags = frappe._dict()
		with (
			patch.object(frappe, "session", frappe._dict(user="clerk@example.invalid")),
			patch.object(frappe.local, "flags", flags),
			patch("crm.api.check_app_permission", return_value=False),
			patch("crm.api.contactos.check_contactos_permission", return_value=False),
			patch("crm.api.cuenta.cuenta_available", return_value=available),
			patch("crm.api.cuenta.check_cuenta_permission", return_value=cuenta),
			patch.object(
				frappe, "get_cached_value", return_value="System User" if system_user else "Website User"
			),
			patch("crm.api.shell.first_module", return_value=None),
		):
			try:
				return entry._gate(path), None
			except frappe.Redirect:
				return None, flags.redirect_location

	def test_mi_plan_delegate_without_ventas_gets_the_neutral_boot(self):
		self.assertEqual(self.gate("/crm/cuenta?activar=1", cuenta=True), ((True, "cuenta"), None))

	def test_a_work_account_gets_the_page_guard_not_the_plan(self):
		self.assertEqual(self.gate("/crm/cuenta"), ((True, "cuenta"), None))

	def test_a_website_user_without_the_role_recovers(self):
		self.assertEqual(
			self.gate("/crm/cuenta", system_user=False),
			(None, "/crm/not-permitted?intended=%2Fcuenta"),
		)

	def test_without_doco_cuenta_does_not_exist(self):
		with self.assertRaises(frappe.DoesNotExistError):
			self.gate("/crm/cuenta", cuenta=True, available=False)

	def test_perfil_for_a_staff_account_without_any_module(self):
		self.assertEqual(self.gate("/crm/perfil"), ((True, "perfil"), None))

	def test_a_reload_of_the_business_settings_needs_no_sales_role(self):
		for path in ("/crm/negocio", "/crm/negocio/envios?parte=cajas"):
			with self.subTest(path=path):
				self.assertEqual(self.gate(path), ((True, "negocio"), None))

	def test_a_storefront_customer_on_the_business_settings_recovers(self):
		self.assertEqual(
			self.gate("/crm/negocio/envios", system_user=False),
			(None, "/crm/not-permitted?intended=%2Fnegocio%2Fenvios"),
		)

	def test_a_storefront_customer_on_perfil_recovers(self):
		self.assertEqual(
			self.gate("/crm/perfil", system_user=False),
			(None, "/crm/not-permitted?intended=%2Fperfil"),
		)


class TestForeignKey(TestCase):
	def test_a_share_of_the_persons_own_keeps_its_key(self):
		# What Chrome sends for Android's share, now and before it attributed it to the app.
		for site in ("same-origin", "none", "Same-Origin"):
			self.assertIsNone(without_foreign_key("/crm/recibido?c=8f0e", site))

	def test_a_key_another_site_planted_is_dropped(self):
		for site in ("cross-site", "same-site", "", None, "otro"):
			with self.subTest(site=site):
				self.assertEqual(without_foreign_key("/crm/recibido?c=8f0e", site), "/crm/recibido")
				self.assertEqual(
					without_foreign_key("/crm/recibido?c=8f0e&falla=leer&c=2", site),
					"/crm/recibido?falla=leer",
				)

	def test_a_link_without_a_key_opens_from_anywhere(self):
		self.assertIsNone(without_foreign_key("/crm/recibido", "cross-site"))


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestRecibidoEntry(TestCase):
	def gate(self, path, site, user="clerk@example.invalid", system_user=True):
		from crm.www import crm as entry

		flags = frappe._dict()
		with (
			patch.object(frappe, "session", frappe._dict(user=user)),
			patch.object(frappe.local, "flags", flags),
			patch.object(frappe, "get_request_header", return_value=site),
			patch.object(
				frappe, "get_cached_value", return_value="System User" if system_user else "Website User"
			),
			patch("crm.api.shell.first_module", return_value=None),
		):
			try:
				return entry._gate(path), None
			except frappe.Redirect:
				return None, flags.redirect_location

	def test_any_staff_account_opens_what_it_shared(self):
		self.assertEqual(self.gate("/crm/recibido?c=8f0e", "same-origin"), ((True, "recibido"), None))

	def test_what_another_site_posted_never_opens(self):
		self.assertEqual(self.gate("/crm/recibido?c=8f0e", "cross-site"), (None, "/crm/recibido"))

	def test_signed_out_the_share_survives_the_sign_in(self):
		self.assertEqual(
			self.gate("/crm/recibido?c=8f0e", "same-origin", user="Guest"),
			(None, "/login?redirect-to=%2Fcrm%2Frecibido%3Fc%3D8f0e"),
		)

	def test_signed_out_a_foreign_key_does_not_reach_the_sign_in(self):
		self.assertEqual(
			self.gate("/crm/recibido?c=8f0e", "cross-site", user="Guest"), (None, "/crm/recibido")
		)
		self.assertEqual(
			self.gate("/crm/recibido", "cross-site", user="Guest"),
			(None, "/login?redirect-to=%2Fcrm%2Frecibido"),
		)

	def test_a_storefront_customer_does_not_open_it(self):
		self.assertEqual(
			self.gate("/crm/recibido", "none", system_user=False),
			(None, "/crm/not-permitted?intended=%2Frecibido"),
		)


class TestEquipoPaths(TestCase):
	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_the_owner_may_invite_where_abordo_is_installed(self):
		boot = {"enabled": True, "capabilities": {"read": True, "hire": False}}
		for apps, roles, invite in (
			(["crm", "doco", "abordo"], ["System Manager"], True),
			(["crm", "doco"], ["System Manager"], False),
			(["crm", "doco", "abordo"], ["Sales User"], False),
		):
			with (
				self.subTest(apps=apps, roles=roles),
				patch.object(frappe, "get_installed_apps", return_value=apps),
				patch.object(frappe, "get_roles", return_value=roles),
				patch.object(equipo_api, "_bootstrap", return_value=lambda: boot),
			):
				answer = equipo_api.get_capabilities()
				self.assertEqual(answer["capabilities"], {"read": True, "hire": False, "invite": invite})

	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_a_closed_equipo_gets_no_invite(self):
		closed = {"enabled": False, "reason": "No.", "capabilities": {}}
		with (
			patch.object(frappe, "get_installed_apps", return_value=["crm", "doco", "abordo"]),
			patch.object(equipo_api, "_bootstrap", return_value=lambda: closed),
		):
			self.assertEqual(equipo_api.get_capabilities(), closed)


class TestGastosPaths(TestCase):
	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_missing_doco_denies_with_a_reason(self):
		with (
			patch.object(frappe, "session", frappe._dict(user="payer@example.invalid")),
			patch.object(frappe, "get_installed_apps", return_value=["crm"]),
		):
			self.assertFalse(check_gastos_permission())
			answer = get_capabilities()
		self.assertFalse(answer["enabled"])
		self.assertTrue(answer["reason"])

	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_create_is_the_purchase_invoice_permission_of_a_bill_reader(self):
		if "doco" not in frappe.get_installed_apps():
			self.skipTest("Gastos (doco) is not installed")
		try:
			import doco.workspaces.payables  # the patch target must be loaded
		except ImportError:
			self.skipTest("This doco has no Gastos service")
		reader = {"enabled": True, "capabilities": {"read": True, "submit": False, "pay": False}}
		with (
			patch("doco.workspaces.payables.bootstrap", return_value=dict(reader)),
			patch("crm.api.gastos.can_create_bill", return_value=True),
		):
			self.assertTrue(get_capabilities()["capabilities"]["create"])
		with (
			patch("doco.workspaces.payables.bootstrap", return_value=dict(reader)),
			patch("crm.api.gastos.can_create_bill", return_value=False),
		):
			self.assertFalse(get_capabilities()["capabilities"]["create"])
		blind = {"enabled": True, "capabilities": {"read": False}, "claims": {"enabled": True, "file": True}}
		with (
			patch("doco.workspaces.payables.bootstrap", return_value=blind),
			patch("crm.api.gastos.can_create_bill", return_value=True),
		):
			self.assertFalse(get_capabilities()["capabilities"]["create"])
		refused = {"enabled": False, "reason": "no"}
		with patch("doco.workspaces.payables.bootstrap", return_value=refused):
			self.assertNotIn("capabilities", get_capabilities())

	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_can_create_bill_asks_frappe_for_purchase_invoice_create(self):
		with patch.object(frappe, "has_permission", return_value=True) as has_permission:
			self.assertTrue(can_create_bill())
		has_permission.assert_called_once_with("Purchase Invoice", "create")

	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_older_doco_without_payables_denies(self):
		with (
			patch.object(frappe, "session", frappe._dict(user="payer@example.invalid")),
			patch.object(frappe, "get_installed_apps", return_value=["crm", "doco"]),
			patch.dict(sys.modules, {"doco.workspaces.payables": None}),
		):
			self.assertFalse(check_gastos_permission())
			self.assertFalse(get_capabilities()["enabled"])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestBillReceiveStep(TestCase):
	"""«Verificar y acomodar» on a bill: offered, or the reason it is not."""

	def step(self, docstatus=1, is_return=0, manager=True, inbounds=()):
		from crm.api.gastos import _receive_step

		doc = frappe._dict(docstatus=docstatus, is_return=is_return)
		return _receive_step(doc, manager, list(inbounds))

	def test_registered_bill_and_a_manager_can_start_it(self):
		self.assertEqual(self.step(), {"allowed": True, "code": None, "reason": None})

	def test_an_existing_receiving_always_opens(self):
		self.assertTrue(self.step(manager=False, inbounds=[{"name": "IN-1"}])["allowed"])

	def test_each_refusal_says_why(self):
		for code, kwargs in (
			("draft", {"docstatus": 0}),
			("cancelled", {"docstatus": 2}),
			("return", {"is_return": 1}),
			("manager", {"manager": False}),
		):
			with self.subTest(code):
				answer = self.step(**kwargs)
				self.assertFalse(answer["allowed"])
				self.assertEqual(answer["code"], code)
				self.assertTrue(answer["reason"])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestHoyBoot(TestCase):
	def setUp(self):
		self.previous = frappe.session.user
		frappe.set_user("Administrator")
		# Each test reads what the shell and Hoy build for its own mocks, not a copy of an earlier answer.
		copies = patch.object(shell.read_cache, "read", return_value=None)
		copies.start()
		self.addCleanup(copies.stop)

	def tearDown(self):
		frappe.defaults.clear_user_default(hoy.LANDING_DEFAULT)
		frappe.set_user(self.previous)

	def test_provider_enables_hoy_for_staff_and_it_leads_the_modules(self):
		data = shell.boot()
		self.assertEqual(
			data["modules"]["hoy"],
			{
				"key": "hoy",
				"state": "ready",
				"enabled": True,
				"reason": None,
				"reason_code": None,
				"reason_text": None,
				"resolve": None,
				"retry": False,
				"capabilities": {"read": True},
			},
		)
		self.assertEqual(shell.first_module(), "hoy")

	def test_refused_hoy_carries_its_reason_and_leaves_the_others(self):
		with patch("crm.avisos.stream.is_enabled", return_value=False):
			data = shell.boot()
		self.assertFalse(data["modules"]["hoy"]["enabled"])
		self.assertTrue(data["modules"]["hoy"]["reason"])
		self.assertTrue(data["modules"]["ventas"]["enabled"])

	def test_page_returns_every_section_and_avisos_top_three(self):
		data = hoy.page()
		# «Continuar» is its own read where doco serves it apart; an older doco answers it here.
		self.assertEqual("continuar" in data, hoy._doco_continuar() is None)
		data = {**data, **hoy.continuar()}
		for key in ("pendientes", "agenda", "continuar", "avisos"):
			with self.subTest(section=key):
				self.assertIn("available", data[key])
		self.assertLessEqual(len(data["avisos"].get("groups") or []), hoy.AVISOS_LIMIT)
		self.assertEqual(data["landing"], "")

	def test_older_doco_turns_its_sections_off_not_the_page(self):
		with patch.dict(sys.modules, {"doco.workspaces.hoy": None}):
			data = hoy.page()
		for key in ("pendientes", "agenda", "continuar"):
			with self.subTest(section=key):
				self.assertFalse(data[key]["available"])
		self.assertTrue(data["avisos"]["available"])

	def test_failing_avisos_costs_only_its_section(self):
		with patch("crm.avisos.stream.stream", side_effect=RuntimeError("boom")):
			data = hoy.page()
		self.assertEqual(data["avisos"], {"available": False, "failed": True})
		self.assertIn("pendientes", data)

	def test_guest_and_website_users_cannot_read_hoy(self):
		frappe.set_user("Guest")
		with self.assertRaises(frappe.AuthenticationError):
			hoy.page()
		frappe.set_user("Administrator")
		with patch("crm.avisos.stream.is_enabled", return_value=False):
			with self.assertRaises(frappe.PermissionError):
				hoy.page()

	def test_the_gate_answers_for_another_user_before_their_session(self):
		# Doco's sign-in landing asks while the session is still Guest.
		frappe.set_user("Guest")
		self.assertTrue(hoy.check_hoy_permission("Administrator"))
		self.assertFalse(hoy.check_hoy_permission())
		self.assertFalse(hoy.check_hoy_permission("Guest"))

	def test_landing_choice_keeps_only_sections_the_worker_has(self):
		self.assertEqual(hoy.save_landing("ventas"), {"landing": "ventas"})
		self.assertEqual(hoy.saved_landing(), "ventas")
		with self.assertRaises(frappe.ValidationError):
			hoy.save_landing("bogus")
		self.assertEqual(hoy.save_landing(""), {"landing": ""})
		self.assertEqual(hoy.saved_landing(), "")

	def test_a_revoked_choice_falls_back_to_the_policy(self):
		hoy.save_landing("ventas")
		with patch("crm.api.check_app_permission", return_value=False):
			self.assertEqual(hoy.saved_landing(), "")
			with patch.object(hoy, "dedicated_app", return_value=None):
				self.assertEqual(hoy.root_landing(), "/crm/hoy")

	def test_root_opens_the_choice_then_the_puesto_app_then_hoy(self):
		with patch.object(hoy, "dedicated_app", return_value=None):
			self.assertEqual(hoy.root_landing(), "/crm/hoy")
		with patch.object(hoy, "dedicated_app", return_value="/posapp"):
			self.assertEqual(hoy.root_landing(), "/posapp")
			hoy.save_landing("hoy")
			self.assertEqual(hoy.root_landing(), "/crm/hoy")
			hoy.save_landing("ventas")
			self.assertIsNone(hoy.root_landing())


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestHoyEntry(TestCase):
	"""`/crm` opens Hoy (or the worker's choice); `/crm/hoy` gets its neutral boot."""

	def gate(self, path, landing="/crm/hoy", hoy_ok=True, sales=False):
		from crm.www import crm as entry

		flags = frappe._dict()
		with (
			patch.object(frappe, "session", frappe._dict(user="clerk@example.invalid")),
			patch.object(frappe.local, "flags", flags),
			patch("crm.api.check_app_permission", return_value=sales),
			patch("crm.api.contactos.check_contactos_permission", return_value=False),
			patch("crm.api.hoy.check_hoy_permission", return_value=hoy_ok),
			patch("crm.api.hoy.root_landing", return_value=landing),
			patch("crm.api.shell.first_module", return_value="hoy" if hoy_ok else None),
		):
			try:
				return entry._gate(path), None
			except frappe.Redirect:
				return None, flags.redirect_location

	def test_installed_app_start_lands_on_hoy(self):
		for path in ("/crm", "/crm/", "/crm?source=pwa"):
			with self.subTest(path=path):
				self.assertEqual(self.gate(path), (None, "/crm/hoy"))

	def test_sales_users_land_on_hoy_too(self):
		self.assertEqual(self.gate("/crm", sales=True), (None, "/crm/hoy"))

	def test_puesto_app_and_ventas_choice(self):
		self.assertEqual(self.gate("/crm", landing="/posapp"), (None, "/posapp"))
		self.assertEqual(self.gate("/crm", landing=None, sales=True), ((False, "contactos"), None))

	def test_hoy_gets_its_neutral_boot(self):
		self.assertEqual(self.gate("/crm/hoy"), ((True, "hoy"), None))

	def test_refused_hoy_recovers_instead_of_a_dead_end(self):
		self.assertEqual(
			self.gate("/crm/hoy", hoy_ok=False, sales=True),
			(None, "/crm/not-permitted?intended=%2Fhoy"),
		)


class TestManualPaths(TestCase):
	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_missing_doco_denies_with_a_reason(self):
		with (
			patch.object(frappe, "session", frappe._dict(user="clerk@example.invalid")),
			patch.object(frappe, "get_installed_apps", return_value=["crm"]),
		):
			self.assertFalse(check_manual_permission())
			answer = get_capabilities_manual_boot()
		self.assertFalse(answer["enabled"])
		self.assertTrue(answer["reason"])
		self.assertEqual(answer["capabilities"], {})

	@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
	def test_before_migrate_the_manual_is_off_with_a_reason_and_the_shell_boots(self):
		"""Review F4: between a code deploy and `migrate` the DocType does not exist yet."""
		from crm.api import manual, shell

		def missing(full=True):
			raise frappe.DoesNotExistError("DocType Shop Manual Article not found")

		with (
			patch.object(frappe, "session", frappe._dict(user="clerk@example.invalid")),
			patch.object(frappe, "get_installed_apps", return_value=["frappe", "crm", "doco"]),
			patch.object(manual, "_bootstrap", return_value=missing),
		):
			self.assertFalse(check_manual_permission())
			answer = get_capabilities_manual_boot()
			self.assertFalse(answer["enabled"])
			self.assertTrue(answer["reason"])
			self.assertEqual(answer["capabilities"], {})
			dto = shell._manual()
		self.assertEqual(dto["key"], "manual")
		self.assertFalse(dto["enabled"])
		self.assertTrue(dto["reason"])


@skipIf(not HAS_FRAPPE, "Frappe integration dependency is not installed")
class TestPendientesEntry(TestCase):
	"""A worker with Pendientes but no Ventas/Contactos reaches a continuation, never Frappe's refusal."""

	def gate(self, path, sales=False, contactos=False, pendientes=True):
		from crm.www import crm as entry

		flags = frappe._dict()
		with (
			patch.object(frappe, "session", frappe._dict(user="clerk@example.invalid")),
			patch.object(frappe.local, "flags", flags),
			patch("crm.api.check_app_permission", return_value=sales),
			patch("crm.api.contactos.check_contactos_permission", return_value=contactos),
			patch("crm.api.pendientes.check_pendientes_permission", return_value=pendientes),
			patch("crm.api.shell._contactos", return_value={"enabled": contactos}),
			patch("crm.api.shell._pendientes", return_value={"enabled": pendientes}),
		):
			try:
				return entry._gate(path), None
			except frappe.Redirect:
				return None, flags.redirect_location

	def test_installed_app_start_opens_pendientes_without_sales(self):
		for path in ("/crm", "/crm/", "/crm?utm_source=pwa"):
			with self.subTest(path=path):
				self.assertEqual(self.gate(path), (None, "/crm/pendientes"))

	def test_installed_app_start_opens_the_first_module_in_contracts_order(self):
		self.assertEqual(self.gate("/crm", contactos=True), (None, "/crm/pendientes"))
		self.assertEqual(self.gate("/crm", contactos=True, pendientes=False), (None, "/crm/contactos"))

	def test_pendientes_queue_gets_its_neutral_boot(self):
		self.assertEqual(self.gate("/crm/pendientes/todo/T-1"), ((True, "pendientes"), None))

	def test_sales_route_offers_recovery_not_a_grant(self):
		self.assertEqual(self.gate("/crm/deals/D-1"), (None, "/crm/not-permitted?intended=%2Fdeals%2FD-1"))

	def test_denied_pendientes_recovers_to_its_own_intent(self):
		self.assertEqual(
			self.gate("/crm/pendientes", pendientes=False),
			(None, "/crm/not-permitted?intended=%2Fpendientes"),
		)

	def test_sales_users_keep_the_sales_root(self):
		self.assertEqual(self.gate("/crm", sales=True), ((False, "contactos"), None))

	def test_without_any_module_frappe_refuses(self):
		with self.assertRaises(frappe.PermissionError):
			self.gate("/crm", pendientes=False)
