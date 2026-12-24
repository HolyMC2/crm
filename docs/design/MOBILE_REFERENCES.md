# Mobile design references for the Muelle shell

Why this exists: the Agenda became the best screen in the shell after its worker was shown Google
Calendar screenshots. Concrete references guide better than adjectives. This page gives the same
kind of guide for record pages, task lists and contact lists. Read it before you change a shell
screen, and add references here when you find good ones.

How to use it: copy **structure and hierarchy**, not branding. Keep the shell's tokens (frappe-ui
`ink-*`, `surface-*`, `outline-*`, the `--c-*` aliases in `components/contactos/contactos.css`),
Inter, and es-MX copy. Check every change at **412px and at 300px wide**. Android's text scaling
zooms the whole page, so a 412px phone at 135% behaves like a 305px viewport. Check it in
Playwright, both themes.

## The references

| Screen | Reference | What to take from it |
|---|---|---|
| Record page (phone) | [Google Contacts, contact page](refs/google-contacts-record.jpg) (M3 Expressive, 2025) | Top bar: back on the left, **edit as a pencil icon** on the right. Big name, centred, wraps by words. **One row of equal pill buttons with the label under each** (Call, Message, Video, Email). An action that does not apply stays in place, greyed. Then cards: the phone with its own inline actions, «Recent activity», settings. No «Contact info» label over the phone. |
| Record page (desktop) | [HubSpot contact record](refs/hubspot-record.jpg) ([case study](https://product.hubspot.com/blog/rethinking-hubspots-record-design-with-usability-in-mind)) | Identity on the left: photo, name, one line of role, email with copy. **Six round icon buttons with labels underneath** (Note, Email, Call, Log, Task, Meet). «About this contact» uses label above value. Related records sit in collapsible sections with a count, «Deals (2)», and «+ Add». An overdue task gets a red ring on its checkbox, not a red row. |
| Record page (desktop) | [Pipedrive person](refs/pipedrive-person.jpg) ([help](https://support.pipedrive.com/en/article/detail-view)) | The summary lists only the fields that hold data (label tag, email, phone, organization) with an icon each. Empty fields do not show. Sections are collapsible, with edit and «…» on the section heading. History is a filterable timeline. |
| Task list | [Google Tasks](refs/google-tasks-dark.jpg) ([redesign](https://www.androidpolice.com/google-tasks-redesign-live-android/)) | One card per list. Each row has a round checkbox, then the title, then a star. Sort and «…» sit on the card heading. **Done items fold into a «Completed (2)» card at the bottom.** Lists are tabs at the top, and the starred view is the first tab. A single FAB for «new». |
| Contact list | [Google Contacts list](refs/google-contacts-list.jpg), [Highlights](refs/google-contacts-highlights.jpg) | A pill search field at the top. The scope selector («All contacts ▾») and filter as icons on one row. Rows are a coloured initial avatar plus the name, large type, one line. Letter headers. Favourites and recents come first. A single FAB. |

## Patterns that recur (apply them unless the screen has a reason not to)

Record page
1. The name owns the header. Never put a button beside it on a phone. It wraps between words
   (`overflow-wrap: break-word`, `text-wrap: balance`), never letter by letter.
2. Editing the record is an icon in the top bar (`Button icon="edit-2"` with a `label`. frappe-ui
   makes the label the aria-label). Section-level edits stay on the section heading.
3. Use one filled button for the record's next step (our follow-up). The quick actions are **equal
   tonal pills with a label below**, laid out in one row (`flex: 1 1 64px`). Order: call, message
   or email, schedule, booking.
4. Do not repeat what the header already says. Show the kind of record once, under the name. Show
   the same name once. Show the source label only when the record has more than one source.
5. Show only fields with data in the summary. Put «Sin dato» in the full «Datos» editor, not on
   the page.
6. Related records are collapsible sections with a count and «Añadir». Each linked record says
   what kind it is («Persona», «Cliente»), so two records with the same name still read as two.
7. KPI tiles use a sentence-case label over a large value. No all-caps or tracked labels. Use
   colour only when the number needs action: red for an amount owed, amber for something waiting.

Lists
8. Rows are one or two lines: the name, then one useful secondary line (phone, company, due
   date). A status chip goes on the right only when it changes what the worker does.
9. Filters sit above the list as chips or a scope selector. Search is one field. Create is one
   button: the FAB on phones, «Nuevo» in the header on desktop.
10. Done or cancelled items fold into a collapsed section at the bottom with a count, as
    «Completed (2)» does in Tasks. They are not a tab that replaces the open work.
11. Overdue is a mark on the item (a red ring, or red due text), never a whole red row.

Everywhere
12. Touch targets are at least 44px. The label sits next to or under every icon, except in the top
    bar, where the icon carries an aria-label.
13. Use sentence case everywhere. No eyebrows, no «A · B · C» meta strings where a second line
    reads better, and no «→» on links.
14. Inside a section, use flat rows divided by a line. Use cards only for things the worker acts on
    as a unit: a task, a linked record, a KPI.
15. Show what people read, never a stored key. A Select value reads as its translated option
    (Scan Task «count» → «Conteo»). Avisos names a record by its title field, and
    `crm/avisos/resolve.py` `record_label` translates the field when it is a Select, so the row
    reads «Sistema te asignó «Conteo»». The catalogues are es, then es_MX on top (doco's
    `es_MX.po` holds the Scan Task kinds).
16. A routine job with few choices is one sheet of taps: chips for each choice (a few common
    values plus «Other»), one sentence that reads the result back, one filled button with the
    job's verb. The button says what is missing instead of greying out. A screen's quick jobs
    sit on top as big tiles; a tile the worker may not use stays a button and says who can.

## Componentes

The shared phone primitives live in `frontend/src/components/ui/` (import from `@/components/ui`)
and the display helpers in `frontend/src/utils/display.js`. See them live at `/crm/_ui` (dev and
lab only; `?sheet=1`, `?filtros=1`, `?buscar=1`, `?panel=1` and `?fecha=1` open the sheets, the search panel and the date's month). Build screens from these; if one
lacks a feature, ask the Shell S1 owner instead of making a private copy.

The look is the kit's (`components/ui/shell.css`, imported by `src/index.css`; the README of
`@muelle/ui` in muelle `workspace/packages/ui` has the table). A page paints with frappe-ui
utilities and takes the tonal surfaces, the corner sizes and the shop's colour through them:
`bg-surface-gray-1` to `-4` are four steps of tone, `bg-surface-gray-10` is the shop's accent, and
`rounded-6`, `-7` and `-8` are 16, 20 and 28 px. What a page writes itself follows six rules:

- What is selected takes the secondary container
  (`bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]`), never the
  filled accent and never green. The filled accent is for the one primary action.
- A control that can be tapped takes `.press` (a row or a tile: `.state-layer`) instead of a
  `hover:bg-*` class. Never on an element whose class paints a gradient or a picture.
- A tooltip or a bar that floats takes `.ui-inverse`, never `bg-surface-gray-10` with a shadow.
- A chip is `chipClass(on)` on a button that says `aria-pressed`: the check comes by itself.
- A bar at the thumb sits on the container role (`bg-[var(--muelle-surface-container)]`) with no
  rule above it, as the shell's command bar and bottom nav do, and its controls are 48 px. A
  record's own bottom bar (`meta.ownBottomBar`) follows the same rule when its page is next edited.
- A rule between rows is `outline-gray-1`, which is as light as it was before the look (tone parts
  the surfaces, the line only helps); a control's or a card's outline is `outline-gray-2`. Neither
  is the only sign of a control. A card that had only a shadow keeps a 1 px edge (`shadow-sm`).

| Component | Use it for | Do | Don't |
|---|---|---|---|
| `AppBar` | The one phone top bar of a page with `meta.ownPhoneHeader`, or of a record. | `back`: a route (up to the list) on records and sub-pages, or `true`: the router's back inside the app, else the browser's back to the page it was opened from (another app on this origin), else home (`utils/historyBack.js`). `context` names the module above the title («Cobranza»). `scopes` + `v-model:scope` turn the title into the list picker (a sheet). At most 3 icons in `#actions`; the bell comes by itself. `#summary` for what must stay in sight. | Don't add a «← Volver a …» row or an in-page H1 under it. The one exception is a record opened from another app with `return_to` (a Garantía or Encuesta, such as a case opened from Taller): it keeps «← Volver a Taller», because the arrow goes to the record's own list. Don't put text buttons or a create button in the bar (create is the `Fab`). Don't truncate titles yourself. A top-level title wraps to 2 lines beside the icons and moves to its own row when they leave too little room. Beside a back arrow the title, its count and its chevron share the row only on one line (measured as it renders); otherwise the title takes its own row, where it may wrap. A record whose name is its hero passes no title: an empty bar never gives the title a row. A drill-down record whose bar is the shell's (`meta.listParent`) passes `:stack="false"`: arrow and name stay on one row and the name ends in «…» (M3 small bar), until the icons leave the name room for fewer than about eleven letters (124 px at the bar's 22 px title; 107 px on a phone under 360 px, where the title is 19 px: a 305 px phone with three icons leaves 73 px, with two it leaves 121 px); then the name takes its own row instead of shrinking to «Co…». |
| `PageHeader` | A heading block inside a page (desktop, or a section page without a list title in the bar). | Title on its own row; one subtitle; actions under the title on a phone, and on a desktop as soon as the title would get less than 12rem. | Don't put the title and buttons in one flex row. Don't use it on phone list pages: their title is in the `AppBar`. |
| `BottomSheet` | Bounded tasks: a form, a picker, a confirm, filters. | `v-model:open`, a `title`, the actions in `#actions` (stacked, full width, primary last). `#header` for a fixed chip or search; `#footer` for a fixed composer. `dismissible: false` for unsaved input. `flush` for full-width rows. | Don't hand-roll a `<Teleport>` sheet, don't use a centred `Dialog` on a phone, and don't open a sheet from a sheet. Back must close it; don't fight its history entry. |
| `Controls/Link` (on `frappe-ui/Autocomplete`) | Every pick of a record: a group, a brand, a customer. | Typing a letter on the closed field opens the search with that letter; the arrows open the whole list. A phone picks in a `BottomSheet` titled with the field's label; desktop drops a panel as wide as the field. After a pick, focus is back on the field, so Tab goes on. The current choice carries a check; «Quitar» shows only when there is a value. | Don't make the worker click before typing. Don't open the sheet from inside a sheet or dialog (it stays a panel there). |
| `Segmented` | Two or three views of the same items («Lista · Semana · Mes»). | Short one-line labels; a `label` for screen readers. | Don't use it for filters (chips) or for done/cancelled (fold them into «Completados (n)» at the bottom). Measured at 305px: a fourth option, or a long label such as «Personalizado», hyphenates over three lines. Use `FilterChips` or a scope sheet instead; a long choice can be «Otro…», which opens its own sheet. |
| `FilterChips` | One row of filters above a list. | Counts on chips; `multiple` when filters combine; the rest in `#filters` with `filtersCount`. «Todas» first: the kit puts the '' chip there, and a list that spells «all» another way lists it first (`allChipFirstGuard`). | Don't stack selects above a list. Don't wrap the row on a touch screen (it scrolls); with a mouse the kit wraps it, since a mouse can't swipe. Don't put «Todas» last. Don't repeat the chips as a summary strip. The Ventas inbox's tabs, tags and active-filter chips are not `FilterChips`: they wrap (see `docs/doco/wiki/01-inbox-conversaciones.md` §2.2). |
| `ListRow` | Every list row. | `avatar` (a name → coloured initials) for people and companies, `icon` for documents; `subtitle` is one useful line; `meta` is time or amount. `subtitle-tone="danger"` marks overdue. A `StatusChip` in `#trailing` only when it changes the action. | Don't use the ID as title or subtitle (`displayName`). Don't add a «›» or an «Abrir» link: the row is the link (`to`) or button (`@click`). Don't make overdue rows red. |
| `EmptyState` | An empty, loading, denied or error pane. | Say what is missing and offer the next action (`action`, `@action`). | Don't leave a blank pane or a lone «Sin resultados». |
| `Fab` | The one create action of a list. | Extended (icon and label) at the bottom end; the page container is `relative`. On a phone it docks in the command bar; `dock="extended"` (a record's next step) keeps its word while the bar has room and docks as its icon when it has not (the shell measures the bar). Several kinds of new thing (Evento, Tarea, Cita) are `items` on the one Fab: a tap opens them above it, `@pick` gets the kind; one kind is a plain Fab. A list under a Fab ends with `pb-24`, so its last row clears the Fab and the bottom bar. | Don't also put «Nuevo …» in the header or the empty state on a phone. A record keeps one filled button in its hero; on a phone that step docks as `Fab dock="extended"`, never a second floating Fab. Don't let the last row sit under the Fab. |
| `KpiTile` + `KpiGrid` | Numbers a worker acts on. | Sentence-case label over the value; `to` makes the whole tile the link; `tone` only when the number asks for action. `KpiGrid` makes them 2-up, 1-up at 305px. | No all-caps labels, no «Ver registros →» link inside, no 5-across grids. |
| `StatusChip` | A stored status in es-MX. | Pass the raw `status` (and `kind`: `call`, `campaign`, `task` when the word depends on it). | Don't print raw `status` values («Completed», «No Answer»). Don't put a chip on every row. |
| `MediaViewer` (`@/components/ui/MediaViewer.vue`, by path, lazy) | Every photo or video the worker opens: a product's, a conversation's, a file's. | `items` with `url`, `kind` and the small copy as `thumb`; `v-model:open` and `v-model:index`. The page's actions go in `#actions` as `ui-viewer-action` buttons, at the thumb: a state that holds takes `is-on`, a delete is two taps with `is-danger` on the second. An editor goes in `#editor` with `v-model:editing`. | Don't open a picture in a new tab. Don't build another viewer or a zoom of your own. Don't put its actions at the top. |
| `PhotoEditor` (`@/components/ui/PhotoEditor.vue`, by path, lazy) | The quick fixes of a photo: turn, mirror, crop, light. | Mount it in the viewer's `#editor`; `@save` gives one `{ blob }` to upload, and the page shows it at once while it goes up. A one-tap «Girar» outside the editor uses `bakeEdit` from `imageEdit.js`. | Don't send each change to the server. Don't disable «Guardar foto» without the hint beside it (it has one). |
| `countBadge` (`composables/shellRail.js`) | What waits in a place: the rail, the phone's bar, Más, Salas, Avisos. | The accent, and red only when `urgent` says something is overdue. Beside the icon: inline where there is room (the top bar, a row's end), else growing to the right from the icon's corner with `ring`. `useRailCountsPoll` reads the counts once for the whole shell. | Don't write a badge's classes by hand, and don't read `rail_counts` from a bar: it comes and goes with the keyboard. |
| `settingsDoors` (`components/shell/settingsDoors.js`) | A settings page's door. | One entry with its rule (`allowed`) feeds Más, the account menu and ⌘K (`utils/nativePlacesPalette.js` adds the words people type). | Don't add a settings row to one of the three alone. |
| `CommandPalette` (`components/shell/CommandPalette.vue`) | The search across everything: ⌘K, ⌘G, the phone's pill. | On a phone the field and its chips lie at the foot, over the keyboard (`useVisibleArea`, `composables/keyboard.js`), and the best match lies nearest the field. The field's ✕ clears, then closes. A row says a name, its kind and its state; a folio only when the worker typed it (`documentos/palette.js`). | Don't put a control at the top of it on a phone. Don't print a record's key in a row, and don't add a line of key hints. |
| `ModuleLayout` | A module's section lists on a computer. | `count` for each entry: a figure at the row's end. A long name takes two lines. | Don't put the count inside the label. |

`utils/display.js`:

- `displayName(doc, doctype)` names a record from its name fields and never returns an ID
  (`looksLikeId`) or an email. `kindLabel(doctype)` gives the kind word («Trato», «Orden de
  compra»). `personName(emailOrUser, people)` gives a person's name instead of an email.
- `formatDate` («hoy», «ayer», «24 oct», «17 oct 2025»), `formatDateTime` («hoy 12:11»),
  `relativeTime` («hace 17 min», «en 3 días»), `formatDue` (`{ label, overdue }`). Date-only server
  values are local days, never UTC midnight. Never show ISO dates or seconds.
- `unitLabel` / `formatQty`: «Nos» and «Unit» read «pza/pzas». `formatMoney` («$1,400.00», «USD
  12.00», «—» when unknown), `formatMoneyCompact` («$69.8 mil»).
- `statusLabel(status, kind)` and `statusTone` are the es-MX status map.

## Applied so far

- 2026-10-17 · Contacto (`pages/Contacto.vue`): pencil in the top bar, the name gets the whole row,
  the follow-up is the filled button, call/email/schedule/booking are tonal pills, «Cuenta de
  cliente con el mismo nombre» replaces a repeated name, relations name each end's kind, and the
  KPI labels are sentence case (`ContactOverviewTab.vue`), «Datos» lists only fields with data
  (one «Mostrar N campos sin dato» toggle).
- 2026-10-30 · Gasto factura (`pages/GastoFactura.vue`): the supplier bill joins the record pattern of
  the Sales Invoice. Its own bar (`meta.ownPhoneHeader`) names the supplier with the state chip and
  «Factura <folio>» (a CFDI UUID never stands in for the folio), the call/WhatsApp/correo island, the
  bolt with the bill's steps and «⋯». The hero is the amount, stages, due line and one filled step
  with tonal Capturar comprobante, Editar and Imprimir. Lines are `ItemsCards` (`limit` 5, then
  «Mostrar N artículos más»), `DocTotals` with each tax, payments and the bill's facts as icon rows,
  then Datos. «En el almacén» (`components/gastos/BillAlmacen.vue`, `crm.api.gastos.bill_warehouse`)
  opens Escáner's receiving, receipts and open tasks with `return_to`, and labels in Productos.
- 2026-10-30 · Compras and Gastos records follow it: Compra orden, Compra solicitud and Gasto de
  empleado own their bar (supplier, request or employee with the state chip and «Orden de compra /
  Solicitud de compra / Gasto <n>»), the island with the bolt and «⋯» (`useRecordKit` serves any
  readable doctype, Expense Claim included), and a hero with one filled step and tonal Editar and
  Imprimir. The order keeps its own lines (what arrived per line), adds `DocTotals`, its facts as icon
  rows and «En el almacén» (receipts into Escáner, labels); its review is a `ConfirmSheet`. Surtido
  is a wizard, not a record: its own bar with «Pregúntale a Muelle» as a sparkle, the three steps as
  chips. Trap: `<component :is="'button'">` resolves to the globally registered frappe-ui `Button`;
  render a native `<button>` (or `<a>`) with `v-if` instead.
- 2026-10-30 · The remaining records follow it: Prospecto, Respuesta de encuesta, Persona (Equipo),
  Garantía, Cliente en Cobranza and Producto own their bar (name, state chip, kind line), the island
  (reach where there is a person) with the bolt and «⋯», and `RecordKit` at the end. Each hero
  leads with one filled step (convert the lead, take the follow-up, approve the leave request, open
  the repair, register the payment). Garantía shows four steps and folds the rest behind «Más acciones»;
  its repair, transition and outcome dialogs are `BottomSheet`s. Cobranza keeps «Siguiente
  cliente» as a chevron in the bar on every width. Producto keeps its thumb bar (Etiqueta · Conteo ·
  Precios) and moves the kind out of the bar chip, which shows only Deshabilitado or No se vende.
  Trap: an icon class built at runtime (`` `lucide-${name}` ``) is never generated; map keys to
  literal class names.
- 2026-10-30 · «Cliente» beside a deal or a prospect (`components/ventas/ClientePanel.vue`,
  `doco_marketing.api.contact360.get_contact_client`): «Cliente desde», Ganado/Abierto/Perdido tiles,
  then per customer its group («Cambiar» opens a sheet of leaf groups), points and tier, monedero,
  active coupons and the referral code (both copy), and «Vender en caja». Then the history of every
  deal and prospect, the current one first. Each action goes to its owner: the group through Frappe's
  own write check, «Activar tarjeta» through Clientes frecuentes, «Abonar» and «Vender en caja» to the
  register with `return_to`, «Ficha completa» to Contacto. Points, coupons and gift cards are spent at
  the register, never in Ventas. The Ventas sidebar folds to icons with «Solo íconos» at its foot
  (`ventasCompact`, saved per user), like the shell rail.
- Fidelidad (`/ventas/fidelidad`, 2026-10-30): four quick-job tiles (Nueva promoción, Regalar
  cupón, Ajustar puntos, Precios), each one sheet of chips; then Promociones by state (pause,
  extend, end in one or two taps), Puntos (the program in four facts, members ranked) and Grupos
  (price list per group). The «Cliente» panel opens the same coupon and points sheets on the deal.
  Writes go to their owners through `doco.fidelidad.api`: POS Offer and POS Coupon under their
  own permissions, points through Clientes frecuentes. Gift cards stay at the register.
  Desktop (2026-11-06) is one board instead of the phone's one list at a time: the quick jobs
  as buttons in the bar, four figures (promociones activas, cupones usados, socios con puntos,
  grupos con precios propios), Promociones as a table with the discount as a figure (the coupons
  column only when one of them takes coupons), Grupos with each one's share of the customers and
  its price list, and the points program with its ranking (first 8, «Ver los N») beside them. The
  layout follows the page's own width (`useElementSize`), not the window's, because the rail and
  the Ventas column take a varying share: two columns from 1000 px of content, a table from 620
  px, list rows below that, icon buttons in the bar under 760 px.
- 2026-11-11 · Mi cuenta (`pages/Cuenta.vue`, lane `cuenta-spa`): the owner's account in the shell,
  one `Segmented` (`fit="content"`, so «Facturación» never hyphenates at 305 px) over Resumen,
  Facturación and Tienda, each section an async chunk. Facturación lists what is to pay first with
  one filled «Pagar» per invoice (two taps from a notice), the paid ones with «CFDI PDF/XML» only when
  Boat stamped the CFDI, «Mi saldo» with its ledger 20 at a time, and the saved cards with the bin
  then «Borrar» in place; a job the server cannot do yet (adding a card) is one honest line with the
  way to support, never a dead button. Tienda reads the plans as rows (the current one on the accent
  chip, the price per cycle, IVA included) and each add-on with a switch; a switch Boat cannot deliver
  stays off with Boat's reason beside it, and every change opens one confirm `BottomSheet` that
  names the price, the cycle and when the charge starts (`components/cuenta/ConfirmarSheet.vue`).
  Every hold and payment state comes from one module (`components/cuenta/pagos.js`).
- 2026-11-11 · Mi cuenta self-service (lane `cuenta-autoservicio`): each block shows only when Boat
  names its capability in bootstrap (`components/cuenta/autoservicio.js` `capable`), so an older
  Boat or a flag left off keeps the page as it was. Tienda puts the quick jobs on top: «Usuarios y
  cajas» (what the plan includes, the extras, in use, a stepper; a tap opens Boat's quote in a
  sheet, «Confirmar» applies it: two taps) and «Aplicaciones» (free, no price line; «Activar», empty
  or with sample data, «Activar»: three taps, then the row follows the install; «Desactivar» is two
  taps in place with Boat's note). A plan's button reads Boat's quote (today's amount and its
  invoice, the new price in its cycle, when it applies) instead of sending a request. Facturación
  adds «Datos fiscales» (one line: «Listo para facturar» or what is missing; the pencil opens the
  form, the régimenes follow the RFC's persona type, the password again only to replace an RFC on
  file), «Agregar tarjeta» (Stripe's own field, loaded only then; Muelle gets the SetupIntent id) and
  «Comprobante (PDF)» on paid rows, never called «factura». «Tu suscripción» sits at the foot of
  Resumen, where Mi cuenta opens («Cancelar suscripción», a reason chip, the password: four taps from
  the account menu), and moves under the plan once a cancel is recorded, with «Reanudar». A Boat
  refusal is its sentence plus the button for its next step (`nextStep`: Equipo, the invoices,
  «Activar», support).
- 2026-12-22 · One payment over several invoices (`components/pagos/RepartoLista.vue`, the split in
  `utils/reparto.js`), in Cobranza › Registrar pago and Gastos › Pagar: the amount first, then each
  invoice with what this payment takes and what it still owes, oldest first or by hand. The rows on
  screen are the rows sent. «Dejar en borrador» sits beside the filled button; `PagoEnBorrador.vue`
  says when one already waits.
- 2026-12-22 · Bancos planning pages (Flujo a 13 semanas, since moved into Pronóstico as «13 semanas»,
  Presupuesto, Consolidación, Activos fijos,
  Monedas; `components/bancos/planeacion/`): the title of the page is a question the owner has, and
  the first line answers it in words («El dinero no alcanza: faltan $9,500»), red or amber only when
  it asks for something. Under it one drawing, then rows that each carry their own bar (`BarraUso`,
  with a mark where today should be). A statement of several companies is `ComparaGrupo`: the
  companies as ranked rows that narrow the table on a tap, and a column each only where they fit, so
  nothing scrolls sideways. What the shop has one of (company, branch, year, currency) is not on the
  page.
- Still to do on Contacto: fold Seguimientos «Hechos/Cancelados» into a collapsed «Completados
  (n)»; grey out an action that does not apply instead of hiding it.

Sources were checked 2026-10-17. Screenshots belong to their owners and are kept here as internal
design references only.

## A chat with a customer (2026-12-24)

WhatsApp is the reference, screen by screen: Marco compared both and asked for it. `frontend/src/components/chat/chat.css` holds the look.

| Do | Don't |
| --- | --- |
| `.chat-look` on the thread and on the composer, with `data-channel="messenger"` for Meta's blue. The colours are the channel's, never the shop's accent. | A bubble with its own colours, border or shadow. |
| `.chat-bubble` with `data-out`, and `data-first` on the first of a run (`utils/chatDays.js`): only that one has the tail. | A photo or a name beside a message in a chat of two. They are for groups (Salas). |
| The hour inside the bubble (`.chat-meta`), the day on its pill. | A date on every message. |
| One field (`.chat-field`, `.chat-write`, `.chat-tool`) and one round button (`.chat-send`). | A second row of modes or icons over the field. |
| `whatsappHtml` for a message's words. | A regular expression of your own: the old one took digits out of the text. |
| `useStickToEnd` on a list of messages. | A chat that opens on its oldest message. |
| One star (`ChatMuelle.vue`), its list naming each thing Muelle does. A new one goes in `threadTools`. | A second sparkle on the screen. |
