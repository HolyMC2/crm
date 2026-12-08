# Copyright (c) 2026, Doco and contributors
# For license information, please see license.txt

"""What a stage or a pipeline reads as in text the server composes."""

import frappe
from frappe import _

from crm.pipeline.constants import STATUS_DOCTYPES
from crm.pipeline.services.configuration import LEGACY_PIPELINE_NAME

STANDARD_PIPELINE_NAMES = frozenset({LEGACY_PIPELINE_NAME})


def translates(doctype: str) -> bool:
	"""Whether the site draws this doctype's record names through the catalog."""
	return bool(frappe.get_meta(doctype).translated_doctype)


def stage_label(name: str | None, doctype: str = "CRM Deal Status", translated: bool | None = None) -> str:
	"""A stage name as the worker reads it. Pass `translated` when labelling many rows."""
	if not name:
		return ""
	if translated is None:
		translated = translates(STATUS_DOCTYPES.get(doctype, doctype))
	return _(name) if translated else name


def pipeline_label(name: str | None) -> str:
	"""A pipeline name as the worker reads it."""
	if not name:
		return ""
	return _(name) if name in STANDARD_PIPELINE_NAMES else name
