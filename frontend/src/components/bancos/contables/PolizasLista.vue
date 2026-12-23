<template>
  <!-- The journal: the newest entries by day, each named by what it was for.
       A row opens its lines in place, with what can be done to it. -->
  <div
    class="mx-auto w-full max-w-4xl flex-none pb-24 lg:pb-10"
    data-tab-polizas
  >
    <SearchPanel
      :query="search"
      :placeholder="__('Folio, concept or kind', null, 'Contabilidad')"
      :label="__('Search entries', null, 'Contabilidad')"
      data-polizas-search
      @update:query="onSearch"
    />
    <FilterChips
      :model-value="estado"
      :chips="chips"
      :deselectable="false"
      :label="__('State', null, 'Contabilidad')"
      @update:model-value="
        (next) => next && $emit('query', { estado: next === 'all' ? '' : next })
      "
    />

    <p
      v-if="data?.acc_frozen_upto"
      class="flex items-center gap-1.5 px-4 pt-1 text-base text-ink-gray-7"
      data-polizas-frozen-note
    >
      <span class="lucide-lock size-4 flex-none" aria-hidden="true" />
      {{
        __('Closed up to {0}', [shortDay(data.acc_frozen_upto)], 'Contabilidad')
      }}
    </p>

    <EmptyState
      v-if="problem"
      :state="problem.state"
      :title="
        problem.state === 'denied'
          ? __('You cannot see the journal', null, 'Contabilidad')
          : __('The journal could not be read', null, 'Contabilidad')
      "
      :message="problem.message"
      :action="
        problem.state === 'denied' ? '' : __('Retry', null, 'Contabilidad')
      "
      data-polizas-error
      @action="load"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Reading the books…', null, 'Contabilidad')"
    />
    <EmptyState
      v-else-if="!data.polizas.length"
      state="empty"
      :title="
        search
          ? __('No entry says «{0}»', [search], 'Contabilidad')
          : __('No entries here', null, 'Contabilidad')
      "
      :message="
        search
          ? __(
              'The search reads the newest {0} entries.',
              [LISTED],
              'Contabilidad',
            )
          : ''
      "
      :action="
        search && search === asked
          ? __('Open {0}', [asked], 'Contabilidad')
          : ''
      "
      @action="$router.push(polizaRecord(asked))"
    />

    <div v-else data-polizas-list>
      <section
        v-for="group in groups"
        :key="group.day"
        :aria-label="group.label"
      >
        <h2 class="px-4 pb-1 pt-4 text-sm font-medium text-ink-gray-6">
          {{ group.label }}
        </h2>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="row in group.rows"
            :key="row.name"
            :data-poliza-row="row.name"
          >
            <button
              type="button"
              class="state-layer flex min-h-14 w-full items-start gap-3 px-4 py-2.5 text-left"
              :aria-expanded="String(opened === row.name)"
              data-poliza-abrir
              @click="opened = opened === row.name ? '' : row.name"
            >
              <span class="min-w-0 flex-1">
                <span
                  class="line-clamp-2 break-words text-md font-medium leading-snug"
                  :class="
                    row.status_key === 'cancelled'
                      ? 'text-ink-gray-6'
                      : 'text-ink-gray-9'
                  "
                  >{{
                    row.user_remark || voucherTypeLabel(row.voucher_type)
                  }}</span
                >
                <span
                  class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-gray-6"
                >
                  <span class="num">{{ row.name }}</span>
                  <span v-if="row.voucher_type !== 'Journal Entry'">{{
                    voucherTypeLabel(row.voucher_type)
                  }}</span>
                  <span v-if="row.reversed_by" data-poliza-reversed-tag>{{
                    __('Reversed by {0}', [row.reversed_by], 'Contabilidad')
                  }}</span>
                  <span v-else-if="row.is_reversal">{{
                    __('Reversal', null, 'Contabilidad')
                  }}</span>
                </span>
              </span>
              <span
                class="flex flex-none flex-col-reverse items-end gap-1 sm:flex-row sm:items-center sm:gap-3"
              >
                <StatusChip
                  v-if="row.status_key !== 'submitted'"
                  :label="row.status"
                  :tone="row.status_key === 'draft' ? 'warning' : 'neutral'"
                />
                <span
                  class="num whitespace-nowrap text-md font-semibold"
                  :class="
                    row.status_key === 'cancelled'
                      ? 'text-ink-gray-6'
                      : 'text-ink-gray-9'
                  "
                  >{{ money(row.total_debit, currency) }}</span
                >
              </span>
            </button>

            <ExpandTransition>
              <div
                v-if="opened === row.name"
                class="mx-4 mb-3 rounded-6 bg-surface-gray-1 p-3"
                data-poliza-lines
              >
                <div
                  class="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-4 gap-y-1.5 text-base text-ink-gray-9"
                >
                  <span class="text-sm text-ink-gray-6">{{
                    __('Account', null, 'Contabilidad')
                  }}</span>
                  <span class="text-right text-sm text-ink-gray-6">{{
                    __('Debit', null, 'Contabilidad')
                  }}</span>
                  <span class="text-right text-sm text-ink-gray-6">{{
                    __('Credit', null, 'Contabilidad')
                  }}</span>
                  <template v-for="(line, i) in row.accounts" :key="i">
                    <span class="min-w-0 break-words">
                      {{ line.account }}
                      <span
                        v-if="line.party || line.cost_center"
                        class="block text-sm text-ink-gray-6"
                        >{{
                          [line.party, line.cost_center]
                            .filter(Boolean)
                            .join(', ')
                        }}</span
                      >
                    </span>
                    <span class="num text-right">{{
                      line.debit ? money(line.debit, currency) : ''
                    }}</span>
                    <span class="num text-right">{{
                      line.credit ? money(line.credit, currency) : ''
                    }}</span>
                  </template>
                </div>
                <div class="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="lg"
                    icon-left="lucide-file-text"
                    :label="
                      row.status_key === 'draft'
                        ? __('Open to post it', null, 'Contabilidad')
                        : __('Open the entry', null, 'Contabilidad')
                    "
                    :route="polizaRecord(row.name)"
                    data-poliza-documento
                  />
                  <Button
                    v-if="row.reversible"
                    size="lg"
                    icon-left="lucide-rotate-ccw"
                    :label="__('Reverse', null, 'Contabilidad')"
                    :data-poliza-revert="row.name"
                    @click="askRevert(row)"
                  />
                </div>
              </div>
            </ExpandTransition>
          </li>
        </ul>
      </section>
      <p
        v-if="data.polizas.length >= LISTED"
        class="px-4 pt-4 text-base text-ink-gray-6"
      >
        {{ __('These are the newest {0} entries.', [LISTED], 'Contabilidad') }}
      </p>
    </div>

    <PolizaNuevaSheet
      v-if="data && composerUsed"
      v-model:open="composer"
      :data="data"
      :company="company || data.company || ''"
      :currency="currency"
      @saved="onSaved"
    />
    <RevertirSheet
      v-if="target"
      v-model:open="reverting"
      :row="target"
      :company="company || data?.company || ''"
      :currency="currency"
      @saved="onSaved"
    />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from 'vue'
import {
  Button,
  EmptyState,
  ExpandTransition,
  FilterChips,
  SearchPanel,
  StatusChip,
} from '@/components/ui'
import { groupByDay, money } from '@/components/bancos/bancos'
import { readProblem } from '@/components/bancos/contables/contable'
import { shortDay } from '@/components/bancos/contables/periodos'
import {
  LISTED,
  polizaRecord,
  polizasApi,
  voucherTypeLabel,
} from '@/components/bancos/contables/poliza'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { tenantCurrency } from '@/utils/tenantFormat'

const PolizaNuevaSheet = defineAsyncComponent(
  () => import('@/components/bancos/contables/PolizaNuevaSheet.vue'),
)
const RevertirSheet = defineAsyncComponent(
  () => import('@/components/bancos/contables/RevertirSheet.vue'),
)

const props = defineProps({
  company: { type: String, default: '' },
  /** all · submitted · draft · cancelled, from the address. */
  estado: { type: String, default: 'all' },
  /** What the address asks to find: a folio another page linked. */
  asked: { type: String, default: '' },
})
const emit = defineEmits(['banner', 'loading', 'can-create', 'query'])

const data = shallowRef(null)
const problem = ref(null)
const search = ref(props.asked)
const opened = ref('')
const composer = ref(false)
const composerUsed = ref(false)
const reverting = ref(false)
const target = shallowRef(null)

const currency = computed(() => data.value?.currency || tenantCurrency())
const chips = computed(() => [
  { value: 'all', label: __('All', null, 'Contabilidad') },
  { value: 'draft', label: __('Drafts', null, 'Contabilidad') },
  { value: 'submitted', label: __('Posted', null, 'Contabilidad') },
  { value: 'cancelled', label: __('Cancelled', null, 'Contabilidad') },
])
const groups = computed(() =>
  groupByDay(
    (data.value?.polizas || []).map((p) => ({ ...p, date: p.posting_date })),
  ),
)

let sequence = 0
let shownFor = ''
async function load() {
  const mine = ++sequence
  const args = {
    company: props.company,
    estado: props.estado === 'all' ? '' : props.estado,
    query: search.value.trim(),
  }
  const asked = JSON.stringify(args)
  emit('loading', true)
  problem.value = null
  try {
    const answer = await polizasApi('listar_polizas', args)
    if (mine !== sequence) return
    data.value = answer
    shownFor = asked
    emit('can-create', Boolean(answer.can_create))
    // A folio that was asked for opens: that is what it was asked for.
    if (props.asked && answer.polizas.length === 1)
      opened.value = answer.polizas[0].name
  } catch (error) {
    // The same list refreshed: the one on screen stays, the next may work.
    if (mine === sequence && shownFor !== asked)
      problem.value = readProblem(error)
  } finally {
    if (mine === sequence) emit('loading', false)
  }
}

let timer = 0
function onSearch(value) {
  search.value = value
  clearTimeout(timer)
  timer = setTimeout(load, 250)
}
onBeforeUnmount(() => clearTimeout(timer))

function askRevert(row) {
  target.value = row
  reverting.value = true
}
function onSaved(words) {
  emit('banner', words)
  load()
}
function openComposer() {
  composerUsed.value = true
  composer.value = true
}
defineExpose({ openComposer })

watch(
  () => props.asked,
  (value) => (search.value = value),
)
watch(() => [props.company, props.estado, props.asked].join('|'), load, {
  immediate: true,
})
// A sheet being filled in keeps the list still behind it.
useReloadOnReturn(() => composer.value || reverting.value || load(), {
  minIntervalMs: 30000,
})
</script>
