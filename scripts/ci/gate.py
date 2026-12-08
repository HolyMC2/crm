"""Gate job verdict: one always-run required check per workflow (SHELL-D10, Shell SPEC §6.4 A6)."""

import sys


def verdict(specs):
	"""Returns (ok, lines)."""
	ok, lines = True, []
	if not specs:
		return False, ["no jobs given"]
	for spec in specs:
		job, _, rest = spec.partition("=")
		result, has_needed, needed = rest.partition(":")
		needed, _, mode = needed.partition(":")
		required = not has_needed or needed != "false"
		if required:
			good = result == "success"
			why = "required" if not has_needed or needed == "true" else "required (scope unknown)"
		else:
			good = result in ("skipped", "success")
			why = "not needed by this change"
		if mode == "advisory":
			mark, why = "ok  " if good else "warn", f"{why}; advisory, not gating"
		else:
			ok = ok and good
			mark = "ok  " if good else "FAIL"
		lines.append(f"{mark} {job}: {result or 'missing'} ({why})")
	return ok, lines


def main(argv):
	ok, lines = verdict(argv)
	print("\n".join(lines))
	return 0 if ok else 1


if __name__ == "__main__":
	sys.exit(main(sys.argv[1:]))
