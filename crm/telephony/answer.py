"""What a call does next, in order. Each provider renders these steps in its own protocol."""

from __future__ import annotations

from dataclasses import dataclass

PHONE, BROWSER, SOFTPHONE = "phone", "browser", "softphone"


@dataclass(frozen=True)
class Target:
	"""One place to ring: a PHONE number, a user's BROWSER, or a SOFTPHONE's SIP username."""

	kind: str
	value: str


@dataclass(frozen=True)
class Ring:
	"""Ring every target at once; the first to answer takes the call."""

	targets: tuple[Target, ...]
	caller: str
	seconds: int


@dataclass(frozen=True)
class Say:
	text: str
	language: str = ""


@dataclass(frozen=True)
class TakeMessage:
	seconds: int


@dataclass(frozen=True)
class HangUp:
	pass


Step = Ring | Say | TakeMessage | HangUp
