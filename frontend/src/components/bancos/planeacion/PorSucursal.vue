<template>
  <!-- One company's result by branch (its cost centers). -->
  <div data-testid="cc-pnl-panel">
    <Field
      v-if="companies.length > 1"
      :model-value="company"
      class="mb-4 sm:w-80"
      type="select"
      :options="companies"
      :label="__('Company', null, 'Planeación')"
      data-testid="cc-company-select"
      @update:model-value="pick"
    />
    <EmptyState
      v-if="failure"
      v-bind="failure"
      data-testid="cc-error"
      @action="load"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Splitting the result by branch…', null, 'Planeación')"
    />
    <EmptyState
      v-else-if="!statement.columns.length"
      :title="__('Nothing by branch in these dates', null, 'Planeación')"
      data-testid="cc-empty"
    />
    <ComparaGrupo
      v-else
      :lines="statement.lines"
      :columns="statement.columns"
      :sections="statement.sections"
      :closing="statement.closing"
      :all-label="__('Together', null, 'Planeación')"
      :currency="data.currency"
      data-testid="cc-pnl-table"
    />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { EmptyState, Field } from '@/components/ui'
import ComparaGrupo from './ComparaGrupo.vue'
import { branchStatement, downloadCsv } from './consolidacion'
import { planApi, readFailure } from './lectura'

const props = defineProps({
  // [{ value, label }], the ones on the page
  companies: { type: Array, default: () => [] },
  from: { type: String, default: '' },
  to: { type: String, default: '' },
})
const api = planApi('eliminaciones_cc')

const company = ref('')
const data = ref(null)
const failure = ref(null)
const statement = computed(() =>
  branchStatement(data.value, data.value?.currency),
)

function pick(next) {
  company.value = next
  data.value = null
  load()
}

let turn = 0
async function load() {
  const mine = ++turn
  failure.value = null
  if (!props.companies.some((row) => row.value === company.value))
    company.value = props.companies[0]?.value || ''
  try {
    const answer = await api('estado_resultados_centros_costo', {
      company: company.value,
      from_date: props.from,
      to_date: props.to,
    })
    if (mine === turn) data.value = answer
  } catch (error) {
    if (mine === turn) failure.value = readFailure(error)
  }
}
watch(
  () => [
    props.companies.map((row) => row.value).join('|'),
    props.from,
    props.to,
  ],
  load,
  { immediate: true },
)

defineExpose({
  download() {
    const file = data.value?.csv_export
    if (file)
      downloadCsv(
        [file.headers || [], ...(file.rows || [])],
        file.filename || 'resultados-centros-costo.csv',
      )
  },
})
</script>
