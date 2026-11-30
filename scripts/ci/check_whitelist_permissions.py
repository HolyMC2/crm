"""Fail when a whitelisted method in crm reaches no permission check and nobody said why.

A function checks permission when its own code (its body, not its docstring, comments,
decorators or nested functions) calls `check_permission` or `frappe.only_for`; calls
`has_permission` with `throw=True` or as the test of an if, while, assert or comprehension;
calls `frappe.get_list` / `frappe.db.get_list` with no `ignore_permissions` but `False`; raises
`PermissionError` or passes it to `throw`; or inserts, saves or submits a document it got from
`frappe.get_doc` / `frappe.new_doc` / `frappe.get_single` (or `self` in a class) while nothing
in it sets `ignore_permissions` and no `**` keywords are passed. A method passes when it checks, or calls a
crm function that does, followed through its imports (`from crm.x import f`, relative imports,
`import crm.x as m`, `self.f`) as deep as the calls go. Everything else needs an entry in
whitelist_permissions.json with the reason it is safe; an entry for a method that now passes, or
no longer exists, fails too.

Gaps: an insert or save of some other record counts as the method's check, since Frappe checks
the caller on it; a call through a variable, a callback or a hook is not followed; guest methods
(allow_guest) are left to semgrep's guest-whitelisted-method rule.
"""

import ast
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ALLOWLIST = Path(__file__).resolve().parent / "whitelist_permissions.json"
WRITES = {"insert", "save", "submit"}
DOCUMENTS = {"frappe.get_doc", "frappe.new_doc", "frappe.get_single"}
NESTED = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda, ast.ClassDef)
BLOCKS = (
	ast.If,
	ast.For,
	ast.AsyncFor,
	ast.While,
	ast.With,
	ast.AsyncWith,
	ast.Try,
	ast.TryStar,
	ast.ExceptHandler,
)


def _dotted(node):
	try:
		return ast.unparse(node)
	except Exception:
		return ""


def _keyword(call, name):
	return next((k.value for k in call.keywords if k.arg == name), None)


def _true(node):
	return isinstance(node, ast.Constant) and node.value is True


def _false(node):
	return isinstance(node, ast.Constant) and node.value is False


def _names_permission_error(node):
	return any(
		(isinstance(n, ast.Name) and n.id == "PermissionError")
		or (isinstance(n, ast.Attribute) and n.attr == "PermissionError")
		for n in ast.walk(node)
	)


def _own_nodes(function):
	"""The function's own code: its body without nested functions, lambdas or classes."""
	stack = [node for node in function.body if not isinstance(node, NESTED)]
	while stack:
		node = stack.pop()
		yield node
		stack.extend(child for child in ast.iter_child_nodes(node) if not isinstance(child, NESTED))


def _tested(nodes):
	"""ids of the calls that sit in the test of an if, while, assert, ternary or comprehension."""
	ids = set()
	for node in nodes:
		if isinstance(node, ast.If | ast.While | ast.IfExp | ast.Assert):
			tests = [node.test]
		elif isinstance(node, ast.comprehension):
			tests = node.ifs
		else:
			continue
		ids.update(id(n) for test in tests for n in ast.walk(test) if isinstance(n, ast.Call))
	return ids


def _skips_checks(nodes):
	"""Whether the code names ignore_permissions anywhere: a keyword, an attribute or a string."""
	return any(
		(isinstance(node, ast.keyword) and node.arg == "ignore_permissions" and not _false(node.value))
		or (isinstance(node, ast.Attribute) and node.attr == "ignore_permissions")
		or (isinstance(node, ast.Constant) and node.value == "ignore_permissions")
		for node in nodes
	)


def _documents(nodes):
	"""Names bound to frappe.get_doc / frappe.new_doc in this code."""
	names = set()
	for node in nodes:
		if isinstance(node, ast.Assign) and isinstance(node.value, ast.Call):
			if _dotted(node.value.func) in DOCUMENTS:
				names.update(t.id for t in node.targets if isinstance(t, ast.Name))
	return names


def _is_document(receiver, documents, in_class):
	if isinstance(receiver, ast.Call):
		return _dotted(receiver.func) in DOCUMENTS
	if isinstance(receiver, ast.Name):
		return receiver.id in documents or (receiver.id == "self" and in_class)
	return False


def _checks(function, in_class=False):
	"""Whether this function's own code checks the caller's permission."""
	nodes = list(_own_nodes(function))
	tested = _tested(nodes)
	skips = _skips_checks(nodes)
	documents = _documents(nodes)
	for node in nodes:
		if isinstance(node, ast.Raise) and node.exc is not None and _names_permission_error(node.exc):
			return True
		if not isinstance(node, ast.Call):
			continue
		func = node.func
		name = func.attr if isinstance(func, ast.Attribute) else func.id if isinstance(func, ast.Name) else ""
		owner = _dotted(func.value) if isinstance(func, ast.Attribute) else ""
		expanded = any(k.arg is None for k in node.keywords)
		if name == "check_permission" or (name == "only_for" and owner == "frappe"):
			return True
		if name == "has_permission" and (_true(_keyword(node, "throw")) or id(node) in tested):
			return True
		if (
			name == "get_list"
			and owner in ("frappe", "frappe.db")
			and (_keyword(node, "ignore_permissions") is None or _false(_keyword(node, "ignore_permissions")))
			and not expanded
		):
			return True
		if name == "throw" and any(
			_names_permission_error(arg) for arg in [*node.args, *(k.value for k in node.keywords)]
		):
			return True
		if (
			name in WRITES
			and isinstance(func, ast.Attribute)
			and not node.args
			and not expanded
			and not skips
			and _is_document(func.value, documents, in_class)
		):
			return True
	return False


def _module_name(relative):
	return relative.removesuffix(".py").removesuffix("/__init__").replace("/", ".")


def _imports(tree, module, package):
	"""{local name: ("module", dotted) or ("from", module, name)} for what it imports from crm."""
	names = {}
	for node in ast.walk(tree):
		if isinstance(node, ast.Import):
			for alias in node.names:
				if alias.name.startswith("crm."):
					names[alias.asname or alias.name] = ("module", alias.name)
		elif isinstance(node, ast.ImportFrom):
			source = node.module or ""
			if node.level:
				base = module.split(".")
				drop = node.level - 1 if package else node.level
				source = ".".join(base[: len(base) - drop] + ([source] if source else []))
			if not (source == "crm" or source.startswith("crm.")):
				continue
			for alias in node.names:
				local = alias.asname or alias.name
				names[local] = ("from", source, alias.name)
	return names


def scan(root):
	"""({key: (checks, [callee keys])}, {method key: function key}) for crm's non-test code."""
	functions, methods = {}, {}
	modules = {}
	for path in sorted((root / "crm").rglob("*.py")):
		relative = path.relative_to(root).as_posix()
		if "/tests/" in relative or "/patches/" in relative or path.name.startswith("test_"):
			continue
		modules[_module_name(relative)] = (
			relative,
			ast.parse(path.read_text(encoding="utf-8"), filename=relative),
		)
	for module, (relative, tree) in modules.items():
		imports = _imports(tree, module, relative.endswith("__init__.py"))
		scopes = [(tree, "")]
		while scopes:
			parent, prefix = scopes.pop()
			for node in ast.iter_child_nodes(parent):
				if isinstance(node, ast.ClassDef):
					scopes.append((node, f"{node.name}."))
				elif isinstance(node, BLOCKS):
					scopes.append((node, prefix))
				elif isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
					key = f"{module}:{prefix}{node.name}"
					functions[key] = (
						_checks(node, in_class=bool(prefix)),
						_callees(node, module, prefix, imports, modules),
					)
					kind = _whitelist(node)
					if kind == "user":
						methods[f"{relative}:{prefix}{node.name}"] = key
	return functions, methods


def _callees(function, module, prefix, imports, modules):
	keys = []
	for node in _own_nodes(function):
		if not isinstance(node, ast.Call):
			continue
		func = node.func
		if isinstance(func, ast.Name):
			target = imports.get(func.id)
			if target and target[0] == "from":
				source, name = target[1], target[2]
				keys.append(f"{source}:{name}" if source in modules else f"{source}.{name}:")
			else:
				keys.append(f"{module}:{func.id}")
		elif isinstance(func, ast.Attribute):
			owner = func.value
			if isinstance(owner, ast.Name) and owner.id == "self" and prefix:
				keys.append(f"{module}:{prefix}{func.attr}")
			elif isinstance(owner, ast.Name) and owner.id in imports:
				target = imports[owner.id]
				source = target[1] if target[0] == "module" else f"{target[1]}.{target[2]}"
				keys.append(f"{source}:{func.attr}")
			elif _dotted(owner).startswith("crm."):
				keys.append(f"{_dotted(owner)}:{func.attr}")
	return keys


def _whitelist(node):
	for decorator in node.decorator_list:
		target = decorator.func if isinstance(decorator, ast.Call) else decorator
		if _dotted(target).endswith("whitelist"):
			keywords = decorator.keywords if isinstance(decorator, ast.Call) else []
			return "guest" if any(k.arg == "allow_guest" and _true(k.value) for k in keywords) else "user"
	return None


def unchecked(root):
	functions, methods = scan(root)
	guarded = {key for key, (checks, _) in functions.items() if checks}
	while True:
		grown = guarded | {
			key for key, (_, callees) in functions.items() if any(callee in guarded for callee in callees)
		}
		if grown == guarded:
			break
		guarded = grown
	return sorted(method for method, key in methods.items() if key not in guarded)


def main(root=ROOT, allowlist_path=ALLOWLIST):
	found = set(unchecked(root))
	allowed = json.loads(allowlist_path.read_text(encoding="utf-8"))
	new = sorted(found - set(allowed))
	stale = sorted(set(allowed) - found)
	for key in new:
		print(f"{key}: whitelisted method reaches no permission check")
	if new:
		print(
			"Check the caller's permission on the server (check_permission, only_for, has_permission with "
			f"throw=True, get_list), or add the method to {allowlist_path.name} with the reason it is safe."
		)
	for key in stale:
		print(f"{key}: listed in {allowlist_path.name} but it checks permission now, or is gone: remove it")
	return 1 if new or stale else 0


if __name__ == "__main__":
	sys.exit(main())
