"""Pure URL classification for the Bancos entry gate (bench-free tests)."""

import re
from urllib.parse import urlsplit

_BANCOS_PATH = re.compile(
	r"^/crm/bancos(?:/cuenta/[^/]+|/conexion/[^/]+|/catalogo(?:/[^/]+)?|/balanza|/estados|/deudas|/a-donde-va|/colchon|/por-explicar)?/*$"
)


def is_bancos_path(path):
	if not isinstance(path, str) or "\\" in path:
		return False
	parts = urlsplit(path)
	return not parts.scheme and not parts.netloc and bool(_BANCOS_PATH.fullmatch(parts.path))
