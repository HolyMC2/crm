<template>
  <!-- «Recibido»: what «Compartir › Muelle» brought in from WhatsApp or the
       gallery, and where it goes, the likely place picked. What came in waits
       on this device (utils/recibido.js); each place is its own app's call. -->
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-recibido>
    <div class="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
      <div
        class="mx-auto w-full max-w-2xl space-y-4 px-4 pb-28 pt-1 sm:px-6 sm:pt-6"
      >
        <h1
          v-if="!phone"
          class="title-face text-3xl font-semibold text-ink-gray-9"
        >
          {{ __('Received', null, 'Recibido') }}
        </h1>

        <p
          v-if="lostWords"
          role="alert"
          class="rounded-7 bg-surface-amber-1 px-4 py-3 text-base text-ink-amber-9"
          data-recibido-perdido
        >
          {{ lostWords }}
        </p>

        <EmptyState
          v-if="loading"
          state="loading"
          :title="__('Opening what came in…', null, 'Recibido')"
        />

        <template v-else-if="done">
          <section
            class="flex flex-col items-center gap-2 rounded-7 bg-[var(--muelle-surface-container-low)] px-4 py-8 text-center"
            aria-live="polite"
            data-recibido-listo
          >
            <span
              class="lucide-circle-check size-10 text-ink-green-7"
              aria-hidden="true"
            />
            <p class="title-face text-xl font-semibold text-ink-gray-9">
              {{ done.words }}
            </p>
            <div class="mt-2 flex flex-wrap justify-center gap-2">
              <Button
                v-if="done.href || done.to"
                class="min-h-11"
                :label="done.open"
                data-recibido-abrir
                @click="openPlaced"
              />
              <Button
                v-if="current"
                class="min-h-11"
                variant="solid"
                :label="__('Continue with what is left', null, 'Recibido')"
                data-recibido-seguir
                @click="done = null"
              />
            </div>
          </section>
        </template>

        <EmptyState
          v-else-if="!current"
          :title="__('Nothing is waiting for a place', null, 'Recibido')"
          :message="emptyWords"
          data-recibido-vacio
        />

        <template v-else>
          <!-- What came in; on a phone it makes room while a search is on -->
          <section
            v-show="!searching"
            class="space-y-2"
            :aria-label="__('What came in', null, 'Recibido')"
          >
            <template
              v-if="pictures.length === 1 && current.files.length === 1"
            >
              <video
                v-if="isVideo(pictures[0].file)"
                :src="pictures[0].url"
                :aria-label="pictures[0].file.name"
                class="max-h-52 w-full rounded-7 bg-surface-gray-1"
                controls
                playsinline
                preload="metadata"
                data-recibido-video
              />
              <img
                v-else
                :src="pictures[0].url"
                :alt="pictures[0].file.name"
                class="max-h-52 w-full rounded-7 bg-surface-gray-1 object-contain"
                data-recibido-foto
              />
            </template>
            <ul
              v-else-if="pictures.length"
              class="grid grid-cols-4 gap-2 sm:grid-cols-6"
            >
              <li v-for="{ file, url } in pictures" :key="url">
                <button
                  type="button"
                  class="press relative block aspect-square w-full overflow-hidden rounded-6 bg-surface-gray-2"
                  :aria-pressed="String(chosen.includes(file))"
                  :aria-label="file.name"
                  data-recibido-foto
                  @click="toggle(file)"
                >
                  <video
                    v-if="isVideo(file)"
                    :src="url"
                    class="size-full object-cover"
                    :class="chosen.includes(file) ? '' : 'opacity-40'"
                    muted
                    playsinline
                    preload="metadata"
                    tabindex="-1"
                  />
                  <img
                    v-else
                    :src="url"
                    alt=""
                    class="size-full object-cover"
                    :class="chosen.includes(file) ? '' : 'opacity-40'"
                  />
                  <span
                    v-if="isVideo(file)"
                    class="ui-inverse absolute bottom-1 left-1 flex size-6 items-center justify-center rounded-full"
                    aria-hidden="true"
                    ><span class="lucide-video size-4"
                  /></span>
                  <span
                    v-if="chosen.includes(file)"
                    class="ui-inverse absolute right-1 top-1 flex size-6 items-center justify-center rounded-full"
                    aria-hidden="true"
                    ><span class="lucide-check size-4"
                  /></span>
                </button>
              </li>
            </ul>
            <ListGroup v-if="papers.length" tag="ul">
              <li v-for="file in papers" :key="file.name + file.size">
                <ListRow
                  icon="lucide-file-text"
                  :title="file.name"
                  :subtitle="formatBytes(file.size)"
                  data-recibido-papel
                />
              </li>
            </ListGroup>
            <p
              v-if="current.text"
              class="line-clamp-6 whitespace-pre-line break-words rounded-7 bg-[var(--muelle-surface-container-low)] px-4 py-3 text-base text-ink-gray-9"
              data-recibido-texto
            >
              {{ current.text }}
            </p>
            <p
              v-if="reading || guessWords"
              class="flex min-h-6 items-center gap-2 text-base text-ink-gray-8"
              aria-live="polite"
              data-recibido-lectura
            >
              <span
                v-if="reading"
                class="lucide-loader-circle size-4 flex-none animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              {{ reading ? __('Reading it…', null, 'Recibido') : guessWords }}
            </p>
            <p
              v-for="(no, index) in current.refused"
              :key="index"
              class="text-sm text-ink-amber-9"
              data-recibido-rechazado
            >
              {{ refusedWords(no) }}
            </p>
          </section>

          <!-- Where it goes -->
          <section
            v-if="current.files.length || current.text"
            class="space-y-3"
          >
            <div
              v-if="!settled"
              class="h-11 animate-pulse rounded-6 bg-surface-gray-2"
              aria-busy="true"
            />
            <p
              v-else-if="!places.length"
              class="text-base text-ink-gray-8"
              data-recibido-sin-lugar
            >
              {{
                __(
                  'Your account opens no place for this. Ask whoever manages Muelle at your shop.',
                  null,
                  'Recibido',
                )
              }}
            </p>
            <ChipGroup
              v-else
              v-show="!searching"
              :model-value="place"
              :options="places"
              :allow-empty="false"
              :label="__('Where does it go?', null, 'Recibido')"
              testid="recibido-lugar"
              data-recibido-lugares
              @update:model-value="choose"
            />
            <ChipGroup
              v-if="newPost && branches.length > 1"
              v-show="!searching"
              v-model="branch"
              :options="branches"
              :allow-empty="false"
              :label="__('Branch', null, 'Recibido')"
              testid="recibido-sucursal"
              data-recibido-sucursal
            />
            <template v-if="finder">
              <!-- With a record picked the phone's bar is for the button and its
                   words; a second tap on the row brings the search back. -->
              <SearchPanel
                v-if="!target || !phone"
                v-model:query="query"
                v-model:open="searchOpen"
                class="-mx-3.5"
                :placeholder="searchWords"
                :label="searchWords"
              />
              <p
                v-if="findProblem"
                role="alert"
                class="text-base text-ink-red-7"
              >
                {{ findProblem }}
              </p>
              <EmptyState
                v-else-if="finding && !rows.length"
                state="loading"
                :title="__('Searching…', null, 'Recibido')"
              />
              <EmptyState
                v-else-if="!rows.length"
                :title="
                  query
                    ? __('Nothing by that name', null, 'Recibido')
                    : __('Nothing to choose from yet', null, 'Recibido')
                "
              />
              <ListGroup v-else tag="ul" data-recibido-registros>
                <li v-for="row in rows" :key="row.doctype + row.name">
                  <ListRow
                    :title="row.title"
                    :subtitle="row.detail"
                    :icon="row.icon"
                    :selected="target?.name === row.name"
                    :data-recibido-registro="row.name || 'nueva'"
                    @click="pick(row)"
                  >
                    <template v-if="row.thumb" #leading>
                      <img
                        :src="row.thumb"
                        alt=""
                        class="-my-1 size-10 flex-none rounded-4 bg-surface-gray-4 object-cover"
                        loading="lazy"
                      />
                    </template>
                  </ListRow>
                </li>
              </ListGroup>
            </template>
          </section>
          <p
            v-if="problem"
            ref="problemLine"
            role="alert"
            class="text-base text-ink-red-7"
            data-recibido-problema
          >
            {{ problem }}
          </p>
          <div v-if="takers.length" class="flex flex-wrap gap-2">
            <button
              v-for="{ value, label } in takers"
              :key="value"
              type="button"
              class="press min-h-11 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-base font-medium text-[var(--muelle-on-secondary-container)]"
              data-recibido-en-otra
              @click="put(value)"
            >
              {{ __('Publicarlo en {0}', [label]) }}
            </button>
          </div>

          <!-- Other shares that wait -->
          <ListGroup v-if="others.length" tag="ul" data-recibido-esperan>
            <li
              v-for="share in others"
              :key="share.id"
              class="flex items-center"
            >
              <ListRow
                class="min-w-0 flex-1"
                icon="lucide-inbox"
                :title="shareWords(share)"
                :subtitle="timeWords(share.at)"
                @click="show(share)"
              />
            </li>
          </ListGroup>
          <button
            type="button"
            class="press min-h-11 rounded-full px-3 text-base"
            :class="dropping ? 'text-ink-red-7' : 'text-ink-gray-7'"
            data-recibido-descartar
            @click="drop"
          >
            {{
              dropping
                ? __('Delete it from this phone', null, 'Recibido')
                : __('Do not save it', null, 'Recibido')
            }}
          </button>
        </template>

        <!-- What went to Redes from this phone, for whoever turned back -->
        <ListGroup v-if="!loading && going.length" tag="ul" data-recibido-van>
          <li v-for="share in going" :key="share.id">
            <ListRow
              icon="lucide-images"
              :title="share.post.title"
              :subtitle="
                share.kept
                  ? __('Not saved yet', null, 'Recibido')
                  : share.clip
                    ? __('Its video is going up', null, 'Recibido')
                    : __('Draft in Redes', null, 'Recibido')
              "
              @click="openPost(share.post.name)"
            />
          </li>
        </ListGroup>
      </div>
    </div>
    <Fab
      v-if="ready"
      :label="busy && stepWords ? stepWords : actionWords"
      :icon="busy ? 'lucide-loader-circle' : 'lucide-check'"
      dock="extended"
      :aria-busy="String(busy)"
      data-recibido-guardar
      @click="put()"
    />
    <RevisarTransferenciaSheet
      v-if="receipt"
      v-model:open="receiptOpen"
      :file="receipt"
      :company="company"
      @revisada="onChecked"
      @update:open="onReceiptClosed"
    />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import {
  ChipGroup,
  EmptyState,
  Fab,
  ListGroup,
  ListRow,
  SearchPanel,
} from '@/components/ui'
import { loadAssistantStatus } from '@/components/assistant/assistantDoor'
import { FINDERS } from '@/components/recibido/buscar'
import {
  filesFor,
  likelyPlace,
  noteOnContact,
  placesFor,
  readPaper,
  toArchivos,
  toChat,
  toContact,
  toOrder,
  worthReading,
} from '@/components/recibido/lugares'
import { dropClips, loadRedes, toPost } from '@/components/recibido/publicacion'
import { discardScan } from '@/components/captura/scanApi'
import { transferenciasApi } from '@/components/dinero/transferencias'
import { isMobile as phone } from '@/composables/breakpoint'
import { sessionUser } from '@/composables/liveList'
import { shellBoot } from '@/composables/muelleShell'
import { installedSiblings } from '@/composables/siblingApps'
import { formatBytes } from '@/composables/useArchivos'
import { capturaBoot, loadCapturaBoot } from '@/composables/useCaptura'
import { isAppleMobile } from '@/utils/avisosEquipo'
import { addonAvailable, loadCapabilities } from '@/utils/crmCapabilities'
import { errorText } from '@/utils/errorText'
import {
  asFile,
  claim,
  forget,
  isImage,
  isVideo,
  mine,
  note,
  placed,
  posted,
  posts,
} from '@/utils/recibido'
import { tallerOrderHref } from '@/utils/repairOrders'
import { scrollWithin } from '@/utils/scrollWithin'
import { sourceRoute } from '@/utils/shellRoutes'
import { tenantCurrency, tenantLocale } from '@/utils/tenantFormat'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'

const RevisarTransferenciaSheet = defineAsyncComponent(
  () => import('@/components/dinero/RevisarTransferenciaSheet.vue'),
)
const SETTLE_MS = 6000
const READ_MS = 10000
const BRANCH_KEY = 'recibido:sucursal'

const route = useRoute()
const router = useRouter()
const user = sessionUser()

const loading = ref(true)
const lost = ref('')
const shares = shallowRef([])
const current = shallowRef(null)
const chosen = shallowRef([])
const pictures = shallowRef([])
const done = shallowRef(null)
const problem = ref('')
const problemLine = ref(null)
// The networks that take a clip the usual ones refused.
const takers = ref([])
const busy = ref(false)
const dropping = ref(false)

// What this business has and this person may do; a place that cannot say so in
// time is not offered.
const can = reactive({})
const settled = ref(false)
const place = ref('')
let touched = false

const reading = ref(false)
const guess = shallowRef(null)

const query = ref('')
const searchOpen = ref(false)
// The keyboard leaves half the screen: the names found take it.
const searching = computed(() => phone.value && searchOpen.value)
const rows = shallowRef([])
const target = shallowRef(null)
const finding = ref(false)
const findProblem = ref('')

// Redes: its branches, the one a new post is for, and what already went there.
const redes = shallowRef(null)
const branch = ref('')
const going = shallowRef([])
const stepWords = ref('')
const branches = computed(() =>
  (redes.value?.shops || []).map(({ name, shop_name }) => ({
    value: name,
    label: shop_name,
  })),
)
const newPost = computed(
  () => place.value === 'publicacion' && target.value?.name === '',
)

const receipt = shallowRef(null)
const receiptOpen = ref(false)
let checked = null

const papers = computed(
  () =>
    current.value?.files.filter((file) => !isImage(file) && !isVideo(file)) ||
    [],
)
const others = computed(() =>
  shares.value.filter((share) => share.id !== current.value?.id),
)
const places = computed(() =>
  current.value && settled.value ? placesFor(current.value, can) : [],
)
const finder = computed(() => FINDERS[place.value])
// Of the chosen files, the ones that go to this place, in the order they came.
const goes = computed(() => filesFor(place.value, chosen.value))
const company = computed(
  () =>
    capturaBoot.value?.default_company ||
    capturaBoot.value?.companies?.[0] ||
    '',
)

const lostWords = computed(
  () =>
    ({
      gone: __(
        'That is no longer here. Share it to Muelle again.',
        null,
        'Recibido',
      ),
      other: __(
        'Another person shared that on this phone, so it was deleted. Share it again from your session.',
        null,
        'Recibido',
      ),
      leer: __(
        'The phone could not hand it over. Share it to Muelle again.',
        null,
        'Recibido',
      ),
      espacio: __(
        'This phone has no room left to keep it. Free some space and share it again.',
        null,
        'Recibido',
      ),
    })[lost.value] || '',
)
const emptyWords = computed(() =>
  isAppleMobile()
    ? ''
    : __(
        'With Muelle installed on an Android phone, choose it when you share a photo, a video, a PDF or a text.',
        null,
        'Recibido',
      ),
)
const refusedWords = ({ name, why }) =>
  ({
    kind: __(
      '«{0}» is not a photo, a video, a PDF or an XML, so it did not come in.',
      [name],
      'Recibido',
    ),
    big: __('«{0}» is too heavy, so it did not come in.', [name], 'Recibido'),
    empty: __('«{0}» came empty.', [name], 'Recibido'),
    many: __('«{0}» did not come in: ten files at a time.', [name], 'Recibido'),
  })[why]
const guessWords = computed(() => {
  const said = guess.value
  if (!said?.label) return ''
  const total =
    said.total &&
    new Intl.NumberFormat(tenantLocale(), {
      style: 'currency',
      currency: said.currency || tenantCurrency(),
    }).format(said.total)
  return [said.label, total, said.party].filter(Boolean).join(', ')
})
const searchWords = computed(
  () =>
    ({
      orden: __('Search an order or a customer', null, 'Recibido'),
      chat: __('Search a chat', null, 'Recibido'),
      contacto: __('Search a contact', null, 'Recibido'),
      publicacion: __('Search a draft', null, 'Recibido'),
    })[place.value] || '',
)
const actionWords = computed(
  () =>
    ({
      orden: __('Save', null, 'Recibido'),
      contacto: __('Save', null, 'Recibido'),
      chat: __('Take it to the chat', null, 'Recibido'),
      pago: __('Check the payment', null, 'Recibido'),
      gasto: __('Record it', null, 'Recibido'),
      archivos: __('Save', null, 'Recibido'),
      asistente: __('Ask', null, 'Recibido'),
      publicacion: newPost.value
        ? __('Create the post', null, 'Recibido')
        : __('Add to the draft', null, 'Recibido'),
    })[place.value] || '',
)
function shareWords(share) {
  const count = share.files.length
  if (!count) return share.text.split('\n')[0].slice(0, 60)
  return count === 1
    ? share.files[0].name
    : __('{0} files', [count], 'Recibido')
}
const timeWords = (at) =>
  new Date(at).toLocaleTimeString(tenantLocale(), {
    hour: 'numeric',
    minute: '2-digit',
  })

const ready = computed(
  () =>
    !loading.value &&
    !done.value &&
    current.value &&
    place.value &&
    (goes.value.length || !current.value.files.length) &&
    (!finder.value || target.value) &&
    (!newPost.value || branch.value),
)

// What the person had chosen here, for when they come back to it.
let desk = ''
let back = null
function keepDesk() {
  const share = current.value
  if (!share || !place.value) return
  const picked = share.files.flatMap((file, index) =>
    chosen.value.includes(file) ? [index] : [],
  )
  const now = {
    place: touched ? place.value : '',
    picked,
    target: target.value?.name ?? null,
    query: query.value,
    branch: branch.value,
  }
  if (JSON.stringify(now) === desk) return
  desk = JSON.stringify(now)
  note(share.id, { desk: now }).catch(() => {})
}
watch([place, chosen, target, query, branch], () => nextTick(keepDesk))

// Under a long list of drafts what went wrong would be out of sight.
watch(problemLine, (line) => line && scrollWithin(line, { block: 'center' }), {
  flush: 'post',
})
watch([place, target, branch, chosen], () => (takers.value = []))

function show(share) {
  for (const { url } of pictures.value) URL.revokeObjectURL(url)
  dropScan()
  current.value = share || null
  back = share?.desk || null
  desk = JSON.stringify(back)
  pictures.value = (share?.files || [])
    .filter((file) => isImage(file) || isVideo(file))
    .map((file) => ({ file, url: URL.createObjectURL(file.blob) }))
  chosen.value = (share?.files || []).filter(
    (_, index) => !back?.picked?.length || back.picked.includes(index),
  )
  problem.value = ''
  dropping.value = false
  target.value = null
  query.value = ''
  place.value = ''
  touched = false
  if (share) read()
}

function toggle(file) {
  const next = current.value.files.filter(
    (one) => chosen.value.includes(one) !== (one === file),
  )
  // nothing picked would leave a button that does nothing
  if (next.length) chosen.value = next
}

async function drop() {
  if (!dropping.value) return (dropping.value = true)
  const { id } = current.value
  await forget(id)
  shares.value = shares.value.filter((share) => share.id !== id)
  show(shares.value[0])
}

async function read() {
  const share = current.value
  guess.value = null
  if (!share || !settled.value) return
  if (back?.place && places.value.some(({ value }) => value === back.place)) {
    touched = true
    query.value = back.query || ''
    branch.value = back.branch || branch.value
    place.value = back.place
  }
  const papersRead = can.gasto || can.contacto || can.pago
  if (worthReading(share) && papersRead) {
    reading.value = true
    // A slow reader still says what it is, but the place it finds then is not
    // moved to: a button that changes under the thumb is worse than one more tap.
    const slow = setTimeout(
      () => current.value === share && propose({}),
      READ_MS,
    )
    let answer = {}
    try {
      answer = (await readPaper(share.files)) || {}
    } catch {
      // The person says where it goes; the place's own call explains itself.
    }
    clearTimeout(slow)
    if (current.value !== share) {
      if (answer.staged) discardScan(answer.file)
      return
    }
    guess.value = answer
    reading.value = false
    propose(answer)
  } else propose({})
}

function propose(said) {
  if (touched || place.value || !current.value) return
  place.value = likelyPlace(current.value, places.value, said)
}

function choose(key) {
  if (!key) return
  touched = true
  if (key === place.value) return
  place.value = key
  target.value = null
  query.value = ''
  problem.value = ''
}

/** The reader's private copy on the server goes when it was not used. */
function dropScan() {
  if (guess.value?.staged && guess.value.file) discardScan(guess.value.file)
  guess.value = null
  reading.value = false
}

const inTime = (work) =>
  Promise.race([
    Promise.resolve()
      .then(work)
      .catch(() => false),
    new Promise((resolve) => setTimeout(() => resolve(false), SETTLE_MS)),
  ])

async function learn() {
  const boot = shellBoot.value
  const checks = {
    archivos: () => moduleEnabled(boot, 'archivos'),
    gasto: async () => {
      await loadCapturaBoot()
      return Object.values(capturaBoot.value?.targets || {}).some(Boolean)
    },
    contacto: async () => {
      await loadCapturaBoot()
      return Boolean(capturaBoot.value?.records?.Contact)
    },
    pago: async () => {
      const setup = await transferenciasApi('inicio')
      return Boolean(setup?.activo && setup.cuentas?.length)
    },
    chat: async () => {
      await loadCapabilities()
      return Boolean(addonAvailable.value && boot?.sales_access)
    },
    publicacion: async () => {
      await loadCapabilities()
      if (!addonAvailable.value || !boot?.sales_access) return false
      redes.value = await loadRedes({ fresh: true })
      const names = redes.value.shops.map(({ name }) => name)
      const last = lastBranch()
      if (names.length === 1) [branch.value] = names
      else if (names.includes(last)) branch.value = last
      return names.length > 0
    },
    asistente: async () => {
      const status = await loadAssistantStatus()
      return Boolean(
        status?.enabled && (status.can_attach || !current.value?.files.length),
      )
    },
    orden: async () => {
      if (!installedSiblings().some(({ key }) => key === 'taller')) return false
      const [last] = await FINDERS.orden()
      if (!last) return false
      const answer = await call('frappe.client.has_permission', {
        doctype: 'Repair Order',
        docname: last.name,
        perm_type: 'write',
      })
      return Boolean(answer?.has_permission)
    },
  }
  await Promise.all(
    Object.entries(checks).map(async ([key, check]) => {
      can[key] = await inTime(check)
    }),
  )
  settled.value = true
  read()
}

function pick(row) {
  searchOpen.value = false
  target.value = target.value?.name === row.name ? null : row
}

// The branch this phone posted for last; with several and none yet, the person says.
function lastBranch() {
  try {
    return localStorage.getItem(BRANCH_KEY) || ''
  } catch {
    return ''
  }
}

// A new list picks for the person what they had, or the new post.
let arrives = false
function pickArriving(found) {
  if (!arrives) return
  arrives = false
  const had = back?.place === place.value ? back.target : undefined
  back = null
  const row = found.find(({ name }) => name === (had ?? ''))
  if (row && had !== null) target.value = row
}

let finds = 0
let wait = null
async function find() {
  const search = finder.value
  if (!search) return
  const mark = ++finds
  finding.value = true
  findProblem.value = ''
  try {
    const found = await search(query.value.trim())
    if (mark !== finds) return
    rows.value = found
    pickArriving(found)
  } catch (error) {
    if (mark === finds) findProblem.value = errorText(error)
  } finally {
    if (mark === finds) finding.value = false
  }
}
watch(place, () => {
  rows.value = []
  arrives = true
  clearTimeout(wait)
  find()
})
watch(query, () => {
  // what was picked may not be among what comes: nothing is saved out of sight
  target.value = null
  clearTimeout(wait)
  wait = setTimeout(find, 250)
})

async function leave({ files = [], text = false } = {}, said) {
  const share = current.value
  const left = await placed(share, { files, text })
  shares.value = left
    ? shares.value.map((one) => (one.id === share.id ? left : one))
    : shares.value.filter((one) => one.id !== share.id)
  show(left || shares.value[0])
  if (said) done.value = said
}

async function put(instead = '') {
  if (busy.value || !ready.value) return
  busy.value = true
  problem.value = ''
  takers.value = []
  try {
    await ACTIONS[place.value](instead)
  } catch (error) {
    takers.value = error.others || []
    problem.value =
      errorText(error) ||
      __('It did not go through. Try again.', null, 'Recibido')
  } finally {
    busy.value = false
    stepWords.value = ''
    if (gone) dropClips()
  }
}

/** Each file on its own, so a retry sends only what did not get there. */
async function each(files, send) {
  const there = []
  try {
    for (const file of files) {
      await send(file)
      there.push(file)
    }
  } catch (error) {
    if (there.length) {
      const words = errorText(error)
      await leave({ files: there })
      throw Object.assign(new Error('partial'), { messages: [words] })
    }
    throw error
  }
}

const ACTIONS = {
  async orden() {
    const order = target.value
    const share = current.value
    const files = goes.value
    await each(files, (file) => toOrder(share, file, order))
    await leave(
      { files },
      {
        words: __('Saved to the order of {0}', [order.title], 'Recibido'),
        open: __('Open the order', null, 'Recibido'),
        href: tallerOrderHref(order.name, __('Received', null, 'Recibido')),
      },
    )
  },
  async contacto() {
    const contact = target.value
    const share = current.value
    const files = goes.value
    await each(files, (file) => toContact(share, file, contact))
    if (share.text) await noteOnContact(share, share.text, contact)
    await leave(
      { files, text: true },
      {
        words: __('Saved to {0}', [contact.title], 'Recibido'),
        open: __('Open the contact', null, 'Recibido'),
        to: sourceRoute(contact.doctype, contact.name),
      },
    )
  },
  async archivos() {
    const files = goes.value
    await each(files, (file) => toArchivos(file, company.value))
    await leave(
      { files },
      {
        words: __('Saved to Archivos', null, 'Recibido'),
        open: __('Open Archivos', null, 'Recibido'),
        to: { name: 'Archivos' },
      },
    )
  },
  async chat() {
    const chat = target.value
    const share = current.value
    const [file] = goes.value
    const draft = {
      text: share.text,
      ...(file ? await toChat(file, chat) : {}),
    }
    const { openChatWith } = await import('@/components/recibido/alChat')
    // The page is gone by the time the composer takes it: only then it is placed.
    openChatWith(router, chat, draft).then((taken) => {
      if (taken) placed(share, { files: file ? [file] : [], text: true })
    })
  },
  async publicacion(instead) {
    const share = current.value
    const files = goes.value
    const to = target.value
    const { name, title, clip } = await toPost(share, files, to, {
      shop: branch.value,
      instead,
      step: (n, all) => {
        if (all > 1)
          stepWords.value = __('Photo {0} of {1}', [n, all], 'Recibido')
      },
    })
    if (!to.name) rememberBranch(branch.value)
    const record = await posted(share, files, { post: { name, title }, clip })
    if (clip)
      import('@/components/recibido/clip').then((m) => m.followClip(record))
    // Whoever went to another page meanwhile stays there.
    if (gone)
      return toast.success(__('It is in «{0}»', [title], 'Recibido'), {
        action: {
          label: __('Open', null, 'Recibido'),
          onClick: () => openPost(name),
        },
      })
    if (await openPost(name)) await reload()
  },
  async asistente() {
    const share = current.value
    const files = goes.value
    const { attachFiles, openAssistant } = await import(
      '@/components/assistant/useAssistant'
    )
    const text = share.text || __('Where should this go?', null, 'Recibido')
    if (!(await openAssistant({ text }))) return
    if (files.length) attachFiles(files.map(asFile))
    await leave({ files, text: true })
  },
  async gasto() {
    const share = current.value
    const files = goes.value
    const scan = guess.value?.file ? guess.value : await readPaper(files)
    guess.value = scan
    const { openCamera } = await import('@/components/captura/cameraDoor')
    const out = await openCamera({
      scan,
      picture: files.find(isImage)?.blob,
      title: __('What is it?'),
    })
    if (!out) return
    // The capture has the paper now.
    guess.value = null
    if (current.value === share) await leave({ files })
    else await placed(share, { files })
  },
  async pago() {
    checked = null
    receipt.value = asFile(goes.value[0])
    receiptOpen.value = true
  },
}

function onChecked(check) {
  if (check?.name) checked = check
}
async function onReceiptClosed(open) {
  if (open) return
  receipt.value = null
  if (!checked) return
  await leave(
    { files: [goes.value[0]] },
    {
      words: __('The payment is being checked', null, 'Recibido'),
      open: __('Open Transferencias', null, 'Recibido'),
      to: `/bancos/transferencias?d=${encodeURIComponent(checked.name)}`,
    },
  )
}

// The door every notice of a publication uses: Redes opens its composer on it.
const openPost = (name) =>
  router.push({ name: 'Social', query: { post: name } })

function rememberBranch(name) {
  try {
    localStorage.setItem(BRANCH_KEY, name)
  } catch {
    // Without storage the person says it again next time.
  }
}

function openPlaced() {
  const { href, to } = done.value
  if (href) window.location.assign(href)
  else router.push(to)
}

async function reload(first) {
  shares.value = await mine(user)
  going.value = await posts(user)
  show(first || shares.value[0])
}

let gone = false
onMounted(async () => {
  const key = typeof route.query.c === 'string' ? route.query.c : ''
  try {
    if (typeof route.query.falla === 'string') lost.value = route.query.falla
    const answer = key ? await claim(key, user) : {}
    if (answer.lost) lost.value = answer.lost
    await reload(answer.share)
  } catch {
    lost.value = lost.value || 'leer'
  } finally {
    loading.value = false
  }
  // The key did its work: a reload or a copied address does not carry it.
  if (key || route.query.falla) router.replace({ name: 'Recibido' })
  learn()
})
onBeforeUnmount(() => {
  gone = true
  clearTimeout(wait)
  if (!busy.value) dropClips()
  for (const { url } of pictures.value) URL.revokeObjectURL(url)
  dropScan()
})
</script>
