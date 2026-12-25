<template>
  <!-- One asset, whole: what it is worth, its depreciation calendar with its
       own settings, and what the shop would gain or lose by letting it go. -->
  <BottomSheet
    v-model:open="open"
    :title="asset?.asset_name || ''"
    :subtitle="asset ? assetLine(asset, Boolean(asset.location)) : ''"
    :dismissible="!saving"
    layer="bancos-activo"
  >
    <div v-if="asset" class="space-y-4 pb-2" data-testid="activo-hoja">
      <Segmented
        v-if="costVisible"
        v-model="view"
        fit="content"
        :options="views"
        :label="__('View', null, 'Planeación')"
        data-testid="activo-vista"
      />

      <template v-if="view === 'value'">
        <dl
          v-if="costVisible"
          class="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3"
        >
          <Cifra
            :label="__('Worth now', null, 'Planeación')"
            :value="money(asset.worth, currency)"
          />
          <Cifra
            :label="__('It cost', null, 'Planeación')"
            :value="money(asset.cost, currency)"
          />
          <Cifra
            :label="__('Depreciated', null, 'Planeación')"
            :value="money(asset.worn, currency)"
          />
        </dl>
        <BarraUso
          v-if="costVisible"
          :used="asset.used"
          :label="__('Depreciated', null, 'Planeación')"
        />
        <TrasladosLista :company="company" :asset="asset.name" />
      </template>

      <template v-else-if="view === 'calendar'">
        <EmptyState
          v-if="failure"
          v-bind="failure"
          data-testid="schedule-error"
          @action="loadCalendar"
        />
        <EmptyState
          v-else-if="!calendar"
          state="loading"
          :title="__('Working out its calendar…', null, 'Planeación')"
        />
        <div v-else data-testid="schedule-result">
          <CalendarioTabla :rows="calendar.rows" :currency="currency" />
        </div>
      </template>

      <form
        v-else
        class="space-y-3"
        data-testid="activo-baja"
        @submit.prevent="work"
      >
        <div class="grid gap-3 sm:grid-cols-2">
          <Field
            v-model="price"
            type="money"
            :currency="currency"
            :label="__('Sale price, 0 to write it off', null, 'Planeación')"
            data-testid="disposal-sale-amount"
          />
          <Fecha
            v-model="when"
            required
            :label="__('Date', null, 'Planeación')"
            data-testid="disposal-date"
          />
        </div>
        <p
          v-if="problem"
          role="alert"
          class="text-base text-ink-red-7"
          data-testid="disposal-error"
        >
          {{ problem }}
        </p>
        <div v-if="result" data-testid="disposal-result">
          <dl class="grid grid-cols-2 gap-x-4 gap-y-3">
            <Cifra
              :label="
                result.gain_loss < 0
                  ? __('You would lose', null, 'Planeación')
                  : __('You would gain', null, 'Planeación')
              "
              :value="money(Math.abs(result.gain_loss), currency)"
              :tone="
                result.gain_loss < 0
                  ? 'danger'
                  : result.gain_loss > 0
                    ? 'success'
                    : ''
              "
              data-testid="disposal-gain-loss"
            />
            <Cifra
              :label="__('Worth now', null, 'Planeación')"
              :value="money(result.net_book_value, currency)"
            />
          </dl>
          <ul v-if="result.lines?.length" class="num mt-2 text-base">
            <li
              v-for="(line, at) in result.lines"
              :key="at"
              class="flex items-baseline justify-between gap-3 border-t border-outline-gray-1 py-2"
            >
              <span class="min-w-0 break-words text-ink-gray-8"
                >{{ line.label
                }}<span
                  class="block text-sm"
                  :class="
                    line.account
                      ? 'text-[var(--muelle-on-surface-variant)]'
                      : 'text-ink-amber-8'
                  "
                  >{{
                    line.account ||
                    __('Its account is not set', null, 'Planeación')
                  }}</span
                ></span
              >
              <span class="flex-none text-ink-gray-9">{{
                line.debit_in_account_currency > 0
                  ? __(
                      'Debit {0}',
                      [money(line.debit_in_account_currency, currency)],
                      'Planeación',
                    )
                  : __(
                      'Credit {0}',
                      [money(line.credit_in_account_currency, currency)],
                      'Planeación',
                    )
              }}</span>
            </li>
          </ul>
        </div>
      </form>
    </div>
    <template v-if="view === 'out'" #actions>
      <Button
        :variant="canWrite && fresh ? 'subtle' : 'solid'"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Work it out', null, 'Planeación')"
        :loading="working"
        data-testid="btn-calc-disposal"
        @click="work"
      />
      <Button
        v-if="canWrite && fresh"
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Create draft entry', null, 'Planeación')"
        :loading="saving"
        data-testid="btn-create-disposal-draft"
        @click="createDraft"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  EmptyState,
  Field,
  Segmented,
} from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import BarraUso from './BarraUso.vue'
import Fecha from './Fecha.vue'
import CalendarioTabla from './CalendarioTabla.vue'
import Cifra from './Cifra.vue'
import TrasladosLista from './TrasladosLista.vue'
import { amountOf, assetLine } from './activos'
import { planApi, readFailure, why } from './lectura'

const props = defineProps({
  // one of assetRows()
  asset: { type: Object, default: null },
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
  today: { type: String, default: '' },
  canWrite: { type: Boolean, default: false },
  // without it only where the asset has been: every other figure says what it cost
  costVisible: { type: Boolean, default: true },
})
const emit = defineEmits(['draft'])
const open = defineModel('open', { type: Boolean, default: false })
const api = planApi('activos_ciclo')

const view = ref('value')
const calendar = ref(null)
const failure = ref(null)
const price = ref('')
const when = ref('')
const result = ref(null)
// what the result on screen was worked out for
const worked = ref('')
const problem = ref('')
const working = ref(false)
const saving = ref(false)

const views = computed(() =>
  [
    { value: 'value', label: __('Value', null, 'Planeación') },
    { value: 'calendar', label: __('Calendar', null, 'Planeación') },
    !props.asset?.gone && {
      value: 'out',
      label: __('Sell or write off', null, 'Planeación'),
    },
  ].filter(Boolean),
)
const terms = computed(
  () => `${props.asset?.name}|${amountOf(price.value)}|${when.value}`,
)
// The draft books the figures on screen, so a changed price is worked out again first.
const fresh = computed(
  () => Boolean(result.value) && worked.value === terms.value,
)

async function loadCalendar() {
  const name = props.asset.name
  failure.value = null
  try {
    // An empty method asks the server for the asset's own.
    const answer = await call(
      'doco.workspaces.activos_ciclo.previsualizar_depreciacion_activo',
      { asset_name: name, method: '' },
    )
    if (name === props.asset?.name) calendar.value = answer
  } catch (error) {
    if (name === props.asset?.name) failure.value = readFailure(error)
  }
}

const dispose = (draft) =>
  api('calcular_baja_activo', {
    asset_name: props.asset.name,
    sale_amount: amountOf(price.value),
    disposal_date: when.value,
    create_draft: draft,
  })
async function work() {
  const mine = terms.value
  working.value = true
  problem.value = ''
  try {
    result.value = await dispose(0)
    worked.value = mine
  } catch (error) {
    problem.value = why(error)
  } finally {
    working.value = false
  }
}
async function createDraft() {
  saving.value = true
  problem.value = ''
  try {
    const answer = await dispose(1)
    open.value = false
    emit('draft', answer)
  } catch (error) {
    problem.value = why(error)
  } finally {
    saving.value = false
  }
}

watch(view, (now) => {
  if (now === 'calendar' && !calendar.value) loadCalendar()
})
watch(
  () => [open.value, props.asset?.name],
  ([now]) => {
    if (!now) return
    view.value = 'value'
    calendar.value = null
    failure.value = null
    result.value = null
    problem.value = ''
    price.value = ''
    when.value = props.today
  },
  { immediate: true },
)
</script>
