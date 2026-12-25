"""Pure URL classification for «Ajustes del negocio» and the pages under it (bench-free tests)."""

import re
from urllib.parse import urlsplit

_NEGOCIO_PATH = re.compile(r"^/crm/negocio(?:/[^/]+)?/*$")


def is_negocio_path(path):
	if not isinstance(path, str) or "\\" in path:
		return False
	parts = urlsplit(path)
	return not parts.scheme and not parts.netloc and bool(_NEGOCIO_PATH.fullmatch(parts.path))
