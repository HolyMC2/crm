"""Pure URL classification for the Avisos entry gate (bench-free tests). `sin-ver` is the door a «Tienes mensajes de clientes sin ver» opens: the SPA goes on to the inbox, or to Avisos for whoever has none."""

import re
from urllib.parse import urlsplit

_AVISOS_PATH = re.compile(r"^/crm/(?:avisos|notifications|asistente/avisos|sin-ver)/*$")


def is_avisos_path(path):
	if not isinstance(path, str) or "\\" in path:
		return False
	parts = urlsplit(path)
	return not parts.scheme and not parts.netloc and bool(_AVISOS_PATH.fullmatch(parts.path))
