<template>
  <div ref="root" class="pb-2" data-approval-list>
    <!-- The same cards one at a time, swiped (/crm/decidir). -->
    <div
      v-if="state.segment === 'approve' && routeName !== 'Decidir'"
      class="px-4 pb-3 sm:px-6"
    >
      <RouterLink
        :to="{
          path: '/decidir',
          query: state.kind ? { kind: state.kind } : {},
        }"
        class="press inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
        data-approval-mazo
      >
        <span class="lucide-layers size-4" aria-hidden="true" />
        {{ __('Decide one by one') }}
      </RouterLink>
    </div>
    <!-- Kinds: one deliberate horizontal chip row (it scrolls on its own at 390 px). -->
    <div
      v-if="chips.length > 2 || state.kind"
      class="flex gap-2 overflow-x-auto px-4 pb-3 sm:px-6"
      role="group"
      :aria-label="__('Kind of request')"
    >
      <button
        v-for="chip in chips"
        :key="chip.key"
        type="button"
        class="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm sm:min-h-8"
        :class="
          chip.active
            ? 'border-outline-gray-5 bg-surface-gray-3 font-semibold text-ink-gray-9'
            : 'border-outline-gray-2 bg-surface-base text-ink-gray-7 hover:bg-surface-gray-2'
        "
        :aria-pressed="chip.active ? 'true' : 'false'"
        @click="selectKind(chip.key)"
      >
        {{ chip.label }}
        <span
          v-if="chip.count"
          class="rounded-full bg-surface-gray-2 px-1.5 text-xs text-ink-gray-7"
          >{{ chip.count }}</span
        >
      </button>
    </div>
    <div
      v-for="kind in failed"
      :key="kind.key"
      role="alert"
      class="mx-4 mb-2 flex flex-wrap items-center gap-2 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-9 sm:mx-6"
    >
      <span class="min-w-0 flex-1">{{
        __('We could not check {0}. The rest of the list is up to date.', [
          kind.label,
        ])
      }}</span>
      <Button
        class="min-h-11 sm:min-h-8"
        :label="__('Retry')"
        @click="load()"
      />
    </div>
    <div
      v-if="notice"
      role="status"
      class="mx-4 mb-2 rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8 sm:mx-6"
    >
      {{ notice }}
    </div>
    <div
      v-if="problem"
      role="alert"
      class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 sm:mx-6"
    >
      <strong>{{ problem.title }}.</strong> {{ problem.detail }}
      <Button class="ml-2" :label="__('Retry')" @click="load()" />
    </div>

    <div
      v-if="loading && !loaded"
      role="status"
      class="px-6 py-8 text-sm text-ink-gray-6"
    >
      {{ __('Loading…') }}
    </div>
    <template v-else-if="loaded">
      <div
        v-if="!entries.length"
        class="mx-auto max-w-md px-6 py-10 text-center text-ink-gray-7"
      >
        <p class="text-lg font-semibold">{{ empty.title }}</p>
        <p v-if="empty.detail" class="mt-1 text-sm">{{ empty.detail }}</p>
        <Button
          v-if="empty.action"
          class="mt-4 min-h-11 sm:min-h-8"
          :label="empty.action.label"
          @click="empty.action.run"
        />
      </div>
      <template v-for="{ key, row, line } in entries" :key="key">
        <!-- A row decided here: what was asked, then the server's answer, in its place. -->
        <article
          v-if="line"
          :data-row="`${row.doctype}:${row.name}`"
          :data-scroll-key="key"
          tabindex="-1"
          role="status"
          class="flex min-h-11 items-center gap-3 border-b border-outline-gray-1 px-4 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:px-6"
          data-approval-recibo
          :data-approval-estado="line.state"
        >
          <span
            v-if="line.saving"
            class="lucide-loader-circle size-5 flex-none animate-spin text-ink-gray-6 motion-reduce:animate-none"
            aria-hidden="true"
          />
          <span
            v-else-if="line.retry || line.unsure"
            class="lucide-circle-alert size-5 flex-none text-ink-red-7"
            aria-hidden="true"
          />
          <span
            v-else-if="['espera', 'firma', 'pospuesta'].includes(line.state)"
            class="lucide-clock size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <!-- what went out before «Deshacer», or was decided elsewhere: not this tap's success -->
          <span
            v-else-if="['salio', 'decidida'].includes(line.state)"
            class="lucide-check size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span
            v-else
            class="lucide-check-circle-2 size-5 flex-none text-ink-green-7"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1 text-sm">
            <p class="line-clamp-2 break-words text-ink-gray-8">
              {{ line.text }}
            </p>
            <p
              v-if="line.detail"
              :role="line.retry || line.unsure ? 'alert' : undefined"
              class="mt-0.5 break-words"
              :class="
                line.retry || line.unsure ? 'text-ink-red-7' : 'text-ink-gray-6'
              "
            >
              {{ line.detail }}
            </p>
          </div>
          <Button
            v-if="line.retry"
            class="min-h-11 flex-none"
            variant="subtle"
            :label="__('Retry')"
            data-approval-reintentar
            @click="line.retry?.()"
          />
          <!-- while it saves, its undo's place is kept: nothing moves when it arrives -->
          <Button
            v-else-if="line.undo || (line.saving && line.hold)"
            class="min-h-11 flex-none"
            :class="line.undo ? '' : 'invisible'"
            variant="subtle"
            :label="__('Undo')"
            :data-approval-deshacer="line.undo ? '' : undefined"
            @click="undo(line)"
          />
        </article>
        <article
          v-else
          :data-row="`${row.doctype}:${row.name}`"
          :data-scroll-key="key"
          tabindex="-1"
          class="border-b border-outline-gray-1 px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:px-6"
          :class="row.state === 'resolved' ? 'bg-surface-gray-1' : ''"
        >
          <!-- Why the server refused the last tap on it: the row is back in its place. -->
          <p
            v-if="refusals.has(key)"
            role="alert"
            class="mb-2 text-sm text-ink-red-7"
            data-approval-motivo
          >
            {{ refusals.get(key) }}
          </p>
          <!-- A card decided here (doco pendientes/mesa): its face, compact. -->
          <DecideCard
            v-if="decidable(row)"
            size="compact"
            :view="faceOf(row)"
            :state="changes.has(key) ? 'cambio' : 'nueva'"
            :diff="changes.get(key)?.diff || []"
            :age="requestText(row, state.segment)"
            :ways="{ up: false, down: true }"
            data-approval-card
            @decide="
              (o) => act(row, { key: 'option', option: o.key, needs: o.needs })
            "
            @later="act(row, { key: 'later' })"
            @apply-changed="applyChanged(row)"
          />
          <component
            :is="linkOf(row).is"
            v-else
            v-bind="linkOf(row).attrs"
            class="block min-w-0 rounded-6 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
            @click="remember(row)"
          >
            <p class="flex flex-wrap items-center gap-2 text-xs">
              <span
                class="rounded-4 bg-surface-gray-2 px-1.5 py-0.5 font-medium text-ink-gray-7"
                >{{ row.kind_label }}</span
              >
              <span
                v-if="row.state === 'resolved'"
                class="rounded-4 bg-surface-green-1 px-1.5 py-0.5 font-medium text-ink-green-8"
                >{{ __('Already settled') }}</span
              >
            </p>
            <p class="mt-1 line-clamp-2 text-base text-ink-gray-9">
              {{ row.title }}
            </p>
            <p v-if="row.detail" class="mt-0.5 text-sm text-ink-gray-7">
              {{ row.detail }}
            </p>
            <p
              v-if="requestText(row, state.segment)"
              class="mt-0.5 text-sm text-ink-gray-5"
            >
              {{ requestText(row, state.segment) }}
            </p>
          </component>
          <div
            v-if="row.guard"
            class="mt-2 flex flex-wrap items-center gap-2 rounded-6 p-2 text-sm"
            :class="
              row.state === 'resolved'
                ? 'bg-surface-gray-2 text-ink-gray-8'
                : 'bg-surface-amber-1 text-ink-amber-9'
            "
            role="note"
          >
            <span class="min-w-0 flex-1">{{ row.guard.message }}</span>
            <Button
              v-for="action in row.guard.actions"
              :key="action.label"
              class="min-h-11 sm:min-h-8"
              :label="action.label"
              :loading="busy.has(key)"
              @click="runGuard(row, action)"
            />
          </div>
          <div
            v-if="
              (!decidable(row) && rowActions(row, state.segment).length) ||
              row.party
            "
            class="mt-2 flex flex-wrap gap-2"
          >
            <Button
              v-for="action in decidable(row)
                ? []
                : rowActions(row, state.segment)"
              :key="action.option || action.key"
              class="min-h-11 sm:min-h-8"
              :variant="
                action.solid || ['settle', 'open'].includes(action.key)
                  ? 'solid'
                  : 'subtle'
              "
              :label="action.label"
              :disabled="busy.has(key)"
              @click="act(row, action)"
            />
            <!-- The customer's or supplier's context: what is open with them,
                 their last payments and conversations (doco revisiones). -->
            <Button
              v-if="row.party"
              class="min-h-11 sm:min-h-8"
              variant="ghost"
              :label="__('Context', null, 'Revisiones')"
              :aria-expanded="contextOpen.has(key) ? 'true' : 'false'"
              data-approval-contexto
              @click="toggleContext(row)"
            />
          </div>
          <ExpandTransition>
            <ContextoParte
              v-if="row.party && contextOpen.has(key)"
              class="mt-2"
              :party-type="row.party_type"
              :party="row.party"
            />
          </ExpandTransition>
        </article>
      </template>
      <div v-if="hasMore" class="px-4 py-3 sm:px-6">
        <Button
          class="min-h-11 sm:min-h-8"
          :label="__('Load more')"
          :loading="loading"
          @click="load(rows.length)"
        />
      </div>
    </template>
    <!-- «No aprobar» on an ask, or a card option that needs a reason: it closes at
         the tap; a refusal opens it again with the words and why. -->
    <DeclineDialog
      :model-value="Boolean(asking)"
      :title="askedTitle"
      :typed="asking?.reason || ''"
      :refused="asking?.problem || null"
      :submit="answerAsking"
      @update:model-value="(open) => !open && (asking = null)"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import DeclineDialog from '@/components/pendientes/DeclineDialog.vue'
import DecideCard from '@/components/ui/DecideCard.vue'
import { cardDiff, cardView } from '@/vendor/muelle-shell/contracts'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import { toQuery } from '@/composables/usePendientes'
import { useTapWrites } from '@/composables/useTapWrites'
import { offerUndo, runUndo } from '@/composables/powerUndo'
import { mesaApi, refusalOf } from '@/utils/decidir'
import {
  approvalArgs,
  approvalError,
  approvalTarget,
  aprobacionesApi,
  countText,
  decisionArgs,
  MESA_EVENT,
  doneOf,
  requestId,
  requestText,
  rowActions,
  rowKey,
  withoutDoneQuery,
} from '@/composables/useAprobaciones'

// «Por aprobar» / «Esperando respuesta»: rows the owners report (Gastos,
// Compras, Asistencia, WhatsApp…), oldest request first. A row opens its
// owner's screen, which decides and comes back with `done`; the list then
// says «Listo» and moves the focus to the next row. A row decided here gives
// way to its receipt line at the tap; its write queues behind the others and
// one quiet read follows a run of taps.
const props = defineProps({
  state: { type: Object, required: true },
  // The page's scroll restore (utils/listScroll, through Pendientes): resolves
  // once the list is back at the saved place; the focus moves only after it.
  restore: { type: Function, default: null },
  // The page the list's filters live on: Pendientes, or the deck's «Lista» (Decidir).
  routeName: { type: String, default: 'Pendientes' },
})
// `loaded(count)`: the rows are on screen, with the view's total;
// `decided(delta)`: a tap took a row off (-1), put one back (+1) or a write ended (0).
const emit = defineEmits(['loaded', 'segment', 'decided'])
const route = useRoute(),
  router = useRouter()
const answer = reactive({ kinds: [], count: null }),
  rows = ref([]),
  hasMore = ref(false),
  loading = ref(false),
  loaded = ref(false),
  problem = ref(null),
  notice = ref(''),
  busy = reactive(new Set()),
  asking = ref(null),
  root = ref(null),
  contextOpen = reactive(new Set())
const OPENED = 'muelle:aprobaciones:opened'
// a tap on these waits the grace window, and «Deshacer» stops it (doco tarjeta.IRREVERSIBLE)
const WAITS = ['send', 'submit']
const ContextoParte = defineAsyncComponent(
  () => import('@/components/revisiones/ContextoParte.vue'),
)
const writes = useTapWrites({
  settle: () => load(0, { quiet: true }),
  settleMs: 800,
})
// key → the receipt line a decided row gave way to, in its place for the visit
const lines = reactive(new Map())
// key → the server's sentence over a row a refusal put back
const refusals = reactive(new Map())
// key → a card the door refused as changed under its filled option: what changed
// and the option «Aplicar así» applies (the row is the new card)
const changes = reactive(new Map())
// key → a reason refused while another row's dialog was open: its words and why,
// for that row's next «No aprobar»
const drafts = new Map()
// the reason dialog's title stays while it leaves
const askedTitle = ref('')
watch(asking, (now) => {
  if (now) askedTitle.value = now.row.title || ''
})

function toggleContext(row) {
  const key = rowKey(row)
  if (contextOpen.has(key)) contextOpen.delete(key)
  else contextOpen.add(key)
}

// The rows as the last read has them, each decided one as its line; a line
// whose row a read no longer has keeps the place it was tapped in.
const entries = computed(() => {
  const out = rows.value.map((row) => {
    const key = rowKey(row)
    return { key, row, line: lines.get(key) || null }
  })
  const shown = new Set(out.map((entry) => entry.key))
  const loose = [...lines.values()]
    .filter((line) => !shown.has(line.key))
    .sort((a, b) => a.index - b.index)
  for (const line of loose)
    out.splice(Math.min(line.index, out.length), 0, {
      key: line.key,
      row: line.row,
      line,
    })
  return out
})

const failed = computed(() => answer.kinds.filter((kind) => kind.failed))
const chips = computed(() => [
  {
    key: '',
    label: __('All'),
    count: countText(answer.count),
    active: !props.state.kind,
  },
  // Kinds with something waiting (or the one picked); empty ones stay out of the way.
  ...answer.kinds
    .filter(
      (kind) =>
        !kind.failed && (kind.count > 0 || props.state.kind === kind.key),
    )
    .map((kind) => ({
      key: kind.key,
      label: kind.label,
      count: countText({ value: kind.count, capped: kind.capped }),
      active: props.state.kind === kind.key,
    })),
])
const empty = computed(() => {
  if (props.state.kind || props.state.q)
    return {
      title: __('Nothing matches these filters.'),
      action: {
        label: __('Clear filters'),
        run: () => update({ kind: '', q: '' }),
      },
    }
  if (props.state.segment === 'waiting')
    return {
      title: __('You are not waiting for any answer'),
      detail: __(
        'When you ask someone to approve something, it shows here until they answer.',
      ),
    }
  return {
    title: __('You have nothing to approve'),
    detail: __('When someone asks you to decide something, it shows here.'),
    action: {
      label: __('See what you asked for'),
      run: () => emit('segment', 'waiting'),
    },
  }
})

function linkOf(row) {
  const target = approvalTarget(row, props.state)
  if (target?.to) return { is: 'RouterLink', attrs: { to: target.to } }
  if (target?.href) return { is: 'a', attrs: { href: target.href } }
  return { is: 'div', attrs: {} }
}

function update(patch) {
  const query = toQuery({ ...props.state, ...patch })
  if (props.routeName !== 'Pendientes') delete query.segment
  router.replace({ name: props.routeName, query })
}

// A row its provider decides here draws the deck's card, compact; the rest open their screen.
const faces = new WeakMap()
function faceOf(row) {
  if (!faces.has(row))
    faces.set(
      row,
      cardView(row, (text, args) => __(text, args)),
    )
  return faces.get(row)
}
function decidable(row) {
  return (
    props.state.segment === 'approve' &&
    Boolean(row?.card && row.act && !row.guard && row.state === 'pending')
  )
}

function selectKind(kind) {
  update({ kind })
}

// Where the person was, so coming back puts the focus on the next row.
function remember(row) {
  try {
    sessionStorage.setItem(
      OPENED,
      JSON.stringify({
        key: `${row.doctype}:${row.name}`,
        index: rows.value.indexOf(row),
        title: row.title,
      }),
    )
  } catch {
    /* private storage */
  }
}
function opened() {
  try {
    return JSON.parse(sessionStorage.getItem(OPENED) || 'null')
  } catch {
    return null
  }
}

let generation = 0,
  gone = false

/** The list leaves (another filter, segment or page): a waiting send's «Deshacer» goes on in the undo toast, the rest of the visit's lines go. */
function forget() {
  for (const line of lines.values())
    if (line.state === 'espera' && line.undo)
      handOver(line.text, line.row.title, line.undo.args)
  lines.clear()
  refusals.clear()
  changes.clear()
  drafts.clear()
}
onBeforeUnmount(() => {
  gone = true
  writes.reset()
  // a write that ends after this says how it went in a toast
  forget()
})
/** One page of the list; `quiet`: the read after a run of taps (no spinner, no banner, the place kept), dropped when a newer tap overtook it. */
async function load(start = 0, { quiet = false } = {}) {
  if (gone) return
  const current = ++generation
  const from = writes.readFrom()
  if (!quiet) {
    loading.value = true
    problem.value = null
  }
  try {
    const args = approvalArgs(props.state, start)
    // the read after a run keeps the rows «Cargar más» brought (the door pages 100 at most)
    if (quiet && !start)
      args.page_length = Math.min(100, Math.max(30, rows.value.length))
    const page = await aprobacionesApi('queue', args)
    if (current !== generation || (quiet && !writes.isFresh(from))) return
    answer.kinds = page.kinds || []
    answer.count = page.count || null
    rows.value = start ? [...rows.value, ...page.rows] : page.rows || []
    hasMore.value = Boolean(page.has_more)
    loaded.value = true
    if (!start && writes.isFresh(from)) settleUnsure()
    // a row decided here that the server still lists (its grace window) is not counted again
    const held = rows.value.filter((row) => lines.has(rowKey(row))).length
    const count = answer.count
    emit(
      'loaded',
      count && held && !count.capped
        ? { ...count, value: Math.max(0, count.value - held) }
        : count,
    )
    if (!start && !quiet) {
      const back = afterReturn()
      // The same place first (rendered rows, page settled), then «Listo» and the
      // focus: never a jump to «nearest» instead of the saved place. The notice
      // goes in above rows already in place, which the browser keeps where they
      // are (scroll anchoring).
      await nextTick()
      await props.restore?.()
      if (current !== generation || gone || !back) return
      if (back.notice) notice.value = back.notice
      focusRow(back.index)
    }
  } catch (error) {
    if (current !== generation) return
    if (quiet) {
      // a newer run's read settles what this one was to settle
      if (writes.isFresh(from)) unsettled()
    } else problem.value = approvalError(error)
  } finally {
    if (current === generation) loading.value = false
  }
}

function focusRow(index) {
  const list = rows.value
  if (!list.length) return
  const row = list[Math.min(Math.max(index, 0), list.length - 1)]
  const key = `${row.doctype}:${row.name}`
  const element = [...(root.value?.querySelectorAll('[data-row]') || [])].find(
    (item) => item.dataset.row === key,
  )
  if (!element) return
  element.focus({ preventScroll: true })
  element.scrollIntoView?.({ block: 'nearest' })
}

// Back from an owner screen with `done=<doctype>:<name>`: a settled row has left
// («Listo», focus on the next); one still waiting keeps the focus. Consumes
// `done` and answers {index to focus, notice} for after the place is back
// (null: nothing came back).
function afterReturn() {
  const done = doneOf(route.query)
  if (!done) return null
  const key = `${done.doctype}:${done.name}`
  const before = opened()
  const index = rows.value.findIndex(
    (row) => `${row.doctype}:${row.name}` === key,
  )
  router.replace({
    name: props.routeName,
    query: withoutDoneQuery(route.query),
  })
  if (index >= 0) return { index, notice: '' }
  return {
    index: before?.key === key ? before.index : 0,
    notice: __('Done: {0}', [
      before?.key === key && before.title ? before.title : done.name,
    ]),
  }
}

// A guard's own call («Quitar de la lista»): behind the decisions, then the list again.
async function guardCall(row, method, args) {
  const key = rowKey(row)
  if (busy.has(key)) return null
  busy.add(key)
  return writes.run(
    async () => {
      try {
        const result = await aprobacionesApi(method, args)
        // Owner endpoints answer {ok, message} instead of raising (Asistencia).
        if (result?.ok === false) toast.error(result.message)
        else if (result?.message) toast.success(result.message)
        return result
      } catch (error) {
        const reason = approvalError(error)
        toast.error(`${reason.title}. ${reason.detail}`)
        return null
      } finally {
        busy.delete(key)
      }
    },
    { settle: false },
  )
}

async function runGuard(row, action) {
  if (action.kind === 'route') {
    const target = approvalTarget({ url: action.target }, props.state)
    remember(row)
    if (target?.to) return router.push(target.to)
    if (target?.href) return window.location.assign(target.href)
    return
  }
  if (action.kind === 'call') {
    const ours = action.target.startsWith('doco.pendientes.aprobaciones.')
    const args = { ...(action.args || {}) }
    if (ours) args.request_id = requestId()
    const result = await guardCall(row, action.target, args)
    if (result) {
      if (ours) notice.value = __('Removed from your list: {0}', [row.title])
      load()
    }
    return
  }
  load()
}

// What a tap asked shows at once in the row's place; the line takes the
// server's state when it answers and never says done, sent or paid before.

/** The row's element on the page: its card, or the line it gave way to. */
function elementOf(key) {
  return [...(root.value?.querySelectorAll('[data-scroll-key]') || [])].find(
    (item) => item.dataset.scrollKey === key,
  )
}

/** The row gives way to its line, saying what was asked; a focus that was on the row moves to the line. */
function take(row, text, hold = false) {
  const key = rowKey(row)
  refusals.delete(key)
  changes.delete(key)
  drafts.delete(key)
  const focused = Boolean(elementOf(key)?.contains(document.activeElement))
  const line = reactive({
    key,
    row,
    index: Math.max(
      entries.value.findIndex((entry) => entry.key === key),
      0,
    ),
    state: 'saving',
    text,
    detail: '',
    saving: true,
    hold,
    undo: null,
    retry: null,
    // a lost «Deshacer»: how to ask again, until the door or the read says how it ended
    unsure: null,
    accion: '',
  })
  lines.set(key, line)
  emit('decided', -1)
  if (focused)
    nextTick(() => {
      if (isShown(line)) elementOf(key)?.focus({ preventScroll: true })
    })
  return line
}
const isShown = (line) => lines.get(line.key) === line

/** The row back in its place, live, with the server's sentence when there is one. */
function putBack(line, sentence = '') {
  if (!isShown(line)) return
  lines.delete(line.key)
  if (!rows.value.some((row) => rowKey(row) === line.key)) {
    const at = Math.min(line.index, rows.value.length)
    rows.value = [...rows.value.slice(0, at), line.row, ...rows.value.slice(at)]
  }
  if (sentence) refusals.set(line.key, sentence)
  emit('decided', 1)
}

// Only a lost answer may go out again, with its own request id: no connection,
// a server fault, or the door still saving the same request.
function lost(error) {
  const status = Number(error?.status || 0)
  if (!status || status === 429 || status >= 500) return true
  return /sigue guard/i.test(approvalError(error).detail)
}

/** One tap's write, behind the others: `call` sends the same request every time (its request id included); a lost answer goes once more by itself, then waits for «Reintentar». Once its line has left the page (another list, the page closed), what did not go through says so in a toast. */
function send(line, call, { answered, refused, again = 1 }) {
  const title = line.row.title
  const retry = () => send(line, call, { answered, refused, again: 0 })
  return writes.run(async () => {
    try {
      const result = await call()
      emit('decided', 0)
      if (isShown(line)) answered(result)
      else if (result?.estado === 'Fallida')
        toast.error(__('It did not go through: {0}', [result.recibo || title]))
      else if (result?.estado === 'En espera' && result.ejecutar_en)
        handOver(__('It goes out in a moment: {0}', [title]), title, {
          accion: result.accion,
        })
      return result
    } catch (error) {
      emit('decided', 0)
      if (lost(error)) {
        if (again > 0) send(line, call, { answered, refused, again: again - 1 })
        else if (isShown(line))
          Object.assign(line, {
            saving: false,
            detail: __('No answer came back.'),
            retry: () => {
              Object.assign(line, { saving: true, detail: '', retry: null })
              retry()
            },
          })
        else
          toast.error(__('No answer came back: {0}', [title]), {
            action: { label: __('Retry'), onClick: retry },
          })
        return null
      }
      if (isShown(line)) refused(error)
      else toast.error(approvalError(error).detail)
      return null
    }
  })
}

/** What was asked, before the server says how it went. */
function askedText(option, title) {
  if (option?.negative) return __('Declining: {0}', [title])
  if (option?.effect === 'send') return __('Sending: {0}', [title])
  return __('Approving: {0}', [title])
}

/** The line as the door's receipt leaves it (mesa.decidir, the grace job's event). */
function answerLine(line, result, option = null) {
  const title = line.row.title
  const estado = result?.estado || ''
  const recibo = result?.recibo || ''
  if (result?.accion) line.accion = result.accion
  if (estado === 'Cancelada') return putBack(line)
  if (estado === 'Fallida')
    return putBack(line, __('It did not go through: {0}', [recibo || title]))
  // a replayed receipt whose moment is running: as asked until the event says how it ended
  if (estado === 'Aplicando')
    return Object.assign(line, {
      saving: true,
      hold: false,
      undo: null,
      retry: null,
      unsure: null,
      detail: '',
    })
  const base = {
    saving: false,
    retry: null,
    unsure: null,
    detail: '',
    hold: false,
  }
  if (estado === 'En espera') {
    // held for the other signer (doco segunda.retener), it has no hour to go out at
    const firma = !result.ejecutar_en
    return Object.assign(line, base, {
      state: firma ? 'firma' : 'espera',
      text: firma
        ? __('Signature 1 of 2: {0}', [title])
        : __('It goes out in a moment: {0}', [title]),
      undo: { method: 'cancelar', args: { accion: result.accion } },
    })
  }
  Object.assign(line, base, {
    state: estado === 'Rechazada' || option?.negative ? 'no' : 'hecha',
    text: recibo || __('Done: {0}', [title]),
    undo: result?.deshacer
      ? { method: 'deshacer', args: { accion: result.accion } }
      : null,
  })
}

/** A card's option through the door, as the person: the card as shown (huella) and one request id for every try. */
function decide(row, option, note = '') {
  if (lines.has(rowKey(row))) return
  const chosen = faceOf(row).options.find((o) => o.key === option) || null
  const line = take(
    row,
    askedText(chosen, row.title),
    Boolean(chosen && (chosen.undo || WAITS.includes(chosen.effect))),
  )
  const args = decisionArgs(row, option, note)
  return send(line, () => mesaApi('decidir', args), {
    answered: (result) => answerLine(line, result, chosen),
    refused: (error) => refusedDecision(line, error, { option, note }),
  })
}

/** The door said no. A card changed under its filled option comes back as it is now, with what changed and «Aplicar así»; under any other option, or with a reason typed, it comes back live with the door's sentence and the reason's dialog opens again with the words. One decided elsewhere says so; anything else puts the row back with why. */
function refusedDecision(line, error, { option, note }) {
  const why = refusalOf(error)
  if (why.state === 'cambio' && why.row) {
    const before = faceOf(line.row)
    // the door's card as it is now, over the list's row (its ask and state stay)
    const now = { ...line.row, ...why.row }
    lines.delete(line.key)
    const next = [...rows.value]
    const at = next.findIndex((row) => rowKey(row) === line.key)
    if (at >= 0) next.splice(at, 1, now)
    else next.splice(Math.min(line.index, next.length), 0, now)
    rows.value = next
    emit('decided', 1)
    const key = rowKey(now)
    const after = faceOf(now)
    if (
      !note &&
      before.primary?.key === option &&
      after.options.some((o) => o.key === option)
    ) {
      changes.set(key, {
        option,
        diff: cardDiff(before, after, (text, args) => __(text, args)),
      })
      return
    }
    refusals.set(key, why.message)
    if (note)
      reopen(
        { row: now, option, reason: note, problem: approvalError(error) },
        why.message,
      )
    return
  }
  if (why.state === 'decidida')
    return Object.assign(line, {
      state: 'decidida',
      text: why.message,
      saving: false,
      hold: false,
    })
  if (note) {
    putBack(line)
    reopen(
      { row: line.row, option, reason: note, problem: approvalError(error) },
      why.message,
    )
    return
  }
  putBack(line, why.message)
}

// «Aplicar así» on a changed card: the option it was tapped with, on the card as it is now.
function applyChanged(row) {
  const key = rowKey(row)
  const option = changes.get(key)?.option
  changes.delete(key)
  const chosen = faceOf(row).options.find((o) => o.key === option)
  if (chosen)
    act(row, { key: 'option', option: chosen.key, needs: chosen.needs })
}

/** A waiting send's «Deshacer» once its line is gone: the undo toast stops it while its moment has not come; the door's «Ya se hizo» reads as sent, as on the line. */
function handOver(text, title, args) {
  offerUndo(text, () =>
    runUndo(() => mesaApi('cancelar', args), {
      done: __('Undone'),
      describe: (error) =>
        lost(error)
          ? __('No answer came back: {0}', [title])
          : __('Already sent: {0}', [title]),
      reload: () => (gone ? null : writes.run(async () => null)),
    }),
  )
}

/** «Deshacer» on a line: it goes now, beside the queue (its decision has answered), so a waiting send's grace window cannot pass behind later taps; the read after the run waits for it. */
function undo(line) {
  const call = line.undo
  if (!call || !isShown(line)) return
  const before = { state: line.state, text: line.text, undo: call }
  Object.assign(line, {
    state: 'saving',
    text: __('Undoing: {0}', [line.row.title]),
    saving: true,
    undo: null,
    retry: null,
    unsure: null,
    detail: '',
  })
  emit('decided', 0)
  const done = undoing(line, call, before, call.method === 'cancelar' ? 1 : 0)
  writes.run(() => done)
}

/** One «Deshacer» call. A lost cancel goes once more by itself (it only stops what still waits) and never puts back «Se hace en unos segundos»: after a lost try, «Ya se hizo» may mean the lost one stopped it, so the read after the run decides (settleUnsure). */
async function undoing(line, call, before, again, afterLost = false) {
  try {
    await mesaApi(call.method, call.args)
    putBack(line)
  } catch (error) {
    if (!isShown(line)) return
    if (call.method !== 'cancelar')
      return Object.assign(line, before, {
        saving: false,
        detail: lost(error)
          ? __('No answer came back.')
          : refusalOf(error).message,
      })
    const unsure = () => {
      Object.assign(line, { saving: true, detail: '', retry: null })
      const done = undoing(line, call, before, 0, true)
      writes.run(() => done)
    }
    if (lost(error)) {
      if (again > 0) return undoing(line, call, before, again - 1, true)
      // nothing is claimed: it may have stopped, or it may still go out
      return Object.assign(line, {
        saving: false,
        unsure,
        detail: __('No answer came back.'),
        retry: unsure,
      })
    }
    if (afterLost) return Object.assign(line, { unsure })
    // the grace window ended first: it went out
    Object.assign(line, {
      state: 'salio',
      text: __('Already sent: {0}', [line.row.title]),
      detail: '',
      saving: false,
    })
  }
}

/** A cancel that met «Ya se hizo» after a lost try, by a read that saw every write: listed again, the lost one stopped it; gone, it went out. */
function settleUnsure() {
  for (const line of [...lines.values()]) {
    if (!line.unsure || !line.saving) continue
    if (rows.value.some((row) => rowKey(row) === line.key)) putBack(line)
    else if (!hasMore.value || line.index < rows.value.length)
      Object.assign(line, {
        state: 'salio',
        text: __('Already sent: {0}', [line.row.title]),
        saving: false,
        unsure: null,
      })
  }
}

/** The read that was to settle a lost cancel did not come back: the line asks for the cancel again. */
function unsettled() {
  for (const line of lines.values())
    if (line.unsure && line.saving)
      Object.assign(line, {
        saving: false,
        detail: __('No answer came back.'),
        retry: line.unsure,
      })
}

// A decision that waited its moment and then went (or did not) updates its
// line; one decided elsewhere brings the list again (the bell keeps a failure;
// doco pendientes/mesa.fire).
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
function onDecision(receipt) {
  if (gone || !receipt) return
  const line = [...lines.values()].find(
    (item) => item.accion && item.accion === receipt.accion,
  )
  if (line) return answerLine(line, receipt)
  if (receipt.estado === 'Fallida')
    toast.error(__('It did not go through: {0}', [receipt.recibo || '']))
  writes.run(async () => null)
}
onMounted(() => socket?.on(MESA_EVENT, onDecision))
onBeforeUnmount(() => socket?.off(MESA_EVENT, onDecision))

function later(row) {
  const line = take(row, __('It comes back tomorrow: {0}', [row.title]))
  const args = { card: row.id, hasta: 'manana' }
  return send(line, () => mesaApi('posponer', args), {
    answered: () =>
      Object.assign(line, { state: 'pospuesta', saving: false, hold: false }),
    refused: (error) => putBack(line, refusalOf(error).message),
  })
}

// «Listo» on an ask nothing else settles (help, access).
function settle(row) {
  const line = take(row, __('Done: {0}', [row.title]))
  const args = { todo: row.ask, request_id: requestId() }
  return send(line, () => aprobacionesApi('settle', args), {
    answered: () =>
      Object.assign(line, { state: 'hecha', saving: false, hold: false }),
    refused: (error) => putBack(line, approvalError(error).detail),
  })
}

// «No aprobar» on an ask: the reason goes to whoever asked.
function decline(row, reason) {
  const line = take(row, __('Declining: {0}', [row.title]))
  const args = { todo: row.ask, reason, request_id: requestId() }
  return send(line, () => aprobacionesApi('decline', args), {
    answered: () =>
      Object.assign(line, {
        state: 'no',
        text: __('Not approved: {0}. We told who asked.', [row.title]),
        saving: false,
        hold: false,
      }),
    refused: (error) => {
      const problem = approvalError(error)
      putBack(line)
      reopen({ row, option: null, reason, problem }, problem.detail)
    },
  })
}

/** A refused reason asks again with its words and why. Another row's open dialog is never taken over: the refused row keeps the sentence, and its next «No aprobar» opens with the words. */
function reopen(ask, sentence) {
  if (!asking.value) {
    asking.value = ask
    return
  }
  const key = rowKey(ask.row)
  refusals.set(key, sentence)
  drafts.set(key, ask)
}

/** The reason dialog for a row, with the words a refusal left on it. */
function openAsk(row, option = null) {
  const key = rowKey(row)
  const draft = drafts.get(key)
  drafts.delete(key)
  asking.value = {
    row,
    option,
    reason: draft?.reason || '',
    problem: draft && draft.option === option ? draft.problem : null,
  }
}

// The reason dialog closed on its button: the decision goes behind the tap.
function answerAsking(reason) {
  const pending = asking.value
  asking.value = null
  if (!pending) return
  if (pending.option) decide(pending.row, pending.option, reason)
  else decline(pending.row, reason)
}

function act(row, action) {
  const key = action.key
  if (lines.has(rowKey(row))) return
  if (key === 'option') {
    if (action.needs === 'reason') return openAsk(row, action.option)
    return decide(row, action.option)
  }
  if (key === 'later') return later(row)
  if (key === 'open') {
    const target = approvalTarget(row, props.state)
    remember(row)
    if (target?.to) return router.push(target.to)
    if (target?.href) return window.location.assign(target.href)
    return
  }
  if (key === 'decline') return openAsk(row)
  if (key === 'settle') return settle(row)
}

// Each value on its own: a return that only drops `done` must not reload.
watch(
  [() => props.state.segment, () => props.state.kind, () => props.state.q],
  () => {
    loaded.value = false
    rows.value = []
    notice.value = ''
    forget()
    writes.reset()
    load()
  },
  { immediate: true },
)
defineExpose({ reload: load })
</script>
