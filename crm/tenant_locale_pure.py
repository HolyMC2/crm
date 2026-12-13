"""Language and phone-number rules for a shop's country. Pure: imports no frappe."""

from collections.abc import Callable

import phonenumbers
from babel import Locale, UnknownLocaleError


def regional_language(lang: str | None, country_code: str | None, known: Callable[[str], bool]) -> str:
	"""«es» in Colombia → «es-CO» when `known` has it, else «es»; a code that names its region keeps it."""
	lang = (lang or "").strip().replace("_", "-")
	if not lang:
		return ""
	base, _sep, region = lang.partition("-")
	if region:
		return f"{base.lower()}-{region.upper()}"
	region = (country_code or "").strip().upper()
	candidate = f"{base.lower()}-{region}" if region else ""
	return candidate if candidate and known(candidate) else base.lower()


def country_language(country_code: str | None) -> str:
	"""The language a country writes in, with its region: «CO» → «es-CO», «US» → «en-US»; '' when unknown."""
	code = (country_code or "").strip().upper()
	if len(code) != 2 or not code.isalpha():
		return ""
	try:
		likely = Locale.parse(f"und_{code}")
	except (UnknownLocaleError, ValueError):
		return ""
	return f"{likely.language}-{likely.territory}" if likely.territory == code else ""


def print_language(
	requested: str | None,
	format_language: str | None,
	site_language: str | None,
	country_code: str | None,
	known: Callable[[str], bool],
) -> str | None:
	"""What a customer's document prints in: the caller's or the format's language, else the shop's country's (the language its customers read, whatever the staff's), else the site's; None when nothing is known."""
	for lang in (requested, format_language):
		if lang and str(lang).strip():
			return regional_language(str(lang), country_code, known)
	home = country_language(country_code)
	base = home.partition("-")[0]
	for candidate in (home, base):
		if candidate and known(candidate):
			return candidate
	if site_language and str(site_language).strip():
		return regional_language(str(site_language), country_code, known)
	return None


def to_e164(number: str, region: str | None) -> str:
	"""A dialled number as E.164 («+CCNNN…»): a national number takes the shop's country (`region`, ISO code); with no country it is only given its «+»."""
	digits = "".join(c for c in str(number) if c.isdigit() or c == "+")
	international = digits.startswith("+")
	body = digits.lstrip("+")
	if body.startswith("521") and len(body) == 13:
		# Mexico's retired mobile «1» after the country code: the same subscriber.
		return "+52" + body[3:]
	if region and (not international or len(body) == 10):
		try:
			parsed = phonenumbers.parse(body, region.upper())
		except phonenumbers.NumberParseException:
			parsed = None
		if parsed is not None and phonenumbers.is_possible_number(parsed):
			return phonenumbers.format_number(parsed, phonenumbers.PhoneNumberFormat.E164)
	return "+" + body
