# Telephony providers

`crm/telephony/` holds what a call to the shop means; a provider holds how its calls travel.

| Module | Holds |
|---|---|
| `registry.py` | the providers of the `crm_telephony_providers` hook; `line()` is the one whose calls ring the team |
| `line.py` | an incoming call: closed, who rings (`crm/call_rule.py`), or a message (`crm/calls_answer.py`) |
| `answer.py` | the steps a provider plays: `Ring`, `Say`, `TakeMessage`, `HangUp` |
| `reach.py` | where each person takes calls: their phone, Muelle in the browser, a softphone |
| `call_log.py` | the CRM Call Log: its customer, status, who rang, who answered |

## Add a provider

1. Subclass `crm.telephony.provider.Provider`: `key`, `medium` (also an option of
   `CRM Call Log.telephony_medium` and `CRM Telephony Agent.default_medium`), `settings_doctype` (a
   Single with `enabled`), `number_field` (a Data field on CRM Telephony Agent) and, when its
   incoming calls ring the team, `rings_team = True`. Override `account_numbers`, `recording_auth`
   and `softphones` where it has them.
2. List the class in the app's `crm_telephony_providers` hook.
3. In its webhook, after checking the provider's signature: create the call log, then render the
   steps of `line.incoming(...)`. When nobody answers, render `line.not_answered(...)`. Pass each
   ringing device's end to `call_log.lost_the_race` and the answer to `call_log.note_answer`.
4. In the SPA add an entry to `frontend/src/telephony/media.js`; its component exposes `setup()` and
   `makeOutgoingCall(number)`.

Twilio (`crm/integrations/twilio/`) is the reference: `provider.py`, `twiml.py` (the steps as TwiML)
and `api.py` (the webhooks).
