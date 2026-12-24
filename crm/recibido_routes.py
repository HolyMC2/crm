"""«Recibido» (/crm/recibido), the page a share from another app opens: its address, and whether the browser says the share is the person's own (bench-free tests)."""

import re
from urllib.parse import parse_qsl, urlencode, urlsplit

PAGE = "/crm/recibido"
_PATH = re.compile(r"^/crm/recibido/*$")
# How a share arrives. Chrome attributes Android's share to the app itself («same-origin»;
# chrome/browser/android/webapk/webapk_post_share_target_navigator.cc); before that change it had no
# initiator («none»), as an address typed by hand. The sign-in page's own redirect is «same-origin».
OWN = ("same-origin", "none")


def is_recibido_path(path):
	if not isinstance(path, str) or "\\" in path:
		return False
	parts = urlsplit(path)
	return not parts.scheme and not parts.netloc and bool(_PATH.fullmatch(parts.path))


def without_foreign_key(path, fetch_site):
	"""Where to send a request whose key another site planted, or None when it may open as it is."""
	# The worker (frontend/public/recibido-sw.js) keeps a share in the browser and redirects here with
	# its key `c`. A POST another site made ends in the same redirect, and the browser still marks it
	# `cross-site` (or `same-site`, a neighbour's subdomain), also on a reload and whatever that site
	# does with its referrer. Without the key the page never shows that share. A browser that does not
	# send the header has no share target either.
	if (fetch_site or "").strip().lower() in OWN:
		return None
	query = parse_qsl(urlsplit(path).query, keep_blank_values=True)
	kept = [(key, value) for key, value in query if key != "c"]
	if len(kept) == len(query):
		return None
	return PAGE + ("?" + urlencode(kept) if kept else "")
