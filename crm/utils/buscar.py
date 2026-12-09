"""The shell's search rule on the server: the words in any order, each a piece of a field, capitals and accents aside; a query between slashes («/a0[45]/») is a regular expression. KEEP IN SYNC with shell-contracts search.ts (matchTokens) and doco/docoutils/search.py."""

import operator
import re
import unicodedata
from functools import reduce

import frappe
from frappe.utils.caching import http_cache

STOP = frozenset(
	{"para", "de", "del", "la", "el", "los", "las", "y", "con", "a", "en", "un", "una", "por", "sin"}
)
MAX_WORDS = 8
PATTERN_MAX = 120
_PATTERN = re.compile(r"^\s*/(.+)/\s*$", re.S)
_SPLIT = re.compile(r"[\s,;/]+")
# MariaDB's REGEXP folds capitals but not accents: a plain vowel (and n) also takes its accented forms
_ACCENTED = {"a": "aáàâä", "e": "eéèêë", "i": "iíìîï", "o": "oóòôö", "u": "uúùûü", "n": "nñ"}


def _unmarked(text):
	return "".join(
		c for c in unicodedata.normalize("NFD", text) if not unicodedata.category(c).startswith("M")
	)


def normalize(text):
	"""Lowercase without accents: «Batería» → «bateria»."""
	return _unmarked(str(text or "").lower())


def words(query):
	"""The query's words, stopwords dropped (all of them kept when the query is only stopwords), at most eight."""
	raw = [w for w in _SPLIT.split(normalize(query).strip()) if w]
	kept = [w for w in raw if w not in STOP]
	return (kept or raw)[:MAX_WORDS]


def regex_of(query):
	"""The regular expression a query between slashes stands for, accents dropped; None for words or a pattern that does not compile."""
	found = _PATTERN.match(str(query or ""))
	if not found or len(found.group(1)) > PATTERN_MAX:
		return None
	text = _unmarked(found.group(1))
	try:
		re.compile(text)
	except re.error:
		return None
	return text


def sql_pattern(regex):
	"""`regex` for MariaDB's REGEXP, a plain vowel open to its accented forms; a pattern with «(?» goes as typed."""
	if "(?" in regex:
		return regex
	out, i, in_class = [], 0, False
	while i < len(regex):
		c = regex[i]
		if c == "\\":
			end = i + 2
			if regex[i + 1 : i + 2] in ("p", "P", "x", "N") and regex[end : end + 1] == "{":
				end = regex.find("}", end) + 1 or len(regex)
			out.append(regex[i:end])
			i = end
			continue
		if in_class:
			in_class = c != "]"
		elif c == "[":
			in_class = True
			if regex[i + 1 : i + 2] == "]":
				out.append("[]")
				i += 2
				continue
		elif c == "{":
			end = regex.find("}", i) + 1 or len(regex)
			out.append(regex[i:end])
			i = end
			continue
		elif c.lower() in _ACCENTED:
			out.append(f"[{_ACCENTED[c.lower()]}]")
			i += 1
			continue
		out.append(c)
		i += 1
	return "".join(out)


def _like(word):
	return "%" + word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


def matches(query, *texts):
	"""Whether the texts answer the query: every word in one of them, or the pattern in one."""
	regex = regex_of(query)
	if regex:
		compiled = re.compile(regex, re.I)
		return any(compiled.search(normalize(t)) for t in texts if t)
	found = words(query)
	hay = [normalize(t) for t in texts if t]
	return all(any(w in h for h in hay) for w in found)


def criterion(doctype, fields, query):
	"""The condition the query puts on `fields` of `doctype`, for frappe.get_list's filters; None when nothing was typed."""
	fields = [f for f in fields if f]
	regex = regex_of(query)
	found = None if regex else words(query)
	if not fields or not (regex or found):
		return None
	table = frappe.qb.DocType(doctype)
	if regex:
		return reduce(operator.or_, [table[f].regexp(sql_pattern(regex)) for f in fields])
	return reduce(
		operator.and_, [reduce(operator.or_, [table[f].like(_like(w)) for f in fields]) for w in found]
	)


def or_filters(doctype, fields, query):
	"""frappe.get_list's or_filters for a search box: one condition, every word in one of `fields` (or the pattern on any); None when nothing was typed."""
	found = criterion(doctype, fields, query)
	return None if found is None else [found]


def filters(doctype, fields, query, base=None):
	"""`base` (dict or list filters, or None) with the query's criterion() added, in place of an or_filters per field."""
	found = criterion(doctype, fields, query)
	if found is None:
		return base
	if base is None:
		return [found]
	if isinstance(base, dict):
		return [base, found]
	return [*base, found]


def sql(columns, query, prefix="q"):
	"""(clause, values) for raw SQL: every word in some column, or the pattern on any; ("1=1", {}) when nothing was typed."""
	regex = regex_of(query)
	if regex and columns:
		return "(" + " OR ".join(f"{c} REGEXP %({prefix}_re)s" for c in columns) + ")", {
			f"{prefix}_re": sql_pattern(regex)
		}
	found = words(query)
	if not found or not columns:
		return "1=1", {}
	clauses, values = [], {}
	for i, w in enumerate(found):
		values[f"{prefix}{i}"] = _like(w)
		clauses.append("(" + " OR ".join(f"{c} LIKE %({prefix}{i})s" for c in columns) + ")")
	return " AND ".join(clauses), values


def in_order(query):
	"""One LIKE value with the words in the order typed («pan sm a05» → %pan%sm%a05%), for a query that takes a single pattern."""
	found = [w for w in _SPLIT.split(str(query or "").strip()) if w]
	if not found:
		return ""
	if len(found) == 1:
		return found[0]
	return "%".join(found)


@frappe.whitelist()
@http_cache(max_age=60, stale_while_revalidate=5 * 60)
def search_link(
	doctype: str,
	txt: str,
	query: str | None = None,
	filters: str | dict | list | None = None,
	page_length: int = 10,
	searchfield: str | None = None,
	reference_doctype: str | None = None,
	ignore_user_permissions: bool = False,
	*,
	link_fieldname: str | None = None,
):
	"""Desk's link search (every Link field and picker) with the words in any order: «pan sm a05» finds «Pantalla SM A05 ORI», «tere coro» finds «Teresa Rubí Garcia Coronado» across her first and last name."""
	from frappe.desk.search import search_link as desk_search_link

	def run(text, size):
		return desk_search_link(
			doctype,
			text,
			query,
			filters,
			size,
			searchfield,
			reference_doctype,
			ignore_user_permissions,
			link_fieldname=link_fieldname,
		)

	regex = regex_of(txt)
	typed = (
		re.findall(r"[0-9A-Za-zÀ-ÿ]+", regex)
		if regex
		else [w for w in _SPLIT.split(str(txt or "").strip()) if w]
	)
	if not regex and len(typed) < 2:
		return run(" ".join(typed), page_length)
	size = max(1, int(page_length or 10))
	found = [] if regex else run(in_order(txt), size)
	if len(found) < size:
		# each field is read on its own: words that span two fields, or a pattern, come from the
		# rows of the longest word typed
		seen = {row.get("value") for row in found}
		for row in run(max(typed, key=len, default=""), size * 5):
			texts = (row.get("value"), row.get("label"), row.get("description"))
			if row.get("value") not in seen and matches(txt, *texts):
				found.append(row)
				seen.add(row.get("value"))
				if len(found) == size:
					break
	return found
