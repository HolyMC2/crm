"""Agenda entry gate and unified search for the Muelle shell. The doco.agenda sources re-check every call."""

import re
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import frappe
from frappe import _

from crm.utils import buscar

SEARCH_PAST_DAYS = 42
SEARCH_FUTURE_DAYS = 84
SEARCH_CHUNK_DAYS = 41
SEARCH_MAX_DAYS = 180
SEARCH_DEFAULT_LIMIT = 20
SEARCH_MAX_LIMIT = 50
TASK_SEARCH_PAGES = 5
_DAY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_RE = re.compile(r"^(\d{2}):(\d{2})")


def check_agenda_permission() -> bool:
	"""Work accounts with Event read reach the Agenda page; sources decide the rest."""
	if frappe.session.user == "Guest":
		return False
	if frappe.get_cached_value("User", frappe.session.user, "user_type") != "System User":
		return False
	return bool(frappe.has_permission("Event", "read"))


@frappe.whitelist()
def get_capabilities() -> dict:
	"""Agenda capability for the shell: which calendars this user may open, with reasons."""
	from crm.api import check_app_permission

	sales = bool(check_app_permission())
	if not check_agenda_permission():
		return {
			"enabled": False,
			"sales_access": sales,
			"reason": _("Your account cannot open the Agenda. Ask your manager for access."),
			"sources": [],
		}
	if "doco" not in frappe.get_installed_apps():
		return {
			"enabled": False,
			"sales_access": sales,
			"reason": _("Agenda is not installed. Ask your manager to check the app."),
			"sources": [],
		}
	try:
		# A doco older than the Agenda (crm updated first) leaves the module off, not the shell down:
		# that doco may lack the module or only its `sources` (the module import alone succeeds then).
		import doco.agenda.api as agenda_api
	except ImportError:
		agenda_api = None
	sources = getattr(agenda_api, "sources", None)
	if not callable(sources):
		return {
			"enabled": False,
			"sales_access": sales,
			"reason": _("Agenda is not installed. Ask your manager to check the app."),
			"sources": [],
		}

	rows = sources()["sources"]
	for row in rows:
		if row.get("reason"):
			row["reason"] = _(row["reason"])
	return {
		"enabled": any(row["enabled"] for row in rows),
		"sales_access": sales,
		# One request for every calendar of a range (doco.agenda.api.query_many), else one per calendar.
		"batch_query": callable(getattr(agenda_api, "query_many", None)),
		"user": frappe.session.user,
		"user_time_zone": frappe.db.get_value("User", frappe.session.user, "time_zone") or "",
		"sources": rows,
		"citas": _citas(),
	}


def _citas() -> dict:
	"""Citas en línea (doco.citas): the «Citas» calendar, «New appointment» and the owner's settings."""
	try:
		from doco.citas import schema
		from doco.citas.service import problems_cached
	except ImportError:
		return {"available": False}
	if not schema.installed() or not frappe.has_permission(schema.DOCTYPE, "read"):
		return {"available": False}
	return {
		"available": True,
		"ready": not problems_cached(),
		"canBook": bool(frappe.has_permission(schema.DOCTYPE, "create")),
		"canSetUp": bool(frappe.has_permission(schema.SETTINGS, "write")),
	}


@frappe.whitelist()
def search_people(q: str = "") -> dict:
	"""Attendee picker: coworkers (enabled work accounts) and permitted Contacts."""
	if not check_agenda_permission():
		frappe.throw(
			_("Your account cannot open the Agenda. Ask your manager for access."), frappe.PermissionError
		)
	text = str(q or "").strip()[:80]
	users = frappe.get_all(
		"User",
		filters={"enabled": 1, "user_type": "System User", "name": ["not in", ["Administrator", "Guest"]]},
		or_filters=buscar.or_filters("User", ["full_name", "name"], text),
		fields=["name", "full_name", "user_image"],
		order_by="full_name asc",
		limit_page_length=8,
	)
	contacts = _contacts(text)
	return {
		"people": [
			{"doctype": "User", "name": row.name, "label": row.full_name or row.name, "detail": row.name}
			for row in users
		]
		+ [
			{
				"doctype": "Contact",
				"name": row.name,
				"label": row.full_name or row.name,
				"detail": row.email_id or row.mobile_no or "",
			}
			for row in contacts
		]
	}


def _contacts(text: str) -> list:
	"""Contactos' select-only lookup when installed; otherwise a permission-filtered list."""
	if not frappe.has_permission("Contact", "read"):
		return []
	fields = ["name", "full_name", "email_id", "mobile_no"]
	try:
		from doco.contactos.api import lookup
	except ImportError:
		lookup = None
	if lookup and text:
		names = [row["name"] for row in lookup("contact", text).get("rows", [])][:8]
		if not names:
			return []
		rows = {
			row.name: row
			for row in frappe.get_list("Contact", filters={"name": ["in", names]}, fields=fields)
		}
		return [rows[name] for name in names if name in rows]
	return frappe.get_list(
		"Contact",
		or_filters=buscar.or_filters("Contact", ["full_name", "email_id", "mobile_no"], text),
		fields=fields,
		order_by="modified desc",
		limit_page_length=8,
	)


def _site_time_zone() -> str:
	"""The site's IANA time zone, falling back to UTC."""
	try:
		from frappe.utils import get_system_timezone

		return get_system_timezone() or "UTC"
	except (ImportError, AttributeError, KeyError, RuntimeError):
		return "UTC"


def _zone(tz_name: str) -> ZoneInfo:
	try:
		return ZoneInfo(tz_name or "UTC")
	except ZoneInfoNotFoundError:
		return ZoneInfo("UTC")


def _utc_iso(value: datetime) -> str:
	return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _clamp_limit(limit) -> int:
	if isinstance(limit, bool):
		return SEARCH_DEFAULT_LIMIT
	try:
		parsed = int(limit)
	except (TypeError, ValueError):
		return SEARCH_DEFAULT_LIMIT
	return max(1, min(SEARCH_MAX_LIMIT, parsed))


def _parse_bound(value: str, tz: ZoneInfo, *, end_of_day: bool = False) -> datetime:
	raw = str(value or "").strip()
	if _DAY_RE.match(raw):
		day = datetime.strptime(raw, "%Y-%m-%d").date()
		if end_of_day:
			day = day + timedelta(days=1)
		return datetime.combine(day, time.min, tzinfo=tz).astimezone(UTC)
	try:
		parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
	except (ValueError, OverflowError):
		frappe.throw(_("Choose a valid date range."), frappe.ValidationError)
	if parsed.tzinfo is None or parsed.utcoffset() is None:
		parsed = parsed.replace(tzinfo=tz)
	return parsed.astimezone(UTC)


def _search_window(
	start: str | None,
	end: str | None,
	tz_name: str,
	*,
	now_utc: datetime | None = None,
) -> tuple[datetime, datetime]:
	"""Resolve [start, end) UTC instants for an agenda search window."""
	tz = _zone(tz_name)
	now = (now_utc or datetime.now(UTC)).astimezone(UTC)
	if start and end:
		left = _parse_bound(start, tz, end_of_day=False)
		right = _parse_bound(end, tz, end_of_day=True)
	elif start:
		left = _parse_bound(start, tz, end_of_day=False)
		right = left + timedelta(days=SEARCH_PAST_DAYS + SEARCH_FUTURE_DAYS)
	elif end:
		right = _parse_bound(end, tz, end_of_day=True)
		left = right - timedelta(days=SEARCH_PAST_DAYS + SEARCH_FUTURE_DAYS)
	else:
		today = now.astimezone(tz).date()
		left = datetime.combine(today - timedelta(days=SEARCH_PAST_DAYS), time.min, tzinfo=tz).astimezone(UTC)
		right = datetime.combine(
			today + timedelta(days=SEARCH_FUTURE_DAYS + 1), time.min, tzinfo=tz
		).astimezone(UTC)
	if right <= left or (right - left) > timedelta(days=SEARCH_MAX_DAYS, hours=2):
		frappe.throw(_("Choose a valid date range."), frappe.ValidationError)
	return left, right


def _slice_window(left: datetime, right: datetime) -> list[tuple[datetime, datetime]]:
	"""Split [left, right) into chunks within doco.agenda's six-week span cap."""
	step = timedelta(days=SEARCH_CHUNK_DAYS)
	chunks: list[tuple[datetime, datetime]] = []
	cursor = left
	while cursor < right:
		nxt = min(cursor + step, right)
		chunks.append((cursor, nxt))
		cursor = nxt
	return chunks


def _matcher():
	"""Token/regex matcher: doco.docoutils.search where doco is installed, else crm.utils.buscar."""
	try:
		from doco.docoutils.search import matches_tokens

		return matches_tokens
	except ImportError:
		return buscar.matches


def _event_haystack(event: dict, resource_titles: dict[str, str]) -> list[str]:
	fields = (
		event.get("title"),
		event.get("location"),
		event.get("organizerName"),
		event.get("practitionerName"),
		event.get("appointmentType"),
		event.get("serviceUnitLabel"),
		event.get("referenceName"),
	)
	resources = [resource_titles.get(str(rid), "") for rid in (event.get("resourceIds") or [])]
	return [str(value) for value in (*fields, *resources) if value]


def _project_event(event: dict, tz_name: str) -> dict:
	row = {
		"id": str(event["id"]),
		"source": str(event["source"]),
		"title": str(event.get("title") or ""),
		"start": str(event["start"]),
		"end": str(event.get("end") or event["start"]),
		"allDay": bool(event.get("allDay")),
		"timeZone": str(event.get("timeZone") or tz_name),
		"kind": str(event.get("kind") or "event"),
		"status": str(event.get("status") or ""),
		"resourceIds": [str(rid) for rid in (event.get("resourceIds") or []) if rid],
	}
	color = event.get("color") or event.get("appointmentTypeColor") or ""
	if color:
		row["color"] = str(color)
	for key in ("location", "practitionerName", "referenceDoctype", "referenceName"):
		value = event.get(key)
		if isinstance(value, str) and value.strip():
			row[key] = value.strip()
	return row


def _task_to_result(row: dict, tz_name: str) -> dict | None:
	day_text = str(row.get("date") or "")[:10]
	if not _DAY_RE.match(day_text):
		return None
	tz = _zone(tz_name)
	day = datetime.strptime(day_text, "%Y-%m-%d").date()
	clock_match = _TIME_RE.match(str(row.get("time") or ""))
	if clock_match:
		hh, mm = int(clock_match.group(1)), int(clock_match.group(2))
		start_dt = datetime(day.year, day.month, day.day, hh % 24, mm % 60, tzinfo=tz).astimezone(UTC)
		end_dt = start_dt + timedelta(minutes=30)
		all_day = False
	else:
		start_dt = datetime.combine(day, time.min, tzinfo=tz).astimezone(UTC)
		end_dt = datetime.combine(day + timedelta(days=1), time.min, tzinfo=tz).astimezone(UTC)
		all_day = True
	done = row.get("status") == "Closed"
	status = "Cancelled" if row.get("cancelled") else ("Done" if done else "Scheduled")
	result = {
		"id": f"{row.get('doctype')}:{row.get('name')}",
		"source": "tasks",
		"title": str(row.get("description") or _("Task")),
		"start": _utc_iso(start_dt),
		"end": _utc_iso(end_dt),
		"allDay": all_day,
		"timeZone": tz_name,
		"kind": "task",
		"status": status,
		"resourceIds": [],
	}
	if row.get("reference_type"):
		result["referenceDoctype"] = str(row["reference_type"])
	if row.get("reference_name"):
		result["referenceName"] = str(row["reference_name"])
	if row.get("reference_label"):
		result["referenceLabel"] = str(row["reference_label"])
	return result


def _search_agenda_sources(agenda_api, enabled_keys, text, chunks, tz_name, matcher):
	"""Query every enabled doco.agenda source across chunks and keep token matches."""
	query_many = getattr(agenda_api, "query_many", None)
	query_one = getattr(agenda_api, "query", None)
	succeeded: set[str] = set()
	failures: dict[str, str] = {}
	seen: set[tuple[str, str]] = set()
	matches: list[dict] = []

	for chunk_start, chunk_end in chunks:
		start_iso, end_iso = _utc_iso(chunk_start), _utc_iso(chunk_end)
		if callable(query_many) and enabled_keys:
			batch = query_many(enabled_keys, start_iso, end_iso) or {}
			if batch.get("constraints"):
				msg = batch["constraints"][0].get("message") or _(
					"We could not search the agenda. Try again."
				)
				for key in enabled_keys:
					failures.setdefault(key, msg)
				continue
			per_source = batch.get("results") or {}
		elif callable(query_one):
			per_source = {key: query_one(key, start_iso, end_iso) for key in enabled_keys}
		else:
			per_source = {}

		for key in enabled_keys:
			data = per_source.get(key)
			if not isinstance(data, dict) or data.get("constraints"):
				constraints = data.get("constraints") if isinstance(data, dict) else None
				msg = (
					constraints[0].get("message")
					if constraints and isinstance(constraints[0], dict)
					else _("We could not search the agenda. Try again.")
				)
				failures.setdefault(key, msg)
				continue
			succeeded.add(key)
			resource_titles = {
				str(resource["id"]): str(resource.get("title") or "")
				for resource in (data.get("resources") or [])
				if isinstance(resource, dict) and resource.get("id")
			}
			for event in data.get("events") or []:
				if not isinstance(event, dict) or not event.get("id") or not event.get("start"):
					continue
				event_source = str(event.get("source") or key)
				dedupe_key = (event_source, str(event["id"]))
				if dedupe_key in seen:
					continue
				if not matcher(text, *_event_haystack(event, resource_titles)):
					continue
				seen.add(dedupe_key)
				matches.append(_project_event({**event, "source": event_source}, tz_name))

	return matches, succeeded, failures


def _search_tasks(text, left: datetime, right: datetime, tz_name: str, matcher):
	"""Search the caller's pendientes due in [left, right) through doco.pendientes.api."""
	try:
		import doco.pendientes.api as pendientes_api
	except ImportError:
		return [], False, None
	boot_fn = getattr(pendientes_api, "_bootstrap", None)
	try:
		boot = boot_fn(include_approvals=False) if callable(boot_fn) else pendientes_api.bootstrap()
	except frappe.PermissionError:
		return [], False, None
	if not isinstance(boot, dict) or not boot.get("enabled"):
		return [], False, None

	tz = _zone(tz_name)
	date_from = left.astimezone(tz).date().isoformat()
	date_to = (right - timedelta(microseconds=1)).astimezone(tz).date().isoformat()
	rows: list[dict] = []
	try:
		for _page in range(TASK_SEARCH_PAGES):
			answer = pendientes_api.queue(
				segment="range",
				date_from=date_from,
				date_to=date_to,
				page_length=100,
				start=len(rows),
			)
			batch = (answer or {}).get("rows") or []
			rows.extend(batch)
			if not (answer or {}).get("has_more"):
				break
	except frappe.PermissionError:
		return [], False, None
	except frappe.ValidationError as exc:
		return [], False, str(exc) or _("We could not search the agenda. Try again.")

	seen: set[str] = set()
	matches: list[dict] = []
	for row in rows:
		if not isinstance(row, dict):
			continue
		haystack = [
			str(value)
			for value in (
				row.get("description"),
				row.get("name"),
				row.get("reference_name"),
				row.get("reference_label"),
				row.get("assigned_to_name"),
				row.get("project_name"),
			)
			if value
		]
		if not matcher(text, *haystack):
			continue
		projected = _task_to_result(row, tz_name)
		if not projected or projected["id"] in seen:
			continue
		seen.add(projected["id"])
		matches.append(projected)
	return matches, True, None


def _sort_results(rows: list[dict], now_utc: datetime) -> list[dict]:
	"""Upcoming matches nearest-first, followed by past matches most-recent-first."""
	now_iso = _utc_iso(now_utc)
	upcoming = [row for row in rows if row["start"] >= now_iso]
	past = [row for row in rows if row["start"] < now_iso]
	upcoming.sort(key=lambda row: (row["start"], row["title"].casefold(), row["id"]))
	past.sort(key=lambda row: (row["title"].casefold(), row["id"]))
	past.sort(key=lambda row: row["start"], reverse=True)
	return upcoming + past


@frappe.whitelist()
def search(
	q: str = "",
	start: str | None = None,
	end: str | None = None,
	limit: int = SEARCH_DEFAULT_LIMIT,
) -> dict:
	"""Search every enabled Agenda source and pendientes over a window with token matching."""
	if not check_agenda_permission():
		frappe.throw(
			_("Your account cannot open the Agenda. Ask your manager for access."), frappe.PermissionError
		)
	if "doco" not in frappe.get_installed_apps():
		frappe.throw(_("Agenda is not installed. Ask your manager to check the app."), frappe.ValidationError)
	try:
		import doco.agenda.api as agenda_api
	except ImportError:
		agenda_api = None
	sources_fn = getattr(agenda_api, "sources", None)
	if not callable(sources_fn):
		frappe.throw(_("Agenda is not installed. Ask your manager to check the app."), frappe.ValidationError)

	source_rows = (sources_fn() or {}).get("sources") or []
	enabled_rows = [row for row in source_rows if isinstance(row, dict) and row.get("enabled")]
	tz_name = next((row["timeZone"] for row in enabled_rows if row.get("timeZone")), "") or _site_time_zone()

	text = str(q or "").strip()[:80]
	if len(text) < 2:
		return {"results": [], "timeZone": tz_name}

	now = datetime.now(UTC)
	left, right = _search_window(start, end, tz_name, now_utc=now)
	chunks = _slice_window(left, right)
	matcher = _matcher()

	enabled_keys = [row["key"] for row in enabled_rows if row.get("key")]
	source_matches, succeeded, failures = _search_agenda_sources(
		agenda_api, enabled_keys, text, chunks, tz_name, matcher
	)
	task_matches, tasks_ok, task_error = _search_tasks(text, left, right, tz_name, matcher)

	if not succeeded and not tasks_ok and (failures or task_error):
		first_error = next(iter(failures.values()), task_error) or _(
			"We could not search the agenda. Try again."
		)
		frappe.throw(first_error, frappe.ValidationError)

	ranked = _sort_results(source_matches + task_matches, now)[: _clamp_limit(limit)]
	failed_sources = list(failures.keys())
	if task_error:
		failed_sources.append("tasks")
	payload = {"results": ranked, "timeZone": tz_name}
	if failed_sources:
		payload["failedSources"] = failed_sources
	return payload
