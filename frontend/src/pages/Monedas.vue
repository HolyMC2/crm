<template>
  <!-- Bancos › Monedas (/crm/bancos/monedas): what do I hold in other
       currencies? What it is worth today and what the books still have to
       record, then each currency with its rate and its accounts together. A
       new rate shows on the tap and undoes itself when the server refuses it.
       Server: doco.workspaces.activos_monedas. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-testid="monedas"
  >
    <AppBar
      :title="__('Other currencies', null, 'Planeación')"
      :context="__('Banks', null, 'Planeación')"
      :back="{ name: 'Bancos' }"
      :back-label="__('Back to Banks', null, 'Planeación')"
      :scopes="companies"
      :scope="data?.company || ''"
      :scope-title="__('Company', null, 'Planeación')"
      :loading="loading && !!data"
      @update:scope="pickCompany"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-testid="activos-monedas-error"
        @action="load"
      />
      <EmptyState
        v-else-if="!data"
        state="loading"
        :title="__('Looking for other currencies…', null, 'Planeación')"
        data-testid="activos-monedas-loading"
      />
      <EmptyState
        v-else-if="!groups.length"
        :title="__('All your money is in {0}', [currency], 'Planeación')"
        :message="
          __(
            'An account, a sale or a purchase in another currency shows here with what it is worth.',
            null,
            'Planeación',
          )
        "
        :action="canRate ? __('Record a rate', null, 'Planeación') : ''"
        data-testid="monedas-vacio"
        @action="editRate(null)"
      />
      <div v-else class="mx-auto w-full max-w-3xl px-4 pt-1 sm:px-6">
        <section
          class="pb-4"
          :aria-label="
            __('What do I hold in other currencies?', null, 'Planeación')
          "
        >
          <h2
            class="title-face text-3xl font-semibold leading-tight text-ink-gray-9 [text-wrap:balance]"
            data-testid="monedas-respuesta"
          >
            {{
              verdict
                ? verdict.title
                : __('You hold nothing in other currencies', null, 'Planeación')
            }}
          </h2>
          <div
            v-if="verdict"
            class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
          >
            <p
              class="num min-w-0 text-base text-[var(--muelle-on-surface-variant)]"
              data-testid="monedas-detalle"
            >
              {{ verdict.detail }}
            </p>
            <Button
              v-if="data.capabilities?.revalue && toBook"
              variant="solid"
              class="min-h-11"
              :label="__('Book the difference', null, 'Planeación')"
              data-testid="btn-revaluar-saldos"
              @click="openBook"
            />
          </div>
        </section>

        <div class="space-y-4">
          <ListGroup
            v-for="group in groups"
            :key="group.code"
            :data-moneda="group.code"
          >
            <div class="flex items-center justify-between gap-3 py-2 pl-4 pr-2">
              <div class="min-w-0">
                <p
                  class="num text-xl font-semibold leading-tight text-ink-gray-9"
                >
                  {{
                    group.rows.length
                      ? money(group.balance, group.code)
                      : group.code
                  }}
                </p>
                <p
                  class="num text-sm"
                  :class="
                    !group.rate || age(group).stale
                      ? 'text-ink-amber-8'
                      : 'text-[var(--muelle-on-surface-variant)]'
                  "
                  :data-rate="group.code"
                >
                  {{ rateWords(group) }}
                </p>
              </div>
              <button
                v-if="canRate"
                type="button"
                class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
                :aria-label="
                  __('Change the rate of {0}', [group.code], 'Planeación')
                "
                :title="
                  __('Change the rate of {0}', [group.code], 'Planeación')
                "
                :data-edit-rate="group.code"
                @click="editRate(group)"
              >
                <span class="lucide-pencil size-5" aria-hidden="true" />
              </button>
            </div>
            <div
              v-for="row in group.rows"
              :key="`${row.account}${row.party || ''}`"
              class="num flex items-baseline justify-between gap-3 px-4 py-2.5 text-base"
              :data-exposure="row.account"
            >
              <span class="min-w-0 break-words text-ink-gray-9"
                >{{ row.party || row.account_name
                }}<span
                  class="block text-sm text-[var(--muelle-on-surface-variant)]"
                  >{{ accountWords(row) }}</span
                ></span
              >
              <span class="flex-none text-right text-ink-gray-9"
                >{{ money(row.revalued_base_balance, currency)
                }}<span
                  v-if="Number(row.unrealized_gain_loss)"
                  class="block text-sm"
                  :class="
                    row.unrealized_gain_loss < 0
                      ? 'text-ink-red-7'
                      : 'text-ink-green-8'
                  "
                  >{{ signedMoney(row.unrealized_gain_loss, currency) }}</span
                ></span
              >
            </div>
          </ListGroup>
        </div>
        <Button
          v-if="canRate"
          variant="ghost"
          class="-ml-2 mt-2 min-h-11"
          :label="__('Record another rate', null, 'Planeación')"
          data-testid="btn-actualizar-tc"
          @click="editRate(null)"
        />
      </div>
    </div>

    <TipoCambioSheet
      v-if="rateMounted"
      v-model:open="rateOpen"
      :group="editing"
      :data="data"
      @save="saveRate"
    />
    <RevaluarSheet
      v-if="bookMounted"
      v-model:open="bookOpen"
      :data="data"
      @done="onBooked"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { toast } from 'frappe-ui'
import { AppBar, Button, EmptyState, ListGroup } from '@/components/ui'
import { money, signedMoney } from '@/components/bancos/bancos'
import {
  accountKind,
  changedRows,
  currencyAnswer,
  currencyGroups,
  rateAge,
  rateText,
  withRate,
} from '@/components/bancos/planeacion/monedas'
import {
  planApi,
  readFailure,
  why,
} from '@/components/bancos/planeacion/lectura'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { newRequestId } from '@/composables/useTapWrites'
import { tenantCurrency } from '@/utils/tenantFormat'

const TipoCambioSheet = defineAsyncComponent(
  () => import('@/components/bancos/planeacion/TipoCambioSheet.vue'),
)
const RevaluarSheet = defineAsyncComponent(
  () => import('@/components/bancos/planeacion/RevaluarSheet.vue'),
)
const api = planApi('activos_monedas')

const data = ref(null)
const failure = ref(null)
const loading = ref(false)
const company = ref('')
const editing = ref(null)
const rateMounted = ref(false)
const rateOpen = ref(false)
const bookMounted = ref(false)
const bookOpen = ref(false)

const currency = computed(
  () => data.value?.company_currency || tenantCurrency(),
)
const companies = computed(() => {
  const list = data.value?.companies || []
  return list.length > 1
    ? list.map((name) => ({ value: name, label: name }))
    : []
})
const canRate = computed(() => Boolean(data.value?.capabilities?.edit_rate))
const groups = computed(() => currencyGroups(data.value))
const verdict = computed(() => currencyAnswer(groups.value, currency.value))
const toBook = computed(() => changedRows(data.value).length > 0)

const age = (group) => rateAge(group.rate)
function rateWords(group) {
  if (!group.rate) return __('Its rate is missing', null, 'Planeación')
  return __(
    '1 {0} = {1} {2}, {3}',
    [
      group.code,
      rateText(group.rate.exchange_rate),
      currency.value,
      age(group).words,
    ],
    'Planeación',
  )
}
function accountWords(row) {
  const kind = row.party ? row.account_name : accountKind(row.account_type)
  const held = money(row.foreign_balance, row.currency)
  const booked = row.booked_rate
    ? __('booked at {0}', [rateText(row.booked_rate)], 'Planeación')
    : ''
  return [kind, held, booked].filter(Boolean).join(', ')
}

function editRate(group) {
  editing.value = group
  rateMounted.value = true
  rateOpen.value = true
}
function openBook() {
  bookMounted.value = true
  bookOpen.value = true
}

// The rate shows at the tap; a refusal puts the old one back and says why.
async function saveRate({ code, rate, date }) {
  const before = data.value
  data.value = withRate(before, code, rate, date)
  const shown = data.value
  try {
    await api('guardar_tipo_cambio', {
      from_currency: code,
      to_currency: currency.value,
      exchange_rate: rate,
      date,
      request_id: newRequestId(),
    })
    load()
  } catch (error) {
    if (data.value === shown) data.value = before
    toast.error(why(error))
  }
}
function onBooked(words) {
  toast.success(words)
  load()
}
function pickCompany(next) {
  company.value = next
  load()
}

let turn = 0
async function load() {
  const mine = ++turn
  loading.value = true
  failure.value = null
  try {
    const answer = await api('resumen_monedas', { company: company.value })
    if (mine === turn) data.value = answer
  } catch (error) {
    if (mine === turn && !data.value) failure.value = readFailure(error)
  } finally {
    if (mine === turn) loading.value = false
  }
}
onMounted(load)
useReloadOnReturn(load, { minIntervalMs: 60000 })
</script>
