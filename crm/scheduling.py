"""Run the cheap frequent CRM sweeps in one worker job per scheduler beat."""

import frappe

# Every minute: outbound retries and leases, webhook retries.
EVERY_MINUTE = (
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
	"""Run each sweep independently, committing on success or rolling back and logging on failure."""
	for method in methods:
		try:
			frappe.get_attr(method)()
			frappe.db.commit()
		except Exception:
			frappe.db.rollback()
			frappe.log_error(title=f"CRM scheduled sweep failed: {method}", message=frappe.get_traceback())
