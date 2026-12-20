<template>
  <!-- The bill's CFDI in place: what gives it its CFDI (each with «Quitar»),
       the received CFDIs for its amount (one tap links), «Subir XML» (checked
       against the bill on the server) and «Pedir al proveedor». A link, a
       removal or an upload moves its row at the tap; the server's answer
       settles the sheet, and a refusal puts the row back with why. -->
  <BottomSheet
    :open="open"
    :title="__('CFDI of the bill')"
    :subtitle="party"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="space-y-4 pb-2" data-testid="fiscal-sheet">
      <p v-if="loading" role="status" class="text-base text-ink-gray-6">
        {{ __('Loading…') }}
      </p>
      <template v-else-if="options">
        <p class="text-base text-ink-gray-8">{{ stateText }}</p>
        <section v-if="options.evidence?.length" :aria-label="__('Its CFDI')">
          <ul class="divide-y divide-outline-gray-1">
            <li
              v-for="row in options.evidence"
              :key="`${row.source}:${row.ref}`"
              class="flex min-h-14 items-center gap-3 py-2"
              data-fiscal-evidence
            >
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="break-all text-base text-ink-gray-9">{{
                  row.label
                }}</span>
                <span
                  class="text-sm text-ink-gray-6"
                  :role="row.pending ? 'status' : undefined"
                  >{{ PENDING[row.pending] || cfdiSource(row.source) }}</span
                >
              </span>
              <button
                v-if="row.can_undo && !row.pending"
                type="button"
                :class="['press', BTN.text]"
                @click="unlink(row)"
              >
                {{ __('Remove') }}
              </button>
            </li>
          </ul>
        </section>
        <section
          v-if="options.candidates?.length"
          :aria-label="__('Received CFDIs for this amount')"
        >
          <h3 class="pb-1 text-base font-semibold text-ink-gray-9">
            {{ __('Received CFDIs for this amount') }}
          </h3>
          <ul class="divide-y divide-outline-gray-1">
            <li
              v-for="row in options.candidates"
              :key="`${row.source}:${row.ref}`"
              class="flex min-h-14 items-center gap-3 py-2"
              data-fiscal-candidate
            >
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="break-words text-base text-ink-gray-9">{{
                  row.issuer || row.rfc
                }}</span>
                <span class="text-sm text-ink-gray-6">{{
                  [money(row.total, currency), row.date, cfdiSource(row.source)]
                    .filter(Boolean)
                    .join(' · ')
                }}</span>
              </span>
              <button
                type="button"
                :class="['press', BTN.tonal]"
                :disabled="row.source === 'sat' && !options.can_link_sat"
                @click="link(row)"
              >
                {{ __('Link', null, 'CFDI') }}
              </button>
            </li>
          </ul>
        </section>
        <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
          {{ problem }}
        </p>
        <input
          ref="picker"
          type="file"
          accept=".xml,application/xml,text/xml"
          class="hidden"
          data-fiscal-file
          @change="upload"
        />
      </template>
      <p v-else-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <button
        v-if="canRequest"
        type="button"
        :class="['press', BTN.text]"
        data-fiscal-request
        @click="emit('request')"
      >
        {{ __('Ask the supplier') }}
      </button>
      <button
        v-if="options?.can_attach && missing && !adding"
        type="button"
        :class="['press', BTN.filled]"
        data-fiscal-upload
        @click="picker?.click()"
      >
        {{ __('Upload XML') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, shallowRef, watch } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { money, problemOf } from '@/composables/useGastos'
import {
  cfdiSource,
  fileBase64,
  fiscalApi,
} from '@/composables/useFacturaCompra'

const props = defineProps({
  open: { type: Boolean, default: false },
  name: { type: String, required: true },
  party: { type: String, default: '' },
  currency: { type: String, default: '' },
  // The person may ask the supplier for it (pedir_factura_al_proveedor).
  canRequest: { type: Boolean, default: false },
  // The page's write queue: `send(call)` resolves to { status, result, problem }.
  send: { type: Function, required: true },
  // Resolves once the writes the page is saving for this bill have ended.
  settled: { type: Function, required: true },
})
const emit = defineEmits(['update:open', 'request'])
// The sheet as the server last answered it, and the writes still saving on top.
const base = ref(null)
const edits = shallowRef([])
const options = computed(() =>
  base.value
    ? edits.value.reduce((shown, edit) => edit.apply(shown), base.value)
    : null,
)
const loading = ref(false)
const problem = ref('')
const picker = ref(null)
const PENDING = { link: __('Linking…'), upload: __('Uploading…') }
const same = (a, b) => a.source === b.source && a.ref === b.ref
let uploads = 0

const missing = computed(() =>
  ['missing', 'grace'].includes(options.value?.state),
)
// A CFDI linking or uploading: «Subir XML» goes as it will once that one lands.
const adding = computed(() =>
  (options.value?.evidence || []).some((row) => row.pending),
)
const stateText = computed(
  () =>
    ({
      evidence: __('This bill has its CFDI.'),
      ticket: options.value?.supplier_ticket
        ? __('The supplier gives no CFDI.')
        : __('It came with a ticket: it waits for no CFDI.'),
      grace: __('Waiting for the CFDI: the supplier still has a few days.'),
      missing: __('This bill is missing its CFDI.'),
    })[options.value?.state] || '',
)

async function load(quiet = false) {
  loading.value = !quiet
  if (!quiet) problem.value = ''
  try {
    // A link or a mark of this bill still saving: read the CFDI it leaves.
    await props.settled()
    base.value = await fiscalApi('bill_options', { name: props.name })
  } catch (error) {
    if (!quiet) {
      base.value = null
      problem.value = problemOf(error).detail
    }
  } finally {
    loading.value = false
  }
}
watch(
  () => props.open,
  (value) => value && load(),
  { immediate: true },
)

// One write: its row moves at once (`apply`); the answer's options settle the
// sheet; a refusal takes the edit back and says why; a lost answer reads.
async function run(method, args, done, apply) {
  const edit = { apply }
  edits.value = [...edits.value, edit]
  problem.value = ''
  const answer = await props.send(() =>
    fiscalApi(method, { name: props.name, ...args }),
  )
  edits.value = edits.value.filter((e) => e !== edit)
  if (answer.status === 'done') {
    base.value = answer.result
    toast.success(done)
    return
  }
  problem.value = answer.problem.detail
  if (answer.status === 'unknown') load(true)
}
function link(row) {
  return run(
    'bill_link',
    { source: row.source, ref: row.ref },
    __('CFDI {0} linked', [row.uuid]),
    (shown) => ({
      ...shown,
      candidates: (shown.candidates || []).filter((c) => !same(c, row)),
      evidence: [
        ...(shown.evidence || []),
        { source: row.source, ref: row.ref, label: row.uuid, pending: 'link' },
      ],
    }),
  )
}
function unlink(row) {
  return run(
    'bill_unlink',
    { source: row.source, ref: row.ref },
    __('CFDI removed from the bill'),
    (shown) => ({
      ...shown,
      evidence: (shown.evidence || []).filter((e) => !same(e, row)),
    }),
  )
}
async function upload(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  const row = { source: 'upload', ref: String(++uploads), label: file.name }
  const apply = (shown) => ({
    ...shown,
    evidence: [...(shown.evidence || []), { ...row, pending: 'upload' }],
  })
  // The file is a row at once while it is read and sent.
  const reading = { apply }
  edits.value = [...edits.value, reading]
  let content
  try {
    content = await fileBase64(file)
  } catch {
    edits.value = edits.value.filter((e) => e !== reading)
    problem.value = __('That file could not be read. Choose it again.')
    return
  }
  edits.value = edits.value.filter((e) => e !== reading)
  return run(
    'bill_upload_xml',
    { content, filename: file.name },
    __('XML attached to the bill'),
    apply,
  )
}
</script>
