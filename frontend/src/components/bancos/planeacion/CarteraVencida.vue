<template>
  <!-- What is overdue, either way: who owes the shop and whom it owes, the
       oldest first. A tap opens the reminder and the payment of that person. -->
  <section
    :aria-label="__('Overdue', null, 'Planeación')"
    data-testid="cobranza-dunning-section"
  >
    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <Segmented
        :model-value="tipo"
        :options="SIDES"
        :label="__('Overdue', null, 'Planeación')"
        class="w-full sm:w-72"
        data-testid="cobranza-tipo-toggle"
        @update:model-value="setTipo"
      />
      <p
        v-if="total"
        class="num text-base text-[var(--muelle-on-surface-variant)]"
        data-testid="cobranza-total"
      >
        {{ total }}
      </p>
    </div>

    <FilterChips
      v-if="chips.length > 2"
      class="-mx-4 mt-1"
      :model-value="nivel"
      :chips="chips"
      :label="__('Days overdue', null, 'Planeación')"
      data-testid="cobranza-nivel-chips"
      @update:model-value="setNivel"
    />

    <EmptyState
      v-if="failure"
      v-bind="failure"
      data-testid="cobranza-error"
      @action="load"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Reading what is overdue…', null, 'Planeación')"
      data-testid="cobranza-loading"
    />
    <p
      v-else-if="!people.length"
      class="py-6 text-base text-[var(--muelle-on-surface-variant)]"
      data-testid="cobranza-empty"
    >
      {{
        tipo === 'cxp'
          ? __('You owe nothing overdue.', null, 'Planeación')
          : __('Nobody owes you anything overdue.', null, 'Planeación')
      }}
    </p>
    <template v-else>
      <ListGroup tag="ul" class="mt-2" data-testid="cobranza-terceros-list">
        <li
          v-for="person in shown"
          :key="`${person.party}-${person.currency}`"
          data-testid="cobranza-tercero-row"
        >
          <ListRow
            :avatar="person.party_name"
            :title="person.party_name"
            :subtitle="debt(person)"
            :subtitle-lines="2"
            :meta="formatCurrency(person.total_overdue, person.currency)"
            strong
            :data-testid="`cobranza-open-tercero-${person.party}`"
            @click="open(person)"
          />
        </li>
      </ListGroup>
      <Button
        v-if="people.length > shown.length"
        variant="ghost"
        class="mt-1 min-h-11"
        :label="__('See all {0}', [people.length], 'Planeación')"
        data-testid="cobranza-todos"
        @click="all = true"
      />
    </template>

    <CobranzaDunningDrawer
      v-if="mounted"
      v-model:open="drawer"
      :company="company"
      :tipo="tipo"
      :tercero="picked"
      :modos-pago="data?.modos_pago || []"
      :can-create-payment="Boolean(data?.permisos?.crear_pago ?? true)"
      @reminder-logged="load"
      @payment-created="load"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import {
  Button,
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
  Segmented,
} from '@/components/ui'
import { formatCurrency } from '@/utils/tenantFormat'
import { day, planApi, readFailure } from './lectura'

const CobranzaDunningDrawer = defineAsyncComponent(
  () => import('@/components/bancos/CobranzaDunningDrawer.vue'),
)

const props = defineProps({
  // the company in the address, '' for the person's own
  empresa: { type: String, default: '' },
  // the company the forecast answered for
  company: { type: String, default: '' },
})

const api = planApi('cobranza_dunning')
const SHORT = 6
const SIDES = [
  { value: 'cxc', label: __('Owed to you', null, 'Planeación') },
  { value: 'cxp', label: __('You owe', null, 'Planeación') },
]

const data = ref(null)
const failure = ref(null)
const tipo = ref('cxc')
// '' is every level, as the chips say it; the server calls it «todos»
const nivel = ref('')
const all = ref(false)
const drawer = ref(false)
const mounted = ref(false)
const picked = ref(null)

const people = computed(() => data.value?.terceros || [])
const shown = computed(() =>
  all.value ? people.value : people.value.slice(0, SHORT),
)
// Only the levels somebody is in; one level alone needs no filter.
const chips = computed(() => {
  const levels = (data.value?.niveles || []).filter((level) => level.count > 0)
  return [
    {
      value: '',
      label: __('All', null, 'Planeación'),
      count: Number(data.value?.resumen?.total_facturas || 0),
    },
    ...levels.map((level) => ({
      value: level.key,
      label: level.short_label,
      count: level.count,
    })),
  ]
})
const total = computed(() => {
  const summary = data.value?.resumen
  const count = Number(summary?.total_facturas || 0)
  if (!count) return ''
  const sums = Object.entries(summary.totales_por_moneda || {})
  const money = sums.length
    ? sums.map(([code, amount]) => formatCurrency(amount, code)).join(' + ')
    : formatCurrency(summary.total_vencido)
  return count === 1
    ? __('1 invoice, {0}', [money], 'Planeación')
    : __('{0} invoices, {1}', [count, money], 'Planeación')
})

function debt(person) {
  const days = person.max_days_overdue
  const line =
    person.invoice_count === 1
      ? __('{0} days overdue', [days], 'Planeación')
      : __(
          '{0} invoices, the oldest {1} days overdue',
          [person.invoice_count, days],
          'Planeación',
        )
  return person.last_reminder
    ? `${line}. ${__('Reminded {0}', [day(person.last_reminder.at)], 'Planeación')}`
    : line
}

let turn = 0
async function load() {
  const mine = ++turn
  failure.value = null
  try {
    const answer = await api('resumen_cartera_dunning', {
      tipo: tipo.value,
      nivel: nivel.value || 'todos',
      company: props.empresa,
    })
    if (mine !== turn) return
    data.value = answer
    const same = (row) =>
      row.party === picked.value?.party &&
      row.currency === picked.value?.currency
    picked.value = people.value.find(same) || picked.value
  } catch (error) {
    if (mine === turn) failure.value = readFailure(error)
  }
}

function setTipo(next) {
  if (tipo.value === next) return
  tipo.value = next
  nivel.value = ''
  all.value = false
  data.value = null
  load()
}
function setNivel(next) {
  nivel.value = next
  load()
}
function open(person) {
  picked.value = person
  mounted.value = true
  drawer.value = true
}

watch(
  () => props.empresa,
  () => {
    data.value = null
    load()
  },
  { immediate: true },
)
defineExpose({ show: setTipo, reload: load })
</script>
