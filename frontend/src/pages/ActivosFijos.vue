<template>
  <!-- Bancos › Activos fijos (/crm/bancos/activos): what do my things cost me?
       What they are worth against what they cost, the depreciation still to
       book, then each asset with its own bar; a tap opens it whole. Server:
       doco.workspaces.activos_monedas and activos_ciclo. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-testid="activos-fijos"
  >
    <AppBar
      :title="__('Fixed assets', null, 'Planeación')"
      :context="__('Banks', null, 'Planeación')"
      :back="{ name: 'Bancos' }"
      :back-label="__('Back to Banks', null, 'Planeación')"
      :scopes="companies"
      :scope="data?.company || ''"
      :scope-title="__('Company', null, 'Planeación')"
      :loading="loading && !!data"
      @update:scope="pickCompany"
    >
      <template #actions>
        <button
          v-if="data"
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-8"
          :aria-label="__('More', null, 'Planeación')"
          :title="__('More', null, 'Planeación')"
          data-testid="activos-mas"
          @click="show('more')"
        >
          <span class="lucide-ellipsis-vertical size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-testid="activos-monedas-error"
        @action="load"
      />
      <EmptyState
        v-else-if="!data"
        state="loading"
        :title="__('Adding up your assets…', null, 'Planeación')"
        data-testid="activos-monedas-loading"
      />
      <EmptyState
        v-else-if="!rows.length && !category"
        :title="__('No assets yet', null, 'Planeación')"
        :message="
          __(
            'Record your equipment, furniture and vehicles to know what they are worth and what they cost you each month.',
            null,
            'Planeación',
          )
        "
        :action="
          data.capabilities?.create ? __('New asset', null, 'Planeación') : ''
        "
        data-testid="activos-empty"
        @action="show('new')"
      />
      <div v-else class="mx-auto w-full max-w-3xl px-4 pt-1 sm:px-6">
        <section
          :aria-label="__('What do my things cost me?', null, 'Planeación')"
        >
          <h2
            class="title-face text-3xl font-semibold leading-tight text-ink-gray-9 [text-wrap:balance]"
            data-testid="activos-respuesta"
          >
            {{ assetAnswer(totals, currency, seen) }}
          </h2>
          <p
            v-if="!seen"
            class="mb-3 mt-0.5 text-base text-[var(--muelle-on-surface-variant)]"
            data-testid="activos-sin-costo"
          >
            {{
              __(
                'What they cost and what they are worth is not shown: you do not see costs.',
                null,
                'Planeación',
              )
            }}
          </p>
          <p
            v-if="seen"
            class="num mt-0.5 text-base text-[var(--muelle-on-surface-variant)]"
            data-testid="activos-detalle"
          >
            {{
              __(
                'They cost {0} and have used up {1}',
                [whole(totals.cost, currency), whole(totals.worn, currency)],
                'Planeación',
              )
            }}
          </p>
          <BarraUso
            v-if="seen"
            class="my-4"
            :used="totals.used"
            :label="__('Depreciated', null, 'Planeación')"
          />
          <div
            v-if="due"
            class="mb-3 flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-7 bg-surface-gray-1 px-4 py-2.5"
            data-testid="activos-pendiente"
          >
            <span class="num text-base font-medium text-ink-gray-9">{{
              __(
                '{0} of depreciation to book',
                [whole(due, currency)],
                'Planeación',
              )
            }}</span>
            <Button
              v-if="data.capabilities?.depreciate"
              class="min-h-11"
              :label="__('Review and book', null, 'Planeación')"
              data-testid="btn-correr-depreciacion"
              @click="show('book')"
            />
          </div>
        </section>

        <FilterChips
          v-if="chips.length > 2"
          class="-mx-4"
          :model-value="category"
          :chips="chips"
          :label="__('Category', null, 'Planeación')"
          data-testid="activos-categorias"
          @update:model-value="pickCategory"
        />

        <ListGroup tag="ul" data-testid="activos-lista">
          <li v-for="row in live" :key="row.name" :data-asset="row.name">
            <button
              type="button"
              class="state-layer block w-full px-4 py-3 text-left"
              @click="openAsset(row)"
            >
              <span class="flex items-baseline justify-between gap-3">
                <span
                  class="min-w-0 break-words text-base font-medium text-ink-gray-9"
                  >{{ row.asset_name }}</span
                >
                <span
                  v-if="seen"
                  class="num flex-none text-lg font-semibold text-ink-gray-9"
                  >{{ whole(row.worth, currency) }}</span
                >
              </span>
              <BarraUso
                v-if="seen"
                class="my-2.5"
                :used="row.used"
                :label="row.asset_name"
              />
              <span
                class="num flex flex-wrap items-center justify-between gap-x-3 text-sm text-[var(--muelle-on-surface-variant)]"
              >
                <span class="min-w-0">{{
                  assetLine(row, (data.locations || []).length > 1)
                }}</span>
                <span v-if="seen">{{
                  __('of {0}', [whole(row.cost, currency)], 'Planeación')
                }}</span>
              </span>
              <StatusChip
                v-if="row.state"
                class="mt-1.5"
                :label="row.state.label"
                :tone="row.state.tone"
              />
            </button>
          </li>
        </ListGroup>

        <template v-if="gone.length">
          <button
            type="button"
            class="press mt-3 flex min-h-11 items-center gap-2 rounded-full pr-3 text-base font-medium text-ink-gray-8"
            :aria-expanded="String(goneOpen)"
            data-testid="activos-idos"
            @click="goneOpen = !goneOpen"
          >
            <span
              class="lucide-chevron-right size-5 transition-transform"
              :class="goneOpen ? 'rotate-90' : ''"
              aria-hidden="true"
            />
            {{ __('Sold or written off', null, 'Planeación') }}
            <span class="num font-normal">{{ gone.length }}</span>
          </button>
          <ExpandTransition>
            <ListGroup v-if="goneOpen" tag="ul">
              <li v-for="row in gone" :key="row.name" :data-asset="row.name">
                <ListRow
                  icon="lucide-archive"
                  :title="row.asset_name"
                  :subtitle="`${row.state?.label || ''}, ${assetLine(row, false)}`"
                  :meta="seen ? whole(row.cost, currency) : ''"
                  @click="openAsset(row)"
                />
              </li>
            </ListGroup>
          </ExpandTransition>
        </template>
      </div>
    </div>

    <Fab
      v-if="data?.capabilities?.create && rows.length"
      :label="__('New asset', null, 'Planeación')"
      data-testid="btn-nuevo-activo"
      @click="show('new')"
    />

    <BottomSheet
      v-model:open="sheets.more"
      :title="__('Fixed assets', null, 'Planeación')"
      flush
      layer="bancos-activos-mas"
    >
      <ListRow
        v-if="data?.capabilities?.depreciate"
        icon="lucide-calendar-check-2"
        :title="__('Book depreciation', null, 'Planeación')"
        data-testid="mas-depreciar"
        @click="show('book')"
      />
      <ListRow
        icon="lucide-calculator"
        :title="__('Try a depreciation', null, 'Planeación')"
        data-testid="btn-open-schedule"
        @click="show('try')"
      />
      <ListRow
        icon="lucide-arrow-left-right"
        :title="__('Moves between places and people', null, 'Planeación')"
        data-testid="btn-refresh-transfers"
        @click="show('moves')"
      />
    </BottomSheet>
    <ActivoSheet
      v-if="mounted.asset"
      v-model:open="sheets.asset"
      :asset="picked"
      :company="data?.company"
      :currency="currency"
      :today="data?.as_of_date"
      :can-write="canWrite"
      :cost-visible="seen"
      @draft="onDraft"
    />
    <NuevoActivoSheet
      v-if="mounted.new"
      v-model:open="sheets.new"
      :data="data"
      :currency="currency"
      @saved="onSaved"
    />
    <DepreciarSheet
      v-if="mounted.book"
      v-model:open="sheets.book"
      :company="data?.company"
      :currency="currency"
      :today="data?.as_of_date"
      :can-draft="canWrite"
      @done="onDone"
    />
    <SimularSheet
      v-if="mounted.try"
      v-model:open="sheets.try"
      :assets="seen ? rows : []"
      :currency="currency"
      :today="data?.as_of_date"
    />
    <BottomSheet
      v-if="mounted.moves"
      v-model:open="sheets.moves"
      :title="__('Moves between places and people', null, 'Planeación')"
      layer="bancos-traslados"
    >
      <TrasladosLista :company="data?.company" />
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, reactive, ref } from 'vue'
import { toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  ExpandTransition,
  Fab,
  FilterChips,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import BarraUso from '@/components/bancos/planeacion/BarraUso.vue'
import {
  assetAnswer,
  assetLine,
  assetRows,
  assetTotals,
} from '@/components/bancos/planeacion/activos'
import {
  planApi,
  readFailure,
  whole,
} from '@/components/bancos/planeacion/lectura'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { tenantCurrency } from '@/utils/tenantFormat'

const part = (load) => defineAsyncComponent(load)
const ActivoSheet = part(
  () => import('@/components/bancos/planeacion/ActivoSheet.vue'),
)
const NuevoActivoSheet = part(
  () => import('@/components/bancos/planeacion/NuevoActivoSheet.vue'),
)
const DepreciarSheet = part(
  () => import('@/components/bancos/planeacion/DepreciarSheet.vue'),
)
const SimularSheet = part(
  () => import('@/components/bancos/planeacion/SimularSheet.vue'),
)
const TrasladosLista = part(
  () => import('@/components/bancos/planeacion/TrasladosLista.vue'),
)

const api = planApi('activos_monedas')
// The most assets the server lists in one answer.
const LISTED = 200

const data = ref(null)
const failure = ref(null)
const loading = ref(false)
const company = ref('')
const category = ref('')
// the shop has more assets than one answer brings: a category is asked for
const capped = ref(false)
const picked = ref(null)
const goneOpen = ref(false)
const names = ['more', 'asset', 'new', 'book', 'try', 'moves']
const none = () => Object.fromEntries(names.map((name) => [name, false]))
const sheets = reactive(none())
const mounted = reactive(none())

const currency = computed(() => data.value?.currency || tenantCurrency())
const companies = computed(() => {
  const list = data.value?.companies || []
  return list.length > 1
    ? list.map((name) => ({ value: name, label: name }))
    : []
})
const canWrite = computed(() =>
  Boolean(
    data.value?.capabilities?.depreciate || data.value?.capabilities?.create,
  ),
)
// Whoever does not see costs gets the assets without a single amount: never as $0.00.
const seen = computed(() => data.value?.cost_visible !== false)
const rows = computed(() => assetRows(data.value?.assets))
const shown = computed(() =>
  category.value
    ? rows.value.filter((row) => row.asset_category === category.value)
    : rows.value,
)
const live = computed(() => shown.value.filter((row) => !row.gone))
const gone = computed(() => shown.value.filter((row) => row.gone))
const totals = computed(() => assetTotals(shown.value))
// What is due is one figure for the shop, whatever the list shows.
const due = computed(
  () => Number(data.value?.kpis?.monthly_depreciation_due) || 0,
)
const chips = computed(() => {
  const held = new Set(rows.value.map((row) => row.asset_category))
  const own = (data.value?.categories || []).filter(
    (name) => held.has(name) || capped.value,
  )
  return [
    { value: '', label: __('All', null, 'Planeación') },
    ...own.map((name) => ({ value: name, label: name })),
  ]
})

/** Opens one sheet and closes the rest: a sheet never sits on another. */
function show(name) {
  Object.assign(sheets, none())
  mounted[name] = true
  sheets[name] = true
}
function openAsset(row) {
  picked.value = row
  show('asset')
}
function onDraft(answer) {
  toast.success(
    __('Draft {0} is waiting for review', [answer.journal_entry], 'Planeación'),
  )
  load()
}
function onSaved(name) {
  toast.success(__('{0} is recorded', [name], 'Planeación'))
  load()
}
function onDone(words) {
  toast.success(words)
  load()
}

function pickCompany(next) {
  company.value = next
  category.value = ''
  capped.value = false
  load()
}
function pickCategory(next) {
  category.value = next
  if (capped.value) load()
}

let turn = 0
async function load() {
  const mine = ++turn
  loading.value = true
  failure.value = null
  try {
    const answer = await api('listar_activos', {
      company: company.value,
      category: capped.value ? category.value : '',
    })
    if (mine !== turn) return
    data.value = answer
    capped.value ||= (answer.assets || []).length >= LISTED
  } catch (error) {
    if (mine === turn && !data.value) failure.value = readFailure(error)
  } finally {
    if (mine === turn) loading.value = false
  }
}
onMounted(load)
useReloadOnReturn(load, { minIntervalMs: 60000 })
</script>
