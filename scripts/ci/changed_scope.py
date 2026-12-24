"""Decide which native CRM jobs a change needs (SHELL-D10, Shell SPEC §6.4 A6)."""

import argparse
import ast
import fnmatch
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import reach
from check_server_translations import catalog

ROOT = Path(__file__).resolve().parents[2]

# Fast-tier static checks, allowlists and CI self-tests under scripts/ci/ that never run inside
# Docker or migrate; everything else under scripts/ci/ still triggers native/migration/shell jobs.
STATIC_CI_PATHS = (
	"scripts/ci/check_api_contracts.py",
	"scripts/ci/check_po_duplicates.py",
	"scripts/ci/check_server_translations.py",
	"scripts/ci/check_slop.py",
	"scripts/ci/check_test_runs.py",
	"scripts/ci/check_whitelist_permissions.py",
	"scripts/ci/commit.sh",
	"scripts/ci/gate.py",
	"scripts/ci/server_translations_baseline.json",
	"scripts/ci/test_check_slop.py",
	"scripts/ci/test_check_test_runs.py",
	"scripts/ci/test_ci.py",
	"scripts/ci/test_reach.py",
	"scripts/ci/test_runs.toml",
	"scripts/ci/test_skipped_tests.py",
	"scripts/ci/whitelist_permissions.json",
)

# All the native jobs' container takes of the commit (inside-container.sh; test_ci.py holds this to it), and
# the workflows that start it. fnmatch's `*` also matches `/`, so "frontend/*" is the whole tree.
NATIVE_PATHS = (
	"crm/*",
	"pyproject.toml",
	"frontend/src/vendor/muelle-shell/contracts/registry.ts",
	"scripts/ci/*",
	".github/workflows/server-tests.yml",
	".github/workflows/migration-test.yml",
	".github/actions/setup-native-environment/*",
)
FAST_PATH = ("frontend/*", "docs/*", "*.md", "crm/locale/*.pot", *STATIC_CI_PATHS)
LOCALE = "crm/locale/*.po"

# Shell APIs and their tests, plus the CI that runs them (so a change to the job proves itself).
SHELL_PATHS = (
	"crm/api/shell*.py",
	"crm/api/documentos*",
	"crm/api/documentos/*",
	"crm/tests/test_shell*.py",
	"crm/tests/test_documentos*.py",
	"frontend/src/vendor/muelle-shell/contracts/registry.ts",
	"scripts/ci/*",
	".github/workflows/server-tests.yml",
	".github/actions/setup-native-environment/*",
)
SHELL_TESTS = ("crm/tests/test_shell*.py", "crm/tests/test_documentos*.py")
# A test module elsewhere joins the Shell APIs job with this line (at the start of a line).
SHELL_MARKER = "# ci: shell-apis"


# What migrate applies, besides the modules the install and migrate hooks reach (migrate_modules).
MIGRATION_PATHS = (
	"crm/*.json",
	"crm/modules.txt",
	"crm/patches.txt",
	"crm/patches/*",
	"crm/hooks.py",
	"scripts/ci/*",
	".github/workflows/migration-test.yml",
	".github/actions/setup-native-environment/*",
)
MIGRATE_HOOKS = ("before_install", "after_install", "before_migrate", "after_migrate")


def _is_type_checking_guard(node):
	"""Return True for `if TYPE_CHECKING:` or `if typing.TYPE_CHECKING:` guards."""
	if not isinstance(node, ast.If):
		return False
	test = node.test
	return (isinstance(test, ast.Name) and test.id == "TYPE_CHECKING") or (
		isinstance(test, ast.Attribute) and test.attr == "TYPE_CHECKING"
	)


def _is_whitelisted_method(node):
	"""Return True for methods decorated with `@frappe.whitelist`."""
	for dec in node.decorator_list:
		func = dec.func if isinstance(dec, ast.Call) else dec
		if isinstance(func, ast.Attribute) and func.attr == "whitelist":
			return True
		if isinstance(func, ast.Name) and func.id == "whitelist":
			return True
	return False


def _dotted_attr(node):
	"""Return dotted attribute chain for `a.b.c`, or None if non-name rooted."""
	parts = []
	cur = node
	while isinstance(cur, ast.Attribute):
		parts.append(cur.attr)
		cur = cur.value
	if isinstance(cur, ast.Name):
		parts.append(cur.id)
		return ".".join(reversed(parts))
	return None


def _walk_runtime(node):
	"""Yield AST nodes executed at runtime, skipping `if TYPE_CHECKING:` and whitelisted class methods."""
	stack = [node]
	while stack:
		cur = stack.pop()
		if _is_type_checking_guard(cur):
			stack.extend(cur.orelse)
			continue
		yield cur
		if isinstance(cur, ast.ClassDef):
			for child in cur.body:
				if isinstance(child, ast.FunctionDef | ast.AsyncFunctionDef) and _is_whitelisted_method(
					child
				):
					continue
				stack.append(child)
			stack.extend(cur.bases)
			stack.extend(cur.decorator_list)
		else:
			stack.extend(ast.iter_child_nodes(cur))


def migrate_modules(root=ROOT):
	"""Return crm/… .py paths reachable from install and migrate hooks."""
	files = {}
	for path in (root / "crm").rglob("*.py"):
		parts = path.relative_to(root).with_suffix("").parts
		files[".".join(parts[:-1] if parts[-1] == "__init__" else parts)] = path

	def resolve(dotted):
		parts = dotted.split(".")
		while parts:
			if ".".join(parts) in files:
				return ".".join(parts)
			parts.pop()
		return None

	def resolve_import_node(node, current_mod):
		results = []
		if isinstance(node, ast.Import):
			for alias in node.names:
				if alias.name == "crm" or alias.name.startswith("crm."):
					tmod = resolve(alias.name)
					if tmod:
						local = alias.asname or alias.name.split(".")[0]
						results.append((local, tmod, ""))
		elif isinstance(node, ast.ImportFrom):
			if node.level:
				pkg_parts = current_mod.split(".")
				if files[current_mod].name != "__init__.py":
					pkg_parts = pkg_parts[:-1]
				if node.level > 1:
					pkg_parts = pkg_parts[: -(node.level - 1)]
				base = ".".join(pkg_parts + ([node.module] if node.module else []))
			else:
				base = node.module or ""
			if not (base == "crm" or base.startswith("crm.")):
				return results
			for alias in node.names:
				full = f"{base}.{alias.name}" if alias.name != "*" else base
				tmod = resolve(full)
				if tmod:
					rem = full[len(tmod) + 1 :] if full.startswith(tmod + ".") else ""
					attr = rem.split(".", 1)[0] if rem else ""
					local = alias.asname or alias.name
					results.append((local, tmod, attr))
		return results

	def top_level_imports(tree):
		out = []
		for stmt in tree.body:
			if isinstance(stmt, ast.Import | ast.ImportFrom):
				out.append(stmt)
			elif isinstance(stmt, ast.If | ast.Try | ast.With):
				for sub in _walk_runtime(stmt):
					if isinstance(sub, ast.Import | ast.ImportFrom):
						out.append(sub)
		return out

	def top_level_defs(tree):
		defs = {}
		for stmt in tree.body:
			if isinstance(stmt, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef):
				defs[stmt.name] = stmt
			elif isinstance(stmt, ast.Assign):
				for target in stmt.targets:
					if isinstance(target, ast.Name):
						defs[target.id] = stmt.value
			elif (
				isinstance(stmt, ast.AnnAssign)
				and isinstance(stmt.target, ast.Name)
				and stmt.value is not None
			):
				defs[stmt.target.id] = stmt.value
		return defs

	# The hooks' values, read as literals: a value that is not one raises, and the caller runs the suite.
	raw_hooks = []
	for node in ast.parse((root / "crm/hooks.py").read_text(encoding="utf-8")).body:
		if isinstance(node, ast.Assign | ast.AugAssign):
			targets = node.targets if isinstance(node, ast.Assign) else [node.target]
			if any(isinstance(t, ast.Name) and t.id in MIGRATE_HOOKS for t in targets):
				value = ast.literal_eval(node.value)
				raw_hooks += [value] if isinstance(value, str) else list(value)

	trees = {}

	def get_tree(mod):
		if mod not in trees:
			trees[mod] = ast.parse(files[mod].read_text(encoding="utf-8"))
		return trees[mod]

	seen = set()
	todo = []
	for target in raw_hooks:
		mod = resolve(target)
		if mod is None:
			continue
		suffix = target[len(mod) + 1 :] if target.startswith(mod + ".") else ""
		func = suffix.split(".", 1)[0] if suffix else ""
		todo.append((mod, func, True))

	while todo:
		module, sym, is_root = todo.pop()
		key = (module, sym)
		if module is None or key in seen:
			continue
		seen.add(key)
		tree = get_tree(module)
		top_bindings = {}
		for imp in top_level_imports(tree):
			for local, tmod, attr in resolve_import_node(imp, module):
				top_bindings.setdefault(local, []).append((tmod, attr))

		if not sym:
			for bindings in top_bindings.values():
				for tmod, attr in bindings:
					if tmod != module and (tmod, attr) not in seen:
						todo.append((tmod, attr, False))
			continue

		defs = top_level_defs(tree)
		if sym not in defs:
			if sym in top_bindings:
				for tmod, attr in top_bindings[sym]:
					if (tmod, attr) not in seen:
						todo.append((tmod, attr, is_root))
				continue
			if is_root:
				for sub in _walk_runtime(tree):
					if isinstance(sub, ast.Import | ast.ImportFrom):
						for _, tmod, attr in resolve_import_node(sub, module):
							if tmod != module and (tmod, attr) not in seen:
								todo.append((tmod, attr, False))
			continue

		visited_local = set()
		queue = [sym]
		while queue:
			name = queue.pop()
			if name in visited_local or name not in defs:
				continue
			visited_local.add(name)
			local_bindings = {}
			runtime_nodes = list(_walk_runtime(defs[name]))
			for sub in runtime_nodes:
				if isinstance(sub, ast.Import | ast.ImportFrom):
					for local, tmod, attr in resolve_import_node(sub, module):
						local_bindings.setdefault(local, []).append((tmod, attr))
						if tmod != module and (tmod, attr) not in seen:
							todo.append((tmod, attr, False))
			for sub in runtime_nodes:
				if isinstance(sub, ast.Name):
					if sub.id in defs and sub.id not in visited_local:
						queue.append(sub.id)
					if sub.id in top_bindings:
						for tmod, attr in top_bindings[sub.id]:
							if tmod != module and (tmod, attr) not in seen:
								todo.append((tmod, attr, False))
				elif isinstance(sub, ast.Attribute):
					chain = _dotted_attr(sub)
					if chain and chain.startswith("crm."):
						tmod = resolve(chain)
						if tmod and tmod != module:
							rem = chain[len(tmod) + 1 :] if chain.startswith(tmod + ".") else ""
							attr = rem.split(".", 1)[0] if rem else ""
							if (tmod, attr) not in seen:
								todo.append((tmod, attr, False))
					elif isinstance(sub.value, ast.Name):
						base_name = sub.value.id
						for bindings in (local_bindings, top_bindings):
							if base_name in bindings:
								for tmod, attr in bindings[base_name]:
									if not attr and tmod != module:
										submod = resolve(f"{tmod}.{sub.attr}")
										if submod and submod != tmod:
											if (submod, "") not in seen:
												todo.append((submod, "", False))
										elif (tmod, sub.attr) not in seen:
											todo.append((tmod, sub.attr, False))
	return {files[module].relative_to(root).as_posix() for module, _ in seen}


def migration_suite(changes, server, reached):
	"""Whether the change holds anything migrate applies. Without it scripts/ci/local.sh skips the
	upgrade, and the GitHub job upgrades without running the suite again."""
	if not server:
		return False
	return any(
		(matches(path, MIGRATION_PATHS) and not matches(path, STATIC_CI_PATHS)) or path in reached
		for path, _a, _d in changes
	)


def matches(path, patterns):
	return any(fnmatch.fnmatchcase(path, pattern) for pattern in patterns)


def shell_modules(root=ROOT):
	"""Test modules the Shell APIs job runs: named shell/documentos tests and marked modules."""
	found = set()
	for path in (root / "crm").rglob("test_*.py"):
		relative = path.relative_to(root).as_posix()
		if matches(relative, SHELL_TESTS) or any(
			line.startswith(SHELL_MARKER) for line in path.read_text(encoding="utf-8").splitlines()
		):
			found.add(relative)
	return sorted(path[: -len(".py")].replace("/", ".") for path in found)


PLACEHOLDER = re.compile(r"\{[^{}]*\}|%(?:\(\w+\))?[sd]")
# A shorter piece of a message is in every test; the whole message counts at any length.
MIN_PIECE = 6
# Server files besides Python that hold messages: DocType labels and options, Desk and web pages.
SERVER_TEXT = (".json", ".html", ".js", ".jinja")


def changed_entries(before, after):
	"""{message: its translations, old and new} for every entry two catalogs ({(msgctxt, msgid): msgstr})
	do not share. None when a translation's placeholders are not its message's: the code that fills them
	can fail anywhere."""
	entries = {}
	for key in {k for k in before.keys() | after.keys() if before.get(k) != after.get(k)}:
		message, now = key[1], after.get(key)
		if now and set(PLACEHOLDER.findall(now)) != set(PLACEHOLDER.findall(message)):
			return None
		entries.setdefault(message, set()).update({before.get(key), now} - {None, ""})
	return entries


def strings_of(tree):
	return {
		node.value.casefold().strip()
		for node in ast.walk(tree)
		if isinstance(node, ast.Constant) and isinstance(node.value, str)
	} - {""}


def names_text(strings, texts, server):
	"""Whether a test's strings name one of an entry's texts: all of it, or, for a message the server
	sends, a piece of it (between placeholders, or what the test looks for in it)."""
	for text in (t.casefold().strip() for t in texts):
		if text in strings or (len(text) >= MIN_PIECE and any(text in s for s in strings)):
			return True
		if not server:
			continue
		pieces = [p.strip() for p in PLACEHOLDER.split(text) if len(p.strip()) >= MIN_PIECE]
		if any((len(s) >= MIN_PIECE and s in text) or any(p in s for p in pieces) for s in strings):
			return True
	return False


def translation_tests(entries, root=ROOT):
	"""The test modules the changed entries can break: those that name an entry's text, their crm.tests
	helpers' strings included, and those that read a catalog or every translation themselves."""
	tests, server, raw = {}, set(), []
	for path in (root / "crm").rglob("*"):
		relative = path.relative_to(root)
		if path.suffix == ".py":
			tree = ast.parse(path.read_text(encoding="utf-8"))
			if path.name.startswith("test_") or relative.parts[:2] == ("crm", "tests"):
				tests[".".join(relative.with_suffix("").parts)] = tree
			else:
				server |= strings_of(tree)
		elif path.suffix in SERVER_TEXT and "node_modules" not in relative.parts:
			raw.append(path.read_text(encoding="utf-8").casefold())
	raw = "\n".join(raw)

	def sent(message):
		message = message.casefold().strip()
		return message in server or any(q + message + q in raw for q in ('"', "'", "`"))

	def family(module, seen):
		"""The module and the test helpers it imports, theirs included."""
		seen.add(module)
		for node in ast.walk(tests[module]):
			names = []
			if isinstance(node, ast.ImportFrom) and node.module:
				names = [node.module, *(f"{node.module}.{alias.name}" for alias in node.names)]
			elif isinstance(node, ast.Import):
				names = [alias.name for alias in node.names]
			for name in names:
				if name in tests and name not in seen:
					family(name, seen)
		return seen

	texts = [({message, *translations}, sent(message)) for message, translations in entries.items()]
	found = set()
	for module in tests:
		if not module.rsplit(".", 1)[-1].startswith("test_"):
			continue
		strings = set().union(*(strings_of(tests[m]) for m in family(module, set())))
		if any(s.endswith(".po") for s in strings) or any(names_text(strings, t, s) for t, s in texts):
			found.add(module)
	return sorted(found)


def classify(changes, marked=()):
	"""changes: [(path, added, deleted)]. Returns (server, shell, reason)."""
	if not changes:
		return True, True, "no changed paths found: run everything"
	full = []
	for path, _added, deleted in changes:
		if fnmatch.fnmatchcase(path, LOCALE) and deleted:
			full.append(path)
		full += needs_tests([path])
	shell = [
		path
		for path, _a, _d in changes
		if (matches(path, SHELL_PATHS) and not matches(path, STATIC_CI_PATHS)) or path in marked
	]
	server = bool(full)
	reason = (
		f"{len(full)} path(s) need Server and Migration, e.g. {full[0]}"
		if server
		else "fast path: nothing the server's tests take changed, added translations apart"
	)
	if shell:
		reason += f"; Shell APIs job for {shell[0]}"
	return server, bool(shell), reason


def git(*args):
	return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def resolve_base(base):
	for candidate in (f"origin/{base}", base):
		try:
			return git("rev-parse", "--verify", "--quiet", f"{candidate}^{{commit}}").strip()
		except subprocess.CalledProcessError:
			continue
	return ""


def changed_paths(base):
	"""[(path, added, deleted)] of HEAD against its merge base with base; None to run everything."""
	commit = resolve_base(base) if base else ""
	if not commit:
		return None, f"base {base!r} not found: run everything"
	try:
		merge_base = git("merge-base", commit, "HEAD").strip()
		head = git("rev-parse", "HEAD").strip()
		if merge_base == head:
			return None, "HEAD is the base itself (mainline run): run everything"
		rows = git("diff", "--no-renames", "--numstat", merge_base, "HEAD").splitlines()
	except subprocess.CalledProcessError as error:
		return None, f"git failed ({error.stderr.strip()[:200]}): run everything"
	changes = []
	for row in rows:
		added, deleted, path = row.split("\t", 2)
		# Binary files report "-": count them as changed lines.
		changes.append((path, int(added) if added != "-" else 1, int(deleted) if deleted != "-" else 1))
	return changes, f"{len(changes)} changed path(s) since {merge_base[:12]}"


def edited_catalogs(changes):
	return [path for path, _a, deleted in changes if matches(path, (LOCALE,)) and deleted]


def needs_tests(paths):
	"""Those of some paths whose change the native tests can notice, translations apart."""
	return [path for path in paths if matches(path, NATIVE_PATHS) and not matches(path, (*FAST_PATH, LOCALE))]


def locale_tests(changes, base):
	"""The test modules a change that needs Server only for its edited translations can break; None when
	it needs Server for anything else, or on doubt: the whole suite."""
	if needs_tests(path for path, _a, _d in changes) or not edited_catalogs(changes):
		return None
	return edited_translation_tests(edited_catalogs(changes), base)


def reached_tests(changes, base, records, shell):
	"""(test modules a change to crm's Python can reach, why); (None, why): the whole suite."""
	# records: the folder of what each module ran (reach.py); shell: the Shell APIs modules.
	picked, why = reach.git_select(ROOT, records, needs_tests)
	if picked is None:
		return None, why
	if catalogs := edited_catalogs(changes):
		named = edited_translation_tests(catalogs, base)
		if named is None:
			return None, "a catalog's edited translations can be read anywhere"
		picked = sorted({*picked, *named})
	if any(matches(path, SHELL_PATHS) and not path.endswith(".py") for path, _a, _d in changes):
		picked = sorted({*picked, *shell})
	return picked, why


def edited_translation_tests(paths, base):
	"""The test modules that can notice the edited translations of some catalogs; None on doubt."""
	entries = {}
	for path in paths:
		if not (ROOT / path).exists():
			return None
		with tempfile.TemporaryDirectory() as directory:
			old = Path(directory) / "base.po"
			old.write_text(git("show", f"{base}:{path}"), encoding="utf-8")
			mine = changed_entries(catalog(old), catalog(ROOT / path))
		if mine is None:
			return None
		for message, translations in mine.items():
			entries.setdefault(message, set()).update(translations)
	return translation_tests(entries)


def main(argv=None):
	parser = argparse.ArgumentParser()
	parser.add_argument("--base", default="")
	parser.add_argument("--github-output", default=os.environ.get("GITHUB_OUTPUT", ""))
	parser.add_argument("--reach", default="", help="the folder of what each test module ran (reach.py)")
	args = parser.parse_args(argv)
	modules = shell_modules()
	picked, imports = None, []
	changes, context = changed_paths(args.base)
	if changes is None:
		server, shell, suite, reason = True, True, True, context
	else:
		marked = {module.replace(".", "/") + ".py" for module in modules}
		server, shell, reason = classify(changes, marked)
		try:
			suite = migration_suite(changes, server, migrate_modules())
		except Exception as error:  # any doubt runs the suite after the upgrade too
			suite, reason = server, f"{reason}; migrate hooks unreadable ({error}), upgrade suite runs"
		if server and not suite:
			reason += "; nothing migrate applies changed, no upgrade suite"
		try:
			picked = locale_tests(changes, git("merge-base", resolve_base(args.base), "HEAD").strip())
		except Exception as error:  # any doubt runs the whole suite
			reason += f"; cannot tell which tests the translations reach ({error})"
		if picked is not None:
			server = bool(picked)
			reason += f"; only translations edited: {len(picked)} test module(s) name their text"
		elif server and args.reach:
			try:
				base = git("merge-base", resolve_base(args.base), "HEAD").strip()
				picked, why = reached_tests(changes, base, args.reach, modules)
			except Exception as error:  # any doubt runs the whole suite
				why = f"cannot tell which tests the change reaches ({error!r})"
			if picked is None:
				reason += f"; the whole suite: {why}"
			else:
				# The shell's modules are picked like any other.
				shell = False
				reason += f"; {why}"
				imports = [
					reach.dotted(path)
					for path, _a, _d in changes
					if path.endswith(".py") and path.startswith("crm/") and (ROOT / path).exists()
				]
		reason = f"{context}; {reason}"
		for path, added, deleted in changes:
			print(f"  {path} (+{added} -{deleted})")
	outputs = {
		"server": str(server).lower(),
		"shell": str(shell).lower(),
		"migration_suite": str(suite).lower(),
		"modules": " ".join(modules),
		"test_modules": " ".join(picked or []),
		"imports": " ".join(imports),
		"reason": reason,
	}
	for key, value in outputs.items():
		print(f"{key}={value}")
	if args.github_output:
		# The runner's $GITHUB_OUTPUT file, not a request path.
		target = args.github_output
		with open(target, "a", encoding="utf-8") as handle:  # nosemgrep: frappe-security-file-traversal
			handle.writelines(f"{key}={value}\n" for key, value in outputs.items())
	return 0


if __name__ == "__main__":
	sys.exit(main())
