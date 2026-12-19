# Copyright (c) 2026, Doco and contributors
# For license information, please see license.txt

"""Entrega de turno (Hoy). Thin wrappers over crm.handover, which holds the rules."""

import json

import frappe

from crm import handover as service
from crm.api.hoy import _require, bump_hoy_cache


@frappe.whitelist(methods=["GET", "POST"])
def prepare() -> dict:
	_require()
	return service.prepare()


@frappe.whitelist(methods=["POST"])
def hand_over(note: str = "", request_id: str | None = None) -> dict:
	_require()
	result = service.hand_over(note, request_id)
	bump_hoy_cache()
	# Hoy's «Turno» section as it is now: the page patches it and reads nothing more.
	return {**result, "turno": service.hoy_state()}


@frappe.whitelist(methods=["POST"])
def acknowledge(name: str) -> dict:
	_require()
	result = service.acknowledge(name)
	bump_hoy_cache(frappe.session.user)
	return {**result, "turno": service.hoy_state()}


@frappe.whitelist(methods=["POST"])
def save_settings(changes: dict | str) -> dict:
	_require()
	if isinstance(changes, str):
		changes = json.loads(changes or "{}")
	return {"settings": service.save_settings(changes)}
