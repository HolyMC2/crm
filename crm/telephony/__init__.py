"""The shop's calls, whichever provider carries them.

`registry` finds the providers (hook `crm_telephony_providers`), `line` decides what an
incoming call does, `reach` finds where each person takes calls, `answer` names the steps a
provider plays, and `call_log` keeps the CRM Call Log. A provider's own package turns those
steps into its protocol and its webhooks into these calls.
"""
