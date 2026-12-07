<template>
  <!-- The bill's CFDI in place: what gives it its CFDI (each with «Quitar»),
       the received CFDIs for its amount (one tap links), «Subir XML» (checked
       against the bill on the server) and «Pedir al proveedor». -->
  <BottomSheet
    :open="open"
    :title="__('CFDI of the bill')"
    :subtitle="party"
    :dismissible="!busy"
    @update:open="(v) => !busy && emit('update:open', v)"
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
                <span class="text-sm text-ink-gray-6">{{
                  cfdiSource(row.source)
                }}</span>
              </span>
              <button
                v-if="row.can_undo"
                type="button"
                :class="['press', BTN.text]"
                :disabled="busy"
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
                :disabled="
                  busy || (row.source === 'sat' && !options.can_link_sat)
                "
                @click="link(row)"
              >
                {{ __('Link') }}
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
        :disabled="busy"
        data-fiscal-request
        @click="emit('request')"
      >
        {{ __('Ask the supplier') }}
      </button>
      <button
        v-if="options?.can_attach && missing"
        type="button"
        :class="['press', BTN.filled]"
        :disabled="busy"
        data-fiscal-upload
        @click="picker?.click()"
      >
        {{ __('Upload XML') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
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
})
const emit = defineEmits(['update:open', 'changed', 'request'])
const options = ref(null)
const loading = ref(false)
const busy = ref(false)
const problem = ref('')
const picker = ref(null)

const missing = computed(() =>
  ['missing', 'grace'].includes(options.value?.state),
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

async function load() {
  loading.value = true
  problem.value = ''
  try {
    options.value = await fiscalApi('bill_options', { name: props.name })
  } catch (error) {
    options.value = null
    problem.value = problemOf(error).detail
  } finally {
    loading.value = false
  }
}
watch(
  () => props.open,
  (value) => value && load(),
  { immediate: true },
)

async function run(method, args, done) {
  busy.value = true
  problem.value = ''
  try {
    options.value = await fiscalApi(method, { name: props.name, ...args })
    toast.success(done)
    emit('changed')
  } catch (error) {
    problem.value = problemOf(error).detail
  } finally {
    busy.value = false
  }
}
function link(row) {
  return run(
    'bill_link',
    { source: row.source, ref: row.ref },
    __('CFDI {0} linked', [row.uuid]),
  )
}
function unlink(row) {
  return run(
    'bill_unlink',
    { source: row.source, ref: row.ref },
    __('CFDI removed from the bill'),
  )
}
async function upload(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  let content
  try {
    content = await fileBase64(file)
  } catch {
    problem.value = __('That file could not be read. Choose it again.')
    return
  }
  return run(
    'bill_upload_xml',
    { content, filename: file.name },
    __('XML attached to the bill'),
  )
}
</script>
