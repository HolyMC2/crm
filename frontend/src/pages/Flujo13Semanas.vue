<template>
  <!-- Bancos › Flujo a 13 semanas (/crm/bancos/flujo-13-semanas): will the
       money last? The answer in words, the balance each week closes with, one
       week's figures on a tap, the weeks as a table, and what is overdue: the
       money that can still change the answer. Server:
       doco.workspaces.flujo_13_semanas and cobranza_dunning. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-testid="flujo-13-semanas"
  >
    <AppBar
      :title="__('Cash for 13 weeks', null, 'Planeación')"
      :context="__('Banks', null, 'Planeación')"
      :back="backTo"
      :back-label="__('Back to Banks', null, 'Planeación')"
      :scopes="companies"
      :scope="company"
      :scope-title="__('Company', null, 'Planeación')"
      :loading="loading && !!data"
      @update:scope="setCompany"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <EmptyState v-if="failure" v-bind="failure" @action="load" />
      <EmptyState
        v-else-if="!data"
        state="loading"
        :title="__('Adding up your next 13 weeks…', null, 'Planeación')"
        data-testid="flujo-loading"
      />
      <EmptyState
        v-else-if="blank"
        :title="__('Nothing to forecast yet', null, 'Planeación')"
        :message="
          __(
            'It adds up your accounts, what you are owed and what you owe. Start with your accounts.',
            null,
            'Planeación',
          )
        "
        :action="__('Open Banks', null, 'Planeación')"
        data-testid="flujo-vacio"
        @action="router.push(backTo)"
      />

      <div v-else class="mx-auto w-full max-w-4xl space-y-6 px-4 pt-1 sm:px-6">
        <section :aria-label="__('Will the money last?', null, 'Planeación')">
          <h2
            class="title-face text-3xl font-semibold leading-tight"
            :class="TONE[verdict.tone]"
            data-testid="flujo-respuesta"
          >
            {{ verdict.title }}
          </h2>
          <div class="flex flex-wrap items-center justify-between gap-x-4">
            <p
              class="min-w-0 text-base text-[var(--muelle-on-surface-variant)]"
              data-testid="flujo-detalle"
            >
              {{ verdict.detail }}
            </p>
            <button
              type="button"
              :class="chipClass(false)"
              data-testid="flujo-colchon"
              @click="openCushion"
            >
              {{
                cushion
                  ? __('Cushion {0}', [whole(cushion, currency)], 'Planeación')
                  : __('Set a cushion', null, 'Planeación')
              }}
              <span class="lucide-pencil size-3.5" aria-hidden="true" />
            </button>
          </div>

          <div class="mt-3 rounded-7 bg-surface-gray-1 p-3 sm:p-4">
            <FlujoGrafica
              :weeks="weeks"
              :cushion="cushion"
              :currency="currency"
              :picked="picked"
              @pick="picked = $event"
            />
            <div
              class="mt-3 border-t border-outline-gray-1 pt-3"
              aria-live="polite"
              data-testid="flujo-semana"
            >
              <p class="text-base font-medium text-ink-gray-9">
                {{ facts.title }}
              </p>
              <dl class="mt-1 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                <div v-for="fact in facts.rows" :key="fact.key">
                  <dt class="text-sm text-[var(--muelle-on-surface-variant)]">
                    {{ fact.label }}
                  </dt>
                  <dd
                    class="num text-xl font-semibold leading-tight"
                    :class="
                      fact.value < 0 ? 'text-ink-red-7' : 'text-ink-gray-9'
                    "
                    :data-testid="`flujo-${fact.key}`"
                  >
                    {{ money(fact.value, currency) }}
                  </dd>
                </div>
              </dl>
              <div v-if="overdue.length" class="mt-1 flex flex-wrap gap-x-2">
                <button
                  v-for="row in overdue"
                  :key="row.tipo"
                  type="button"
                  :class="chipClass(false)"
                  :data-testid="row.testid"
                  @click="showOverdue(row.tipo)"
                >
                  {{ row.label }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <div
          role="table"
          :aria-label="__('Week by week', null, 'Planeación')"
          data-testid="flujo-table"
        >
          <div
            role="row"
            class="flex items-baseline gap-3 border-b border-outline-gray-1 py-2 text-sm text-[var(--muelle-on-surface-variant)]"
          >
            <span role="columnheader" class="min-w-0 flex-1">{{
              __('Week', null, 'Planeación')
            }}</span>
            <span role="columnheader" :class="[CELL, 'hidden sm:block']">{{
              __('Starts with', null, 'Planeación')
            }}</span>
            <span role="columnheader" :class="CELL">{{
              __('In', null, 'Planeación')
            }}</span>
            <span role="columnheader" :class="CELL">{{
              __('Out', null, 'Planeación')
            }}</span>
            <span role="columnheader" :class="[CELL, 'hidden sm:block']">{{
              __('Net', null, 'Planeación')
            }}</span>
            <span role="columnheader" :class="CELL">{{
              __('Left', null, 'Planeación')
            }}</span>
          </div>
          <div
            v-for="row in rows"
            :key="row.week.week_index"
            role="row"
            class="num flex min-h-11 items-center gap-3 border-b border-outline-gray-1 text-base text-ink-gray-8"
            data-testid="flujo-row"
            :data-week="row.week.week_index"
            :data-status="row.week.state"
          >
            <template v-if="row.quiet">
              <span role="cell" class="min-w-0 flex-1 whitespace-nowrap">{{
                row.count > 1
                  ? `${day(row.from)} – ${day(row.to)}`
                  : day(row.from)
              }}</span>
              <span
                role="cell"
                class="text-right text-sm text-[var(--muelle-on-surface-variant)]"
                >{{ __('Nothing due', null, 'Planeación') }}</span
              >
            </template>
            <template v-else>
              <span role="cell" class="min-w-0 flex-1 whitespace-nowrap">{{
                day(row.week.week_start)
              }}</span>
              <span role="cell" :class="[CELL, 'hidden sm:block']">{{
                whole(row.week.opening_balance, currency)
              }}</span>
              <span role="cell" :class="CELL">{{
                row.week.ins ? whole(row.week.ins, currency) : '—'
              }}</span>
              <span role="cell" :class="CELL">{{
                row.week.outs ? whole(row.week.outs, currency) : '—'
              }}</span>
              <span role="cell" :class="[CELL, 'hidden sm:block']">{{
                whole(row.week.ins - row.week.outs, currency)
              }}</span>
            </template>
            <span
              role="cell"
              :class="[
                CELL,
                'font-semibold',
                row.week.state === 'short'
                  ? 'text-ink-red-7'
                  : row.week.state === 'low'
                    ? 'text-ink-amber-8'
                    : 'text-ink-gray-9',
              ]"
              >{{ whole(row.week.closing, currency) }}</span
            >
          </div>
        </div>

        <CarteraVencida ref="cartera" :empresa="empresa" :company="company" />
      </div>
    </div>

    <BottomSheet
      v-model:open="cushionOpen"
      :title="__('Cushion', null, 'Planeación')"
      :subtitle="
        __('The least you want left at the end of a week', null, 'Planeación')
      "
      layer="bancos-colchon"
    >
      <form class="space-y-3 pb-2" @submit.prevent="saveCushion">
        <Field
          v-model="cushionDraft"
          type="money"
          :currency="currency"
          :label="__('Amount', null, 'Planeación')"
          data-autofocus
          data-testid="flujo-buffer-input"
        />
        <ChipGroup
          :model-value="Number(cushionDraft) || 0"
          :options="choices"
          :clear-value="0"
          testid="flujo-colchon"
          @update:model-value="cushionDraft = String($event)"
        />
      </form>
      <template #actions>
        <Button
          variant="solid"
          size="lg"
          class="min-h-11 w-full"
          :label="__('Save cushion', null, 'Planeación')"
          data-testid="flujo-buffer-apply"
          @click="saveCushion"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AppBar,
  BottomSheet,
  Button,
  ChipGroup,
  EmptyState,
  Field,
  chipClass,
} from '@/components/ui'
import { money } from '@/components/bancos/bancos'
import CarteraVencida from '@/components/bancos/planeacion/CarteraVencida.vue'
import FlujoGrafica from '@/components/bancos/planeacion/FlujoGrafica.vue'
import {
  answer,
  cushionChoices,
  isBlank,
  judge,
  keepCushion,
  keptCushion,
  weekRows,
} from '@/components/bancos/planeacion/flujo'
import {
  day,
  planApi,
  readFailure,
  whole,
} from '@/components/bancos/planeacion/lectura'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { scrollWithin } from '@/utils/scrollWithin'
import { tenantCurrency } from '@/utils/tenantFormat'

const api = planApi('flujo_13_semanas')
const route = useRoute()
const router = useRouter()

const TONE = {
  ok: 'text-ink-gray-9',
  warning: 'text-ink-amber-8',
  danger: 'text-ink-red-7',
}
const CELL = 'w-[4.5rem] flex-none text-right sm:w-24'

const data = ref(null)
const loading = ref(false)
const failure = ref(null)
const picked = ref(0)
const cushion = ref(0)
const cushionOpen = ref(false)
const cushionDraft = ref('')
const cartera = ref(null)

const empresa = computed(() => String(route.query.empresa || ''))
const company = computed(() => empresa.value || data.value?.company || '')
const currency = computed(() => data.value?.currency || tenantCurrency())
const companies = computed(() => {
  const names = data.value?.companies || []
  return names.length > 1
    ? names.map((name) => ({ value: name, label: name }))
    : []
})
const backTo = computed(() => ({
  name: 'Bancos',
  query: empresa.value ? { empresa: empresa.value } : {},
}))

const weeks = computed(() => judge(data.value?.semanas, cushion.value))
const blank = computed(() => isBlank(data.value, weeks.value))
const verdict = computed(() => answer(data.value, weeks.value, currency.value))
const rows = computed(() => weekRows(weeks.value))
const choices = computed(() => cushionChoices(data.value, currency.value))

const facts = computed(() => {
  const label = {
    in: __('Comes in', null, 'Planeación'),
    out: __('Goes out', null, 'Planeación'),
  }
  const week = weeks.value.find((row) => row.week_index === picked.value)
  if (week)
    return {
      title: `${day(week.week_start)} – ${day(week.week_end)}`,
      rows: [
        {
          key: 'inicio',
          label: __('Starts with', null, 'Planeación'),
          value: Number(week.opening_balance) || 0,
        },
        { key: 'entradas', label: label.in, value: week.ins },
        { key: 'salidas', label: label.out, value: week.outs },
        {
          key: 'final',
          label: __('Left', null, 'Planeación'),
          value: week.closing,
        },
      ],
    }
  const accounts = (data.value?.cuentas_efectivo || []).filter(
    (account) => Number(account.balance) !== 0,
  ).length
  const runway = data.value?.runway_semanas
  const lasts =
    runway > weeks.value.length
      ? __(
          'All 13 weeks. At this pace it lasts {0} weeks',
          [Math.floor(runway)],
          'Planeación',
        )
      : __('All 13 weeks', null, 'Planeación')
  return {
    title: lasts,
    rows: [
      {
        key: 'inicio',
        label:
          accounts > 1
            ? __('Today, in {0} accounts', [accounts], 'Planeación')
            : __('Today', null, 'Planeación'),
        value: data.value.saldo_inicial,
      },
      { key: 'entradas', label: label.in, value: data.value.entradas_13s },
      { key: 'salidas', label: label.out, value: data.value.salidas_13s },
      {
        key: 'final',
        label: __('At the end', null, 'Planeación'),
        value: data.value.saldo_final_13s,
      },
    ],
  }
})

// Overdue money is counted in the first week: said there and in the total.
const overdue = computed(() => {
  if (picked.value > 1) return []
  const owed = Number(data.value?.vencido_cobrar) || 0
  const owe = Number(data.value?.vencido_pagar) || 0
  return [
    owed > 0 && {
      tipo: 'cxc',
      testid: 'flujo-vencido-cobrar',
      label: __(
        'Overdue to you {0}',
        [whole(owed, currency.value)],
        'Planeación',
      ),
    },
    owe > 0 && {
      tipo: 'cxp',
      testid: 'flujo-vencido-pagar',
      label: __(
        'You owe overdue {0}',
        [whole(owe, currency.value)],
        'Planeación',
      ),
    },
  ].filter(Boolean)
})

function setCompany(next) {
  const query = { ...route.query }
  if (next) query.empresa = next
  else delete query.empresa
  router.replace({ query })
}

async function showOverdue(tipo) {
  cartera.value?.show(tipo)
  await nextTick()
  scrollWithin(cartera.value?.$el)
}

function openCushion() {
  cushionDraft.value = cushion.value ? String(cushion.value) : ''
  cushionOpen.value = true
}
// The weeks are judged here, so the cushion answers without asking the server.
function saveCushion() {
  const amount = Number(String(cushionDraft.value).replace(/[^\d.]/g, '')) || 0
  cushion.value = Math.round(amount * 100) / 100
  keepCushion(company.value, cushion.value)
  cushionOpen.value = false
}

let turn = 0
async function load() {
  const mine = ++turn
  loading.value = true
  failure.value = null
  try {
    const result = await api('obtener_flujo_13_semanas', {
      weeks: 13,
      min_cash_buffer: keptCushion(company.value) || undefined,
      company: empresa.value,
    })
    if (mine !== turn) return
    data.value = result
    cushion.value = keptCushion(company.value)
  } catch (error) {
    // what is already on screen stays when a quiet re-read fails
    if (mine === turn && !data.value) failure.value = readFailure(error)
  } finally {
    if (mine === turn) loading.value = false
  }
}

watch(
  empresa,
  () => {
    data.value = null
    picked.value = 0
    load()
  },
  { immediate: true },
)
useReloadOnReturn(
  () => {
    load()
    cartera.value?.reload()
  },
  { minIntervalMs: 60000 },
)
</script>
