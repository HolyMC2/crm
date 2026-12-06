# «Pregúntale a Muelle»: sessions, agenda, autocomplete and the Lienzo (S40a)

Lane `bot-sessions-s40-20261029` (crm) with `bot-sessions-s40-doco-20261029` (doco), 2026-10-29;
not deployed. Program: `~/muelle-host/asistente-program/briefs/S40-bot-as-worker-program.md`.
Code: `frontend/src/components/assistant/`, server `doco.docoutils.assistant.shell_api`.

Marco, 2026-10-29: «the bot is lacking a better session management, /clear is kinda slow and buggy,
we need workspaces sessions timers snooze reminders task linking […] one click settle, better
integration with its workspace for html graphs and stuff, autocomplete on / cmds @ other user».

## Worker chain

1. The sheet's header holds one island of four: **Agenda**, **Abierto**, **Conversaciones** and
   **Nueva conversación** (the island rule: two to four). Agenda and Abierto carry a count.
2. **Nueva conversación = Liquidar.** One tap empties the chat at once, closes the conversation
   into «Conversaciones», archives finished conversations older than 7 days (pinned ones stay),
   and leaves one line: «Liquidado. Archivé 2 conversaciones terminadas. Sigue abierto: 1 cambio
   esperando tu sí, 3 encargos en la agenda (1 hoy).» «Deshacer» brings the archived ones back and
   continues the closed one (`conversation_continue`: the generation contract never makes an old
   stretch current again). A second tap finds nothing to close or archive.
3. **Agenda.** The person's encargos (`shell_api.encargos`): Hoy (overdue too, its time in red),
   Próximos, Esperando. Each row: title, when (the server's es-MX words), «cada semana» when it
   repeats, and the record it is about (its shell screen when it has one, else the Desk form).
   Actions: «Hecho», «Posponer» (En 1 hora, Mañana 9:00, Lunes 9:00, or a time), and the bin,
   which turns into «Cancelarlo» in place. A timer is an encargo at a time, a reminder the same
   with a «recuérdame», a snooze is «Posponer».
4. **Composer.** «/» as the first word lists doco's command registry (`assistant/comandos.py`
   through `shell_api.autocompletar(q, 'comando')`); «@» after a space lists coworkers
   (`autocompletar(q, 'persona')`) and inserts `@Nombre Apellido`. ↑/↓ move, Enter or Tab picks,
   Esc closes the list (not the sheet), a tap picks on a phone. A `client` command runs in the
   sheet (`/nueva`, `/abierto`, `/sesiones`, `/lienzo`); a `say` command sends its text; one with
   a template stays in the composer and goes out expanded («/recuerdame mañana a las 9 …» →
   «Recuérdame mañana a las 9 …», as `comandos.expand`). A typed command is looked up when sent.
5. **Lienzo.** A file or chart the turn writes to the Lienzo (`canvas.py`; html, png, jpg, pdf)
   shows under the answer it came with, with «Descargar» and «Abrir en Lienzo»; the Lienzo view
   lists every file and opens one in the same viewer. A file with more than one version shows
   «Versiones» in its caption (2026-11-08, `AssistantCanvasVersions`): the versions doco keeps
   (the first and the newest), each with when, who wrote it and its note. A tap opens that version
   in the viewer; its row then offers «Qué cambió» (`canvas.compare` against the version before
   it: cells and rows of a table, lines of a text) and, for an earlier version, «Restaurar esta
   versión» in one tap, since the version it replaces stays in the history.

6. **Model.** The composer's chip («Haiku 5.5 · Medio», beside «Enviar») names the brain of this
   conversation and opens its menu: the models the owner published, the reasoning efforts of the
   current one, «Volver al predeterminado». The pick lasts until «Nueva conversación»
   (`shell_api.models` / `model_set` → doco `assistant/model_choice.py`). Staff the owner did not
   allow see the model and the reason; a server without the endpoint shows no chip.
7. **Workspace** (lane `assistant-workspace`, 2026-11-05). On a desktop of 1280 px or more the
   dock's «Pantalla completa» opens `AssistantWorkspace.vue` instead of the full-screen sheet:
   conversations on the left (`AssistantSidebar`), the conversation in a 48rem column, side panels
   on the right (`AssistantSidePanels`: Esta pantalla, Abierto, Agenda, Lienzo, Esta
   conversación). The panels sit beside the conversation, never over it. Each side and each panel
   folds, remembered in localStorage (`muelle-assistant-workspace`, `muelle-assistant-panels`).
   The views that have a column there (`list`, `open`, `agenda`) open it and keep the chat.
   Minimize goes back to the dock, Esc closes. A phone keeps the sheet.
8. **Managing conversations** (same lane, Marco 2026-11-05 with T3 Code's thread menu). A row's
   «⋯» (workspace sidebar and a desktop list on hover beside pin and archive; a phone row shows only «⋯»)
   unfolds `AssistantConversationActions` in place under the row: Fijar, Marcar como resuelta /
   Reabrir, Posponer… (en 1 hora, en 3 horas, mañana 9:00, el lunes 9:00; the server computes the
   time in site time), Renombrar, Regenerar título (doco's cheap model over the person's own
   questions, never the replies), Marcar como no leída / leída, Copiar conversación (the export
   text on the clipboard), Seguir esta conversación, Archivar. The list groups Fijadas, Para
   revisar (unread, with a dot), Hoy, Esta semana, Antes and Resueltas at the foot; snoozed ones
   wait under «Pospuestas» with «Volver a la lista ya» and come back unread when due. Opening a
   conversation reads it. Nothing is deleted: there is no «Borrar».
9. **Room, and old conversations archive themselves** (lanes `asistente-archivo` crm + doco, Marco
   2026-11-10: «auto-archive for old sessions … the leftside session menu is too dense»). Every row
   has two lines (the title, then when and how many messages) and space between rows, in the
   workspace sidebar, the dock and phone list, and the Desk panel's drawer. A conversation with no
   activity for 7 days (no new message, no restore, rename or pin since it ended) moves to
   «Archivadas» the next time the list is read (doco `conversations._archive_idle`); pinned and
   snoozed ones stay and nothing is deleted. «Archivadas» says the rule and that «Restaurar» brings
   one back, and a restore keeps it out for another 7 days. The days come back with the list
   (`archive_days`); site config `assistant_archive_days` changes them, 0 turns it off.

## Contract

- **Reset without a turn.** `shell_api.new_conversation` and `shell_api.liquidar` call
  `books.context.clear_chat` directly (conversations.close records the stretch, the epoch moves,
  `doco_assistant_reset` goes out after commit) instead of queueing «/clear» behind the running
  turn. The conductor queue is kept: a message sent before the reset is still answered, in the
  conversation it was asked in (doco's `turn_at` fence: no live event, left out of the live
  history, shown in that earlier conversation; a reload, another tab and the phone agree).
- **No stale message.** `useAssistant.retireConversation` empties the log before the call returns
  and retires the old conversation's client ids and message ids: the old turn's reply, its edits
  and its typing are dropped; a history read that started before the reset is discarded; our own
  reset's echo (same cutoff) changes nothing, another tab's reset empties the log. A refused reset
  puts the conversation back (`restoreConversation`).
- **Lienzo safety (Session 12 rules).** Model HTML never enters the page: an `<iframe sandbox="">`
  (no scripts, no same-origin) loads `canvas.preview`, which sends `Content-Security-Policy:
  default-src 'none'; img-src data:; style-src 'unsafe-inline'`. Live, the `doco_assistant_canvas`
  event (published when the turn commits, so usually after its answer) puts the file under the
  answer on screen, or under the one still to come while the turn runs; after a reload a file goes
  under the answer of the turn it was written in (the first answer after the person's last
  message before it).
- **Older servers.** No `liquidar`: the plain reset. No `encargos`: the Agenda button goes away.
  No Lienzo: no inline files. No `compare` (doco before 2026-11-08): «Qué cambió» says the
  server's refusal in the row; the list and «Restaurar» still work.

Tests: `tests/unit/assistantWorkspace.test.js › assistantSessions`, `assistantWorkspace.test.js › assistantAgenda`,
`assistantWorkspace.test.js › assistantAutocomplete`, `assistantWorkspace.test.js › assistantCanvas`; doco
`assistant/test_shell_api.py`. Lease proof and shots:
`~/muelle-host/asistente-program/evidence/S40a/`.
