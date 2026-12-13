<template>
  <!-- «Importar de Intercom o Freshdesk»: the shop's customers and what was
       said with them in the service it used before. Pick where the file comes
       from and the file, see what it holds, import. The same file a second
       time adds nothing; nothing is sent to anybody. -->
  <div class="flex min-h-0 min-w-0 flex-1 flex-col" data-historial>
    <AppBar
      v-if="phone"
      :back="{ name: 'Contactos' }"
      back-label="Contactos"
      context="Contactos"
      :title="title"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-2xl space-y-6 px-4 pb-12 pt-4 sm:px-6">
        <template v-if="!phone">
          <RouterLink
            :to="{ name: 'Contactos' }"
            class="press flex min-h-11 w-fit items-center gap-1 text-sm text-ink-gray-7 hover:text-ink-gray-9"
          >
            <span class="lucide-arrow-left size-4" aria-hidden="true" />
            {{ __('Back to Contactos', null, CTX) }}
          </RouterLink>
          <h1
            class="title-face break-words text-2xl font-semibold text-ink-gray-9 [text-wrap:balance]"
          >
            {{ title }}
          </h1>
        </template>

        <p
          v-if="!options && !loadProblem"
          role="status"
          class="flex items-center gap-2 py-6 text-sm text-ink-gray-6"
        >
          <span
            class="lucide-loader-circle size-4 animate-spin"
            aria-hidden="true"
          />
          {{ __('Loading…', null, CTX) }}
        </p>
        <section
          v-else-if="loadProblem"
          role="alert"
          class="space-y-3 py-6"
          data-historial-error
        >
          <p class="text-base text-ink-gray-8">{{ loadProblem }}</p>
          <button type="button" :class="['press', BTN.tonal]" @click="load">
            {{ __('Retry', null, CTX) }}
          </button>
        </section>
        <section
          v-else-if="!options.allowed"
          role="status"
          class="space-y-2 py-6"
          data-historial-sin-permiso
        >
          <h2 class="text-lg font-semibold">
            {{ __('You cannot import here', null, CTX) }}
          </h2>
          <p class="text-base text-ink-gray-7">{{ options.reason }}</p>
        </section>

        <!-- 3. The import: while it runs, then what it did. -->
        <section v-else-if="current" class="space-y-5" data-historial-estado>
          <div v-if="!current.finished" role="status" class="space-y-3">
            <h2 class="text-lg font-semibold">
              {{ __('Importing «{0}»…', [current.file_name], CTX) }}
            </h2>
            <div class="h-2 overflow-hidden rounded-full bg-surface-gray-3">
              <div
                class="h-full w-1/3 animate-pulse rounded-full bg-surface-gray-7 motion-reduce:animate-none"
              />
            </div>
            <p class="text-sm text-ink-gray-6">
              {{
                __(
                  'You can leave this screen: the import goes on and its result waits here.',
                  null,
                  CTX,
                )
              }}
            </p>
            <button
              type="button"
              :class="['press', BTN.text]"
              data-historial-otro
              @click="reset"
            >
              {{ __('Import another file', null, CTX) }}
            </button>
          </div>
          <template v-else>
            <div class="space-y-1" role="status">
              <h2 class="text-xl font-semibold" data-historial-resumen>
                {{
                  current.status === 'Failed'
                    ? __('The import stopped', null, CTX)
                    : __('Import finished', null, CTX)
                }}
              </h2>
              <p class="text-sm text-ink-gray-6">«{{ current.file_name }}»</p>
            </div>
            <p
              v-if="current.failure"
              role="alert"
              class="text-base text-ink-red-7"
            >
              {{ current.failure }}
            </p>
            <p
              v-else-if="nothingNew(current)"
              class="text-base text-ink-gray-8"
              data-historial-nada-nuevo
            >
              {{
                __(
                  'Nothing new: everything in this file was already in Muelle.',
                  null,
                  CTX,
                )
              }}
            </p>
            <ul
              v-if="doneLines.length"
              class="divide-y divide-outline-gray-1 border-y border-outline-gray-1"
              data-historial-lineas
            >
              <li v-for="line in doneLines" :key="line" class="num py-2.5">
                {{ line }}
              </li>
            </ul>
            <SkippedRows
              :rows="current.skipped_rows"
              :total="current.rows_skipped"
            />
            <ul v-if="current.notes?.length" class="space-y-1">
              <li
                v-for="note in current.notes"
                :key="note"
                class="text-sm text-ink-gray-7"
              >
                {{ note }}
              </li>
            </ul>
            <div class="flex flex-wrap gap-2">
              <button
                type="button"
                :class="['press', BTN.filled]"
                data-historial-otro
                @click="reset"
              >
                {{ __('Import another file', null, CTX) }}
              </button>
              <RouterLink
                :to="{ name: 'Contactos' }"
                :class="['press', BTN.text]"
              >
                {{ __('See contacts', null, CTX) }}
              </RouterLink>
            </div>
          </template>
          <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
            {{ problem }}
          </p>
        </section>

        <!-- 2. The review: what the file holds, before anything is written. -->
        <section v-else-if="review" class="space-y-5" data-historial-revision>
          <div class="flex items-start gap-3">
            <span
              class="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-gray-3"
              aria-hidden="true"
              ><span class="lucide-file-text size-5 text-ink-gray-7"
            /></span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-base font-medium">
                {{ review.file_name }}
              </p>
              <p class="text-sm text-ink-gray-6">{{ review.source }}</p>
            </div>
          </div>
          <ul
            class="divide-y divide-outline-gray-1 border-y border-outline-gray-1"
            data-historial-contenido
          >
            <li v-for="line in holds" :key="line" class="num py-2.5">
              {{ line }}
            </li>
          </ul>
          <ListGroup v-if="review.samples?.length" tag="ul">
            <li
              v-for="(sample, index) in review.samples"
              :key="index"
              class="flex items-baseline gap-3 px-4 py-2.5"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate text-base text-ink-gray-9">{{
                  sample.title || sample.line
                }}</span>
                <span
                  v-if="sample.line && sample.line !== sample.title"
                  class="block truncate text-sm text-[var(--muelle-on-surface-variant)]"
                  >{{ sample.line }}</span
                >
              </span>
              <span
                v-if="sample.messages != null"
                class="num shrink-0 text-sm text-[var(--muelle-on-surface-variant)]"
                >{{ messagesLabel(sample.messages) }}</span
              >
            </li>
          </ListGroup>
          <SkippedRows :rows="review.skipped_rows" :total="review.skipped" />
          <ul v-if="review.notes?.length" class="space-y-1">
            <li
              v-for="note in review.notes"
              :key="note"
              class="text-sm text-ink-gray-7"
            >
              {{ note }}
            </li>
          </ul>
          <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
            {{ problem }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              type="button"
              :class="['press', BTN.filled]"
              :disabled="!!busy || !holds.length"
              data-historial-importar
              @click="start"
            >
              <span
                v-if="busy === 'start'"
                class="lucide-loader-circle size-5 animate-spin"
                aria-hidden="true"
              />
              {{ __('Import', null, CTX) }}
            </button>
            <button
              type="button"
              :class="['press', BTN.text]"
              :disabled="!!busy"
              data-historial-otro
              @click="reset"
            >
              {{ __('Choose another file', null, CTX) }}
            </button>
          </div>
        </section>

        <!-- 1. The start: where it comes from, the file, the earlier imports. -->
        <section v-else class="space-y-6" data-historial-inicio>
          <Segmented
            v-model="source"
            :options="sourceOptions"
            :label="__('Where the file comes from', null, CTX)"
          />
          <div
            class="rounded-7 border border-dashed border-outline-gray-3 p-5 text-center"
            :class="dropping ? 'bg-surface-gray-2' : ''"
            data-historial-soltar
            @dragover.prevent="dropping = true"
            @dragleave="dropping = false"
            @drop.prevent="onDrop"
          >
            <span
              class="lucide-upload mx-auto block size-7 text-ink-gray-6"
              aria-hidden="true"
            />
            <p class="mt-2 text-base font-medium">
              {{
                __(
                  'Your contacts or your conversations from {0}',
                  [source],
                  CTX,
                )
              }}
            </p>
            <p class="num mt-1 text-sm text-ink-gray-6">
              {{
                __(
                  'The file as {0} exports it, up to {1} MB.',
                  [source, options.limit_mb],
                  CTX,
                )
              }}
            </p>
            <label
              :class="[
                'press mt-3 cursor-pointer',
                BTN.filled,
                busy ? 'pointer-events-none opacity-50' : '',
              ]"
            >
              <span
                :class="[
                  busy ? 'lucide-loader-circle animate-spin' : 'lucide-upload',
                  'size-5',
                ]"
                aria-hidden="true"
              />
              {{
                busy === 'upload'
                  ? __('Uploading…', null, CTX)
                  : busy === 'review'
                    ? __('Reading the file…', null, CTX)
                    : __('Choose the file', null, CTX)
              }}
              <input
                type="file"
                class="sr-only"
                :accept="ACCEPT"
                :disabled="!!busy"
                data-historial-archivo
                @change="onPick"
              />
            </label>
          </div>
          <p
            v-if="problem"
            role="alert"
            class="text-sm text-ink-red-7"
            data-historial-problema
          >
            {{ problem }}
          </p>
          <div v-if="recent.length" class="space-y-2" data-historial-anteriores>
            <h2 class="text-base font-medium text-ink-gray-9">
              {{ __('Earlier imports', null, CTX) }}
            </h2>
            <ListGroup tag="ul">
              <li v-for="row in recent" :key="row.name">
                <button
                  type="button"
                  class="state-layer flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left"
                  :data-importacion="row.name"
                  @click="open(row)"
                >
                  <span class="min-w-0 flex-1">
                    <span class="block truncate text-base text-ink-gray-9">{{
                      row.file_name
                    }}</span>
                    <span
                      class="num block truncate text-sm text-[var(--muelle-on-surface-variant)]"
                      >{{ row.source }},
                      {{ formatDateTime(row.started_at) }}</span
                    >
                  </span>
                  <StatusChip
                    :label="importStatus(row).label"
                    :tone="importStatus(row).tone"
                  />
                </button>
              </li>
            </ListGroup>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, h, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { AppBar, ListGroup, Segmented, StatusChip } from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { BTN } from '@/documentos/tools'
import { formatDateTime } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { uploadSheet } from '@/components/importar/importar'
import {
  ACCEPT,
  CTX,
  POLL_MS,
  fileProblem,
  historialApi,
  importStatus,
  messagesLabel,
  nothingNew,
  reviewLines,
  summaryLines,
} from '@/components/importar/historial'

const title = computed(() => __('Import from Intercom or Freshdesk', null, CTX))

const options = ref(null)
const loadProblem = ref('')
const source = ref('Intercom')
const busy = ref('')
const problem = ref('')
const dropping = ref(false)
const review = ref(null)
const current = ref(null)
let timer = null
let alive = true
let opened = false

const sourceOptions = computed(() =>
  (options.value?.sources || []).map((name) => ({ value: name, label: name })),
)
const recent = computed(() => options.value?.recent || [])
const holds = computed(() => reviewLines(review.value))
const doneLines = computed(() => summaryLines(current.value))

// The rows a file leaves out, each with its reason; the server sends the first ones.
const SkippedRows = (props) =>
  props.rows?.length
    ? h('div', { class: 'space-y-2', 'data-historial-fuera': '' }, [
        h(
          'h3',
          { class: 'text-base font-medium' },
          __('Rows left out ({0})', [props.total || props.rows.length], CTX),
        ),
        h(
          'ul',
          { class: 'divide-y divide-outline-gray-1' },
          props.rows.map((row) =>
            h('li', { key: row.row, class: 'flex gap-3 py-2 text-sm' }, [
              h(
                'span',
                { class: 'num w-16 shrink-0 text-ink-gray-6' },
                __('Row {0}', [row.row], CTX),
              ),
              h('span', { class: 'min-w-0 flex-1' }, row.reason),
            ]),
          ),
        ),
      ])
    : null
SkippedRows.props = ['rows', 'total']

async function load() {
  loadProblem.value = ''
  try {
    const answer = await historialApi.options()
    if (!alive) return
    options.value = answer
    if (answer.sources?.length && !answer.sources.includes(source.value))
      source.value = answer.sources[0]
    // An import still running when the page opens is followed again, once:
    // «Importar otro archivo» must leave it.
    const running = (answer.recent || []).find((row) => !row.finished)
    if (running && !opened && !current.value && !review.value) follow(running)
    opened = true
  } catch (error) {
    if (alive)
      loadProblem.value = errorText(
        error,
        __('It did not load. Try again.', null, CTX),
      )
  }
}

function onPick(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  send(file)
}
function onDrop(event) {
  dropping.value = false
  send(event.dataTransfer?.files?.[0])
}

async function send(file) {
  if (busy.value || !file) return
  problem.value = fileProblem(file, options.value?.limit_mb)
  if (problem.value) return
  busy.value = 'upload'
  let uploaded
  try {
    uploaded = await uploadSheet(file)
  } catch (error) {
    busy.value = ''
    problem.value = errorText(
      error,
      __('The file did not upload. Try again.', null, CTX),
    )
    return
  }
  busy.value = 'review'
  try {
    const answer = await historialApi.review(source.value, uploaded)
    if (answer?.ok) review.value = answer
    else
      problem.value =
        answer?.problem || __('It could not be read. Try again.', null, CTX)
  } catch (error) {
    problem.value = errorText(
      error,
      __('It could not be read. Try again.', null, CTX),
    )
  } finally {
    busy.value = ''
  }
}

async function start() {
  if (busy.value || !review.value) return
  busy.value = 'start'
  problem.value = ''
  try {
    const answer = await historialApi.start(
      review.value.source,
      review.value.file,
    )
    if (answer?.ok) {
      review.value = null
      follow(answer.import)
    } else {
      // The file is gone on the server: back to choosing one, with the reason.
      review.value = null
      problem.value =
        answer?.problem || __('It did not start. Try again.', null, CTX)
    }
  } catch (error) {
    problem.value = errorText(
      error,
      __('It did not start. Try again.', null, CTX),
    )
  } finally {
    busy.value = ''
  }
}

function follow(row) {
  current.value = row
  clearTimeout(timer)
  if (!row.finished) timer = setTimeout(poll, POLL_MS)
}

async function poll() {
  if (!alive || !current.value || current.value.finished) return
  try {
    const row = await historialApi.status(current.value.name)
    if (!alive || !current.value || current.value.name !== row.name) return
    problem.value = ''
    follow(row)
  } catch (error) {
    if (!alive) return
    problem.value = errorText(
      error,
      __('It did not load. Try again.', null, CTX),
    )
    timer = setTimeout(poll, POLL_MS * 3)
  }
}

function open(row) {
  problem.value = ''
  follow(row)
}

function reset() {
  clearTimeout(timer)
  current.value = null
  review.value = null
  problem.value = ''
  load()
}

onMounted(load)
onBeforeUnmount(() => {
  alive = false
  clearTimeout(timer)
})
</script>
