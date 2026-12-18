"""Fail when a server message reaches an es-MX worker untranslated."""

import ast
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CATALOG = ROOT / "crm/locale/es.po"
BASELINE = Path(__file__).resolve().parent / "server_translations_baseline.json"


def _unquote(line):
	return ast.literal_eval(line)


def catalog(path):
	"""{(msgctxt, msgid): msgstr} of a gettext catalog; fuzzy entries count as untranslated."""
	entries, entry, field = {}, {}, None

	def close():
		if entry.get("msgid") and not entry.get("fuzzy"):
			entries[(entry.get("msgctxt"), entry["msgid"])] = entry.get("msgstr", "")

	for line in path.read_text(encoding="utf-8").splitlines():
		starts_next = line.startswith(("#", "msgctxt ", "msgid ")) and "msgstr" in entry
		if not line.strip() or starts_next:
			close()
			entry, field = {}, None
		if line.startswith("#,") and "fuzzy" in line:
			entry["fuzzy"] = True
		elif line.startswith(("msgctxt ", "msgid ", "msgstr ")):
			field, _, value = line.partition(" ")
			entry[field] = _unquote(value)
		elif line.startswith('"') and field:
			entry[field] += _unquote(line)
	close()
	return entries


def _sources(root):
	for path in sorted((root / "crm").rglob("*.py")):
		relative = path.relative_to(root).as_posix()
		if "/tests/" in relative or "/patches/" in relative or path.name.startswith("test_"):
			continue
		yield relative, path


def _is_translate(func):
	if isinstance(func, ast.Name):
		return func.id == "_"
	return isinstance(func, ast.Attribute) and func.attr == "_" and ast.unparse(func.value) == "frappe"


def literals(root):
	"""(path, line, msgctxt, msgid) of every `_()` / `frappe._()` call whose message is a literal."""
	found = []
	for relative, path in _sources(root):
		tree = ast.parse(path.read_text(encoding="utf-8"), filename=relative)
		for node in ast.walk(tree):
			if not (isinstance(node, ast.Call) and _is_translate(node.func)):
				continue
			if not node.args or not isinstance(node.args[0], ast.Constant):
				continue
			msgid = node.args[0].value
			if not isinstance(msgid, str) or not msgid:
				continue
			context = node.args[2] if len(node.args) > 2 else None
			for keyword in node.keywords:
				if keyword.arg == "context":
					context = keyword.value
			context = context.value if isinstance(context, ast.Constant) else None
			found.append((relative, node.lineno, context, msgid))
	return found


def _is_user_notice(func):
	return (
		isinstance(func, ast.Attribute)
		and func.attr in ("throw", "msgprint")
		and ast.unparse(func.value) == "frappe"
	)


def fstring_translations(root):
	"""(path, line) of every `_()` / `frappe._()` called with an f-string."""
	found = []
	for relative, path in _sources(root):
		tree = ast.parse(path.read_text(encoding="utf-8"), filename=relative)
		for node in ast.walk(tree):
			if (
				isinstance(node, ast.Call)
				and _is_translate(node.func)
				and node.args
				and isinstance(node.args[0], ast.JoinedStr)
			):
				found.append((relative, node.lineno))
	return found


def unwrapped_throws(root):
	"""(path, line, call_name) of frappe.throw/msgprint given a raw string or f-string."""
	found = []
	for relative, path in _sources(root):
		tree = ast.parse(path.read_text(encoding="utf-8"), filename=relative)
		for node in ast.walk(tree):
			if not (isinstance(node, ast.Call) and _is_user_notice(node.func)):
				continue
			name = f"frappe.{node.func.attr}"
			if node.args and (
				(
					isinstance(node.args[0], ast.Constant)
					and isinstance(node.args[0].value, str)
					and node.args[0].value
				)
				or isinstance(node.args[0], ast.JoinedStr)
			):
				found.append((relative, node.lineno, name))
			for kw in node.keywords:
				if kw.arg in ("msg", "title") and (
					(
						isinstance(kw.value, ast.Constant)
						and isinstance(kw.value.value, str)
						and kw.value.value
					)
					or isinstance(kw.value, ast.JoinedStr)
				):
					found.append((relative, node.lineno, f"{name}({kw.arg}=)"))
	return found


def untranslated(root, messages):
	"""{(msgctxt, msgid): first (path, line)} of the literals without a msgstr."""
	missing = {}
	for relative, line, context, msgid in literals(root):
		key = (context, msgid)
		if not (messages.get(key) or messages.get((None, msgid))):
			missing.setdefault(key, (relative, line))
	return missing


def load_baseline(path):
	return {(context, msgid) for context, msgid in json.loads(path.read_text(encoding="utf-8"))}


def write_baseline(path, keys):
	rows = sorted(keys, key=lambda key: (key[1], key[0] or ""))
	lines = ",\n".join(json.dumps(list(key), ensure_ascii=False) for key in rows)
	path.write_text(f"[\n{lines}\n]\n", encoding="utf-8")


def main(argv, root=ROOT, catalog_path=CATALOG, baseline_path=BASELINE):
	missing = untranslated(root, catalog(catalog_path))
	baseline = load_baseline(baseline_path)
	new = {key: where for key, where in missing.items() if key not in baseline}
	stale = baseline - set(missing)
	fstrings = fstring_translations(root)
	raw_throws = unwrapped_throws(root)
	if "--prune" in argv:
		write_baseline(baseline_path, baseline - stale)
		print(f"{baseline_path.name}: dropped {len(stale)} translated message(s)")
		return 0
	for (context, msgid), (relative, line) in sorted(new.items(), key=lambda item: item[1]):
		label = f" (context {context!r})" if context else ""
		print(f"{relative}:{line}: no es-MX msgstr in crm/locale/es.po for {msgid!r}{label}")
	for relative, line in fstrings:
		print(
			f"{relative}:{line}: _() called with an f-string; use _('... {{0}}').format(...) so gettext can match it"
		)
	for relative, line, name in raw_throws:
		print(f"{relative}:{line}: {name} passes an unwrapped string literal; wrap user-facing copy in _()")
	if new or fstrings or raw_throws:
		print(
			"Write the message in English and add its msgstr at the end of crm/locale/es.po "
			"(with a msgctxt when the English word needs two Spanish ones)."
		)
	if stale:
		print(
			f"{len(stale)} message(s) in {baseline_path.name} have a msgstr now or left the code: "
			"run `python3 scripts/ci/check_server_translations.py --prune`."
		)
	return 1 if new or stale or fstrings or raw_throws else 0


if __name__ == "__main__":
	sys.exit(main(sys.argv[1:]))
