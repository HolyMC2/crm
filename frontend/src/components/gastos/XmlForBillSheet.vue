<template>
  <!-- Gastos' «Subir CFDI del proveedor (XML)»: the same check as the bill's own
       CFDI step. The XML is read, the bills it fits and that still lack their
       CFDI are offered (one tap attaches it); with none, Archivos registers
       the purchase from it. The file and the bill it goes to show at the tap
       while the server reads or attaches it; the sheet stays usable. -->
  <BottomSheet
    :open="open"
    :title="__('Upload supplier CFDI (XML)')"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="space-y-4 pb-2" data-testid="xml-for-bill">
      <template v-if="found">
        <p class="text-base text-ink-gray-9">
          {{
            [
              found.card.issuer || found.card.rfc,
              money(found.card.total, found.card.currency),
              found.card.date,
            ]
              .filter(Boolean)
              .join(' · ')
          }}
        </p>
        <p v-if="found.reason" role="alert" class="text-base text-ink-gray-8">
          {{ found.reason }}
        </p>
        <p v-else-if="!found.bills.length" class="text-base text-ink-gray-8">
          {{
            __(
              'No bill of this supplier for this amount is waiting for its CFDI. Register the purchase from it in Archivos.',
            )
          }}
        </p>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="bill in found.bills"
            :key="bill.name"
            class="flex min-h-14 items-center gap-3 py-2"
            data-xml-bill
          >
            <span class="flex min-w-0 flex-1 flex-col">
              <span class="break-words text-base text-ink-gray-9">{{
                bill.supplier
              }}</span>
              <span class="text-sm text-ink-gray-6">{{
                [
                  bill.name,
                  bill.date,
                  money(bill.total, bill.currency),
                  bill.draft ? __('Draft', null, 'Gastos') : '',
                ]
                  .filter(Boolean)
                  .join(' · ')
              }}</span>
            </span>
            <span
              v-if="attaching === bill.name"
              role="status"
              class="text-sm text-ink-gray-7"
              >{{ __('Uploading…') }}</span
            >
            <button
              v-else-if="!attaching"
              type="button"
              :class="['press', BTN.tonal]"
              @click="attach(bill)"
            >
              {{ __('Attach') }}
            </button>
          </li>
        </ul>
      </template>
      <p v-else-if="reading" role="status" class="text-base text-ink-gray-7">
        {{ __('Reading {0}…', [reading]) }}
      </p>
      <p v-else class="text-base text-ink-gray-7">
        {{ __('Choose the XML the supplier sent.') }}
      </p>
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
      <input
        ref="picker"
        type="file"
        accept=".xml,application/xml,text/xml"
        class="hidden"
        data-xml-file
        @change="read"
      />
    </div>
    <template #actions>
      <button
        v-if="found && !found.bills.length"
        type="button"
        :class="['press', BTN.text]"
        @click="toArchivos"
      >
        {{ __('Open Archivos') }}
      </button>
      <button
        type="button"
        :class="['press', found ? BTN.tonal : BTN.filled]"
        :disabled="!!attaching"
        @click="picker?.click()"
      >
        {{ found ? __('Choose another XML') : __('Choose the XML') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { money, problemOf } from '@/composables/useGastos'
import { fileBase64, fiscalApi } from '@/composables/useFacturaCompra'

const props = defineProps({ open: { type: Boolean, default: false } })
const emit = defineEmits(['update:open'])
const router = useRouter()
const picker = ref(null)
const found = ref(null)
// The file being read, and the bill it is being attached to.
const reading = ref('')
const attaching = ref('')
const problem = ref('')
let chosen = null
let reads = 0
// Closed or gone (Gastos mounts it under a `v-if`): an answer that comes later
// moves no one and speaks in a toast.
let closed = !props.open
onBeforeUnmount(() => (closed = true))

watch(
  () => props.open,
  (value) => {
    closed = !value
    if (!value) return
    found.value = null
    problem.value = ''
    reading.value = ''
    chosen = null
  },
)

async function read(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  const turn = ++reads
  found.value = null
  problem.value = ''
  reading.value = file.name
  try {
    const content = await fileBase64(file)
    const bills = await fiscalApi('bills_for_xml', { content })
    // Another XML was chosen meanwhile: that one is shown.
    if (turn !== reads) return
    chosen = { content, filename: file.name }
    found.value = bills
  } catch (error) {
    if (turn !== reads) return
    problem.value = problemOf(error).detail
  } finally {
    if (turn === reads) reading.value = ''
  }
}
async function attach(bill) {
  attaching.value = bill.name
  problem.value = ''
  try {
    await fiscalApi('bill_upload_xml', { name: bill.name, ...chosen })
    toast.success(__('XML attached to {0}', [bill.name]))
    // Still here: on to the bill. Closed meanwhile: the toast says it.
    if (closed) return
    emit('update:open', false)
    router.push({ name: 'GastoFactura', params: { name: bill.name } })
  } catch (error) {
    if (closed) toast.error(problemOf(error).detail)
    else problem.value = problemOf(error).detail
  } finally {
    attaching.value = ''
  }
}
function toArchivos() {
  emit('update:open', false)
  router.push({ name: 'Archivos' })
}
</script>
