"""Verify frontend crm.* API calls exist as @frappe.whitelist() endpoints and pass valid kwargs."""

import ast
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREFIX_RE = re.compile(
	r"""(?:const|let|export\s+const)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*['"](crm\.[a-zA-Z0-9_.]+)['"]"""
)
DIRECT_STR_RE = re.compile(r"""['"](crm\.[a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)+)['"]""")
API_URL_RE = re.compile(r"""/api/method/(crm\.[a-zA-Z0-9_.]+)""")
FN_CALL_RE = re.compile(r"""([a-zA-Z_$][a-zA-Z0-9_$]*)\(\s*(['"])(crm\.[a-zA-Z0-9_.]+)\2\s*,\s*\{""")
ZERO_ARG_CALL_RE = re.compile(r"""\bcall\(\s*(['"])(crm\.[a-zA-Z0-9_.]+)\1\s*\)""")
RESOURCE_VAR_RE = re.compile(r"""const\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=\s*createResource\(\s*\{""")
NON_ENDPOINTS = {"crm.workload.queue.v2", "crm.deal_queue."}
SKIP_FN_PAYLOAD = {"createResource", "createListResource", "createDocumentResource"}


def collect_whitelisted(root):
	"""Return {dotted_path: {file, line, all_params, required, has_varkw}} for crm/."""
	endpoints = {}
	for path in sorted((root / "crm").rglob("*.py")):
		rel = path.relative_to(root).as_posix()
		if "/tests/" in rel or "/patches/" in rel or path.name.startswith("test_"):
			continue
		mod = rel.removesuffix(".py").removesuffix("/__init__").replace("/", ".")
		tree = ast.parse(path.read_text(encoding="utf-8"), filename=rel)

		def visit(body, cls=None):
			for node in body:
				if isinstance(node, ast.ClassDef):
					visit(node.body, cls=node.name)
				elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
					if not any(
						ast.unparse(d.func if isinstance(d, ast.Call) else d).endswith("whitelist")
						for d in node.decorator_list
					):
						continue
					args = node.args
					pos = [a.arg for a in args.posonlyargs] + [a.arg for a in args.args]
					kwonly = [a.arg for a in args.kwonlyargs]
					if cls and pos and pos[0] == "self":
						pos = pos[1:]
					n_def = len(args.defaults)
					req_pos = pos[: len(pos) - n_def] if n_def else pos
					req_kw = [
						a.arg for a, d in zip(args.kwonlyargs, args.kw_defaults, strict=False) if d is None
					]
					key = f"{mod}.{cls}.{node.name}" if cls else f"{mod}.{node.name}"
					endpoints[key] = {
						"file": rel,
						"line": node.lineno,
						"all_params": set(pos + kwonly),
						"required": set(req_pos + req_kw),
						"has_varkw": args.kwarg is not None,
					}

		visit(tree.body)
	return endpoints


def _extract_braces(text, start_idx):
	depth, in_str, esc, i = 0, None, False, start_idx
	while i < len(text):
		ch = text[i]
		if in_str:
			if esc:
				esc = False
			elif ch == "\\":
				esc = True
			elif ch == in_str:
				in_str = None
		else:
			if ch in ("'", '"', "`"):
				in_str = ch
			elif ch == "{":
				depth += 1
			elif ch == "}":
				depth -= 1
				if depth == 0:
					return text[start_idx : i + 1]
		i += 1
	return None


def _object_keys(obj_str):
	if not obj_str or not obj_str.startswith("{") or not obj_str.endswith("}"):
		return None
	inner = obj_str[1:-1]
	keys, has_spread, depth, in_str, esc, token, parts = set(), False, 0, None, False, [], []
	for ch in inner:
		if in_str:
			token.append(ch)
			if esc:
				esc = False
			elif ch == "\\":
				esc = True
			elif ch == in_str:
				in_str = None
		elif ch in ("'", '"', "`"):
			in_str = ch
			token.append(ch)
		elif ch in ("{", "[", "("):
			depth += 1
			token.append(ch)
		elif ch in ("}", "]", ")"):
			depth -= 1
			token.append(ch)
		elif ch == "," and depth == 0:
			parts.append("".join(token).strip())
			token = []
		else:
			token.append(ch)
	if token:
		parts.append("".join(token).strip())
	for part in parts:
		part = re.sub(r"/\*.*?\*/", "", re.sub(r"//[^\n]*", "", part), flags=re.S).strip()
		if not part:
			continue
		if part.startswith("..."):
			has_spread = True
			continue
		m = re.match(r"""^(['"]?)([a-zA-Z_$][a-zA-Z0-9_$]*)\1\s*(?::|$)""", part)
		if m:
			keys.add(m.group(2))
		else:
			has_spread = True
	return keys, has_spread


def _frontend_sources(root):
	src = root / "frontend" / "src"
	if not src.exists():
		return []
	out = []
	for path in sorted(src.rglob("*")):
		if not path.is_file() or path.suffix not in (".vue", ".js", ".ts", ".mjs"):
			continue
		rel = path.relative_to(root).as_posix()
		if rel.startswith(
			("frontend/src/vendor/", "frontend/src/components/ui/", "frontend/src/framework-ui/")
		):
			continue
		out.append((rel, path.read_text(encoding="utf-8", errors="ignore")))
	return out


def _discover_wrappers(sources):
	wrappers = {}
	for _, text in sources:
		prefixes = {m.group(1): m.group(2) for m in PREFIX_RE.finditer(text)}
		if not prefixes:
			continue
		for m in re.finditer(
			r"export\s+(?:async\s+)?function\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(\s*([a-zA-Z_][a-zA-Z0-9_]*)",
			text,
		):
			fn_name, arg0 = m.group(1), m.group(2)
			snippet = text[m.start() : m.start() + 500]
			for var, base in prefixes.items():
				if f"${{{var}}}.${{{arg0}}}" in snippet or f"${{{var}}}${{{arg0}}}" in snippet:
					wrappers[fn_name] = base.rstrip(".")
	return wrappers


def _check_payload(findings, rel, line, ep, obj_str, sig):
	parsed = _object_keys(obj_str)
	if not parsed:
		return
	keys, has_spread = parsed
	if not sig["has_varkw"]:
		extra = sorted(keys - sig["all_params"])
		if extra:
			findings.append(f"{rel}:{line}: {ep} passes unknown kwarg(s) {extra}")
	if not has_spread:
		missing = sorted(sig["required"] - keys)
		if missing:
			findings.append(f"{rel}:{line}: {ep} omits required kwarg(s) {missing}")


def check(root=ROOT):
	"""Return list of frontend-to-backend crm.* contract drift messages."""
	endpoints = collect_whitelisted(root)
	sources = _frontend_sources(root)
	wrappers = _discover_wrappers(sources)
	wrap_re = (
		re.compile(
			r"\b(" + "|".join(re.escape(w) for w in sorted(wrappers)) + r""")\(\s*['"]([a-zA-Z0-9_]+)['"]"""
		)
		if wrappers
		else None
	)
	findings = []

	for rel, text in sources:
		prefixes = {m.group(1): m.group(2) for m in PREFIX_RE.finditer(text)}
		prefix_vals = set(prefixes.values())

		for m in API_URL_RE.finditer(text):
			ep = m.group(1)
			if ep not in endpoints:
				findings.append(f"{rel}:{text[:m.start()].count(chr(10)) + 1}: unknown endpoint {ep}")

		for lineno, line in enumerate(text.splitlines(), 1):
			for m in DIRECT_STR_RE.finditer(line):
				ep = m.group(1)
				if ep in NON_ENDPOINTS:
					continue
				if ep in prefix_vals and re.search(r"=\s*['\"]" + re.escape(ep) + r"['\"]", line):
					continue
				if ep not in endpoints:
					findings.append(f"{rel}:{lineno}: unknown endpoint {ep}")

		for var, base in prefixes.items():
			if base in NON_ENDPOINTS:
				continue
			for pat in (
				re.compile(r"`\$\{" + re.escape(var) + r"\}(\.?[a-zA-Z0-9_]+)`"),
				re.compile(r"\b" + re.escape(var) + r"""\s*\+\s*['"](\.?[a-zA-Z0-9_]+)['"]"""),
			):
				for m in pat.finditer(text):
					ep = base + m.group(1)
					ln = text[: m.start()].count("\n") + 1
					if ep not in endpoints:
						findings.append(f"{rel}:{ln}: unknown endpoint {ep}")
						continue
					cm = re.match(r"\s*,\s*\{", text[m.end() : m.end() + 25])
					if cm:
						_check_payload(
							findings,
							rel,
							ln,
							ep,
							_extract_braces(text, m.end() + cm.end() - 1),
							endpoints[ep],
						)

		if wrap_re:
			for m in wrap_re.finditer(text):
				ep = f"{wrappers[m.group(1)]}.{m.group(2)}"
				ln = text[: m.start()].count("\n") + 1
				if ep not in endpoints:
					findings.append(f"{rel}:{ln}: unknown endpoint {ep}")
					continue
				cm = re.match(r"\s*,\s*\{", text[m.end() : m.end() + 25])
				if cm:
					_check_payload(
						findings, rel, ln, ep, _extract_braces(text, m.end() + cm.end() - 1), endpoints[ep]
					)

		for m in FN_CALL_RE.finditer(text):
			fn, ep = m.group(1), m.group(3)
			if fn in SKIP_FN_PAYLOAD or ep not in endpoints:
				continue
			ln = text[: m.start()].count("\n") + 1
			_check_payload(findings, rel, ln, ep, _extract_braces(text, m.end() - 1), endpoints[ep])

		for m in ZERO_ARG_CALL_RE.finditer(text):
			ep = m.group(2)
			if ep in endpoints and endpoints[ep]["required"]:
				ln = text[: m.start()].count("\n") + 1
				findings.append(
					f"{rel}:{ln}: {ep} omits required kwarg(s) {sorted(endpoints[ep]['required'])}"
				)

		res_vars = {}
		for rm in RESOURCE_VAR_RE.finditer(text):
			obj = _extract_braces(text, rm.end() - 1)
			um = obj and re.search(r"""url\s*:\s*['"](crm\.[a-zA-Z0-9_.]+)['"]""", obj)
			if um and um.group(1) in endpoints:
				res_vars[rm.group(1)] = um.group(1)
		for vname, ep in res_vars.items():
			for sm in re.finditer(r"\b" + re.escape(vname) + r"\.(?:submit|fetch|reload)\(\s*\{", text):
				ln = text[: sm.start()].count("\n") + 1
				_check_payload(findings, rel, ln, ep, _extract_braces(text, sm.end() - 1), endpoints[ep])

	return sorted(set(findings))


def main(root=ROOT):
	findings = check(root)
	for line in findings:
		print(line)
	return 1 if findings else 0


if __name__ == "__main__":
	sys.exit(main())
