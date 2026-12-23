"""Fail when a gettext catalog defines the same message twice."""

import re
import sys

ENTRY = re.compile(r'^(?:msgctxt "(?P<ctx>(?:[^"\\]|\\.)*)"\n)?msgid "(?P<id>(?:[^"\\]|\\.)*)"$', re.M)


def duplicates(path):
	seen, dupes = {}, []
	line, counted = 1, 0
	# Paths come from pre-commit's staged file list, not from a request.
	with open(path, encoding="utf-8") as catalog:  # nosemgrep: frappe-security-file-traversal
		text = catalog.read()
	for match in ENTRY.finditer(text):
		line += text.count("\n", counted, match.start())
		counted = match.start()
		key = (match["ctx"], match["id"])
		if not key[1]:
			continue
		if key in seen:
			dupes.append((line, seen[key], key[1]))
		else:
			seen[key] = line
	return dupes


def main(paths):
	failed = False
	for path in paths:
		for line, first, msgid in duplicates(path):
			failed = True
			print(f"{path}:{line}: duplicate msgid (first at line {first}): {msgid[:80]}")
	return 1 if failed else 0


if __name__ == "__main__":
	sys.exit(main(sys.argv[1:]))
