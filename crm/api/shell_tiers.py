# Copyright (c) 2026, Doco and contributors
# For license information, please see license.txt

"""Pure resolvers for Muelle's 4 Operational Tiers and per-user Accountant Lens (no top-level Frappe imports)."""

from __future__ import annotations

OPERATION_TIER_DEFAULT = "muelle_operation_tier"
ACCOUNTANT_LENS_DEFAULT = "muelle_accountant_lens"

OPERATION_TIERS = ("starter", "growing", "multi_branch", "controller")
DEFAULT_EXISTING_TIER = "growing"
DEFAULT_NEW_TIER = "starter"
ACCOUNTANT_LENS_ROLES = frozenset({"Contador", "Accounts Manager"})


def normalize_tier(value) -> str | None:
	"""Return a canonical tier key, None when blank, or raise ValueError for unknown tiers."""
	if value is None:
		return None
	cleaned = str(value).strip().lower()
	if not cleaned:
		return None
	if cleaned not in OPERATION_TIERS:
		raise ValueError(f"Invalid operation tier: {value}")
	return cleaned


def resolve_operation_tier(stored=None, *, is_new_small_setup: bool = False) -> str:
	"""Resolve the active operational tier with zero data migration (explicit wins, else starter/growing)."""
	explicit = normalize_tier(stored)
	if explicit is not None:
		return explicit
	return DEFAULT_NEW_TIER if is_new_small_setup else DEFAULT_EXISTING_TIER


def parse_bool_preference(raw) -> bool | None:
	"""Parse an optional boolean preference (`None` when unset/empty)."""
	if raw is None:
		return None
	if isinstance(raw, bool):
		return raw
	if isinstance(raw, int):
		if raw in (0, 1):
			return bool(raw)
		raise ValueError(f"Invalid boolean preference: {raw}")
	cleaned = str(raw).strip().lower()
	if not cleaned:
		return None
	if cleaned in ("1", "true", "yes", "on"):
		return True
	if cleaned in ("0", "false", "no", "off"):
		return False
	raise ValueError(f"Invalid boolean preference: {raw}")


def resolve_accountant_lens(stored, roles) -> bool:
	"""Resolve per-user Accountant Lens: explicit user preference wins, else auto-on for Contador / Accounts Manager."""
	override = parse_bool_preference(stored)
	if override is not None:
		return override
	held = set(roles or ())
	return bool(held & ACCOUNTANT_LENS_ROLES)
