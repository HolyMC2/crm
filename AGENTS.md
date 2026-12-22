# CRM — Project Context

> ⚠ **Multi-agent stomping safeguard**: before any edit/restart, read [muelle/AGENTS.md → Coordination](../muelle/AGENTS.md#coordination--multi-agent-freshness-read-before-any-write). Use `bash ../muelle/scripts/muelle-restart.sh <svc> --reason "..."` not raw `docker compose restart`. Memory entries: `feedback_agent_freshness_protocol`, `feedback_restart_coordination`.

## What this project is

Frappe CRM frontend. Vue 3 + frappe-ui. The backend is Frappe Python. Scripts in
`frontend/` only; Python in `crm/` (Frappe app). No build step for Form Scripts —
they run as evaluated strings in the browser.

---

## Where to read before working

| Task | Read first |
|---|---|
| Product priorities and next delivery packages | [CRM product roadmap](./docs/CRM_PRODUCT_ROADMAP.md) |
| Product naming and icon change | [Identity brief](./docs/CRM_IDENTITY_BRIEF.md) |
| Any shell screen's layout on phones (record pages, lists, tasks) | [Mobile design references](./docs/design/MOBILE_REFERENCES.md): Google Contacts/Tasks, HubSpot, Pipedrive, with screenshots |
| Form-scripting technical backlog | [PLAN.md](./.pi/PLAN.md) |
| Stable API contracts (setFieldProperty, formDialog, helpers) | [SPEC.md](./.pi/SPEC.md) |
| Why code is the way it is (decisions, bugs fixed, history) | [ARCHIVE.md](./.pi/ARCHIVE.md) |
| Form scripting user guide | [feats/form-scripting/guide.md](./.pi/feats/form-scripting/guide.md) |
| formDialog() API reference | [feats/form-scripting/form-dialog.md](./.pi/feats/form-scripting/form-dialog.md) |

---

## Key files

### Scripting engine
| File | Role |
|---|---|
| `frontend/src/data/document.js` | `useDocument` — loads doc, wires script, patches `save.submit`, exposes triggers |
| `frontend/src/data/script.js` | `getScript` — fetches Form Script records, evaluates class via `new Function`, injects helpers, `setupHelperMethods` |
| `frontend/src/utils/scriptHelpers.js` | `createDocProxy`, `getClassNames` — extracted pure helpers |

### Field rendering
| File | Role |
|---|---|
| `frontend/src/components/FieldLayout/FieldLayout.vue` | Tab/section/column layout. Accepts `context` prop for standalone mode (no useDocument) |
| `frontend/src/components/FieldLayout/Field.vue` | Renders a single field. Calls `useDocument` unless `fieldLayoutContext` is injected |
| `frontend/src/components/FieldLayout/Section.vue` | Section with CollapsibleSection |
| `frontend/src/components/FieldLayout/Column.vue` | Column wrapper |

### Form dialog system
| File | Role |
|---|---|
| `frontend/src/components/Modals/FieldLayoutDialog.vue` | Dialog shell + standalone FieldLayout + local reactive doc |
| `frontend/src/components/Modals/FieldLayoutDialogContainer.vue` | Renders dialog entries from reactive array |
| `frontend/src/utils/renderFieldLayoutDialog.js` | `formDialog()` — pushes to array, returns Promise |
| `frontend/src/components/Modals/GlobalModals.vue` | Mounts FieldLayoutDialogContainer + other app-wide modals |

### Field transforms & validation
| File | Role |
|---|---|
| `frontend/src/utils/fieldTransforms.js` | `processField()`, `findMissingMandatory()`, `parseLinkFilters()` — pure, tested |
| `frontend/src/utils/expressions.js` | `evaluateDependsOnValue()`, `evaluateExpression()` |

### Meta & stores
| File | Role |
|---|---|
| `frontend/src/stores/meta.js` | `getMeta(doctype)` — fetches DocType meta, exposes `getFields()`, formatters |
| `frontend/src/stores/global.js` | `$dialog`, `$socket`, `makeCall` |

### Telephony (Doco fork additions)
`crm/telephony/` holds what a call to the shop means; a provider holds how its calls travel.

| Module | Holds |
|---|---|
| `registry.py` | the providers of the `crm_telephony_providers` hook; `line()` is the one whose calls ring the team |
| `line.py` | an incoming call: closed, who rings (`crm/call_rule.py`), or a message (`crm/calls_answer.py`) |
| `answer.py` | the steps a provider plays: `Ring`, `Say`, `TakeMessage`, `HangUp` |
| `reach.py` | where each person takes calls: their phone, Muelle in the browser, a softphone |
| `call_log.py` | the CRM Call Log: its customer, status, who rang, who answered |

To add a provider:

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

| File | Role |
|---|---|
| `frontend/src/components/Telephony/TwilioCallUI.vue` | Twilio Voice JS SDK Device wrapper. **Patched**: `initDeviceAfterGesture()` defers `new Device(token)` until first user gesture so browser autoplay policy doesn't block AudioContext |
| `frontend/src/components/Telephony/CallUI.vue` | Starts the softphones of the enabled media (`frontend/src/telephony/media.js`) and routes «Llamar» to one |
| `frontend/src/components/Modals/CallLogDetailModal.vue` | **Patched**: `<audio v-if="field.value">` guard so empty `recording_url_path` doesn't trigger browser "Cannot play media... text/html" warning |
| `crm/integrations/twilio/api.py` | `voice()` + `sip_voice()` webhooks. `_normalize_e164()` strips MX 521 prefix + prepends +52 to bare 10-digit numbers before TwiML dial |
| `crm/integrations/twilio/twilio_handler.py` | The Twilio account: REST client, browser token, callback URLs |
| `crm/integrations/twilio/twiml.py` | The common call steps as TwiML; `Ring` dials every device at once (phone, browser, SIP) |
| `crm/fcrm/doctype/crm_telephony_agent/` | Extended with `sip_username`, `sip_password`, `call_receiving_device='SIP Phone'` option |
| `crm/fcrm/doctype/crm_twilio_settings/` | Extended with `enable_sip_phone` toggle + `sip_domain` |

WhatsApp calls (`crm/integrations/whatsapp_calls/`) are a provider with no audio of its own: the browser talks to Meta over WebRTC, and the server only passes the session along.

| File | Role |
|---|---|
| `events.py` | what Meta reports (hook `whatsapp_call_event` of frappe_whatsapp): the log, who hears it. Runs after the receipt commits, in its own transaction |
| `calls.py` | what a person does: answer (the first one wins), decline, hang up, place, ask for permission |
| `live.py` | the call while it lasts, in Redis; the socket event and the push to closed phones |
| `switch.py`, `hours.py`, `reasons.py` | the owner's switch per number, the office hours Meta shows, Meta's refusals in the worker's words |
| `frontend/src/telephony/whatsappCall.js`, `components/Telephony/CallCard.vue` | the one call of this browser and its card, mounted by the shell on every page |

### Deal creation (Doco custom)
| File | Role |
|---|---|
| `frontend/src/components/Modals/DealModal.vue` | Deal create/edit modal |

### Call log automation (Doco fork additions)
| File | Role |
|---|---|
| `crm/fcrm/doctype/crm_call_log/crm_call_log.py` | **Patched**: `on_update` hook bumps `modified` on every linked CRM Lead/Deal so a fresh call moves the record to the top of "Last updated" sorts |

---

## Tests

`python3 scripts/test.py` runs what a change touches (specs, CI scripts' tests, the server tests
it reaches on a lease); `--all` runs everything. How each part chooses: `docs/TESTING.md`.

```bash
cd frontend
yarn test:run      # single run
yarn test          # watch mode
```

- All must pass before committing; `npx vitest run tests/unit/<file>` runs one file,
  `-t <describe>` one surface inside it
- Location: `frontend/tests/unit/`, one spec file per surface (`cuenta.test.js`,
  `equipoPersona.test.js`, …); inside it a `describe('<surface>')` per screen or helper.
  Add a case to the surface's file, not a new file.
- A file that holds several surfaces keeps each one's own module stubs through
  `tests/unit/helpers/mockSwitch.js` (`switchable` in the `vi.mock`, `useStubs` in the
  describe's `beforeAll`).
- Source-text rules (colour tokens, checkbox radius, Dropdown Enter, the «all» chip,
  errorText, the es-MX copy the whole-SPA scan cannot see) live in `tests/unit/guards.test.js`.
- No fixed sleeps: wait for the element or the call (`vi.waitFor`), or run debounces on
  `vi.useFakeTimers` and move the clock (`vi.advanceTimersByTimeAsync`).
- Server tests: one module per surface in `crm/tests/` (`test_outbox.py`, `test_calls.py`,
  `test_permissions.py`, …; the SPA's entry gates are one table in `test_boot_gates.py`).
  Add a class or a case to the surface's module, not a new module; a doctype folder keeps a
  `test_<doctype>.py` only when it holds tests. `bench --site <site> run-tests --module
  crm.tests.test_<surface>` runs one (on a `lane test` site, never a lab site). The CI scripts'
  own tests are `scripts/ci/test_ci.py`.

---

## Rules and what enforces them

When a correction repeats, fix the enforcement, not just the rule text. A row whose
status says gap has no check yet.

| Rule | Enforced by | Status |
|---|---|---|
| Colour utilities name a token the installed frappe-ui defines (no `text-ink-white`, `bg-surface-modal`, or missing shades) | `frontend/tests/unit/guards.test.js` | enforced |
| Text reads at least 3:1 on what it sits on, in light and dark mode. frappe-ui 1.0 chromatic inks 1–4 are tints, not text: error text is `text-ink-red-6` on the page and `-7` on a red tint; white reads on -6/-7 fills, not on -8/-9 in dark mode | `frontend/tests/unit/muelleUi.test.js` measures the installed tokens; each failure prints both ratios and the class to write | enforced for a class string with one fill and one text colour, and for chromatic text with no fill (measured on surface-base); a fill set on a parent element is not seen. Exceptions go in its `EXCEPTIONS` list with a reason, an expiry and an approver |
| Every file that renders `<Tabs>` maps its items through `indexTabs` (frappe-ui needs `value`) | `frontend/tests/unit/muelleUi.test.js`; the failure names the line to write | enforced per file |
| No code in `frontend/src` names a currency or a locale (`MXN`, `es-MX`): amounts and dates read the shop's from the boot through `utils/tenantFormat.js`; a record in another currency passes its own code | `frontend/scripts/verify-no-hardcoded-locale.mjs` (prebuild, pre-commit hook `no-hardcoded-locale`, and `frontend/tests/unit/guards.test.js`) | enforced outside comments; the exceptions are its `ALLOWED` list, each with a reason and a line count that may not grow (the CFDI card, Muelle's own price list, one vendored kit line) |
| A failure reaches the screen through `utils/errorText.js`, never `error.message` (frappe-ui's message is the request) | `frontend/tests/unit/guards.test.js` | enforced |
| A row that wraps a `<Dropdown>` answers Enter with `.self` | `frontend/tests/unit/guards.test.js` | enforced |
| Checkboxes keep `--radius-1` (`rounded-4` reads as a radio button) | `frontend/tests/unit/guards.test.js` | enforced |
| An English msgid that needs two Spanish words carries a context with its es.po entry | `frontend/tests/unit/translationCollisions.test.js` | enforced |
| What the whole-SPA scan cannot see speaks es-MX: the shell's nav labels (`label:` in navModel, ventasNav, shellPalette), a `shellT()` with a context (only the contextual entry counts), words chosen on purpose (the form builder's «Campos»), Mi cuenta and Mi perfil's own `t()`, and no price says «+ IVA» | `frontend/tests/unit/guards.test.js` («es-MX copy the whole-SPA scan cannot see») | enforced; the daily routes are part of the whole-SPA row below |
| The whole /crm SPA speaks es-MX: every literal `__()` / `tr()` / `shellT()` string has a msgstr, no English static attribute or template text, the vendored `framework-ui` included | `frontend/tests/unit/spanishCatalog.test.js` | enforced for literals; gaps: a string kept in a variable and rendered raw or through `__(variable)` is not seen, and attribute or template text counts as English only when it uses a word of the detector's list (`tests/unit/helpers/spanishCopy.js` `ENGLISH`) |
| Every literal `_()` or `frappe._()` in crm's Python has an es-MX msgstr in `crm/locale/es.po`, with the msgid in English; no `_(f"…")` f-strings and no unwrapped string literals in `frappe.throw()` / `frappe.msgprint()` | `scripts/ci/check_server_translations.py` (pre-commit hook `server-translations`), tested by `scripts/ci/test_ci.py` | enforced; `scripts/ci/server_translations_baseline.json` may only shrink (`--prune` after translating) and holds one message, `Assignment for {0} {1}`: `crm/owner_assignment.py` rebuilds Frappe's own text in each language to recognise its ToDos, so crm's catalog must not give it another Spanish. A word that needs two Spanish ones carries a `context=` in the call and a `msgctxt` in the catalog. Gaps: an English msgid is not checked (221 messages are written in Spanish, with themselves as msgstr); a message built in a variable (`_(variable)`) is not seen |
| Every non-guest `@frappe.whitelist` method in `crm/` checks the caller's permission on the server, or says why it need not | `scripts/ci/check_whitelist_permissions.py` (pre-commit hook `whitelist-permissions`), tested by `scripts/ci/test_ci.py`; the reasons live in `scripts/ci/whitelist_permissions.json` | enforced for a method that names no check at all. Gaps: an insert or save of another record through a helper counts as the check (on 6ba63a535 it names 7 of the 9 methods fixed in 1a9588598); guest methods are semgrep's `guest-whitelisted-method` |
| `src/vendor/**` byte-matches its package | `frontend/scripts/verify-vendor.mjs` (prebuild) | enforced |
| Prettier 3.2.5 and ruff 0.8.1 layout | `scripts/ci/local.sh` pre-commit step, at land | gap at commit time: the repo's pre-commit hook is not installed in a clone (`.git/hooks` holds only samples), so layout fixups arrive as late `style:` commits |
| `src/components/ui/**` is the vendored @muelle/ui kit: change the package and re-vendor, never edit here | «DO NOT EDIT» header and the re-vendor practice | no crm check; hand edits stopped when vendoring began (2026-10-28), and a re-vendor re-stamps every file |
| `nosemgrep` suppressions name a reason | the comment itself | gap: no expiry date or approver recorded |

## Commit style

```
feat: short description
fix: short description
refactor: short description
test: short description
docs: short description
```

Multiple logical commits per PR — one commit per coherent change, not one giant commit.
Every lane adds a CHANGELOG entry at the top of `CHANGELOG.md` (union-merged; never hand-resolve it).
Pre-commit hooks run prettier + eslint + oxlint automatically. If they modify a file,
`git add` the file again and re-commit.

---

## Docs structure

```
PLAN.md          — future only (phases 3B, 4, 5, 6)
SPEC.md          — stable contracts
ARCHIVE.md       — completed phases + decision rationale
feats/           — user-facing feature docs
archives/        — old docs preserved verbatim
```

When a phase completes: move its spec from PLAN.md to ARCHIVE.md, update SPEC.md if
the API surface changed.

---

## Companion repos (cross-links)

- [`../taller/AGENTS.md`](../taller/AGENTS.md) — Repair Order doctype + `create_and_link_repair_order` REST endpoint called from `DealModal.vue`. Owns the `update_repair_summary_fields` denorm that populates `Dispositivo` + `Tipo de Reparación` columns in the Deal list view.
- [`../whatsapp_chat-fork/AGENTS.md`](../whatsapp_chat-fork/AGENTS.md) — Desk chat bubble UI. Exposes `whatsapp_chat.api.deal_contacts.get_deal_whatsapp_contacts` (whitelisted) which fcrm's `Activities.vue` consumes for the multi-Contact tab strip.
- [`../doco_meta_catalog/AGENTS.md`](../doco_meta_catalog/AGENTS.md) — planned bridge: ERPNext Item → Meta Commerce Catalog. Will eventually receive cart-message webhooks that create draft Sales Orders linked to fcrm Deals.
- [`../doco/`](../doco/) — Doco overrides, vertical config, observability
- [`../muelle-host/AGENTS.md`](../AGENTS.md) — root stack map; read first in a fresh session

## Memory (read-only, persists across sessions)

- `~/.claude/projects/-home-holymc2/memory/project_fcrm_twilio_sip.md` — Twilio voice + SIP softphone routing (this repo owns the integration code)
- `~/.claude/projects/-home-holymc2/memory/project_doco_whatsapp.md` — WhatsApp stack (Activities WhatsApp tab lives in this repo)
- `~/.claude/projects/-home-holymc2/memory/feedback_layered_architecture.md` — layered controllers + thin api.py rule
- `~/.claude/projects/-home-holymc2/memory/feedback_verify_before_commit.md` — verify before commit rule
- `~/.claude/projects/-home-holymc2/memory/feedback_hotfix_lab_first.md` — hotfix on lab first rule

