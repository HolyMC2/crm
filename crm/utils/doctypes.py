import frappe

# The bucket in the DocType slot of the connection's value cache that holds
# the set of installed names (no DocType can carry this name).
_NAMES = "__installed_doctypes__"


def doctype_exists(doctype: str) -> bool:
	"""Whether `doctype` is installed on this site."""
	cache = getattr(frappe.db, "value_cache", None)
	if not isinstance(cache, dict):
		# A bench-free test with a stand-in frappe: the plain read.
		return bool(frappe.db.exists("DocType", doctype))
	bucket = cache["DocType"][_NAMES]
	names = bucket.get("names")
	if not isinstance(names, frozenset):
		names = bucket["names"] = frozenset(frappe.db.sql("SELECT `name` FROM `tabDocType`", pluck=True))
	return doctype in names
