<template>
  <!-- «Registrar» several draft bills: each one's supplier, total and lines
       first, with why one cannot go; then each registers in the background as
       its own submit (the tray says how each ended). For the books only. -->
  <PowerSheet
    :model-value="modelValue"
    kind="bulk-register"
    :title="results.length ? __('Registered') : __('Register bills')"
    @update:model-value="close"
  >
    <p v-if="loading" role="status" class="text-sm text-ink-gray-6">
      {{ __('Loading bills…') }}
    </p>
    <ul
      v-else-if="rowsShown.length"
      class="max-h-72 divide-y divide-outline-gray-1 overflow-y-auto"
      data-bulk-register
    >
      <li
        v-for="bill in rowsShown"
        :key="bill.name"
        class="flex min-h-12 items-start gap-3 py-2"
        :data-refused="bill.refusal ? '' : undefined"
      >
        <span class="min-w-0 flex-1">
          <span class="block truncate text-base text-ink-gray-9">{{
            bill.party || __('Supplier not visible')
          }}</span>
          <span
            class="block text-sm"
            :class="bill.refusal ? 'text-ink-red-7' : 'text-ink-gray-6'"
            >{{ bill.refusal || linesText(bill.lines) }}</span
          >
        </span>
        <span class="num shrink-0 text-right text-base tabular-nums">{{
          bill.total !== undefined ? money(bill.total, bill.currency) : ''
        }}</span>
      </li>
    </ul>
    <p v-if="skipped.length" class="text-sm text-ink-gray-6" data-bulk-skipped>
      {{ __('Left out: {0}', [skipped.join(', ')]) }}
    </p>
    <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
      {{ problem }}
    </p>
    <template #actions>
      <Button
        class="min-h-11 sm:min-h-8"
        :label="
          results.length
            ? __('Close', null, 'Gastos')
            : __('Cancel', null, 'Gastos')
        "
        @click="close(false)"
      />
      <Button
        v-if="!results.length && ready.length"
        variant="solid"
        class="min-h-11 sm:min-h-8"
        :loading="running"
        :label="
          ready.length === 1
            ? __('Register 1 bill')
            : __('Register {0} bills', [ready.length])
        "
        @click="run"
      />
    </template>
  </PowerSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import PowerSheet from '@/components/power/PowerSheet.vue'
import {
  bulkRegisterPlan,
  comprasApi,
  money,
  outcomeUnknown,
  problemOf,
  requestId,
} from '@/composables/useCompras'
import { trackRegistrations } from '@/composables/useBillRegistrations'

const SERVICE = 'doco.workspaces.compras_facturas'
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  rows: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:modelValue', 'done'])
const preview = ref([])
const loading = ref(false)
const running = ref(false)
const problem = ref('')
const results = ref([])
let request = null

const plan = computed(() => bulkRegisterPlan(props.rows))
const skipped = computed(() =>
  plan.value.skipped.map((s) => s.row.party || s.row.title || s.row.name),
)
const refusals = computed(
  () =>
    new Map(
      results.value
        .filter((r) => r.status === 'refused')
        .map((r) => [r.name, r.reason]),
    ),
)
const rowsShown = computed(() =>
  preview.value.map((bill) => ({
    ...bill,
    refusal: refusals.value.get(bill.name) || bill.refusal,
  })),
)
const ready = computed(() => preview.value.filter((bill) => !bill.refusal))

function linesText(lines) {
  return Number(lines) === 1 ? __('1 line') : __('{0} lines', [lines])
}

watch(
  () => props.modelValue,
  async (open) => {
    if (!open) return
    results.value = []
    problem.value = ''
    preview.value = []
    request = null
    const names = plan.value.ready.map((row) => row.name)
    if (!names.length) return
    loading.value = true
    try {
      const page = await comprasApi(`${SERVICE}.register_preview`, { names })
      preview.value = page.bills || []
    } catch (error) {
      problem.value = problemOf(error).detail
    } finally {
      loading.value = false
    }
  },
)

async function run() {
  running.value = true
  problem.value = ''
  request ||= requestId()
  const bills = ready.value.map((bill) => ({
    name: bill.name,
    modified: bill.modified,
  }))
  try {
    const answer = await comprasApi(`${SERVICE}.register_bills`, {
      request_id: request,
      bills,
    })
    request = null
    results.value = answer.results || []
    const queued = new Set(
      results.value.filter((r) => r.status === 'queued').map((r) => r.name),
    )
    trackRegistrations(ready.value.filter((bill) => queued.has(bill.name)))
    emit('done', results.value)
    if (!refusals.value.size) close(false)
  } catch (error) {
    if (!outcomeUnknown(error)) request = null
    problem.value = problemOf(error).detail
  } finally {
    running.value = false
  }
}

function close(value) {
  if (value) return
  emit('update:modelValue', false)
}
</script>
