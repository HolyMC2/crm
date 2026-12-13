import frappe

from crm.utils import idle_gate

FREQUENCIES_KEY = "lead_sync:frequencies"


def enabled_frequencies() -> list[str]:
	"""The sync frequencies some enabled source uses. Kept until a source is saved, deleted or a migrate runs
	(`forget_frequencies`), so a tenant with no source costs the 5/10/15-minute ticks no query at all."""
	return idle_gate.remembered(
		FREQUENCIES_KEY,
		lambda: sorted(
			{
				frequency
				for frequency in frappe.get_all(
					"Lead Sync Source", filters={"enabled": 1}, pluck="background_sync_frequency"
				)
				if frequency
			}
		),
	)


def forget_frequencies(*_args, **_kwargs) -> None:
	"""A Lead Sync Source was saved or deleted (or a migrate ran): ask again on the next tick."""
	idle_gate.forget(FREQUENCIES_KEY)


def sync_leads_from_all_enabled_sources(frequency: str | None = None) -> None:
	if frequency is not None and frequency not in enabled_frequencies():
		return
	enabled_sources = frappe.get_all(
		"Lead Sync Source", filters={"enabled": 1, "background_sync_frequency": frequency}, pluck="name"
	)
	for source in enabled_sources:
		lead_sync_source = frappe.get_cached_doc("Lead Sync Source", source)
		try:
			lead_sync_source._sync_leads()
		except Exception as _:
			frappe.log_error(f"Error syncing leads for source {source}")


def sync_leads_from_sources_5_minutes() -> None:
	sync_leads_from_all_enabled_sources("Every 5 Minutes")


def sync_leads_from_sources_10_minutes() -> None:
	sync_leads_from_all_enabled_sources("Every 10 Minutes")


def sync_leads_from_sources_15_minutes() -> None:
	sync_leads_from_all_enabled_sources("Every 15 Minutes")


def sync_leads_from_sources_hourly() -> None:
	sync_leads_from_all_enabled_sources("Hourly")


def sync_leads_from_sources_daily() -> None:
	sync_leads_from_all_enabled_sources("Daily")


def sync_leads_from_sources_monthly() -> None:
	sync_leads_from_all_enabled_sources("Monthly")
