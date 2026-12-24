"""Etiquetas are told to who may read a record that carries them: Frappe's own `Tag` list has no owner, and a name can say what somebody wrote about a customer."""

from collections import Counter

import frappe
from frappe.query_builder.functions import Count

from crm.api import documentos


def _links(doctype):
	"""(Tag Link, its query over the records of `doctype` this worker may read)."""
	link = frappe.qb.DocType("Tag Link")
	records = frappe.qb.get_query(doctype, fields=["name"], ignore_permissions=False, order_by=None)
	return link, frappe.qb.from_(link).where(
		(link.document_type == doctype) & link.document_name.isin(records)
	)


def _types(tag=None) -> list[str]:
	"""The document types with a tagged record (tagged `tag`, when given) that this worker may list."""
	link = frappe.qb.DocType("Tag Link")
	query = frappe.qb.from_(link).select(link.document_type).distinct()
	if tag:
		query = query.where(link.tag == tag)
	blocked = documentos._blocked_modules()
	return [doctype for doctype in query.run(pluck=True) if documentos.readable(doctype, blocked)]


def readable_tags(doctype: str | None = None) -> list[str]:
	"""The tags on the records this worker may read (of `doctype`, or of every type), the most used first."""
	uses = Counter()
	for name in [doctype] if doctype else _types():
		link, query = _links(name)
		uses.update(dict(query.select(link.tag, Count("*")).groupby(link.tag).run()))
	return sorted((tag for tag in uses if tag), key=lambda tag: (-uses[tag], tag))


def tagged_records(tag: str, limit: int) -> list[tuple[str, str]]:
	"""(doctype, name) of the records with `tag` this worker may read, the last tagged first."""
	found = []
	for doctype in _types(tag):
		link, query = _links(doctype)
		found += (
			query.where(link.tag == tag)
			.select(link.modified, link.document_type, link.document_name)
			.orderby(link.modified, order=frappe.qb.desc)
			.limit(limit)
			.run()
		)
	found.sort(key=lambda row: row[0], reverse=True)
	return [(doctype, name) for _modified, doctype, name in found[:limit]]
