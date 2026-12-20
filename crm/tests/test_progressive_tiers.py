# Copyright (c) 2026, Doco and contributors
# For license information, please see license.txt

"""Unit tests for 4 Operational Tiers + Per-User Accountant Lens resolvers and shell API."""

import importlib.util
import sys
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

CRM_ROOT = Path(__file__).resolve().parents[2]


def _load_shell_tiers():
	path = CRM_ROOT / "crm/api/shell_tiers.py"
	spec = importlib.util.spec_from_file_location("crm_shell_tiers_pure", path)
	module = importlib.util.module_from_spec(spec)
	spec.loader.exec_module(module)
	return module


_tiers = _load_shell_tiers()
ACCOUNTANT_LENS_DEFAULT = _tiers.ACCOUNTANT_LENS_DEFAULT
ACCOUNTANT_LENS_ROLES = _tiers.ACCOUNTANT_LENS_ROLES
OPERATION_TIER_DEFAULT = _tiers.OPERATION_TIER_DEFAULT
OPERATION_TIERS = _tiers.OPERATION_TIERS
normalize_tier = _tiers.normalize_tier
parse_bool_preference = _tiers.parse_bool_preference
resolve_accountant_lens = _tiers.resolve_accountant_lens
resolve_operation_tier = _tiers.resolve_operation_tier


class TestProgressiveTiersResolver(unittest.TestCase):
	def test_normalize_tier_accepts_all_four_tiers_and_blanks(self):
		self.assertEqual(OPERATION_TIERS, ("starter", "growing", "multi_branch", "controller"))
		for tier in OPERATION_TIERS:
			self.assertEqual(normalize_tier(tier), tier)
			self.assertEqual(normalize_tier(f" {tier.upper()} "), tier)
		self.assertIsNone(normalize_tier(None))
		self.assertIsNone(normalize_tier(""))

	def test_normalize_tier_rejects_unknown(self):
		with self.assertRaises(ValueError):
			normalize_tier("premium_pro")

	def test_resolve_operation_tier_defaults_without_migration(self):
		# Existing tenants default to growing; brand-new small setups start in starter.
		self.assertEqual(resolve_operation_tier(None, is_new_small_setup=False), "growing")
		self.assertEqual(resolve_operation_tier("", is_new_small_setup=False), "growing")
		self.assertEqual(resolve_operation_tier(None, is_new_small_setup=True), "starter")
		# Explicit stored tier always wins.
		self.assertEqual(resolve_operation_tier("starter", is_new_small_setup=False), "starter")
		self.assertEqual(resolve_operation_tier("multi_branch", is_new_small_setup=True), "multi_branch")
		self.assertEqual(resolve_operation_tier("controller", is_new_small_setup=True), "controller")

	def test_resolve_accountant_lens_role_defaults_and_overrides(self):
		for role in ACCOUNTANT_LENS_ROLES:
			self.assertTrue(resolve_accountant_lens(None, [role]))
			self.assertTrue(resolve_accountant_lens("", [role]))
			# Explicit user override off beats role default.
			self.assertFalse(resolve_accountant_lens("0", [role]))
			self.assertFalse(resolve_accountant_lens(False, [role]))
		# Regular staff default off, can opt in on any tier.
		self.assertFalse(resolve_accountant_lens(None, ["POS User", "Sales User"]))
		self.assertTrue(resolve_accountant_lens("1", ["POS User"]))
		self.assertTrue(resolve_accountant_lens(True, ["Sales User"]))

	def test_parse_bool_preference(self):
		self.assertIsNone(parse_bool_preference(None))
		self.assertIsNone(parse_bool_preference(""))
		for truthy in (True, 1, "1", "true", "TRUE", "on", "yes"):
			self.assertTrue(parse_bool_preference(truthy))
		for falsy in (False, 0, "0", "false", "FALSE", "off", "no"):
			self.assertFalse(parse_bool_preference(falsy))
		with self.assertRaises(ValueError):
			parse_bool_preference("invalid")


def _load_shell_with_stub_frappe():
	"""Load crm.api.shell in isolation with a minimal stub frappe module."""

	class PermissionError_(Exception):
		pass

	class AuthenticationError_(Exception):
		pass

	class ValidationError_(Exception):
		pass

	fake_frappe = types.ModuleType("frappe")
	fake_frappe.PermissionError = PermissionError_
	fake_frappe.AuthenticationError = AuthenticationError_
	fake_frappe.ValidationError = ValidationError_
	fake_frappe._ = lambda msg: msg
	fake_frappe.whitelist = lambda *a, **kw: (lambda fn: fn) if not a or not callable(a[0]) else a[0]
	fake_frappe.session = types.SimpleNamespace(user="owner@shop.mx")
	fake_frappe.local = types.SimpleNamespace(lang="es")
	fake_frappe.cache = MagicMock()
	fake_frappe.db = MagicMock()
	fake_frappe.defaults = MagicMock()
	fake_frappe.get_roles = MagicMock(return_value=["System Manager"])
	fake_frappe.get_installed_apps = MagicMock(return_value=["frappe", "crm"])
	fake_frappe.get_hooks = MagicMock(return_value=[])
	fake_frappe.get_all = MagicMock(return_value=[])
	fake_frappe.get_cached_value = MagicMock(return_value={})
	fake_frappe.logger = MagicMock(return_value=MagicMock())
	fake_frappe.clear_last_message = MagicMock()
	fake_frappe.utils = types.SimpleNamespace(
		nowdate=lambda: "2026-12-20",
		cint=lambda x: int(x or 0),
		get_system_timezone=lambda: "America/Mexico_City",
	)

	def _throw(msg, exc=None, **_kw):
		raise (exc or ValidationError_)(msg)

	fake_frappe.throw = _throw

	fake_money = types.ModuleType("crm.api.money")
	fake_money.hidden = lambda _u=None: False
	fake_buscar = types.ModuleType("crm.utils.buscar")
	fake_read_cache = types.ModuleType("crm.utils.read_cache")
	fake_read_cache.bump = MagicMock()
	fake_read_cache.generation = MagicMock(return_value=1)
	fake_read_cache.read = MagicMock(return_value=None)
	fake_read_cache.keep = MagicMock()
	fake_read_cache.plain = lambda x: x

	fake_utils = types.ModuleType("crm.utils")
	fake_utils.buscar = fake_buscar
	fake_utils.read_cache = fake_read_cache

	fake_crm_pkg = types.ModuleType("crm")
	fake_crm_pkg.__path__ = [str(CRM_ROOT / "crm")]
	fake_api_pkg = types.ModuleType("crm.api")
	fake_api_pkg.__path__ = [str(CRM_ROOT / "crm/api")]
	fake_api_pkg.money = fake_money
	fake_api_pkg.shell_tiers = _tiers

	patched = {
		"frappe": fake_frappe,
		"frappe.defaults": fake_frappe.defaults,
		"frappe.utils": fake_frappe.utils,
		"crm": fake_crm_pkg,
		"crm.api": fake_api_pkg,
		"crm.api.money": fake_money,
		"crm.api.shell_tiers": _tiers,
		"crm.utils": fake_utils,
		"crm.utils.buscar": fake_buscar,
		"crm.utils.read_cache": fake_read_cache,
	}
	spec = importlib.util.spec_from_file_location("_crm_shell_tier_stub", CRM_ROOT / "crm/api/shell.py")
	module = importlib.util.module_from_spec(spec)
	with patch.dict(sys.modules, patched):
		spec.loader.exec_module(module)
	return module, fake_frappe, fake_read_cache


class TestShellTierEndpoints(unittest.TestCase):
	def setUp(self):
		self.shell, self.frappe, self.read_cache = _load_shell_with_stub_frappe()
		self.frappe.session.user = "owner@shop.mx"
		self.frappe.get_roles.return_value = ["System Manager"]
		self.frappe.get_installed_apps.return_value = ["frappe", "crm"]
		self.frappe.defaults.reset_mock()
		if self.read_cache:
			self.read_cache.bump.reset_mock()

	def test_set_operation_tier_persists_valid_tier_for_owner_and_bumps_cache(self):
		with patch.object(self.shell, "bump_boot_cache") as bump:
			res = self.shell.set_operation_tier("multi_branch")
		self.assertEqual(res, {"operation_tier": "multi_branch"})
		self.frappe.defaults.set_global_default.assert_called_once_with(
			OPERATION_TIER_DEFAULT, "multi_branch"
		)
		bump.assert_called_once_with()

	def test_set_operation_tier_rejects_non_owner(self):
		with patch.object(self.shell, "_may_change_operation_tier", return_value=False):
			with self.assertRaises(self.frappe.PermissionError):
				self.shell.set_operation_tier("starter")

	def test_set_operation_tier_rejects_invalid_tier(self):
		with self.assertRaises(self.frappe.ValidationError):
			self.shell.set_operation_tier("unknown_tier")

	def test_set_accountant_lens_toggles_per_user_and_bumps_user_cache(self):
		with patch.object(self.shell, "bump_boot_cache") as bump:
			on = self.shell.set_accountant_lens(1)
			off = self.shell.set_accountant_lens("0")
		self.assertEqual(on, {"accountant_lens": True})
		self.assertEqual(off, {"accountant_lens": False})
		self.assertEqual(
			self.frappe.defaults.set_user_default.call_args_list[0].args,
			(ACCOUNTANT_LENS_DEFAULT, "1"),
		)
		self.assertEqual(
			self.frappe.defaults.set_user_default.call_args_list[1].args,
			(ACCOUNTANT_LENS_DEFAULT, "0"),
		)
		self.assertEqual(bump.call_count, 2)
		bump.assert_called_with("owner@shop.mx")

	def test_set_accountant_lens_rejects_guest_and_invalid_input(self):
		with self.assertRaises(self.frappe.ValidationError):
			self.shell.set_accountant_lens("not-a-bool")
		self.frappe.session.user = "Guest"
		with self.assertRaises(self.frappe.AuthenticationError):
			self.shell.set_accountant_lens(True)

	def test_accountant_lens_reader_auto_enables_for_contador_and_respects_override(self):
		self.assertTrue(self.shell._accountant_lens(["Contador"], preloaded={}))
		self.assertTrue(self.shell._accountant_lens(["Accounts Manager"], preloaded={}))
		self.assertFalse(self.shell._accountant_lens(["POS User"], preloaded={}))
		self.assertFalse(
			self.shell._accountant_lens(
				["Contador"],
				preloaded={("owner@shop.mx", ACCOUNTANT_LENS_DEFAULT): "0"},
			)
		)
		self.assertTrue(
			self.shell._accountant_lens(
				["POS User"],
				preloaded={("owner@shop.mx", ACCOUNTANT_LENS_DEFAULT): "1"},
			)
		)

	def test_build_boot_exposes_operation_tier_and_accountant_lens(self):
		def fake_hoy():
			return {"key": "hoy", "enabled": True, "reason": None, "capabilities": {"read": True}}

		with (
			patch.object(self.shell, "_providers", return_value=[("hoy", fake_hoy)]),
			patch.object(self.shell, "_puesto", return_value="Dueño"),
			patch.object(self.shell, "_palette", return_value=None),
			patch.object(self.shell, "_account", return_value={}),
			patch.object(self.shell, "_salas", return_value={"enabled": False, "doctypes": []}),
			patch.object(self.shell, "_saved_landing_key", return_value=""),
			patch.object(self.shell, "_saved_rail", return_value=None),
			patch.object(
				self.shell,
				"_stored_layouts_map",
				return_value={
					("__default", OPERATION_TIER_DEFAULT): "starter",
					("owner@shop.mx", ACCOUNTANT_LENS_DEFAULT): "1",
				},
			),
		):
			boot = self.shell._build_boot("abc123")
		self.assertEqual(boot["operation_tier"], "starter")
		self.assertTrue(boot["accountant_lens"])
