# Salas: rooms on records

Staff talk about one record (a repair order, a purchase, a customer) in its room, inside the /crm SPA. The plan and the decisions are in `empresa-program/gaps/2026-12-05/SALAS.md`. This page describes what crm ships (lane `salas-core`) and the seams the other Salas lanes build on.

## Who may read a room

A person reads a room only while both hold:

1. They are an active member (a `Sala Miembro` row with `left_on` empty).
2. They can read the room's record (`frappe.has_permission(linked_doctype, "read", doc)`).

`crm.salas.access` holds this rule. It is also the `has_permission` hook of `Sala`, `Sala Miembro` and `Sala Mensaje`. A room's files are private Files attached to the `Sala`, so Frappe's File permission asks the same question. The `permission_query_conditions` keep lists to the person's own rooms; the record half is checked by every API call, since it is not SQL. Writes go through `crm.salas` after these checks; the doctypes grant only read (`Desk User`). `Sala Entrega` is for the owner role.

Who may join:

- Whoever can read a record may start its first room, and becomes its admin.
- Once a room exists, a person joins it alone if the record names them in one of its member fields, if they may change the record, or if they hold the owner role (`rooms.may_self_join`).
- Anyone else is added by a member, and only if they can read the record.
- Only the room's admin or the owner role takes someone out. Anyone may leave.
- A person who left, or was taken out, is not brought back when the record changes. Their own tap on the record's door brings them back only when `may_self_join` allows it.

## What is stored

| Doctype | Holds |
|---|---|
| `Sala` | The title, `kind` (Record/Team), `status` (Open/Archived), the record (`linked_doctype`, `linked_name`, and `record_key`, unique: one room per record), the last message and its time, and when the record closed. |
| `Sala Miembro` | `member_type` (User; External and Bot are for `salas-externos` and `salas-bot`), the user or party, role (Member/Admin), `auto` (brought by the record), `channel`, `muted_until`, `last_read`, `left_on`. |
| `Sala Mensaje` | `kind` (Text, File, Record, Card, System), sender, `source_channel`, body, `attachments` (JSON), `mentions` (JSON users), `card` (JSON), `reply_to`, `client_id`. Written once, never edited. |
| `Sala Entrega` | One delivery attempt per message and member: channel, status, skip reason, provider id (the reply-back map), cost class. `entrega-router` writes it. |
| `Salas Settings` | `enabled` (off until the shop turns it on), `archive_after_days` (7), `show_text_in_notifications` (off), `bot_follows_all` and `bot_card_first` (both off: how an app's assistant takes part), and `record_types` (`Sala Tipo de Registro`): the doctype, its member fields, and its closed field and values. |

## API (`crm.api.salas`)

`status`, `mine(view)`, `for_record(doctype, name)`, `open_for_record` (POST, idempotent; a race between two first opens answers `RoomRace` and the client retries once), `read(room, before)`, `post(room, body, files, mentions, reply_to, client_id)` (POST; the same `client_id` returns the first message), `upload(room)` (POST, multipart `file`), `mark_read`, `add_member`, `remove_member`, `people(room, q)`, `card_action(message, action, value)` (answers the card as it reads now), and the owner's `settings_page`, `save_settings`, `record_type_candidates`, `add_record_type` and `remove_record_type`.

## Live updates, the bell, the timeline

- Each change publishes `crm_sala` `{room, type}` after the commit, on each member's own user channel and never as a broadcast. The client then reads the change through the API.
- A mention becomes a `Notification Log` of type `Mention` on the `Sala`. The bell counts it, and Avisos opens `/salas/<room>` (`crm.avisos.resolve`). Reading the room marks those notices read. The notice carries the text only when `show_text_in_notifications` is on.
- The record's Actividad shows room messages to the room's members: kind `sala` in `crm.api.documentos._timeline`, counted under «Comentarios». The Desk form shows them too (`additional_timeline_content`).

## Settings, the SPA and the bot

- `/crm/salas/ajustes` covers the whole setup. «Ajustes del negocio» (`crm.business_settings.salas_rows`) adds the switch, the text in notifications, «Registros con sala» (a set of record types, one tap each) and a link to the page.
- The owner's bot changes the same rows through `ajuste_del_negocio`. `cambiar_configuracion` changes the Single's fields under `dueno_ajustes` rules. By chat, «text in notifications» only turns off, since it sends.
- A new record type starts with the rule an installed app gives it (`salas_type_presets`, kept to the fields this site's doctype has), else with metadata only: whoever the record is assigned to, its editable User and Employee links and the app sources that ask to be suggested; the links it stamps when someone signs or closes a step are left out. Its closed rule is the `status` options that read as finished, or cancellation for a submittable doctype. Abordo gives purchase orders (who made it, who confirmed it, who is asked to approve it) and customers (the account manager, who it is assigned to; archived when disabled), and seeds a new business's record types by vertical, rooms still off; Taller gives repair orders (technician, receiver, branch managers, who a wait is on, who it is assigned to; archived when Entregado or Cancelado).
- An app may offer its record types to the business-settings row with the `salas_record_types` hook, a list of doctype names.
- Who joins besides the record's fields: «Created by» is the person the assistant made the record for when it made it; «Who confirmed it» (`_confirmed_by`, submittable doctypes) is the person submitting it, later the one its Versions name (nobody where the doctype keeps no Versions); an app's sources (`salas_member_sources = {doctype: {"_name": {"label", "people": "dotted.path", "suggest"}}}`, `people(doc)` → users) add people the record names elsewhere, such as Taller's branch managers. The room's assistant never joins as a person. A person assigned to a record (Frappe's assignment, «Pedir aprobación») joins its open room at once (`jobs.assignment_changed`, ToDo `on_update`), not at the record's next save.

## Archive

`crm.salas.jobs.archive_closed_rooms` runs daily. It marks when each open room's record matched its closed rule and archives the room after `archive_after_days`. A record that reopens clears the mark; a deleted record archives its room at once. Opening an archived room from its record brings the same room back, with its history.

## Seams for the other lanes

- Cards: a `Card` message carries `{kind, for_user, summary, detail, actions: [{key, label, pick?}], ref?, answer?}`. `card_action` refuses anyone but `for_user`, checks the button is on the card and what it asked for (`pick: member`: someone else in the room; `pick: text`: a reason, at most 280 characters), then calls the handler an app registers as `salas_card_handlers = {"<kind>": "dotted.path"}` with `message, card, action, user, value`. A handler that answers `{answer, actions}` writes the card's answer (who and when) and the buttons it keeps (`update_card`, which the app also calls when the work changed elsewhere). `ref` ({doctype, name}, the work behind the card) is kept in the message's indexed `ref_doctype`/`ref_name` (`cards_about`) and never sent to the browser.
- An app's assistant (`salas-bot`, doco): the `salas_bot` hook names a function → `{user, name}` (or None). It is in every new room as a `Bot` member (and in an older one the next time someone opens it from its record, unless it was taken out), shown in the people sheet with the sparkle, mentioned with «@» like a person, never an admin and never a bell notice. Only server code posts as it: `post_as_bot(room, body | card, on_behalf=person)` reads «Asistente · para Ana» and checks the person may read the room. `Salas Settings` keeps its two switches for the app to read: `bot_follows_all` (off: it takes part only when mentioned) and `bot_card_first` (off: the owner's or a manager's room or task is done at once); both are on `/salas/ajustes` and in «Ajustes del negocio» only while an app's assistant is installed.
- Delivery: `Sala Entrega` and the `crm_sala` event (`entrega-router`). Other channels write `source_channel` on the messages they bring in.
- Record pages: `useRecordKit` and `DocumentoRecord` call `provideSalaRecord`. `RecordIsland` then shows `SalaDoor` where rooms are on for that doctype, with no change to each page.
- People outside the business (`crm.salas.outside`, lane `salas-externos`): suppliers, outside contacts (a Contact linked to no Customer, lead or deal) and workers without an account (an active Employee with no user) are `External` members at a WhatsApp or an email from their own record, added only by the room's admin or the owner role. They never read the room. A message reaches them only when someone picks them in «Para» (`post(outside=[members], to_customer=)`, text only); crm hands it, inside the post's transaction, to the app named by the `salas_outside_send` hook (doco `entrega.externos`) with each member's `reviewed` (`rules.outside_reviewed`: always for suppliers, contacts and the customer; a worker only until their phone sent a code (`confirm_code` → `propose` from the app's inbound → `confirm`) and while `workers_direct` is on). The app writes one `Sala Entrega` row per person (`record`/`update`: In review, Waiting, Sent, Failed, Discarded, its `review` row) and posts their answers with `post_from(member, …)` (sender empty, `external_member` set, the asker mentioned). The record's customer conversation is `customer_of` (a deal or lead itself, the `salas_customer_conversation` hook, else a Link field to CRM Deal or CRM Lead); the room links to it and never adds the customer. `salas_outside_link` gives the wa.me link for a worker's code.
