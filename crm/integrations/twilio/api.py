import json
import logging

import frappe
from frappe import _
from werkzeug.wrappers import Response

from crm.integrations.api import _get_contact_for_verified_provider
from crm.telephony import call_log as call_logs
from crm.telephony import line
from crm.telephony.answer import HangUp
from crm.tenant_locale import country_code
from crm.tenant_locale_pure import to_e164

from . import twiml
from .provider import TwilioProvider
from .twilio_handler import Twilio, TwilioCallDetails, agent_for_leg
from .utils import get_public_url
from .verification import request_is_authentic


def validate_twilio_request(args, require_application_sid: bool = False):
	twilio = Twilio.connect()
	if not twilio:
		frappe.throw(_("Twilio configuration is missing"), frappe.PermissionError)

	account_sid = frappe.utils.cstr(args.get("AccountSid"))
	if not account_sid or account_sid != frappe.utils.cstr(twilio.account_sid):
		frappe.throw(_("Invalid Twilio account"), frappe.PermissionError)

	request = getattr(frappe.local, "request", None)
	token = twilio.settings.get_password("auth_token", raise_exception=False)
	# Use the same public URL convention as generated callbacks, including proxy
	# HTTPS. A site's configured host_name/hostname supplies its canonical origin.
	public_url = get_public_url(request.path) if request else ""
	if not request_is_authentic(request, token, public_url):
		frappe.throw(_("Invalid Twilio request signature"), frappe.PermissionError)

	if require_application_sid:
		application_sid = frappe.utils.cstr(args.get("ApplicationSid"))
		if not application_sid or application_sid != frappe.utils.cstr(twilio.application_sid):
			frappe.throw(_("Invalid Twilio application"), frappe.PermissionError)

	return twilio


@frappe.whitelist()
def is_enabled():
	return frappe.db.get_single_value("CRM Twilio Settings", "enabled")


@frappe.whitelist()
def generate_access_token():
	"""Returns access token that is required to authenticate Twilio Client SDK."""
	twilio = Twilio.connect()
	if not twilio:
		return {}

	from_number = frappe.db.get_value("CRM Telephony Agent", frappe.session.user, "twilio_number")
	if not from_number:
		from crm import call_rule

		# Not on a number, but the line rings them while they are at work (rule «shift»):
		# their browser takes the shop's calls and places none.
		if call_rule.may_ring(frappe.session.user):
			token = twilio.generate_voice_access_token(identity=frappe.session.user, incoming_only=True)
			return {"token": frappe.safe_decode(token), "incoming_only": True}
		return {
			"ok": False,
			"error": "caller_phone_identity_missing",
			"detail": "Phone number is not mapped to the caller",
		}

	token = twilio.generate_voice_access_token(identity=frappe.session.user)
	return {"token": frappe.safe_decode(token)}


# Twilio calls it as Guest; validate_twilio_request checks Twilio's signature first.
@frappe.whitelist(allow_guest=True)  # nosemgrep: guest-whitelisted-method
def voice(**kwargs):
	"""This is a webhook called by twilio to get instructions when the voice call request comes to twilio server."""

	def _get_caller_number(caller):
		identity = caller.replace("client:", "").strip()
		user = Twilio.emailid_from_identity(identity)
		return frappe.db.get_value("CRM Telephony Agent", user, "twilio_number")

	args = frappe._dict(kwargs)
	twilio = validate_twilio_request(args, require_application_sid=True)

	# Generate TwiML instructions to make a call
	from_number = _get_caller_number(args.Caller)
	to_number = _normalize_e164(args.To)
	resp = twiml.dial_out(twilio, caller=from_number, to=to_number)

	call_details = TwilioCallDetails(args, call_from=from_number, call_to=to_number)
	create_call_log(call_details)
	return Response(resp.to_xml(), mimetype="text/xml")


# Security review: validate_twilio_request verifies account + AuthToken signature before any call/log effect.
@frappe.whitelist(allow_guest=True)  # nosemgrep: guest-whitelisted-method
def sip_voice(**kwargs):
	"""Webhook called by Twilio when an outbound call originates from a softphone registered against the Twilio SIP Domain."""

	def _get_caller_number_from_sip(caller):
		# Twilio sets `From` to `sip:<username>@<sip-domain>` for SIP-originated calls
		sip_uri = (caller or "").lower()
		if not sip_uri.startswith("sip:"):
			return None
		username = sip_uri.split(":", 1)[1].split("@", 1)[0]
		if not username:
			return None
		return frappe.db.get_value("CRM Telephony Agent", {"sip_username": username}, "twilio_number")

	args = frappe._dict(kwargs)
	# SIP Domain webhooks don't carry an ApplicationSid; validate AccountSid only.
	twilio = validate_twilio_request(args)

	if not twilio.settings.get("enable_sip_phone"):
		# SIP routing disabled — refuse with TwiML "Reject"
		from twilio.twiml.voice_response import VoiceResponse

		r = VoiceResponse()
		r.reject()
		return Response(r.to_xml(), mimetype="text/xml")

	from_number = _get_caller_number_from_sip(args.From or args.Caller)
	to_number = _normalize_e164(args.To)
	resp = twiml.dial_out(twilio, caller=from_number, to=to_number)

	call_details = TwilioCallDetails(args, call_from=from_number, call_to=to_number)
	create_call_log(call_details)
	return Response(resp.to_xml(), mimetype="text/xml")


def _normalize_e164(number: str) -> str:
	"""Coerce a phone number to E.164 (+CCNNN...); a national number takes the shop's country."""
	if not number:
		return number
	# A SIP-Domain call passes `To` as a full URI (sip:5512345678@host:5060);
	# strip the scheme and everything from '@' on, else the host/port digits
	# would get merged into the dialed number.
	s = str(number).strip()
	for scheme in ("sip:", "sips:", "tel:"):
		if s.lower().startswith(scheme):
			s = s[len(scheme) :]
			break
	if "@" in s:
		s = s.split("@", 1)[0]
	return to_e164(s, country_code())


# Twilio calls it as Guest; validate_twilio_request checks Twilio's signature first.
@frappe.whitelist(allow_guest=True)  # nosemgrep: guest-whitelisted-method
def twilio_incoming_call_handler(**kwargs):
	args = frappe._dict(kwargs)
	twilio = validate_twilio_request(args)

	call_details = TwilioCallDetails(args)
	create_call_log(call_details)

	steps = line.incoming(TwilioProvider(), caller=args.From, number=args.To, call_id=args.CallSid)
	return Response(twiml.render(twilio, steps).to_xml(), mimetype="text/xml")


def create_call_log(call_details: TwilioCallDetails):
	details = call_details.to_dict()

	call_log = frappe.get_doc(
		{**details, "doctype": "CRM Call Log", "telephony_medium": TwilioProvider.medium}
	)

	# link call log with lead/deal
	contact_number = details.get("from") if details.get("type") == "Incoming" else details.get("to")
	link(contact_number, call_log)

	call_log.save(ignore_permissions=True)
	frappe.db.commit()
	return call_log


def link(contact_number, call_log):
	call_logs.link_customer(call_log, _get_contact_for_verified_provider(contact_number))


def update_call_log(call_sid, status=None):
	"""Update call log status; None only when Twilio is off or no log has this sid. A save that still fails after the conflict retry is logged against the log and raised."""
	twilio = Twilio.connect()
	if not (twilio and frappe.db.exists("CRM Call Log", call_sid)):
		return

	try:
		try:
			return _save_call_details(call_sid, twilio.get_call_info(call_sid), status)
		except Exception as exc:
			if not _is_write_conflict(exc):
				raise
			# Twilio sends one call's callbacks (each leg, each status) close together,
			# so another request may have saved this log after this one read it
			# (MariaDB 1020 under snapshot isolation). The winner may hold newer call
			# details than this request's fetch: drop the stale read view, ask Twilio
			# again, read the log again and save once more, never moving a finished
			# call back to an earlier status. Only a second failure is an error.
			# The retry locks the log first: its read view then opens under the lock,
			# so the callbacks that commit during the Twilio fetch wait instead of
			# making this save fail with 1020 again.
			frappe.db.rollback()
			_lock_call_log(call_sid)
			return _save_call_details(
				call_sid, twilio.get_call_info(call_sid), status, keep_final_status=True
			)
	except Exception:
		frappe.db.rollback()
		frappe.log_error(
			title="Error while updating call record",
			reference_doctype="CRM Call Log",
			reference_name=call_sid,
		)
		# The Error Log row must outlive the request's rollback when the error propagates.
		frappe.db.commit()  # nosemgrep: frappe-manual-commit
		raise


def _lock_call_log(call_sid):
	"""The first statement of a fresh transaction: lock the log row."""
	frappe.db.sql("SELECT name FROM `tabCRM Call Log` WHERE name = %s FOR UPDATE", call_sid)


def _save_call_details(call_sid, call_details, status=None, keep_final_status=False):
	log = frappe.get_doc("CRM Call Log", call_sid)
	new_status = TwilioCallDetails.get_call_status(status or call_details.status)
	log.status = call_logs.next_status(log, new_status, keep_final=keep_final_status)
	log.duration = call_details.duration
	log.start_time = get_datetime_from_timestamp(call_details.start_time)
	log.end_time = get_datetime_from_timestamp(call_details.end_time)
	log.save(ignore_permissions=True)
	# Twilio's webhook: the log is committed before the browser push that may fail
	# after it, and a retry starts from a rollback of this request only.
	frappe.db.commit()  # nosemgrep: frappe-manual-commit
	return log


def _is_write_conflict(exc) -> bool:
	"""The log moved under this request: 1020 «Record has changed since last read» (Frappe raises QueryDeadlockError), a 1213 deadlock, or Frappe's own «modified after you opened it» check."""
	if isinstance(exc, frappe.QueryDeadlockError | frappe.TimestampMismatchError):
		return True
	args = getattr(exc, "args", None) or ()
	return bool(args) and args[0] in (1020, 1213)


# Twilio calls it as Guest; validate_twilio_request checks Twilio's signature first.
@frappe.whitelist(allow_guest=True)  # nosemgrep: guest-whitelisted-method
def update_recording_info(**kwargs):
	args = frappe._dict(kwargs)
	validate_twilio_request(args)

	recording_url = args.RecordingUrl
	call_sid = args.CallSid
	call_log = update_call_log(call_sid)
	if not call_log:
		frappe.throw(_("Call log not found"), frappe.DoesNotExistError)

	try:
		values = {"recording_url": recording_url}
		if call_logs.unanswered(call_log) and call_log.meta.has_field("left_message"):
			values["left_message"] = 1
		frappe.db.set_value("CRM Call Log", call_sid, values)
		frappe.db.commit()
	except Exception as exc:
		frappe.log_error(title=_("Failed to capture Twilio recording"))
		raise exc


# Twilio refuses a user-defined message when the parent call is no longer in
# progress (21220) and when the parent leg is PSTN, which has no Client SDK
# listener to receive it. A status callback routinely arrives in both states.
# A child leg's callback (Direction outbound-dial, with a ParentCallSid) is refused
# with a bare HTTP 400 that carries no Twilio error code of its own (the SDK then
# reports code 400), on ordinary calls (initiated, ringing, in-progress).
CALL_NOT_IN_EXPECTED_STATE = 21220
_PSTN_HAS_NO_CLIENT_LISTENER = "client message not supported for pstn calls"
_CHILD_LEG_DIRECTION = "outbound-dial"
_BARE_BAD_REQUEST = 400


def is_expected_user_message_rejection(exc, callback=None) -> bool:
	"""True when Twilio refused the live-status push for an ordinary reason."""
	from twilio.base.exceptions import TwilioRestException

	if not isinstance(exc, TwilioRestException):
		return False
	code = getattr(exc, "code", None)
	if code == CALL_NOT_IN_EXPECTED_STATE:
		return True
	if _PSTN_HAS_NO_CLIENT_LISTENER in f"{getattr(exc, 'msg', '') or exc}".lower():
		return True
	bare_bad_request = getattr(exc, "status", None) == _BARE_BAD_REQUEST and code in (None, _BARE_BAD_REQUEST)
	return bare_bad_request and _is_child_leg(callback)


def _is_child_leg(callback) -> bool:
	if not callback:
		return False
	return bool(callback.get("ParentCallSid")) and callback.get("Direction") == _CHILD_LEG_DIRECTION


def _twilio_log():
	"""The crm.twilio log file, with its INFO lines kept: outside the dev server Frappe sets every logger to ERROR, which would drop them without a trace."""
	logger = frappe.logger("crm.twilio")
	logger.setLevel(logging.INFO)
	return logger


def _note_expected_status_push_refusal(exc, call_sid):
	"""An ordinary refusal goes to the crm.twilio log file, not the Error Log."""
	try:
		_twilio_log().info(
			"status push refused as expected: Twilio code=%s HTTP status=%s call=%s",
			getattr(exc, "code", None),
			getattr(exc, "status", None),
			call_sid,
		)
	except Exception:
		# A log file that cannot be written must not fail a webhook that succeeded.
		pass


def _report_status_push_failure(exc, call_sid):
	"""Report without exposing SDK credentials, phone numbers or traceback locals."""
	message = f"Browser status push failed ({type(exc).__name__}); call log update succeeded."
	for label, value in (
		("Twilio code", getattr(exc, "code", None)),
		("HTTP status", getattr(exc, "status", None)),
	):
		if isinstance(value, int):
			message += f" {label}={value}."
	try:
		frappe.log_error(
			title="Failed to update Twilio call status",
			message=message,
			reference_doctype="CRM Call Log",
			reference_name=call_sid,
		)
	except Exception:
		# The call update has committed. Even failure of both logging outputs
		# must not turn this optional notification into a failed webhook.
		try:
			logging.getLogger(__name__).error("%s call=%s", message, call_sid)
		except Exception:
			pass


# Twilio calls it as Guest; validate_twilio_request checks Twilio's signature first.
@frappe.whitelist(allow_guest=True)  # nosemgrep: guest-whitelisted-method
def update_call_status_info(**kwargs):
	args = frappe._dict(kwargs)
	validate_twilio_request(args)

	parent_call_sid = args.ParentCallSid
	if call_logs.lost_the_race(parent_call_sid, args.CallSid, args.CallStatus or ""):
		return  # another person's phone took this call; this one only stopped ringing
	call_log = update_call_log(parent_call_sid, status=args.CallStatus)
	if not call_log:
		frappe.throw(_("Call log not found"), frappe.DoesNotExistError)
	if args.CallStatus == "in-progress":
		call_logs.note_answer(call_log.get("name"), args.CallSid, agent_for_leg(args.To))

	call_info = {
		"ParentCallSid": args.ParentCallSid,
		"CallSid": args.CallSid,
		"CallStatus": args.CallStatus,
		"CallDuration": args.CallDuration,
		"From": args.From,
		"To": args.To,
	}

	# Best effort. The authoritative work — the CRM Call Log update above — is
	# already committed, so a refused live-status push must not fail this
	# callback: answering 500 only makes Twilio retry a webhook that already
	# succeeded. Twilio refuses the message in three ordinary situations, and
	# none is a shop problem: those go to the crm.twilio log file. Anything else
	# is still recorded in the Error Log for a human.
	try:
		client = Twilio.get_twilio_client()
		client.calls(args.ParentCallSid).user_defined_messages.create(content=json.dumps(call_info))
	except Exception as exc:
		if is_expected_user_message_rejection(exc, args):
			_note_expected_status_push_refusal(exc, parent_call_sid)
		else:
			_report_status_push_failure(exc, parent_call_sid)


# Twilio calls it as Guest when the team's phones stop ringing; validate_twilio_request
# checks Twilio's signature first.
@frappe.whitelist(allow_guest=True)  # nosemgrep: guest-whitelisted-method
def twilio_dial_outcome(**kwargs):
	"""After the team was rung: nothing more when somebody answered, otherwise the message prompt and a recording when the owner allows messages."""
	args = frappe._dict(kwargs)
	twilio = validate_twilio_request(args)
	outcome = (args.DialCallStatus or "").strip()
	answered = outcome in ("completed", "answered", "")
	steps = [HangUp()] if answered else line.not_answered(args.CallSid, outcome)
	return Response(twiml.render(twilio, steps).to_xml(), mimetype="text/xml")


# Twilio calls it as Guest after the caller leaves a message; signature checked first.
@frappe.whitelist(allow_guest=True)  # nosemgrep: guest-whitelisted-method
def twilio_message_done(**kwargs):
	twilio = validate_twilio_request(frappe._dict(kwargs))
	return Response(twiml.render(twilio, [HangUp()]).to_xml(), mimetype="text/xml")


def get_datetime_from_timestamp(timestamp):
	from datetime import datetime
	from zoneinfo import ZoneInfo

	if not timestamp:
		return None

	datetime_utc_tz_str = timestamp.strftime("%Y-%m-%d %H:%M:%S%z")
	datetime_utc_tz = datetime.strptime(datetime_utc_tz_str, "%Y-%m-%d %H:%M:%S%z")
	system_timezone = frappe.utils.get_system_timezone()
	converted_datetime = datetime_utc_tz.astimezone(ZoneInfo(system_timezone))
	return frappe.utils.format_datetime(converted_datetime, "yyyy-MM-dd HH:mm:ss")
