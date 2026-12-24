"""Which test modules a change can reach, from what each one ran of crm the last time it passed."""

# docs/CI.md «Test selection» has the rule and what it leaves to the nightly.
# Recording: in every shard of parallel_tests.py, sys.monitoring calls back once per function and test
# module. The caches are emptied before each module, so none stands on what another one left there.
# Selecting: each module against the commit it last passed on, not the lane's base, so nothing that
# landed in between is lost. A change it cannot follow (Unfollowed) runs everything.

import ast
import builtins
import collections
import functools
import json
import linecache
import os
import re
import secrets
import subprocess
import sys
import time
from pathlib import Path

APP = "crm"
IMPORTED = "<module>"
# The app's own code under a test's name (test_reach.py holds this list to the truth).
NOT_TESTS = ("crm/forms/test_run.py",)
# Run with any selection: the seams every change stands on, in a few seconds.
SMOKE = ("crm.tests.test_boot_gates", "crm.tests.test_permissions")


# ── recording, inside the container ──


class Recorder:
	"""Notes what each test module enters, opens and lists of the app at `root`/crm."""

	TOOL = 4  # a sys.monitoring slot no profiler, debugger or coverage takes

	def __init__(self, root):
		self.root = os.path.join(os.path.realpath(root), "")
		self.app = os.path.join(self.root, APP, "")
		self.now = None
		self.memos = memos(self.root)
		self.units = collections.defaultdict(set)  # test module (None: every one) -> {"file::unit"}
		self.files = collections.defaultdict(set)  # test module -> crm files and folders it read
		self.failed = set()
		self.seconds = collections.Counter()

	def start(self):
		monitoring = sys.monitoring
		monitoring.use_tool_id(self.TOOL, "crm-reach")
		monitoring.register_callback(self.TOOL, monitoring.events.PY_START, self.entered)
		monitoring.set_events(self.TOOL, monitoring.events.PY_START)
		sys.addaudithook(self.audited)

	def enter(self, module):
		"""From here on it is `module` that runs (None: what runs before the tests)."""
		self.now = module
		forget_caches(self.memos)
		sys.monitoring.restart_events()

	def owners(self):
		"""Who answers for what runs now: the test modules being imported, else the one that runs."""
		# What an app module does while it loads is every one's: only the first to load it would see it.
		frame, tests = sys._getframe(2), set()
		while frame:
			path = frame.f_code.co_filename
			if frame.f_code.co_name == IMPORTED and path.startswith(self.app):
				if not is_test_file(path[len(self.root) :]):
					return {None}
				tests.add(dotted(path[len(self.root) :]))
			frame = frame.f_back
		return tests or {self.now}

	def entered(self, code, _offset):
		if code.co_filename.startswith(self.app) and code.co_name != IMPORTED:
			unit = f"{code.co_filename[len(self.root) :]}::{code.co_qualname.split('.<locals>')[0]}"
			for module in self.owners():
				self.units[module].add(unit)
		return sys.monitoring.DISABLE

	def audited(self, event, args):
		if event not in ("open", "os.listdir", "os.scandir") or not args:
			return
		path = args[0]
		if isinstance(path, bytes):
			path = os.fsdecode(path)
		if not isinstance(path, str | os.PathLike):
			return
		path = os.path.abspath(os.fspath(path))
		if not path.startswith(self.app) or path.endswith(".pyc"):
			return
		# Python's own import machinery: a module that loads is not a source file read.
		if sys._getframe(1).f_code.co_filename.startswith("<frozen importlib"):
			return
		owners = self.owners()
		# Frappe's test discovery lists the app's folders before the tests: a new file changes nothing there.
		if event != "open" and None in owners and not self.called_by_app():
			return
		for module in owners:
			self.files[module].add(path[len(self.root) :])

	def called_by_app(self):
		frame = sys._getframe(2)
		while frame and not frame.f_code.co_filename.startswith(self.app):
			frame = frame.f_back
		return frame is not None

	def result(self):
		"""{module: its record} of the modules that ran and passed, and what ran for every one."""
		modules = {
			module: {
				"units": sorted(self.units.get(module, ())),
				"files": sorted(self.files.get(module, ())),
				"seconds": round(seconds, 1),
			}
			for module, seconds in self.seconds.items()
			if module not in self.failed
		}
		everyone = self.units.get(None, set()) | self.files.get(None, set())
		return {"everyone": sorted(everyone), "modules": modules}


# A private dict, set or list of a module that starts empty keeps answers for the life of the process.
MEMO = re.compile(r"^(_\w+)(?::[^=\n]+)? = (?:\{\}|\[\]|(?:dict|set|list)\(\))\s*(?:#.*)?$", re.M)


def memos(root):
	"""[(module, name)] of the app's MEMOs."""
	paths = [path.relative_to(root).as_posix() for path in Path(root, APP).rglob("*.py")]
	return [
		(dotted(path), name)
		for path in sorted(paths)
		if not is_test_file(path)
		for name in MEMO.findall(Path(root, path).read_text(encoding="utf-8"))
	]


def forget_caches(kept=()):
	"""Empty the site's cache, the app's functools caches, its memos and the source lines read."""
	import frappe

	if getattr(frappe.local, "db", None):
		frappe.clear_cache()
	linecache.clearcache()
	for module, name in kept:
		if module in sys.modules:
			getattr(sys.modules[module], name).clear()
	for name, module in list(sys.modules.items()):
		if name == APP or name.startswith(f"{APP}."):
			for value in list(vars(module).values()):
				if isinstance(value, functools._lru_cache_wrapper):
					value.cache_clear()


def watch(recorder):
	"""Tell the recorder which test module runs, for how long and whether it passed."""
	import unittest

	# Patched only in CI's disposable container: Frappe's runner has no hook for it.
	from frappe.testing.runner import TestRunner  # nosemgrep: frappe-monkey-patching-not-allowed

	suite, case = unittest.TestSuite, unittest.TestCase
	fixture, set_up, run = suite._handleModuleFixture, suite._handleClassSetUp, case.run
	class_end, module_end = suite._tearDownPreviousClass, suite._handleModuleTearDown
	prepare = TestRunner._prepare_category

	def bad(result):
		return len(result.failures) + len(result.errors) + len(result.unexpectedSuccesses)

	def timed(call, module, result, *args):
		started, before = time.monotonic(), bad(result) if result else 0
		try:
			return call(*args)
		finally:
			recorder.seconds[module] += time.monotonic() - started
			if result and bad(result) > before:
				recorder.failed.add(module)

	def ended(call, self, result, *args):
		"""A fixture of the module that ran until now: its failure is that module's, not the next one's."""
		last = getattr(result, "_previousTestClass", None)
		return timed(call, last.__module__, result, self, *args) if last else call(self, *args)

	def previous_class(self, test, result):
		return ended(class_end, self, result, test, result)

	def previous_module(self, result):
		return ended(module_end, self, result, result)

	def module_fixture(self, test, result):
		module = type(test).__module__
		if recorder.now != module:
			timed(recorder.enter, module, result, module)
		return fixture(self, test, result)

	def class_set_up(self, test, result):
		return timed(set_up, type(test).__module__, result, self, test, result)

	def timed_run(self, result=None):
		return timed(run, type(self).__module__, result, self, result)

	def prepare_category(self, *args):
		recorder.enter(None)
		return prepare(self, *args)

	suite._handleModuleFixture, suite._handleClassSetUp, case.run = module_fixture, class_set_up, timed_run
	suite._tearDownPreviousClass, suite._handleModuleTearDown = previous_class, previous_module
	TestRunner._prepare_category = prepare_category


def keep(results, folder, sha):
	"""One run's records, from its shards' files, in the folder select() reads."""
	found = [json.loads(path.read_text()) for path in results if path.exists()]
	everyone = sorted(set().union(*(shard["everyone"] for shard in found)))
	modules = {name: record for shard in found for name, record in shard["modules"].items()}
	if not modules:
		return None
	folder.mkdir(parents=True, exist_ok=True)
	os.chmod(folder, 0o777)  # the container's user writes it and the host's prunes it
	target = folder / f"{sha}-{secrets.token_hex(4)}.json"
	fresh = target.with_suffix(".new")
	fresh.write_text(json.dumps({"sha": sha, "everyone": everyone, "modules": modules}))
	os.chmod(fresh, 0o666)
	fresh.replace(target)
	return target


# ── what a change touches ──


def dotted(path):
	parts = path[: -len(".py")].split("/")
	return ".".join(parts[:-1] if parts[-1] == "__init__" else parts)


def words(text):
	return set(re.findall(r"[A-Za-z_]\w*", text))


class Source:
	"""One Python file: its functions by qualified name, and what the rest of it binds."""

	# units: {name: body}; heads: {(kind, name): text} of every statement outside a function's body.
	def __init__(self, text):
		self.units, self.heads, self.unit_words = {}, {}, {}
		self.read(ast.parse(text).body, "")

	def read(self, body, prefix):
		for index, node in enumerate(body):
			if isinstance(node, ast.FunctionDef | ast.AsyncFunctionDef):
				name = prefix + node.name
				inside = " ".join(ast.dump(n) for n in node.body)
				# A property's getter and setter share a name.
				self.units[name] = self.units.get(name, "") + inside
				head = " ".join(
					ast.dump(n)
					for n in [node.args, *node.decorator_list, *([node.returns] if node.returns else [])]
				)
				self.add(("def", name), type(node).__name__ + head)
				self.unit_words[name] = self.unit_words.get(name, set()) | words(ast.unparse(node))
			elif isinstance(node, ast.ClassDef):
				name = prefix + node.name
				fields = [
					n
					for n in node.body
					if not isinstance(n, ast.FunctionDef | ast.AsyncFunctionDef | ast.ClassDef)
				]
				head = [*node.bases, *node.keywords, *node.decorator_list, *fields]
				methods = sorted(
					n.name for n in node.body if isinstance(n, ast.FunctionDef | ast.AsyncFunctionDef)
				)
				self.add(("class", name), " ".join([*methods, *(ast.dump(n) for n in head)]))
				self.read([n for n in node.body if n not in fields], f"{name}.")
			elif isinstance(node, ast.Import | ast.ImportFrom):
				for alias in node.names:
					source = f"{getattr(node, 'level', 0)} {getattr(node, 'module', '')} {alias.name}"
					self.add(("name", alias.asname or alias.name.split(".")[0]), source)
			elif isinstance(node, ast.Assign) and all(isinstance(t, ast.Name) for t in node.targets):
				for target in node.targets:
					self.add(("name", target.id), ast.dump(node.value))
			elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
				self.add(("name", node.target.id), ast.dump(node))
			elif not (isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant)):  # a docstring
				self.add(("statement", f"{type(node).__name__} {index}"), ast.dump(node))

	def add(self, key, text):
		self.heads[key] = self.heads.get(key, "") + text

	def bound(self):
		return {name for kind, name in self.heads if kind != "statement"}

	def statements(self):
		return sorted(text for (kind, _), text in self.heads.items() if kind == "statement")


class Unfollowed(Exception):
	"""A change this file cannot follow: everything runs."""


def compare(path, before, after):
	"""(functions whose body changed or that are gone, names redefined) between two texts of a file."""
	old, new = Source(before), Source(after)
	units = {name for name, body in old.units.items() if new.units.get(name) != body}
	names = set()
	if old.statements() != new.statements():
		raise Unfollowed(f"{path}: a statement outside every function changed")
	for key, text in old.heads.items():
		kind, name = key
		if kind == "statement" or new.heads.get(key) == text:
			continue
		if kind == "class":
			raise Unfollowed(f"{path}: class {name} changed its bases, fields or methods")
		names.add(name.rsplit(".", 1)[-1])
	# A name bound for the first time reaches nothing that stood before; one that another kind of
	# statement bound, or a builtin's, does.
	for kind, name in new.heads.keys() - old.heads.keys():
		if kind != "statement" and (name in old.bound() or hasattr(builtins, name)):
			names.add(name.rsplit(".", 1)[-1])
	return units, names


# ── the selection, on the host ──

LEFT_OUT = re.compile(r"^crm/(patches/|fixtures/|install|hooks\.py$|modules\.txt$|patches\.txt$)")


class Tree:
	"""The crm of the commit under test, and what a name redefined in it reaches."""

	def __init__(self, root):
		self.root = Path(root)
		self.sources = {}

	def text(self, path):
		try:
			return (self.root / path).read_text(encoding="utf-8")
		except FileNotFoundError:
			return None

	def files(self):
		return sorted(p.relative_to(self.root).as_posix() for p in (self.root / APP).rglob("*.py"))

	def source(self, path):
		if path not in self.sources:
			self.sources[path] = Source(self.text(path))
		return self.sources[path]

	@functools.cached_property
	def words(self):
		return {path: words(self.text(path)) for path in self.files()}

	def reached_by_names(self, names):
		"""{file::unit} that name one of `names`, in any file: also through what those files bind to them."""
		found, todo, seen = set(), list(names), set()
		while todo:
			name = todo.pop()
			if name in seen:
				continue
			seen.add(name)
			for path, known in self.words.items():
				if name not in known:
					continue
				source = self.source(path)
				found |= {f"{path}::{unit}" for unit, used in source.unit_words.items() if name in used}
				found.add(f"{path}::")
				for (kind, bound), text in source.heads.items():
					if kind == "def" or name not in words(text):
						continue
					if kind != "name":
						raise Unfollowed(f"{path}: {kind} {bound} stands on {name}, which changed")
					todo.append(bound)
		return found

	@functools.cached_property
	def test_imports(self):
		"""{test module: the crm.tests and test_ modules it imports from, at any depth}"""
		tests = {dotted(p): p for p in self.files() if is_test_file(p)}
		direct = {}
		for module, path in tests.items():
			names = set()
			for node in ast.walk(ast.parse(self.text(path))):
				if isinstance(node, ast.ImportFrom) and node.module:
					names |= {node.module, *(f"{node.module}.{alias.name}" for alias in node.names)}
				elif isinstance(node, ast.Import):
					names |= {alias.name for alias in node.names}
			direct[module] = names & tests.keys() - {module}
		out = {}
		for module in tests:
			seen, todo = set(), [module]
			while todo:
				for other in direct[todo.pop()] - seen:
					seen.add(other)
					todo.append(other)
			out[module] = seen - {module}
		return out


def is_test_module(path):
	return path.rsplit("/", 1)[-1].startswith("test_") and path not in NOT_TESTS


def is_test_file(path):
	return path.startswith("crm/tests/") or is_test_module(path)


def touched(tree, changes, before):
	"""What a list of changed paths touches: (units, files, folders). Unfollowed when it cannot tell."""
	# before(path): the file's text on the other side, None when it was not there.
	units, names, files, folders = set(), set(), set(), set()
	for path in changes:
		if LEFT_OUT.match(path):
			raise Unfollowed(f"{path}: install or migrate applies it")
		if not path.startswith(f"{APP}/") or not path.endswith(".py"):
			raise Unfollowed(f"{path}: not Python of the app")
		files.add(path)
		old, new = before(path), tree.text(path)
		if old is None or new is None:
			folders.add(path.rsplit("/", 1)[0])
		if old is None:
			continue  # only what changed elsewhere, or a test of its own, calls a new file
		if is_test_file(path):
			continue  # selected by file, with the test modules that import it
		try:
			changed, renamed = compare(path, old, new or "")
		except SyntaxError as error:
			raise Unfollowed(f"{path}: {error}") from None
		units |= {f"{path}::{unit}" for unit in changed}
		names |= renamed
	return units | tree.reached_by_names(names), files, folders


def reaches(tree, module, record, change):
	"""Whether what `change` touched is something the module ran, read or imports."""
	units, files, folders = change
	own = {module, *tree.test_imports.get(module, ())}
	if any(dotted(path) in own for path in files):
		return True
	if any(f"{name.replace('.', '/')}.py::" in units for name in own):
		return True  # the test file itself names what was redefined
	return bool(
		units.intersection(record["units"])
		or files.intersection(record["files"])
		or folders.intersection(record["files"])
	)


def records(folder, is_ancestor):
	"""{test module: (sha, its record, what ran for everyone there)}: the newest of a commit HEAD holds."""
	found = {}
	paths = sorted(Path(folder).glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
	known = {}
	for path in paths:
		try:
			run = json.loads(path.read_text())
			sha, modules, everyone = run["sha"], run["modules"], set(run["everyone"])
		except (OSError, ValueError, KeyError):
			continue
		if sha not in known:
			known[sha] = is_ancestor(sha)
		if known[sha]:
			for module, record in modules.items():
				found.setdefault(module, (sha, record, everyone))
	return found


def select(tree, found, changes_since, text_at):
	"""(test modules the change reaches, why), or (None, why) when everything has to run."""
	# found: records(); changes_since(sha): the server paths changed from it to HEAD; text_at(sha, path).
	if not found:
		return None, "no record of what the tests reach yet"
	modules = sorted(dotted(p) for p in tree.files() if is_test_module(p))
	changes = {}
	for sha, _record, _everyone in found.values():
		if sha not in changes:
			try:
				changes[sha] = touched(tree, changes_since(sha), functools.partial(text_at, sha))
			except Unfollowed as why:
				changes[sha] = str(why)
	picked, new = set(), []
	for module in modules:
		if module not in found:
			picked.add(module)
			new.append(module)
			continue
		sha, record, everyone = found[module]
		if isinstance(changes[sha], str):
			return None, changes[sha]
		if common := everyone & set().union(*changes[sha]):
			return None, f"{min(common)} runs before the tests"
		if reaches(tree, module, record, changes[sha]):
			picked.add(module)
	why = f"{len(picked)} of {len(modules)} test module(s) reach the change"
	if new:
		why += f", {len(new)} of them without a record"
	return sorted(picked | (set(SMOKE) & set(modules))), why


def git_select(root, folder, server_paths):
	"""select() on a checkout: HEAD against the records kept in `folder`."""
	# server_paths(paths): those of a list of changed paths that need the server's tests.

	def git(*args):
		return subprocess.run(["git", *args], cwd=root, check=True, capture_output=True, text=True).stdout

	def is_ancestor(sha):
		return not subprocess.run(
			["git", "merge-base", "--is-ancestor", sha, "HEAD"], cwd=root, capture_output=True
		).returncode

	def text_at(sha, path):
		done = subprocess.run(["git", "show", f"{sha}:{path}"], cwd=root, capture_output=True, text=True)
		return done.stdout if done.returncode == 0 else None

	def changes_since(sha):
		return server_paths(git("diff", "--no-renames", "--name-only", sha, "HEAD").splitlines())

	return select(Tree(root), records(folder, is_ancestor), changes_since, text_at)
