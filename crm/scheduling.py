"""CRM's frequent scheduled sweeps, one job per beat instead of one per sweep.

Frappe starts a worker job for every scheduled method on every site at every
beat, whether or not the sweep finds work, and each job opens the site, its
database connection and its cache before it asks its first question. Four
sweeps due every minute and three more every five minutes were seven jobs for
a site with nothing to do. They are cheap questions, so one job asks them in
turn: each sweep keeps its own guard (the first thing it does is one indexed
probe or a kept answer) and its own failure, so one sweep that raises or is
slow-witted does not stop the next.

Sweeps that call out to a provider (lead sync) or may run long stay their own
jobs: they must not hold up the cheap ones.
"""

import frappe

# Every minute: event reminders, outbound retries and leases, webhook retries.
EVERY_MINUTE = (
	"crm.api.event.trigger_offset_event_notifications",
	"crm.api.outbox.recover_intents",
	"crm.integrations.webhooks.recover",
)

# Every five minutes: snoozes that ended, customers waiting past the reply goal.
EVERY_FIVE_MINUTES = (
	"crm.inbox.snooze.wake_due",
	"crm.inbox.waiting.alert_overdue",
)


def every_minute() -> None:
	_run(EVERY_MINUTE)


def every_five_minutes() -> None:
	_run(EVERY_FIVE_MINUTES)


def _run(methods) -> None:
	"""Each sweep in order; one that fails is logged and rolled back, and the rest still run."""
	for method in methods:
		try:
			frappe.get_attr(method)()
		except Exception:
			frappe.db.rollback()
			frappe.log_error(title=f"CRM scheduled sweep failed: {method}", message=frappe.get_traceback())
