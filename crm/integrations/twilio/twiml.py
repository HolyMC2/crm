"""The CRM's call steps as TwiML."""

from __future__ import annotations

from twilio.twiml.voice_response import Dial, VoiceResponse

from crm.telephony.answer import BROWSER, PHONE, HangUp, Ring, Say, Step, TakeMessage

# Twilio's neural voice per language; a language not listed gets Twilio's default voice.
VOICES = {
	"es-MX": "Polly.Mia-Neural",
	"es-US": "Polly.Lupe-Neural",
	"es-ES": "Polly.Lucia-Neural",
	"en-US": "Polly.Joanna-Neural",
	"en-GB": "Polly.Amy-Neural",
	"pt-BR": "Polly.Camila-Neural",
	"fr-FR": "Polly.Lea-Neural",
	"de-DE": "Polly.Vicki-Neural",
	"it-IT": "Polly.Bianca-Neural",
}


def render(twilio, steps: list[Step]) -> VoiceResponse:
	"""`twilio` is the connected account (twilio_handler.Twilio): it names the callbacks and says whether calls are recorded."""
	resp = VoiceResponse()
	for step in steps:
		if isinstance(step, Say):
			resp.say(step.text, **_voice(step.language))
		elif isinstance(step, TakeMessage):
			_take_message(resp, twilio, step)
		elif isinstance(step, Ring):
			resp.append(_ring(twilio, step))
		elif isinstance(step, HangUp):
			resp.hangup()
	return resp


def dial_out(twilio, *, caller: str, to: str) -> VoiceResponse:
	"""A call a person places: Twilio dials `to` showing `caller`."""
	resp = VoiceResponse()
	dial = Dial(caller_id=caller, **_recording(twilio))
	dial.number(to, **_leg_callbacks(twilio))
	resp.append(dial)
	return resp


def _voice(language: str) -> dict:
	if not language:
		return {}
	return {"language": language, **({"voice": VOICES[language]} if language in VOICES else {})}


def _take_message(resp: VoiceResponse, twilio, step: TakeMessage) -> None:
	resp.record(
		max_length=step.seconds,
		play_beep=True,
		timeout=5,
		finish_on_key="#",
		action=twilio.get_message_done_url(),
		method="POST",
		recording_status_callback=twilio.get_recording_status_callback_url(),
		recording_status_callback_event="completed",
	)


def _ring(twilio, step: Ring) -> Dial:
	dial = Dial(
		caller_id=step.caller,
		ring_tone="at",
		timeout=step.seconds,
		action=twilio.get_dial_outcome_url(),
		method="POST",
		**_recording(twilio),
	)
	callbacks = _leg_callbacks(twilio)
	for target in step.targets:
		if target.kind == PHONE:
			dial.number(target.value, **callbacks)
		elif target.kind == BROWSER:
			dial.client(twilio.safe_identity(target.value), **callbacks)
		else:
			dial.sip(f"sip:{target.value}@{twilio.settings.get('sip_domain')}", **callbacks)
	return dial


def _recording(twilio) -> dict:
	return {
		"record": twilio.settings.record_calls,
		"recording_status_callback": twilio.get_recording_status_callback_url(),
		"recording_status_callback_event": "completed",
	}


def _leg_callbacks(twilio) -> dict:
	return {
		"status_callback_event": "initiated ringing answered completed",
		"status_callback": twilio.get_update_call_status_callback_url(),
		"status_callback_method": "POST",
	}
