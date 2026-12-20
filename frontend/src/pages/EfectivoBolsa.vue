<template>
  <!-- One cash bag (Shell-S14): its amount, who holds it now, the chain of
       hands it went through, its counts and photos, and the next step as one
       filled button, or the sentence that says who takes it. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-efectivo-bolsa
  >
    <AppBar
      :title="bag ? bag.seal : 'Bolsa'"
      :back="{ name: 'Efectivo' }"
      back-label="Efectivo"
      :stack="false"
    >
      <template v-if="bag" #actions>
        <div
          v-if="secondary.length"
          class="flex rounded-full bg-surface-gray-1 p-0.5"
        >
          <button
            v-for="item in secondary"
            :key="item.label"
            type="button"
            class="press grid size-10 place-items-center rounded-full text-ink-gray-7"
            :aria-label="item.label"
            :title="item.label"
            @click="item.run()"
          >
            <span :class="[item.icon, 'size-5']" aria-hidden="true" />
          </button>
        </div>
      </template>
    </AppBar>

    <div class="mx-auto w-full max-w-3xl flex-1">
      <div
        v-if="loadError"
        role="alert"
        class="mx-4 my-3 space-y-3 rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      >
        <p>{{ loadError }}</p>
        <Button label="Reintentar" @click="load()" />
      </div>
      <div
        v-else-if="!bag"
        role="status"
        aria-label="Cargando bolsa…"
        class="space-y-3 px-4 py-4"
      >
        <div class="h-36 animate-pulse rounded-7 bg-surface-gray-2" />
        <div
          v-for="n in 3"
          :key="n"
          class="h-12 animate-pulse rounded-7 bg-surface-gray-2"
        />
      </div>
      <template v-else>
        <section
          class="mx-4 mt-2 rounded-8 bg-surface-gray-1 p-4"
          data-efectivo-bolsa-hero
        >
          <div class="flex items-start justify-between gap-3">
            <p class="num break-words text-3xl font-semibold text-ink-gray-9">
              {{ money(bag.amount, safe.currency) }}
            </p>
            <StatusChip
              :label="bag.pending || bagState(bag.state).label"
              :tone="bag.pending ? 'neutral' : bagState(bag.state).tone"
            />
          </div>
          <p class="mt-1 text-sm text-ink-gray-6">
            {{ PURPOSE[bag.purpose] || '' }} · {{ safe.title }}
          </p>
          <p
            class="mt-3 flex items-center gap-2 text-base font-medium text-ink-gray-9"
            data-efectivo-holder
          >
            <span
              class="lucide-hand size-5 flex-none text-ink-gray-6"
              aria-hidden="true"
            />
            {{ holderText(bag, people) }}
          </p>
          <!-- A desk takes the next step in the hero; the phone docks it. -->
          <Button
            v-if="isWide && next?.action"
            variant="solid"
            size="lg"
            class="mt-4"
            :icon-left="NEXT_ICON[next.action] || 'lucide-arrow-right'"
            :label="next.label"
            data-efectivo-next
            @click="run(next.action)"
          />
        </section>

        <!-- One stepper: every event, then the next step (lit when it is this
             worker's, else who takes it), then the end its purpose defines. -->
        <ol
          class="mx-4 mt-4"
          aria-label="Por qué manos pasó"
          data-efectivo-pasos
        >
          <li
            v-for="(item, i) in chain"
            :key="i"
            class="relative flex gap-3 pb-4"
            data-paso="hecho"
          >
            <span
              class="absolute bottom-0 left-[11px] top-6 w-0.5 bg-[var(--muelle-outline-variant)]"
              aria-hidden="true"
            />
            <span
              class="grid size-6 flex-none place-items-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]"
              aria-hidden="true"
            >
              <span class="lucide-check size-3.5" />
            </span>
            <div class="min-w-0">
              <p class="text-base text-ink-gray-9">{{ item.text }}</p>
              <p v-if="item.when" class="text-sm text-ink-gray-6">
                {{ item.when }}
              </p>
            </div>
          </li>
          <li
            v-if="next?.action || next?.reason"
            class="relative flex gap-3 pb-4"
            :data-paso="next.action ? 'tuyo' : 'de-otro'"
          >
            <span
              v-if="end"
              class="absolute bottom-0 left-[11px] top-6 w-0.5 border-l-2 border-dashed border-[var(--muelle-outline-variant)]"
              aria-hidden="true"
            />
            <span
              class="grid size-6 flex-none place-items-center rounded-full"
              :class="
                next.action
                  ? 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
                  : 'border-2 border-[var(--muelle-outline)] text-ink-gray-6'
              "
              aria-hidden="true"
            >
              <span
                v-if="next.action"
                :class="[
                  NEXT_ICON[next.action] || 'lucide-arrow-right',
                  'size-3.5',
                ]"
              />
            </span>
            <div class="min-w-0" data-efectivo-guard>
              <p
                class="text-base"
                :class="
                  next.action
                    ? 'font-semibold text-ink-gray-9'
                    : 'text-ink-gray-8'
                "
              >
                {{ next.action ? next.label : next.reason }}
              </p>
              <a
                v-if="next.pos"
                class="text-sm font-medium text-ink-gray-9 underline"
                href="/posapp/cash-custody"
                >Abrir el POS</a
              >
            </div>
          </li>
          <li v-if="end" class="flex gap-3" data-paso="fin">
            <span
              class="size-6 flex-none rounded-full border-2 border-dashed border-[var(--muelle-outline)]"
              aria-hidden="true"
            />
            <p class="text-base text-ink-gray-6">{{ end }}</p>
          </li>
        </ol>

        <!-- The turn its cash came from: whoever opens the bag cold knows which corte it closed. -->
        <!-- The turn its cash came from and its counts, one tonal group. -->
        <ListGroup
          v-if="source || counts.length"
          tag="ul"
          class="mx-4 mt-2"
          aria-label="De qué corte salió y sus conteos"
          data-efectivo-bolsa-turno
        >
          <li v-if="source">
            <ListRow
              :title="source.title"
              :subtitle="source.line"
              :subtitle-lines="2"
              icon="lucide-receipt"
              :to="source.to"
            />
          </li>
          <li
            v-for="c in counts"
            :key="c.name"
            class="flex items-center gap-3 px-4 py-2.5"
          >
            <span
              class="lucide-calculator size-5 flex-none text-ink-gray-6"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <p class="text-base text-ink-gray-9">
                {{ who(c.counted_by, people) }}
              </p>
              <p
                class="truncate text-sm"
                :class="
                  c.state === 'Exception' ? 'text-ink-red-7' : 'text-ink-gray-6'
                "
              >
                {{ countLine(c) }}
              </p>
            </div>
            <span class="num text-base font-semibold text-ink-gray-9">{{
              money(c.amount, safe.currency)
            }}</span>
          </li>
        </ListGroup>

        <section class="mt-4" aria-label="Fotos">
          <div class="flex items-center px-4 pb-2">
            <label
              v-if="canAddPhoto"
              class="press inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
            >
              <span class="lucide-camera size-5" aria-hidden="true" />
              Agregar foto
              <input
                type="file"
                accept="image/*"
                capture="environment"
                class="sr-only"
                @change="addPhoto"
              />
            </label>
          </div>
          <!-- The kit gallery's tile size: never so narrow that a tile's tools spill out. -->
          <div
            v-if="photoTiles.length"
            ref="photoGrid"
            class="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2 px-4 md:grid-cols-[repeat(auto-fill,minmax(8rem,1fr))]"
          >
            <div
              v-for="p in photoTiles"
              :key="p.key"
              class="relative"
              :data-estado="p.state"
            >
              <a v-if="p.href" :href="p.href" target="_blank" rel="noopener">
                <img
                  :src="p.src"
                  alt="Foto de la bolsa"
                  class="aspect-square w-full rounded-6 object-cover"
                  loading="lazy"
                />
              </a>
              <img
                v-else
                :src="p.src"
                alt="Foto de la bolsa"
                class="aspect-square w-full rounded-6 object-cover"
                :class="p.state === 'failed' && 'opacity-40'"
              />
              <span
                v-if="p.state === 'sending'"
                class="ui-inverse pointer-events-none absolute inset-x-1.5 bottom-1.5 rounded-full px-2 py-0.5 text-center text-xs"
                role="status"
                >Subiendo…</span
              >
              <span
                v-else-if="p.state === 'failed'"
                class="absolute inset-x-1.5 bottom-1.5 flex gap-1"
              >
                <button
                  type="button"
                  class="press min-h-8 flex-1 rounded-full bg-surface-base px-2 text-xs font-semibold text-ink-gray-9 shadow-sm"
                  data-efectivo-foto-reintentar
                  @click="retryPhoto(name, p.tile)"
                >
                  Reintentar
                </button>
                <button
                  type="button"
                  class="press grid size-8 flex-none place-items-center rounded-full bg-surface-base text-ink-gray-8 shadow-sm"
                  aria-label="Quitar"
                  title="Quitar"
                  @click="dropPhoto(name, p.tile)"
                >
                  <span class="lucide-x size-4" aria-hidden="true" />
                </button>
              </span>
            </div>
          </div>
          <!-- Under the tiles: a refusal coming or going never moves them. -->
          <p
            v-if="photoRefused"
            ref="refusedLine"
            role="alert"
            class="mx-4 mt-2 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          >
            No se subió la foto: {{ photoRefused }}
          </p>
        </section>
        <div class="h-28 flex-none lg:h-12" aria-hidden="true" />
      </template>
    </div>
    <BottomSheet
      v-model:open="printing"
      title="Imprimir"
      :subtitle="bag ? bag.seal : ''"
      flush
    >
      <ul class="divide-y divide-outline-gray-1">
        <li>
          <ListRow
            title="Hoja de entrega"
            subtitle="El conteo, quién la tuvo y espacio para firmas"
            icon="lucide-file-text"
            @click="print('slip')"
          />
        </li>
        <li>
          <ListRow
            title="Etiqueta de la bolsa"
            subtitle="Sello, importe y para qué es; va pegada a la bolsa"
            icon="lucide-tag"
            @click="print('label')"
          />
        </li>
      </ul>
    </BottomSheet>
    <StepHost :step="step" :take="take" @close="close" />
    <!-- The next step is the page's one action: docked with its word on a
         phone, the hero's filled button on a desk. -->
    <Fab
      v-if="bag && next?.action && !isWide"
      dock="extended"
      :label="next.label"
      :icon="NEXT_ICON[next.action] || 'lucide-arrow-right'"
      data-efectivo-next
      @click="run(next.action)"
    />
  </div>
</template>
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Fab,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import StepHost from '@/components/efectivo/StepHost.vue'
import {
  PURPOSE,
  PURPOSE_END,
  bagRead,
  bagState,
  bagStep,
  errorText,
  holderText,
  listPhotos,
  money,
  printEvidence,
  shiftSource,
  who,
} from '@/components/efectivo/efectivo'
import {
  bagTiles,
  dropPhoto,
  pickedPhoto,
  retryPhoto,
  sendPhoto,
  showingBag,
} from '@/components/efectivo/fotos'
import {
  custodyWrites,
  markedBag,
  ownEcho,
  useCustodySteps,
} from '@/components/efectivo/alToque'
import {
  confirmDeposit,
  dispatchBag,
  returnFromBank,
  reviewCount,
  sendOffsite,
  unpackBag,
  verifyBag,
} from '@/components/efectivo/steps'
import { isWide } from '@/composables/breakpoint'
import { sessionUser, useLiveList } from '@/composables/liveList'
import { shellBoot } from '@/composables/muelleShell'
import { formatDateTime } from '@/utils/display'
import { scrollWithin } from '@/utils/scrollWithin'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'

const props = defineProps({ name: { type: String, required: true } })
const data = ref(null)
const loadError = ref('')
// A step answers at the tap: the hero wears what the worker asked until the bag is read again.
const { step, marks, close, take, painted } = useCustodySteps({
  settle: () => load(),
  settleMs: 0,
  me: () => data.value?.me || '',
})
const photos = ref({ photos: [], can_upload: false })
const printing = ref(false)

const bag = computed(() => markedBag(data.value?.bag || null, marks.values()))
const safe = computed(() => data.value?.safe || { can: {} })
const people = computed(() => data.value?.people || {})
const counts = computed(() => data.value?.counts || [])
/** The bag's turn; the whole turn opens in Documentos when that module is on. */
const sourceOf = (extra = {}) =>
  shiftSource(bag.value?.shift, people.value, {
    currency: safe.value.currency,
    link: moduleEnabled(shellBoot.value, 'documentos'),
    ...extra,
  })
const source = computed(() => sourceOf())

const next = computed(() => {
  if (bag.value?.pending) return null
  const found = bagStep(bag.value, safe.value, data.value?.me)
  if (
    found?.reason &&
    bag.value?.purpose === 'Float' &&
    bag.value?.state === 'Available'
  )
    return { ...found, pos: true }
  return found
})

const NEXT_ICON = Object.freeze({
  verify: 'lucide-badge-check',
  dispatch: 'lucide-truck',
  confirm_bank: 'lucide-landmark',
  review: 'lucide-scale',
})
// The end of the bag's road, when its purpose defines one and it is not there yet.
const DONE = ['Deposited', 'Issued', 'Unpacked', 'Transferred']
const end = computed(() =>
  bag.value && !DONE.includes(bag.value.state)
    ? PURPOSE_END[bag.value.purpose] || ''
    : '',
)

const secondary = computed(() => {
  const b = bag.value
  // a step on its way: only printing until the bag is read again
  const can = b?.pending ? {} : safe.value.can || {}
  const out = []
  if (b?.state === 'In Transit' && (can.dispatch || can.confirm_bank))
    out.push({
      label: 'Regresó sin depositar',
      icon: 'lucide-undo-2',
      run: () => run('return_bank'),
    })
  if (b?.state === 'Available' && can.unpack)
    out.push({
      label: 'Abrir la bolsa',
      icon: 'lucide-package-open',
      run: () => run('unpack'),
    })
  // A custodian without an off-site ledger still finds the step, and reads why.
  if (
    ['Available', 'Unverified'].includes(b?.state) &&
    (can.transfer_safe ||
      (!b.pending && safe.value.can_manage && safe.value.transfer_blocker))
  )
    out.push({
      label: 'Sacar de la tienda',
      icon: 'lucide-truck',
      run: () => run('transfer_safe'),
    })
  if (b)
    out.push({
      label: 'Imprimir',
      icon: 'lucide-printer',
      run: () => (printing.value = true),
    })
  return out
})

const chain = computed(() => {
  const b = bag.value
  if (!b) return []
  const out = []
  const name = (u) => who(u, people.value)
  for (const e of data.value?.events || []) {
    const text = {
      prepare: `La selló ${name(e.actor)}`,
      drop: `${name(e.actor)} la dejó en la caja fuerte al cerrar su caja`,
      verify: `${name(e.actor)} la contó`,
      receive: `${name(e.actor)} la recibió en su caja`,
      dispatch: `${name(e.actor)} salió con ella al banco`,
      confirm_bank: `Depositada · registró la ficha ${name(e.actor)}`,
      return_bank: `Regresó del banco sin depositar · ${name(e.actor)}`,
      unpack: `${name(e.actor)} la abrió y el efectivo quedó suelto`,
      review: `${name(e.actor)} resolvió la diferencia`,
      transfer_safe: `${name(e.actor)} la envió completa fuera de la tienda`,
    }[e.action]
    if (text) out.push({ text, when: formatDateTime(e.creation) })
  }
  if (!out.length)
    out.push({ text: `La selló ${name(b.prepared_by)}`, when: '' })
  return out
})

function countLine(c) {
  if (c.state === 'Exception') {
    const d = Number(c.difference) || 0
    return d
      ? `No cuadró: ${d < 0 ? 'faltan' : 'sobran'} ${money(Math.abs(d), safe.value.currency)}`
      : 'No cuadró'
  }
  if (c.state === 'Reviewed')
    return `Diferencia resuelta por ${who(c.reviewed_by, people.value)}`
  return `Cuadró · ${formatDateTime(c.creation)}`
}

function run(action) {
  const b = bag.value
  const s = safe.value
  const p = people.value
  const builders = {
    verify: () => verifyBag(b, s, p),
    dispatch: () => dispatchBag(b, s, p, data.value?.me),
    confirm_bank: () => confirmDeposit(b, s, p),
    return_bank: () => returnFromBank(b, s, p),
    unpack: () => unpackBag(b, s),
    transfer_safe: () => sendOffsite(b, s, p),
    review: () => {
      const open = [...counts.value]
        .reverse()
        .find((c) => c.state === 'Exception')
      return open
        ? reviewCount(
            open,
            s,
            p,
            sourceOf({ note: open.note, noteBy: open.counted_by }),
          )
        : null
    },
  }
  step.value = builders[action]?.() || null
}

async function print(layout) {
  printing.value = false
  try {
    await printEvidence('POS Cash Bag', props.name, layout)
  } catch (error) {
    toast.error(errorText(error))
  }
}

async function loadPhotos() {
  try {
    photos.value = await listPhotos('POS Cash Bag', props.name)
  } catch {
    photos.value = { photos: [], can_upload: false }
  }
}
// The bag's photos as read, then what this tab sent since: on its way, refused, or saved
// (the server's answer) and not yet in a read. A sent photo keeps its copy on the device.
const photoTiles = computed(() => {
  const sent = bagTiles(props.name)
  const listed = photos.value.photos || []
  // A sent photo's row: the server's answer, or a read that lists its bytes before the answer came.
  const rowOf = (t) =>
    t.row?.name ||
    (t.state === 'sending' &&
      t.digest &&
      listed.find((p) => (p.file_name || '').includes(t.digest))?.name) ||
    ''
  const byRow = new Map(sent.map((t) => [rowOf(t), t]).filter(([row]) => row))
  const known = new Set(listed.map((p) => p.name))
  return [
    ...listed.map((p) => ({
      key: byRow.get(p.name)?.key || p.name,
      src: byRow.get(p.name)?.local || p.file_url,
      href: p.file_url,
      state: 'saved',
    })),
    ...sent
      .filter((t) => !known.has(rowOf(t)))
      .map((t) => ({
        key: t.key,
        src: t.local,
        href: t.row?.file_url || '',
        state: t.state,
        tile: t,
      })),
  ]
})
const canAddPhoto = computed(
  () =>
    photos.value.can_upload &&
    photoTiles.value.filter((p) => p.state !== 'failed').length <
      (photos.value.max_photos ?? Infinity),
)
const photoRefused = computed(
  () =>
    photoTiles.value.filter((p) => p.state === 'failed').at(-1)?.tile.error ||
    '',
)
watch(
  () => props.name,
  (name, _was, onCleanup) => onCleanup(showingBag(name)),
  { immediate: true },
)
// The page scrolls inside itself and ends above the dock: what a photo changed is brought into
// that scroller, and only as far as it takes.
const photoGrid = ref(null)
const refusedLine = ref(null)
function reveal(find) {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  nextTick(() => {
    const el = find()
    if (el)
      scrollWithin(el, {
        block: 'nearest',
        behavior: still ? 'auto' : 'smooth',
      })
  })
}
function addPhoto(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  sendPhoto(props.name, pickedPhoto(file), { seal: bag.value?.seal || '' })
  // its «Subiendo…» in sight
  reveal(() => photoGrid.value?.lastElementChild)
}
// A photo refused now: its reason, under the tiles, in sight.
watch(
  () => photoTiles.value.filter((p) => p.state === 'failed').length,
  (now, was) => now > was && reveal(() => refusedLine.value),
)

let sequence = 0
async function load() {
  const mine = ++sequence
  const from = custodyWrites.readFrom()
  loadError.value = ''
  try {
    const result = await bagRead(props.name)
    if (mine !== sequence) return
    data.value = result
    painted(from)
  } catch (error) {
    if (mine === sequence) loadError.value = errorText(error)
  }
  loadPhotos()
}
watch(() => props.name, load, { immediate: true })
useLiveList(['POS Cash Bag', 'POS Cash Count'], load, {
  // This tab's own steps come back through the read after them.
  me: () => (ownEcho() ? sessionUser() : ''),
})
</script>
