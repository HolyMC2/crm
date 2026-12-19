<template>
  <!-- «Hoy llegó» (doco assistant/ronda/entradas): what came in since
       yesterday (mail by bucket, bank notices, statements, CFDI, files), the
       same block the morning brief carries, and what waits for a tap with the
       same cards: «Hacerlo» runs the card as this person, the alarm puts it off
       until tomorrow's brief. Shown only where the person has something here. -->
  <HoySection
    v-if="view || loading"
    id="llego"
    :title="__('What came in today')"
    icon="lucide-inbox"
    :count="cards.length ? String(cards.length) : ''"
    :more="{ label: __('Settings'), to: '/asistente/avisos' }"
    :skeleton="loading && !view"
    :skeleton-rows="2"
    data-hoy-llego
  >
    <ul v-if="view?.lines.length" :aria-label="__('What came in today')">
      <li v-for="line in view.lines" :key="line.key">
        <component
          :is="line.to ? RouterLink : 'a'"
          :to="line.to || undefined"
          :href="line.to ? undefined : line.href || undefined"
          class="flex min-h-12 items-center gap-3 px-4 py-1.5 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-blue-link sm:px-5"
          :data-hoy-llego-linea="line.key"
        >
          <span
            :class="line.icon"
            class="size-5 shrink-0 text-ink-gray-6"
            aria-hidden="true"
          />
          <span
            class="min-w-0 flex-1 text-base text-ink-gray-9 [text-wrap:pretty]"
            >{{ line.text }}</span
          >
          <span
            class="lucide-chevron-right size-4 shrink-0 text-ink-gray-5"
            aria-hidden="true"
          />
        </component>
      </li>
    </ul>
    <ul
      v-if="cards.length"
      :aria-label="__('Waiting for you')"
      class="mt-1 border-t border-outline-gray-1 pt-1"
    >
      <li
        v-for="card in cards"
        :key="card.name"
        :data-hoy-llego-tarjeta="card.name"
      >
        <div class="flex items-center">
          <component
            :is="card.to ? RouterLink : card.href ? 'a' : 'div'"
            :to="card.to || undefined"
            :href="card.to ? undefined : card.href || undefined"
            class="flex min-h-12 min-w-0 flex-1 flex-col justify-center px-4 py-1.5 hover:bg-surface-gray-1 sm:px-5"
          >
            <span class="block text-base text-ink-gray-9 [text-wrap:pretty]">
              <span
                v-if="card.urgent"
                class="lucide-circle-alert mr-1 inline-block size-4 align-[-2px] text-ink-red-6"
                :aria-label="__('Urgent')"
              />{{ card.title }}</span
            >
            <span
              v-if="card.detail"
              class="line-clamp-2 block text-sm text-ink-gray-6"
              >{{ card.detail }}</span
            >
          </component>
          <!-- «Hacer» runs the card on the server: the row says so until the receipt, and a lost answer is sent again as the same request. -->
          <Button
            v-if="doing.get(card.name)?.lost"
            variant="subtle"
            class="mr-3 min-h-11 shrink-0 sm:mr-4"
            :label="__('Retry')"
            data-hoy-llego-reintentar
            @click="retry(card)"
          />
          <span
            v-else-if="doing.has(card.name)"
            role="status"
            class="mr-4 shrink-0 text-sm text-[var(--muelle-on-surface-variant)] sm:mr-5"
            data-hoy-llego-haciendo
            >{{ __('Doing it…') }}</span
          >
          <template v-else>
            <Button
              variant="subtle"
              class="mr-1 min-h-11 shrink-0"
              :label="card.action || __('Seen')"
              data-hoy-llego-hacer
              @click="act(card)"
            />
            <button
              type="button"
              class="press state-layer mr-3 flex size-11 shrink-0 items-center justify-center rounded-full text-ink-gray-7 sm:mr-4"
              :aria-label="__('Tomorrow')"
              :title="__('Tomorrow')"
              data-hoy-llego-manana
              @click="later(card)"
            >
              <span class="lucide-alarm-clock size-5" aria-hidden="true" />
            </button>
          </template>
        </div>
        <!-- Why the server refused the last tap on it, that its answer never came, or that its first run is still going. -->
        <p
          v-if="notes.has(card.name)"
          :role="notes.get(card.name).tone === 'error' ? 'alert' : 'status'"
          class="px-4 pb-2 text-sm sm:px-5"
          :class="
            notes.get(card.name).tone === 'error'
              ? 'text-ink-red-7'
              : 'text-[var(--muelle-on-surface-variant)]'
          "
          data-hoy-llego-motivo
        >
          {{ notes.get(card.name).text }}
        </p>
      </li>
    </ul>
  </HoySection>
</template>
<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import HoySection from '@/components/hoy/HoySection.vue'
import { useTapWrites } from '@/composables/useTapWrites'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import { errorText } from '@/utils/errorText'
import { HOY_LLEGO_METHOD, hoyLlegoView } from '@/utils/hoyLlego'

const props = defineProps({
  initial: { type: Object, default: undefined },
  pending: { type: Boolean, default: false },
})
// A card the worker answered: `{ section, rows }` puts the block on the page's
// day as the write's answer left it, with no read of the day.
const emit = defineEmits(['changed'])

const view = ref(null)
const loading = ref(false)
let loaded = false
// The block as the server last answered it (its lines stay when a tap's answer brings only the cards).
let answer = null

// A tap answers at once and its write queues behind the others; each write's
// answer carries the cards, so no read follows.
const writes = useTapWrites()
// card → the «Hacer» on its way: its request (sent again as is after a lost
// answer) and whether that answer was lost
const doing = reactive(new Map())
// card → { text, tone } under it: why the server refused its last tap, or that the answer has not come
const notes = reactive(new Map())
const note = (name, text, tone = 'error') => notes.set(name, { text, tone })
// Taken off at the tap («Mañana», a «Hacer» answered): off every list until one
// read without them, so a read that started before the write cannot bring them back.
const cards = computed(() =>
  (view.value?.cards || []).filter((card) => !writes.hidden.has(card.name)),
)

// The cards this block last handed the page: their echo is no read.
let echoed = null

/** Paint an answer; a read (`fresh`) that lacks a card taken off lets it go. */
function paint(next, fresh = true) {
  answer = next
  view.value = hoyLlegoView(next)
  if (!fresh) return
  const listed = new Set((next?.tarjetas || []).map((row) => row.name))
  for (const name of [...writes.hidden.keys()])
    if (!listed.has(name) && !writes.pending.has(name)) writes.show(name)
}

watch(
  () => props.initial,
  (val) => {
    if (val === undefined) return
    loaded = true
    // the page's copy after a tap carries the cards as `rows`
    const rows = Array.isArray(val?.rows) ? val.rows : null
    paint(rows ? { ...val, tarjetas: rows } : val, !rows || rows !== echoed)
  },
  { immediate: true },
)

async function load() {
  loaded = true
  // a fresh load may still be asking which apps the site runs
  await loadCapabilities()
  if (!hasApp('doco')) return
  loading.value = true
  try {
    paint(await call(HOY_LLEGO_METHOD))
  } catch {
    // Hoy stays whole without this card; the brief still arrives in the chat
    view.value = null
  } finally {
    loading.value = false
  }
}
watch(
  () => props.pending,
  (waiting) => {
    if (!waiting && !loaded && props.initial === undefined) load()
  },
)
onMounted(() => {
  if (!props.pending && !loaded && props.initial === undefined) load()
})
defineExpose({ load })

// No answer at all (offline, a gateway timeout, the first run still going):
// the same request goes again; a 4xx is the server's reasoned «no».
const lost = (error) => {
  const status = Number(error?.status || 0)
  return !status || status === 429 || status >= 500
}
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** One tap's write, behind the others; `answered(result)` runs for an answer, `missed()` when none came back twice, `still(message)` when the request's first run is still going. */
function send(name, method, args, { answered, missed, still = missed }) {
  writes.pending.add(name)
  const attempt = async (again) => {
    try {
      const result = await call(method, args)
      // the first run of this request is still going: ask once more, then say so
      if (result?.running && again > 0) {
        await wait(1500)
        return attempt(again - 1)
      }
      return { result }
    } catch (error) {
      if (lost(error) && again > 0) {
        await wait(1500)
        return attempt(again - 1)
      }
      return { error }
    }
  }
  return writes.run(
    async () => {
      const { result, error } = await attempt(1)
      // a write with more queued behind it leaves the cards to the last one's answer
      const last = writes.queued === 1
      writes.pending.delete(name)
      if (error && lost(error)) return missed()
      if (error)
        return refused(
          name,
          errorText(error, __('That did not go through. Try again.')),
        )
      if (result?.running) return still(result.message)
      if (last && Array.isArray(result?.tarjetas)) place(result.tarjetas)
      if (result?.ok === false) return refused(name, result.message)
      answered(result)
    },
    { settle: false },
  )
}

// The cards as a write's answer left them, on the page's day too.
function place(rows) {
  paint(
    { ...(answer || { available: true, lineas: [] }), tarjetas: rows },
    false,
  )
  if (props.initial === undefined) return
  echoed = rows
  emit('changed', { section: 'llego', rows })
}

function refused(name, why) {
  // «Mañana»'s toast said it went: it did not
  if (said.has(name)) toast.dismiss(said.get(name))
  said.delete(name)
  doing.delete(name)
  writes.show(name)
  if (!cards.value.some((card) => card.name === name)) toast.error(why)
  else note(name, why)
}

// No answer twice to a tap that took the card off: one read decides, and the
// card comes back only if the server still lists it.
async function decide(name) {
  let rows = null
  try {
    rows = (await call(HOY_LLEGO_METHOD))?.tarjetas
  } catch {
    // no read either: the card comes back, said so
  }
  if (!Array.isArray(rows) || rows.some((row) => row.name === name))
    return refused(name, __('No answer came back.'))
  said.delete(name)
  place(rows)
}

function act(card) {
  const method = view.value?.hacer
  if (!method || writes.pending.has(card.name)) return
  notes.delete(card.name)
  // its request id stays with it: a lost answer goes again as the same request and never runs the card twice
  const run = { args: { name: card.name, request_id: writes.requestId() } }
  if (card.seen) return seen(card.name, method, run.args)
  doing.set(card.name, { ...run, method, lost: false })
  go(card.name)
}

// «Ya lo vi» only marks the card seen: it leaves at the tap, and a refusal brings it back with why.
function seen(name, method, args) {
  writes.hide(name)
  send(name, method, args, { answered() {}, missed: () => decide(name) })
}

function go(name) {
  const run = doing.get(name)
  send(name, run.method, run.args, {
    answered(result) {
      doing.delete(name)
      writes.hide(name)
      toast.success(result?.message || __('Done'))
    },
    missed() {
      doing.set(name, { ...run, lost: true })
      note(name, __('No answer came back.'))
    },
    still(message) {
      doing.set(name, { ...run, lost: true })
      note(name, message || __('No answer came back.'), 'info')
    },
  })
}

function retry(card) {
  const run = doing.get(card.name)
  if (!run || writes.pending.has(card.name)) return
  notes.delete(card.name)
  doing.set(card.name, { ...run, lost: false })
  go(card.name)
}

// card → its row and place when «Mañana» took it off, for «Deshacer», and the toast that said so
const away = new Map()
const said = new Map()

function later(card) {
  const method = view.value?.manana
  if (!method || writes.pending.has(card.name)) return
  notes.delete(card.name)
  const rows = answer?.tarjetas || []
  const at = rows.findIndex((row) => row.name === card.name)
  if (at >= 0) away.set(card.name, { row: rows[at], at })
  writes.hide(card.name)
  const back = view.value?.volver
  const hour = view.value?.vuelve
  const shown = toast.success(
    hour ? __('Tomorrow at {0} it comes back.', [hour]) : __('Tomorrow'),
    back
      ? {
          duration: 8000,
          action: { label: __('Undo'), onClick: () => undo(card.name, back) },
        }
      : undefined,
  )
  if (shown !== undefined) said.set(card.name, shown)
  send(
    card.name,
    method,
    { name: card.name },
    {
      answered() {
        said.delete(card.name)
      },
      missed: () => decide(card.name),
    },
  )
}

// «Deshacer» on «Mañana»'s toast: the card is back at once and waits again.
function undo(name, method) {
  said.delete(name)
  writes.show(name)
  const gone = away.get(name)
  const rows = answer?.tarjetas || []
  if (gone && !rows.some((row) => row.name === name)) {
    const back = [...rows]
    back.splice(Math.min(gone.at, back.length), 0, gone.row)
    paint({ ...answer, tarjetas: back }, false)
  }
  send(
    name,
    method,
    { name },
    {
      answered() {},
      missed() {
        note(name, __('No answer came back.'))
      },
    },
  )
}
</script>
