<template>
  <!-- Por explicar (crm docs/DINERO_EN_ORDEN.md §3d): what the bank and the
       cards brought that the books do not explain yet, grouped by merchant
       with the likely answer. One tap books a whole group through the site's
       engine (Contador where it owns bank review); «Deshacer» takes it back. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-por-explicar
  >
    <AppBar
      title="Por explicar"
      context="Bancos"
      :back="{ name: 'Bancos', query: companyQuery }"
      back-label="Volver a Bancos"
      :loading="loading && !!data"
    >
      <template v-if="data?.can_set || data?.can_explain" #actions>
        <button
          v-if="data.can_explain"
          type="button"
          class="press grid size-12 place-items-center rounded-full text-ink-gray-7"
          aria-label="Etiquetas"
          title="Etiquetas"
          data-por-explicar-etiquetas
          @click="sheets.tags = true"
        >
          <span class="lucide-tags size-5" aria-hidden="true" />
        </button>
        <button
          v-if="data.can_set"
          type="button"
          class="press grid size-12 place-items-center rounded-full text-ink-gray-7"
          aria-label="Recordatorio"
          title="Recordatorio"
          data-por-explicar-recordatorio
          @click="sheets.reminder = true"
        >
          <span
            :class="[
              data.recordatorio?.remind
                ? 'lucide-alarm-clock'
                : 'lucide-alarm-clock-off',
              'size-5',
            ]"
            aria-hidden="true"
          />
        </button>
      </template>
    </AppBar>

    <p
      v-if="error"
      role="alert"
      class="mx-4 my-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-por-explicar-problem
    >
      {{ error }}
    </p>
    <div
      v-else-if="!data"
      role="status"
      aria-label="Cargando…"
      class="space-y-3 px-4 py-4"
    >
      <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
      <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
      <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
    </div>

    <div v-else class="mx-auto w-full max-w-3xl flex-none">
      <!-- How much waits, and how much takes one tap. -->
      <section
        class="mx-4 mt-2 flex-none"
        aria-label="Lo que falta explicar"
        data-por-explicar-hero
      >
        <p class="text-sm text-ink-gray-6">
          Movimientos del banco que tus libros no explican
        </p>
        <p
          class="num mt-0.5 break-words text-3xl font-semibold text-ink-gray-9"
        >
          {{ countText(data.summary.count) }}
        </p>
        <p v-if="data.summary.count" class="mt-0.5 text-sm text-ink-gray-6">
          {{ fmt(data.summary.total) }} desde el
          {{ dayText(data.summary.oldest)
          }}<template v-if="data.summary.guessed"
            >; {{ data.summary.guessed }} con respuesta sugerida</template
          >.
        </p>
      </section>

      <TicketsPorRegistrar
        :data="data"
        :names="ticketNames"
        @reread="refresh"
      />

      <CuentasContraBanco
        v-if="data.cuentas?.length"
        :rows="data.cuentas"
        :cards="cards"
        :currency="data.currency"
        :fresh="live.fresh.value"
        @abrir="openAccount"
      />

      <!-- The cash: what the books say each one holds, when it was counted. -->
      <section
        v-if="data.efectivo?.length"
        class="mx-4 mt-6 flex-none"
        aria-label="Tu efectivo"
        data-por-explicar-efectivo
      >
        <h2 class="text-sm font-medium text-ink-gray-7">Tu efectivo</h2>
        <ul
          class="mt-1 divide-y divide-outline-gray-1 border-y border-outline-gray-1"
        >
          <li
            v-for="c in data.efectivo"
            :key="c.account"
            class="flex items-start justify-between gap-3 py-3 text-sm"
          >
            <span class="min-w-0">
              <span class="block break-words text-base text-ink-gray-9">{{
                c.label
              }}</span>
              <span class="block text-ink-gray-6"
                >En tus libros · {{ lastCountText(c.last_count) }}</span
              >
            </span>
            <span class="num whitespace-nowrap text-base text-ink-gray-9">{{
              fmt(c.balance)
            }}</span>
          </li>
        </ul>
        <div
          v-for="r in cashRows"
          :key="r.key"
          role="status"
          class="mt-3 flex min-h-11 items-center gap-3"
          data-por-explicar-recibo
          :data-por-explicar-guardando="r.pending ? '' : undefined"
        >
          <span
            v-if="r.pending"
            class="lucide-loader-circle size-5 flex-none animate-spin text-ink-gray-6 motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span
            v-else-if="r.retry"
            class="lucide-circle-alert size-5 flex-none text-ink-red-7"
            aria-hidden="true"
          />
          <span
            v-else
            class="lucide-check-circle-2 size-5 flex-none text-ink-green-7"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1 text-sm">
            <p class="text-ink-gray-8">{{ r.text }}</p>
            <p v-if="r.problem" role="alert" class="mt-1 text-ink-red-7">
              {{ r.problem }}
            </p>
          </div>
          <Button
            v-if="r.retry"
            class="min-h-11"
            variant="subtle"
            label="Volver a intentar"
            data-por-explicar-reintentar
            @click="r.retry()"
          />
          <!-- while it saves, its undo's place is kept: nothing moves when it arrives -->
          <Button
            v-else-if="r.pending ? r.hold : r.receipt.journal"
            class="min-h-11"
            :class="r.pending ? 'invisible' : ''"
            variant="subtle"
            label="Deshacer"
            :data-por-explicar-deshacer="r.pending ? undefined : ''"
            @click="undoCash(r.receipt)"
          />
        </div>
        <div v-if="data.can_book" class="mt-3 flex flex-wrap gap-2">
          <Button
            class="min-h-11"
            variant="solid"
            label="Gasté en efectivo"
            data-por-explicar-gaste
            @click="sheets.spent = true"
          />
          <Button
            class="min-h-11"
            variant="subtle"
            label="Contar caja"
            data-por-explicar-contar
            @click="sheets.count = true"
          />
        </div>
      </section>

      <p
        v-if="!data.can_explain && data.summary.count"
        class="mx-4 mt-4 flex-none rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
        data-por-explicar-solo-ver
      >
        Puedes ver lo que falta, pero registrar pólizas lo hace quien tenga
        permiso de contabilidad.
      </p>

      <ListaPareada
        v-for="key in LISTS"
        v-show="data[key]?.length || lists[key].done.length"
        :key="key"
        :kind="key"
        :rows="data[key] || []"
        :done="lists[key].done"
        :result="lists[key]"
        :currency="data.currency"
        :can-act="data.can_explain"
        @act="(rows) => linkOrPay(rows, key)"
        @undo="undoList(key)"
      />

      <EmptyState
        v-if="!data.summary.count && !data.tickets?.por_registrar?.length"
        class="py-10"
        state="empty"
        title="Todo explicado"
        message="Cuando el banco o tus tarjetas traigan movimientos nuevos, aparecen aquí para que digas qué fueron."
      />

      <section
        v-if="items.length"
        class="mx-4 mt-6 flex-none"
        aria-label="Por comercio"
      >
        <h2
          class="flex items-baseline justify-between gap-3 text-base font-medium text-ink-gray-9"
        >
          Por comercio
          <span class="num text-sm font-normal text-ink-gray-6">{{
            groupsCount
          }}</span>
        </h2>
        <ul
          class="mt-1 divide-y divide-outline-gray-1 border-b border-outline-gray-1"
          data-por-explicar-grupos
        >
          <li
            v-for="item in items"
            :key="item.key"
            :data-fresh="
              item.group && live.fresh.value.has(groupKey(item.group))
                ? ''
                : undefined
            "
          >
            <HechoPorExplicar
              v-if="item.hecho"
              :item="item.hecho"
              @undo="undo(item.hecho)"
            />
            <GrupoPorExplicar
              v-else
              :group="item.group"
              :ctx="ctx"
              :can-explain="data.can_explain"
              :busy="writes.pending.has(item.group.id)"
              :open="open.has(item.group.id)"
              :problem="problems[item.group.id] || ''"
              :tickets="data.tickets?.por_movimiento || {}"
              @si="
                explain(
                  item.group,
                  item.group.guess.kind,
                  item.group.guess.account,
                  null,
                  item.group.tags,
                  item.group.nota,
                )
              "
              @otra="openSheet(item.group)"
              @toggle="toggle(item.group.id)"
              @adjuntar="(r) => (attach.row = r)"
            />
          </li>
        </ul>
      </section>
      <div class="h-24 flex-none lg:h-10" aria-hidden="true" />
    </div>

    <!-- «¿Qué fue?»: the answer, then the account. -->
    <BottomSheet
      v-model:open="sheet.open"
      :title="sheetTitle"
      :subtitle="sheetSubtitle"
      layer="por-explicar"
    >
      <div class="space-y-4 pb-2" data-por-explicar-sheet>
        <p
          v-if="sheet.gone"
          role="status"
          class="rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-8"
          data-por-explicar-sheet-hecho
        >
          Ya no queda nada por explicar aquí: se explicó desde otro lado.
        </p>
        <div role="radiogroup" aria-label="¿Qué fue?" class="space-y-2">
          <button
            v-for="k in kinds"
            :key="k.kind"
            type="button"
            role="radio"
            class="press flex min-h-11 w-full items-center gap-3 rounded-6 border px-3 py-2 text-left"
            :class="
              sheet.kind === k.kind
                ? 'border-transparent bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'border-outline-gray-2'
            "
            :aria-checked="sheet.kind === k.kind"
            :data-por-explicar-tipo="k.kind"
            @click="pickKind(k.kind)"
          >
            <span class="min-w-0 flex-1">
              <span class="block text-base">{{ k.label }}</span>
              <span
                class="block text-xs"
                :class="
                  sheet.kind === k.kind
                    ? ''
                    : 'text-[var(--muelle-on-surface-variant)]'
                "
                >{{ k.hint }}</span
              >
            </span>
            <span
              v-if="sheet.kind === k.kind"
              class="lucide-check size-5 flex-none"
              aria-hidden="true"
            />
          </button>
        </div>

        <div v-if="sheet.kind" class="space-y-2">
          <label class="block text-sm font-medium text-ink-gray-7" for="cuenta">
            {{ accountQuestion }}
          </label>
          <input
            id="cuenta"
            v-model="sheet.query"
            type="search"
            autocomplete="off"
            class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base text-ink-gray-9"
            placeholder="Buscar cuenta"
            data-por-explicar-buscar
          />
          <ul
            role="radiogroup"
            :aria-label="accountQuestion"
            class="max-h-72 divide-y divide-outline-gray-1 overflow-y-auto"
          >
            <li v-for="a in shownAccounts" :key="a.account">
              <button
                type="button"
                role="radio"
                class="press flex min-h-11 w-full items-center gap-3 py-2 text-left"
                :aria-checked="sheet.account === a.account"
                :data-por-explicar-cuenta="a.account"
                @click="sheet.account = a.account"
              >
                <span
                  class="min-w-0 flex-1 break-words text-base text-ink-gray-9"
                >
                  {{ a.label }}
                </span>
                <span
                  v-if="sheet.account === a.account"
                  class="lucide-check size-5 text-ink-gray-9"
                  aria-hidden="true"
                />
              </button>
            </li>
            <li
              v-if="!shownAccounts.length"
              class="py-3 text-sm text-ink-gray-6"
            >
              Ninguna cuenta con ese nombre.
            </li>
          </ul>
        </div>
        <ul
          v-if="sheetEffect.length"
          class="space-y-0.5 rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-8"
          aria-label="Al guardar"
          data-por-explicar-sheet-efecto
        >
          <li v-for="(line, i) in sheetEffect" :key="i">
            <span v-if="i === 0" class="text-ink-gray-6">Al guardar: </span
            >{{ line }}
          </li>
        </ul>
        <EtiquetasPicker
          v-if="sheet.kind"
          v-model="sheet.tags"
          :options="data?.etiquetas || []"
          :suggested="sheet.group?.tags || []"
        />
        <!-- Context for whoever explains it next and for Muelle's books:
             kept on the movements and the entry, remembered for the merchant. -->
        <div v-if="!sheet.gone">
          <label
            class="block text-sm font-medium text-ink-gray-7"
            for="por-explicar-nota"
            >Nota (opcional)</label
          >
          <textarea
            id="por-explicar-nota"
            v-model="sheet.nota"
            rows="2"
            maxlength="500"
            autocomplete="off"
            class="mt-1 min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 py-2 text-base text-ink-gray-9"
            placeholder="Mensualidad del gym de Escuinapa, comida con un proveedor…"
            data-por-explicar-nota-campo
          />
          <!-- An answer is chosen (a guess fills it): the note can still go alone. -->
          <Button
            v-if="sheet.nota.trim() && !noteOnly"
            class="mt-1 min-h-11"
            variant="ghost"
            label="Guardar solo la nota"
            :disabled="writes.pending.has(sheet.group?.id)"
            data-por-explicar-solo-nota
            @click="saveNote(sheet.group, sheet)"
          />
        </div>
        <p v-if="sheet.problem" role="alert" class="text-sm text-ink-red-7">
          {{ sheet.problem }}
        </p>
      </div>
      <template #actions>
        <div class="flex gap-2">
          <Button
            class="min-h-11 flex-1"
            :label="sheet.gone ? 'Cerrar' : 'Cancelar'"
            @click="sheet.open = false"
          />
          <!-- Only a note yet: it is kept, and the movements wait to be explained. -->
          <Button
            v-if="!sheet.gone && noteOnly"
            class="min-h-11 flex-1"
            variant="solid"
            label="Guardar nota"
            :loading="writes.pending.has(sheet.group?.id)"
            data-por-explicar-guardar-nota
            @click="saveNote(sheet.group, sheet)"
          />
          <Button
            v-else-if="!sheet.gone"
            class="min-h-11 flex-1"
            variant="solid"
            :label="sheetAction"
            :disabled="!sheet.kind || !sheet.account"
            :loading="writes.pending.has(sheet.group?.id)"
            data-por-explicar-guardar
            @click="
              explain(
                sheet.group,
                sheet.kind,
                sheet.account,
                sheet,
                sheet.tags,
                sheet.nota,
              )
            "
          />
        </div>
      </template>
    </BottomSheet>
    <GastoEfectivoSheet v-model:open="sheets.spent" :data="data" />
    <ConteoCajaSheet v-model:open="sheets.count" :data="data" />
    <RecordatorioSheet v-model:open="sheets.reminder" :data="data" />
    <AdjuntarSheet
      :open="!!attach.row"
      :row="attach.row"
      :company="data?.company || ''"
      :currency="data?.currency"
      @update:open="(v) => !v && (attach.row = null)"
    />
    <EtiquetasSheet v-model:open="sheets.tags" :data="data" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, provide, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import { AppBar, BottomSheet, EmptyState } from '@/components/ui'
import {
  LIVE_DOCTYPES,
  bancosApi,
  errorText,
  money,
} from '@/components/bancos/bancos'
import AdjuntarSheet from '@/components/dinero/AdjuntarSheet.vue'
import ConteoCajaSheet from '@/components/dinero/ConteoCajaSheet.vue'
import CuentasContraBanco from '@/components/dinero/CuentasContraBanco.vue'
import EtiquetasPicker from '@/components/dinero/EtiquetasPicker.vue'
import EtiquetasSheet from '@/components/dinero/EtiquetasSheet.vue'
import GastoEfectivoSheet from '@/components/dinero/GastoEfectivoSheet.vue'
import GrupoPorExplicar from '@/components/dinero/GrupoPorExplicar.vue'
import HechoPorExplicar from '@/components/dinero/HechoPorExplicar.vue'
import ListaPareada from '@/components/dinero/ListaPareada.vue'
import RecordatorioSheet from '@/components/dinero/RecordatorioSheet.vue'
import TicketsPorRegistrar from '@/components/dinero/TicketsPorRegistrar.vue'
import {
  accountNames,
  accountState,
  accountsFor,
  booksSaidNo,
  countText,
  effectLines,
  groupKey,
  merchantTitle,
  journalsOf,
  kindsFor,
  lastCountText,
  liveKeys,
  ownBalances,
  PAGE_WRITES,
  porExplicarApi,
  stillWaiting,
  ticketGuess,
} from '@/components/dinero/porExplicar'
import { sessionUser, useLiveList } from '@/composables/liveList'
import { useTapWrites } from '@/composables/useTapWrites'
import { tenantLocale } from '@/utils/tenantFormat'

const SHOWN_ACCOUNTS = 40
// a ticket read from a mail or booked on another phone repaints the page too
const TICKET_DOCTYPE = 'Ticket de Compra'
const LISTS = ['ya', 'facturas']
// Taps close together share the read after them.
const SETTLE_MS = 800
// A save of this person's arriving this long after a write here is its echo.
const OWN_ECHO_MS = 3000

const route = useRoute()
const router = useRouter()
const data = ref(null)
const cards = ref([])
const loading = ref(false)
const error = ref('')
// Every write of the page, its tickets and its sheets: a tap shows its result at
// once and the page keeps taking taps; the server gets them one by one, each with
// the company of its tap, and one read of the page follows a run. `pending` holds
// what a tap is saving (a group's id, a ticket's name), `hide` what a tap took off.
const writes = useTapWrites({ settle: settleRead, settleMs: SETTLE_MS })
// the write generation the page on screen was read at
const painted = ref(0)
// bumps on a company change: an answer for the company before paints nothing
let epoch = 0
let quietUntil = 0
const open = reactive(new Set())
// what each tap did, kept where the worker tapped (groups) or in its list
const hechos = reactive([])
// a group an undo put back while the page on screen lacks it: id → {group, at, until}
// (until: the write generation from which a read has it again)
const back = reactive(new Map())
// undos whose answer and re-read were both lost: key → {after, decide(page)};
// the first read from after its write says what the books did
const unsure = new Map()
const problems = reactive({})
const lists = reactive(Object.fromEntries(LISTS.map((k) => [k, emptyList()])))
// The cash receipt: what the books last answered, the saves still on their way
// (each keyed by its own token: an answer only touches its own save), and what
// stays beside it (a refused save to retry, a booking whose undo was refused).
const cashBase = reactive({ text: '', journal: '', problem: '' })
const cashFlight = reactive([])
const cashAside = reactive([])
// saves on their way when the worker left the page or its company: a failure still says so
const cashLeft = new Set()
const attach = reactive({ row: null })
const sheets = reactive({
  spent: false,
  count: false,
  reminder: false,
  tags: false,
})
const sheet = reactive({
  open: false,
  group: null,
  kind: '',
  account: '',
  query: '',
  problem: '',
  tags: [],
  nota: '',
  gone: false,
})
let seq = 0

const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const names = computed(() => accountNames(data.value?.choices))
// the tickets name the cash they came out of too
const ticketNames = computed(() => ({
  ...Object.fromEntries(names.value),
  ...Object.fromEntries(
    (data.value?.efectivo || []).map((c) => [c.account, c.label]),
  ),
}))
const fmt = (amount) => money(amount, data.value?.currency)
const ctx = computed(() => ({
  fmt,
  names: names.value,
  own: ownBalances(cards.value, data.value?.efectivo),
}))
const kinds = computed(() => kindsFor(sheet.group?.direction))
const shownAccounts = computed(() =>
  accountsFor(data.value?.choices, sheet.kind, sheet.query).slice(
    0,
    SHOWN_ACCOUNTS,
  ),
)
const sheetTitle = computed(() =>
  merchantTitle(sheet.group?.label, sheet.group?.rows?.[0]?.description),
)
// the groups still waiting, in the section's own line (a result is not one)
const groupsCount = computed(() => {
  const n = items.value.filter((i) => i.group).length
  return n === 1 ? '1 comercio' : `${n} comercios`
})
// the newest save on its way shows, else the books' last answer; then what stays beside it
const cashRows = computed(() => {
  const flying = cashFlight[cashFlight.length - 1]
  const main = flying
    ? { key: 'cash', text: flying.text, pending: true, hold: flying.undo }
    : cashBase.text
      ? {
          key: 'cash',
          text: cashBase.text,
          problem: cashBase.problem,
          receipt: cashBase,
        }
      : null
  const aside = cashAside.map((r) => ({
    key: r.key,
    text: r.text,
    problem: r.problem,
    retry: r.retry,
    receipt: r,
  }))
  return main ? [main, ...aside] : aside
})
const sheetSubtitle = computed(() => {
  const g = sheet.group
  return g ? `${countText(g.count)} · ${fmt(g.total)} · ${g.bank_label}` : ''
})
const sheetEffect = computed(() =>
  sheet.kind && sheet.account
    ? effectLines(sheet.group, sheet.kind, sheet.account, ctx.value)
    : [],
)
const accountQuestion = computed(() => {
  switch (sheet.kind) {
    case 'gasto':
      return '¿En qué cuenta de gastos?'
    case 'personal':
      return '¿En qué cuenta tuya?'
    case 'traspaso':
      return sheet.group?.direction === 'Withdrawal'
        ? '¿A qué cuenta fue?'
        : '¿De qué cuenta vino?'
    case 'ingreso':
      return '¿En qué cuenta de ingresos?'
    default:
      return ''
  }
})
// No answer chosen yet but a note written: the sheet saves the note alone.
const noteOnly = computed(
  () => (!sheet.kind || !sheet.account) && Boolean(sheet.nota.trim()),
)
const sheetAction = computed(() => {
  const n = shownRows(sheet.group).length
  return n === 1 ? 'Explicar 1 movimiento' : `Explicar ${n} movimientos`
})

// The groups as shown: each tap's result sits where its group was, and a group
// an undo brought back sits where its result was.
const items = computed(() => {
  // a card charge its purchase ticket explains comes with the ticket store's answer
  const bought = data.value?.tickets?.por_movimiento || {}
  const groupItem = (g) => {
    const fromTicket = ticketGuess(g, bought, data.value?.choices)
    return { key: g.id, group: fromTicket ? { ...g, guess: fromTicket } : g }
  }
  const shown = (data.value?.groups || []).filter(
    (g) => !writes.isHidden(g.id, painted.value),
  )
  const listed = new Set(shown.map((g) => g.id))
  const list = shown.map(groupItem)
  const placed = [
    ...hechos.map((h) => ({
      at: h.at,
      item: { key: h.key, hecho: withAccount(h) },
    })),
    // answered again before a read, it shows as its new result only
    ...[...back.values()]
      .filter(
        (b) =>
          !listed.has(b.group.id) &&
          painted.value < b.until &&
          !writes.isHidden(b.group.id, painted.value),
      )
      .map((b) => ({ at: b.at, item: groupItem(b.group) })),
  ]
  for (const p of placed.sort((a, b) => a.at - b.at))
    list.splice(Math.min(p.at, list.length), 0, p.item)
  return list
})

function emptyList() {
  return {
    done: [],
    text: '',
    problem: '',
    pairs: [],
    cancel: false,
    canUndo: false,
    busy: false,
  }
}

function dayText(day) {
  if (!day) return ''
  return new Date(`${day}T12:00:00`).toLocaleDateString(tenantLocale(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function shownRows(g) {
  return g?.rows || []
}

function toggle(id) {
  if (open.has(id)) open.delete(id)
  else open.add(id)
}

function openSheet(g) {
  Object.assign(sheet, {
    open: true,
    group: g,
    kind: g.guess?.kind || '',
    account: g.guess?.account || '',
    tags: [...(g.tags || [])],
    nota: g.nota || '',
    query: '',
    problem: '',
    gone: false,
  })
}

function pickKind(kind) {
  if (sheet.kind === kind) return
  sheet.kind = kind
  sheet.account = accountsFor(data.value?.choices, kind)[0]?.account || ''
  sheet.query = ''
}

function openAccount(cuenta) {
  router.push({
    name: 'BancoCuenta',
    params: { cuenta },
    query: { ...companyQuery.value, cuadre: '1' },
  })
}

// How the account stands now, under what a tap did (live: the balances refresh after it).
function withAccount(h) {
  const row = data.value?.cuentas?.find((a) => a.bank_account === h.account)
  if (!row) return h
  const card = cards.value.find((c) => c.cuenta === h.account) || null
  const now = accountState(card, row, fmt).line
  return { ...h, lines: [...h.lines, `${row.label} ahora: ${now}`] }
}

// the page is gone: a write still on its way reads nothing after it
let unmounted = false
onBeforeUnmount(() => {
  unmounted = true
  writes.reset()
  leaveCash()
})

let cardsRead = 0
async function refreshCards(company = data.value?.company) {
  if (!company) return
  const mine = ++cardsRead
  try {
    const answer = await bancosApi('cuentas', { company })
    if (mine !== cardsRead) return // a later read is on its way
    cards.value = Array.isArray(answer?.cards) ? answer.cards : []
  } catch {
    // the balances are a help; the page works without them
  }
}

// A page on screen, read when `from` writes had ended: a group a tap took off
// stays off until a read newer than its write, a group an undo put back stays
// until a read that has it, and an open «¿Qué fue?» follows its group.
function paint(page, from = writes.readFrom()) {
  data.value = page
  painted.value = from
  writes.release(from)
  for (const [id, b] of back) if (b.until <= from) back.delete(id)
  settleUnsure(page, from)
  followSheet()
}

// The sheet's group as the page reads again: its movements may have changed
// meanwhile, or been explained from another phone (then nothing is left to save).
function followSheet() {
  if (!sheet.open || !sheet.group) return
  const now = data.value?.groups?.find((g) => g.id === sheet.group.id)
  if (now) sheet.group = now
  else if (!writes.pending.has(sheet.group.id)) sheet.gone = true // not this sheet's own save
}

// A change made anywhere else (the bank's import, a teammate, this person's
// other phone) reads the page again in place: each tap's result stays where it
// is, and the groups and accounts whose count or amount changed are marked a
// moment. A failed live read keeps the page as it is; a read a write overtook
// leaves the page to the read after that write's run.
async function refresh() {
  if (!data.value || loading.value) return
  const from = writes.readFrom()
  const at = epoch
  let page
  try {
    page = await porExplicarApi('estado', { company: data.value.company })
  } catch {
    return
  }
  if (at !== epoch || !writes.isFresh(from)) return
  const before = liveKeys(data.value)
  paint(page, from)
  live.mark(before, liveKeys(page))
  refreshCards()
}

// Saves by this same person count too: they may come from their other phone.
// During a run of taps and just after it, theirs are this page's own writes,
// which the read after the run brings.
const live = useLiveList([...LIVE_DOCTYPES, TICKET_DOCTYPE], refresh, {
  minIntervalMs: 5000,
  me: () =>
    writes.queued || Date.now() < quietUntil ? sessionUser() || '' : '',
})

// The page and the balances are read side by side; a balance read for another
// company than the page's (the default one) is read again for the page's.
let loadSeq = 0
async function load() {
  const mine = ++loadSeq
  const from = writes.readFrom()
  loading.value = true
  error.value = ''
  const company = route.query.empresa || undefined
  const card = ++cardsRead
  const balances = bancosApi('cuentas', { company }).catch(() => null)
  try {
    const page = await porExplicarApi('estado', { company })
    if (mine !== loadSeq) return
    paint(page, from)
    loading.value = false
    const answer = await balances
    // a later balances read (after a run of taps) is newer than this one
    if (mine !== loadSeq || !answer || card !== cardsRead) return
    if (answer.company === page.company)
      cards.value = Array.isArray(answer.cards) ? answer.cards : []
    else refreshCards(page.company)
  } catch (e) {
    if (mine === loadSeq) error.value = errorText(e)
  } finally {
    if (mine === loadSeq) loading.value = false
  }
}

// A tap's write goes into the page's queue with the company of the tap; a page
// its answer carries paints as read when the write started, never over a
// company chosen since.
function run(task, options) {
  const company = data.value?.company
  const at = epoch
  return writes.run(async () => {
    const from = writes.readFrom()
    try {
      return await task({
        company,
        paint: (page) => {
          if (page && at === epoch) paint(page, from)
        },
        reread: (sent) => reread(company, at, sent),
      })
    } finally {
      quietUntil = Date.now() + OWN_ECHO_MS
    }
  }, options)
}
// A sheet's own part of the page (the reminder, the tags) set at its tap and by
// its answer: never on a company chosen since the tap. `here()`: the tap's
// company and page are still on screen.
function part() {
  const at = epoch
  const here = () => at === epoch && !unmounted
  return {
    set: (fields) => {
      if (here() && data.value) Object.assign(data.value, fields)
    },
    here,
  }
}
provide(PAGE_WRITES, {
  run,
  writes,
  painted,
  shown: (key) => !writes.isHidden(key, painted.value),
  cash: { saving: cashSaving, done: cashDone, failed: cashFailed },
  sheetOpen,
  part,
})

// After a run of taps: one read of the page and the balances. A write that
// started meanwhile reads again after its own run.
async function settleRead() {
  if (!data.value || unmounted) return
  const from = writes.readFrom()
  const at = epoch
  let page
  try {
    page = await porExplicarApi('estado', { company: data.value.company })
  } catch {
    return // the live list reads it again on the next change
  }
  if (at !== epoch || !writes.isFresh(from)) return
  paint(page, from)
  refreshCards()
}

// After a call whose answer never came (the connection dropped, the server failed): read the
// page again and say what the books kept. → the names still waiting, or null when unreadable.
async function reread(company, at, sent) {
  const from = writes.readFrom()
  let page
  try {
    page = await porExplicarApi('estado', { company })
  } catch {
    return null
  }
  if (at !== epoch) return null
  paint(page, from)
  refreshCards()
  return stillWaiting(page, sent)
}

// What a tap did, where its group was. A tap's own result shows at once
// (`pending`: still saving, no undo yet) and fills in when the server answers.
function hechoFields(g, okNames, journals, note = '') {
  const done = g.rows.filter((r) => okNames.has(r.name))
  const n = done.length
  const kind = g.answer?.kind
  const lines = kind
    ? effectLines(
        { ...g, rows: done, count: n },
        kind,
        g.answer.account,
        ctx.value,
        true,
      )
    : []
  if (note) lines.push(note)
  return {
    account: g.bank_account,
    title: `${g.label}: ${n === 1 ? '1 movimiento explicado' : `${n} movimientos explicados`}`,
    lines,
    journals,
    canUndo: journals.length > 0,
  }
}

function addHecho(g, at, okNames, journals, note = '', extra = {}) {
  const entry = {
    key: `hecho-${++seq}`,
    at,
    ...hechoFields(g, okNames, journals, note),
    problem: '',
    pending: false,
    ...extra,
  }
  hechos.push(entry)
  return hechos[hechos.length - 1]
}

function dropHecho(entry) {
  const idx = hechos.indexOf(entry)
  if (idx >= 0) hechos.splice(idx, 1)
}

function saveNote(g, from) {
  if (!g || writes.pending.has(g.id)) return
  const nota = from.nota.trim()
  const before = g.nota
  writes.pending.add(g.id)
  delete problems[g.id]
  // the group shows its note at once; the sheet is done
  g.nota = nota
  from.open = false
  return run(async ({ company }) => {
    try {
      await porExplicarApi('anotar', {
        company,
        movimientos: shownRows(g).map((r) => r.name),
        nota,
        pagina: 0,
      })
    } catch (e) {
      g.nota = before
      problems[g.id] = errorText(e)
    } finally {
      writes.pending.delete(g.id)
    }
  })
}

function explain(g, kind, account, from = null, tags = [], nota = '') {
  if (!g || writes.pending.has(g.id)) return
  writes.pending.add(g.id)
  delete problems[g.id]
  const sent = shownRows(g).map((r) => r.name)
  const at = Math.max(
    0,
    items.value.findIndex((i) => i.key === g.id),
  )
  const answered = { ...g, answer: { kind, account } }
  // the result takes the group's place now; a problem brings the group back
  const entry = addHecho(answered, at, new Set(sent), [], '', {
    pending: true,
    group: g,
  })
  writes.hide(g.id)
  if (from) from.open = false
  return run(async ({ company, reread }) => {
    try {
      const done = await porExplicarApi('explicar', {
        company,
        movimientos: sent,
        tipo: kind,
        cuenta: account,
        etiquetas: tags?.length ? tags : undefined,
        nota: nota?.trim() || undefined,
        pagina: 0,
      })
      const results = done.results || []
      const ok = new Set(
        results.filter((r) => r.ok).flatMap((r) => [r.name, r.twin]),
      )
      const gone = results.filter((r) => r.gone)
      const failed = results.filter((r) => !r.ok && !r.gone)
      if (ok.size)
        Object.assign(
          entry,
          hechoFields(
            answered,
            ok,
            journalsOf(done),
            gone.length
              ? `${countText(gone.length)} ya estaba${gone.length === 1 ? '' : 'n'} explicado${gone.length === 1 ? '' : 's'}.`
              : '',
          ),
          { pending: false, booked: sent.filter((n) => ok.has(n)) },
        )
      else if (gone.length)
        Object.assign(
          entry,
          hechoFields(
            answered,
            new Set(gone.map((r) => r.name)),
            [],
            'Ya estaban explicados: no se registró nada otra vez.',
          ),
          { pending: false },
        )
      else dropHecho(entry)
      if (failed.length) {
        problems[g.id] =
          `${failed.length === 1 ? '1 no se pudo' : `${failed.length} no se pudieron`}: ${failed[0].message}`
        writes.show(g.id)
      } else writes.leaves(g.id)
    } catch (e) {
      dropHecho(entry)
      const left = await reread(sent)
      if (left === null) {
        writes.show(g.id)
        problems[g.id] = errorText(e)
        return
      }
      const kept = new Set(sent.filter((n) => !left.includes(n)))
      if (kept.size)
        addHecho(
          answered,
          at,
          kept,
          [],
          'La respuesta no llegó, pero quedó guardado. Para deshacerlo, ábrelo desde su cuenta.',
        )
      if (left.length) {
        writes.show(g.id)
        problems[g.id] = kept.size
          ? `${countText(left.length)} no se guardaron: ${errorText(e)}`
          : errorText(e)
      } else writes.leaves(g.id)
    } finally {
      writes.pending.delete(g.id)
    }
  })
}

// «Deshacer» puts the group back in its result's place at once; the group takes
// no new answer until the books have undone it. A refusal brings the result
// back with the reason and takes the group off again. Two results of one group
// undone back to back: the later undo holds the group until its own answer.
function undo(h) {
  const entry = hechos.find((x) => x.key === h.key)
  if (!entry || entry.pending || !entry.canUndo) return
  const g = entry.group
  const mine = epoch
  // reactive: `back` hands out this same proxy, so the slot is known by identity
  const slot = g && reactive({ group: g, at: entry.at, until: Infinity })
  // no later undo of this group is on its way
  const last = () => !back.has(g.id) || back.get(g.id) === slot
  dropHecho(entry)
  entry.problem = ''
  if (g) {
    delete problems[g.id]
    writes.show(g.id)
    writes.pending.add(g.id)
    back.set(g.id, slot)
  }
  const kept = () => {
    if (g && back.get(g.id) === slot) slot.until = writes.readFrom() + 1
  }
  const refuse = (reason) => {
    if (mine !== epoch) return
    if (g && last()) {
      back.delete(g.id)
      writes.hide(g.id)
      writes.leaves(g.id)
    }
    entry.problem = reason
    hechos.push(entry)
  }
  return run(
    async ({ company, reread }) => {
      let held = false
      try {
        await porExplicarApi('deshacer', {
          company,
          polizas: entry.journals,
          pagina: 0,
        })
        kept()
      } catch (e) {
        if (booksSaidNo(e)) return refuse(errorText(e))
        // no answer: a read says whether the books undid it
        const left = await reread(entry.booked || [])
        if (left === null) {
          if (mine !== epoch || !g) return refuse(errorText(e))
          held = true
          const reason = errorText(e)
          // its movements waiting again mean the books undid it; else the result comes back
          unsure.set(`grupo:${g.id}`, {
            after: writes.readFrom() + 1,
            decide: (page) => {
              if (last()) {
                writes.pending.delete(g.id)
                back.delete(g.id)
              }
              if (stillWaiting(page, entry.booked || []).length) return
              entry.problem = reason
              hechos.push(entry)
            },
          })
        } else if (left.length) kept()
        else refuse(errorText(e))
      } finally {
        if (g && !held && mine === epoch && last()) writes.pending.delete(g.id)
      }
    },
    { settleMs: 0 },
  )
}

// A read from after an undo whose answer was lost decides it.
function settleUnsure(page, from) {
  for (const [key, u] of unsure) {
    if (from < u.after) continue
    unsure.delete(key)
    u.decide(page)
  }
}

// «Gasté en efectivo» and «Contar caja» answer at the tap with what the worker
// typed; the receipt gets its undo when the books answer that same save. A
// refused save leaves the receipt to what the books hold and comes back as
// typed with the reason: its sheet reopens, or, when a sheet covers the page,
// it waits beside the receipt with «Volver a intentar».
function cashSaving({ token, text, undo }) {
  cashFlight.push({ token, text, undo })
}

// → the save `token` names, taken off the ones on their way (none: another company's)
function landed(token) {
  const i = cashFlight.findIndex((f) => f.token === token)
  return i < 0 ? null : cashFlight.splice(i, 1)[0]
}

// The page or its company left with saves on their way: their receipts go with it,
// and a failure among them says so wherever the worker is now.
function leaveCash() {
  for (const f of cashFlight) cashLeft.add(f.token)
  cashFlight.splice(0)
}

function cashDone({ token, journal }) {
  if (cashLeft.delete(token)) return
  const save = landed(token)
  if (!save) return
  // a booking whose undo was refused stays in view beside the new receipt
  if (cashBase.journal && cashBase.problem)
    cashAside.push({ key: `cash-${++seq}`, ...cashBase })
  Object.assign(cashBase, {
    text: save.text,
    journal: journal || '',
    problem: '',
  })
}

function cashFailed({ token, problem, refused, retry }) {
  if (cashLeft.delete(token)) return toast.error(`${refused} ${problem}`)
  if (!landed(token)) return
  if (!sheetOpen()) return retry(problem)
  const row = { key: `cash-${++seq}`, text: refused, problem, journal: '' }
  row.retry = () => {
    const at = cashAside.findIndex((r) => r.key === row.key)
    if (at >= 0) cashAside.splice(at, 1)
    retry(problem)
  }
  cashAside.push(row)
}

// a sheet on screen (this page's or another's) is the worker's: nothing pops over it
function sheetOpen() {
  return (
    Object.values(sheets).some(Boolean) ||
    sheet.open ||
    Boolean(attach.row) ||
    Boolean(document.querySelector('[data-ui-sheet][data-state="open"]'))
  )
}

// A receipt's undo answers at the tap; a refusal puts that receipt back with the reason.
function undoCash(receipt) {
  if (!receipt?.journal) return
  const before = { text: receipt.text, journal: receipt.journal }
  const at = epoch
  Object.assign(receipt, {
    text: 'Deshecho: el efectivo vuelve a como estaba.',
    journal: '',
    problem: '',
  })
  return run(
    async ({ company }) => {
      try {
        await porExplicarApi('deshacer_efectivo', {
          company,
          poliza: before.journal,
          pagina: 0,
        })
      } catch (e) {
        if (at === epoch)
          Object.assign(receipt, before, { problem: errorText(e) })
      }
    },
    { settleMs: 0 },
  )
}

function pairOf(r, key) {
  return {
    movimiento: r.name,
    doctype: key === 'ya' ? r.entry.doctype : r.invoice.doctype,
    name: key === 'ya' ? r.entry.name : r.invoice.name,
  }
}

function noteOf(result, key) {
  if (key === 'ya')
    return result.already
      ? 'Ya estaba ligado.'
      : 'Ligado: tus saldos no cambian.'
  return result.already
    ? 'Ya estaba registrado: no se hizo otro pago.'
    : 'Pago registrado y ligado.'
}

function linkOrPay(rows, key) {
  const list = lists[key]
  const taken = new Set(list.done.map((d) => d.row.name))
  const fresh = rows.filter((r) => !taken.has(r.name))
  if (!fresh.length) return
  list.problem = ''
  // the rows show as being saved now; the page keeps taking taps
  const saving = key === 'ya' ? 'Ligando…' : 'Registrando el pago…'
  list.done = [
    ...list.done,
    ...fresh.map((row) => ({ row, note: saving, pending: true })),
  ]
  const mine = new Set(fresh.map((r) => r.name))
  const pares = fresh.map((r) => pairOf(r, key))
  const settle = (keep) => {
    list.done = list.done.flatMap((d) =>
      mine.has(d.row.name) ? keep(d.row) || [] : [d],
    )
  }
  return run(async ({ company, reread }) => {
    try {
      const done = await porExplicarApi(key === 'ya' ? 'ligar' : 'pagar', {
        company,
        pares,
        pagina: 0,
      })
      const results = new Map((done.results || []).map((r) => [r.name, r]))
      settle((row) => {
        const r = results.get(row.name)
        return r?.ok ? { row, note: noteOf(r, key) } : null
      })
      const ok = fresh.filter((r) => results.get(r.name)?.ok)
      const failed = [...results.values()].filter((r) => !r.ok)
      // a row an earlier tap (or someone else) already did is reported, never undone from here
      const made = ok.filter((r) => !results.get(r.name).already)
      const n = made.length
      const before = ok.length - n
      const parts = []
      if (n)
        parts.push(
          key === 'ya'
            ? `Listo: ${countText(n)} ligado${n === 1 ? '' : 's'}.`
            : `Listo: ${n === 1 ? '1 pago registrado' : `${n} pagos registrados`}. Las facturas quedan pagadas y los movimientos explicados.`,
        )
      if (before)
        parts.push(
          before === 1
            ? 'Uno ya estaba hecho: no se registró otra vez.'
            : `${before} ya estaban hechos: no se registraron otra vez.`,
        )
      list.text = parts.join(' ')
      if (failed.length)
        list.problem = `${failed.length === 1 ? '1 no se pudo' : `${failed.length} no se pudieron`}: ${failed[0].message}`
      // one undo for every row this list did here
      list.pairs = [
        ...list.pairs,
        ...made.map((r) =>
          key === 'ya'
            ? pairOf(r, key)
            : {
                movimiento: r.name,
                doctype: 'Payment Entry',
                name: results.get(r.name).payment,
              },
        ),
      ]
      list.cancel = key === 'facturas'
      list.canUndo = list.pairs.length > 0
    } catch (e) {
      const left = await reread(fresh.map((r) => r.name))
      if (left === null) {
        settle(() => null)
        list.problem = errorText(e)
        return
      }
      settle((row) =>
        left.includes(row.name)
          ? null
          : { row, note: 'La respuesta no llegó, pero quedó guardado.' },
      )
      if (left.length) list.problem = errorText(e)
    }
  })
}

// «Deshacer» of a list's links or payments: the rows say «Deshaciendo…» at the
// tap and the list's line keeps what the books hold until they answer, since
// cancelling a payment may ask the PAC; undone, the rows wait again in the list.
// A refusal puts the rows back with the reason. A link or payment of the list
// answered meanwhile keeps its result and its undo.
function undoList(key) {
  const list = lists[key]
  if (list.busy || !list.canUndo) return
  const pares = list.pairs
  const asked = new Set(pares.map((p) => p.movimiento))
  // what each asked row said: a refusal, or a row the books kept, says it again
  const was = new Map(
    list.done.filter((d) => asked.has(d.row.name)).map((d) => [d.row.name, d]),
  )
  const mine = epoch
  Object.assign(list, {
    busy: true,
    problem: '',
    done: list.done.map((d) =>
      asked.has(d.row.name)
        ? { row: d.row, note: 'Deshaciendo…', pending: true }
        : d,
    ),
  })
  // The books' answer, on the list as it stands now: the rows undone wait in
  // the list again, the other asked rows say what they did before.
  const answered = (undone, reason = '') => {
    const waiting = data.value?.[key] || []
    const listed = new Set(waiting.map((r) => r.name))
    const returned = [...was.values()]
      .filter((d) => undone.has(d.row.name) && !listed.has(d.row.name))
      .map((d) => d.row)
    if (data.value && returned.length)
      data.value[key] = [...waiting, ...returned]
    const pairs = list.pairs.filter((p) => !undone.has(p.movimiento))
    Object.assign(list, {
      done: list.done.flatMap((d) =>
        !asked.has(d.row.name)
          ? [d]
          : undone.has(d.row.name)
            ? []
            : [was.get(d.row.name) || d],
      ),
      pairs,
      canUndo: pairs.length > 0,
      problem: reason,
      busy: false,
    })
    if (undone.size)
      list.text = 'Deshecho: esos movimientos vuelven a estar por explicar.'
  }
  // the asked rows waiting again were undone
  const decide = (left, reason) =>
    answered(new Set(left), left.length < asked.size ? reason : '')
  return run(
    async ({ company, reread }) => {
      let reason
      try {
        const out = await porExplicarApi('deshacer_ligados', {
          company,
          pares,
          cancelar: list.cancel ? 1 : 0,
          pagina: 0,
        })
        if (mine === epoch) answered(new Set(out?.undone || asked))
        return
      } catch (e) {
        if (mine !== epoch) return
        reason = errorText(e)
        if (booksSaidNo(e)) return answered(new Set(), reason)
      }
      // no answer: a read says which rows the books undid
      const left = await reread([...asked])
      if (mine !== epoch) return
      if (left !== null) return decide(left, reason)
      // that read was lost too: the rows keep «Deshaciendo…» until a read decides
      unsure.set(`lista:${key}`, {
        after: writes.readFrom() + 1,
        decide: (page) => decide(stillWaiting(page, [...asked]), reason),
      })
    },
    { settleMs: 0 },
  )
}

// Another company: nothing of the one before stays on screen or waits to paint.
function reset() {
  epoch++
  writes.reset()
  back.clear()
  unsure.clear()
  open.clear()
  hechos.splice(0)
  for (const k of Object.keys(problems)) delete problems[k]
  for (const key of LISTS) Object.assign(lists[key], emptyList())
  Object.assign(cashBase, { text: '', journal: '', problem: '' })
  leaveCash()
  cashAside.splice(0)
  sheet.open = false
}

watch(
  () => route.query.empresa,
  () => {
    reset()
    load()
  },
  { immediate: true },
)
</script>
