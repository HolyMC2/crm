<template>
  <!-- The accountant's companies (/crm/cartera): who needs them today, and each
       thing that waits is the way to settle it. A company of another site opens
       there. Server: crm.api.cartera. -->
  <div
    class="relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-cartera-page
  >
    <AppBar
      :title="__('Companies', null, 'Cartera')"
      :context="__('Accounting', null, 'Cartera')"
      :back="{ name: 'Bancos' }"
      :back-label="__('Back to Bancos', null, 'Cartera')"
      :loading="loading && !!data"
    />

    <div ref="scroller" class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-10">
      <EmptyState
        v-if="problem"
        :state="problem.state"
        :title="
          problem.state === 'denied'
            ? __('You cannot see the companies', null, 'Cartera')
            : __('The companies could not be read', null, 'Cartera')
        "
        :message="problem.message"
        :action="problem.state === 'denied' ? '' : __('Retry', null, 'Cartera')"
        data-cartera-error
        @action="load"
      />
      <EmptyState
        v-else-if="!data"
        state="loading"
        :title="__('Reviewing the companies…', null, 'Cartera')"
      />
      <EmptyState
        v-else-if="!empresas.length"
        state="empty"
        :title="__('No company yet', null, 'Cartera')"
        :message="
          __(
            'A company shows here when its administrator gives you access.',
            null,
            'Cartera',
          )
        "
      />

      <div v-else class="mx-auto w-full max-w-6xl">
        <section class="px-4 pb-2" data-cartera-resumen>
          <h2
            class="title-face text-3xl font-semibold leading-tight text-ink-gray-9"
          >
            {{ heading }}
          </h2>
          <p v-if="totals" class="mt-1 text-base text-ink-gray-7">
            {{ totals }}
          </p>
        </section>

        <SearchPanel
          v-if="empresas.length > 1"
          :query="search"
          :placeholder="__('Company or tax ID', null, 'Cartera')"
          :label="__('Search companies', null, 'Cartera')"
          @update:query="(value) => (search = value)"
        />
        <FilterChips
          v-if="chips.length > 2"
          v-model="estado"
          :chips="chips"
          :label="__('State', null, 'Cartera')"
        />

        <EmptyState
          v-if="!shown.length"
          state="empty"
          :title="__('No company matches', null, 'Cartera')"
          :action="__('See them all', null, 'Cartera')"
          data-cartera-sin-coincidencias
          @action="showAll"
        />
        <template v-else>
          <div
            v-if="table"
            class="grid gap-3 border-b border-outline-gray-1 px-4 py-2 text-sm text-ink-gray-6"
            :style="COLUMNS"
          >
            <span>{{ __('Company', null, 'Cartera') }}</span>
            <span>{{ __('Waiting', null, 'Cartera') }}</span>
            <span class="text-right">{{
              __('Owed to it', null, 'Cartera')
            }}</span>
            <span class="text-right">{{ __('It owes', null, 'Cartera') }}</span>
            <span>{{ __('Last close', null, 'Cartera') }}</span>
            <span />
          </div>
          <ul class="divide-y divide-outline-gray-1" data-cartera-list>
            <li
              v-for="empresa in shown"
              :key="empresa.id"
              class="gap-x-3 gap-y-1 px-4 py-3"
              :class="table ? 'grid items-center' : 'flex flex-col'"
              :style="table ? COLUMNS : undefined"
              :data-cartera-card="empresa.company"
              :data-status="empresa.status"
            >
              <component
                :is="table ? 'div' : Tap"
                class="flex w-full min-w-0 items-start gap-3 text-left"
                :aria-expanded="
                  table ? undefined : String(opened === empresa.id)
                "
                data-cartera-abrir
                @click="toggle(empresa)"
              >
                <span class="min-w-0 flex-1">
                  <span
                    class="line-clamp-2 break-words text-md font-medium leading-snug text-ink-gray-9"
                    :title="empresa.company_name || empresa.company"
                    data-cartera-company
                    >{{ empresa.company_name || empresa.company }}</span
                  >
                  <span
                    class="flex flex-wrap items-center gap-x-3 text-sm text-ink-gray-6"
                  >
                    <span class="num" data-cartera-rfc>{{
                      empresa.rfc || __('No tax ID', null, 'Cartera')
                    }}</span>
                    <StatusChip
                      v-if="table && empresa.status === 'urgente'"
                      :label="__('Urgent', null, 'Cartera')"
                      tone="danger"
                      data-cartera-status
                    />
                    <span v-if="empresa.external && empresa.tenant">{{
                      empresa.tenant
                    }}</span>
                  </span>
                </span>
                <StatusChip
                  v-if="!table && empresa.status === 'urgente'"
                  :label="__('Urgent', null, 'Cartera')"
                  tone="danger"
                  data-cartera-status
                />
                <span
                  v-if="!table"
                  :class="
                    opened === empresa.id
                      ? 'lucide-chevron-up'
                      : 'lucide-chevron-down'
                  "
                  class="mt-0.5 size-5 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
              </component>

              <div
                class="flex min-w-0 flex-wrap items-center gap-x-2"
                data-cartera-pendientes
              >
                <template
                  v-for="(item, i) in empresa.pendientes"
                  :key="item.key"
                >
                  <Door
                    v-if="item.to"
                    :to="item.to"
                    :external="empresa.external"
                    :class="chipClass(i === firstDoor(empresa))"
                    :data-pendiente="item.key"
                    >{{ item.label }}</Door
                  >
                  <span
                    v-else
                    class="py-2 text-base text-ink-gray-7"
                    :data-pendiente="item.key"
                    >{{ item.label }}</span
                  >
                </template>
                <span
                  v-if="!empresa.pendientes.length"
                  class="flex items-center gap-1.5 text-base text-ink-gray-6"
                >
                  <span
                    class="lucide-circle-check size-4 flex-none text-ink-green-8"
                    aria-hidden="true"
                  />
                  {{ __('Up to date', null, 'Cartera') }}
                </span>
              </div>

              <template v-if="table">
                <span
                  class="num whitespace-nowrap text-right text-base text-ink-gray-9"
                  >{{ amount(empresa.open_ar_total, empresa) }}</span
                >
                <span
                  class="num whitespace-nowrap text-right text-base text-ink-gray-9"
                  >{{ amount(empresa.open_ap_total, empresa) }}</span
                >
                <span class="text-base text-ink-gray-7">{{
                  lastClose(empresa)
                }}</span>
                <span
                  class="flex justify-self-end rounded-full bg-surface-gray-1"
                  data-cartera-links
                >
                  <Door
                    v-for="door in DOORS"
                    :key="door.key"
                    :to="doorOf(empresa, door.path)"
                    :external="empresa.external"
                    class="press flex size-10 items-center justify-center rounded-full text-ink-gray-7"
                    :aria-label="doorName(door, empresa)"
                    :title="door.label()"
                    :data-cartera-link="door.key"
                  >
                    <span :class="[door.icon, 'size-5']" aria-hidden="true" />
                  </Door>
                </span>
              </template>
              <ExpandTransition v-else>
                <div v-if="opened === empresa.id" data-cartera-detalle>
                  <dl
                    class="mt-1 grid grid-cols-2 gap-x-4 gap-y-2 rounded-6 bg-surface-gray-1 px-4 py-3"
                  >
                    <div v-for="fact in facts(empresa)" :key="fact.label">
                      <dt class="text-sm text-ink-gray-6">{{ fact.label }}</dt>
                      <dd class="num text-md font-semibold text-ink-gray-9">
                        {{ fact.value }}
                      </dd>
                    </div>
                  </dl>
                  <nav
                    class="mt-1 flex flex-wrap gap-x-2"
                    :aria-label="empresa.company_name || empresa.company"
                    data-cartera-links
                  >
                    <Door
                      v-for="door in DOORS"
                      :key="door.key"
                      :to="doorOf(empresa, door.path)"
                      :external="empresa.external"
                      :class="chipClass(false)"
                      :data-cartera-link="door.key"
                    >
                      <span
                        :class="[door.icon, 'size-4 flex-none']"
                        aria-hidden="true"
                      />
                      {{ door.label() }}
                    </Door>
                  </nav>
                </div>
              </ExpandTransition>
            </li>
          </ul>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, h, onMounted, ref, shallowRef } from 'vue'
import { RouterLink } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  ExpandTransition,
  FilterChips,
  SearchPanel,
  StatusChip,
  chipClass,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import { doorOf, pendientesDe } from '@/components/bancos/carteraPendientes'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { useTableWidth } from '@/composables/useTableWidth'
import { formatDate } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

const COLUMNS = {
  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr) 6.5rem 6.5rem 5rem 10rem',
}
const DOORS = [
  {
    key: 'bancos',
    path: '/bancos',
    icon: 'lucide-landmark',
    label: () => __('Banks', null, 'Cartera'),
  },
  {
    key: 'estados',
    path: '/bancos/estados',
    icon: 'lucide-file-text',
    label: () => __('Statements', null, 'Cartera'),
  },
  {
    key: 'cierre',
    path: '/bancos/cierre',
    icon: 'lucide-lock',
    label: () => __('Close', null, 'Cartera'),
  },
  {
    key: 'polizas',
    path: '/bancos/polizas',
    icon: 'lucide-book-open',
    label: () => __('Journal entries', null, 'Cartera'),
  },
]

// A company of this site opens here, Contador beside it; one of another site,
// in its own tab.
const Door = ({ to, external }, { slots, attrs }) => {
  if (!external && !to.startsWith('/contador'))
    return h(RouterLink, { ...attrs, to }, slots)
  const tab = external ? { target: '_blank', rel: 'noopener noreferrer' } : {}
  return h('a', { ...attrs, href: to, ...tab }, slots.default?.())
}
Door.props = ['to', 'external']
Door.inheritAttrs = false
// A native button: `<component :is="'button'">` would resolve to the kit's.
// It hands every attribute on: by itself a function component keeps aria-* back.
const Tap = (_, { slots, attrs }) =>
  h('button', { type: 'button', ...attrs }, slots.default?.())
Tap.inheritAttrs = false

const data = shallowRef(null)
const loading = ref(false)
const problem = ref(null)
const estado = ref('')
const search = ref('')
const opened = ref('')
const scroller = ref(null)
const table = useTableWidth(scroller, 960)

const empresas = computed(() =>
  (data.value?.empresas || []).map((empresa) => ({
    ...empresa,
    pendientes: pendientesDe(empresa),
  })),
)
const count = (status) =>
  empresas.value.filter((e) => e.status === status).length
const chips = computed(() => [
  {
    value: '',
    label: __('All', null, 'Cartera'),
    count: empresas.value.length,
  },
  ...[
    { value: 'urgente', label: __('Urgent', null, 'Cartera') },
    { value: 'atencion', label: __('Waiting', null, 'Cartera') },
    { value: 'al_dia', label: __('Up to date', null, 'Cartera') },
  ]
    .map((chip) => ({ ...chip, count: count(chip.value) }))
    .filter((chip) => chip.count || chip.value === estado.value),
])
const shown = computed(() =>
  empresas.value.filter(
    (e) =>
      (!estado.value || e.status === estado.value) &&
      matchTokens(search.value, e.company_name, e.company, e.rfc, e.tenant),
  ),
)

const heading = computed(() => {
  const waiting = count('urgente') + count('atencion')
  const all = empresas.value.length
  if (!waiting)
    return all === 1
      ? __('Your company is up to date', null, 'Cartera')
      : __('Every company is up to date', null, 'Cartera')
  return all === 1
    ? __('Your company needs you', null, 'Cartera')
    : __('{0} of {1} companies need you', [waiting, all], 'Cartera')
})
const totals = computed(() => {
  const movements = Number(data.value?.kpis?.movimientos_sin_explicar) || 0
  const months = Number(data.value?.kpis?.periodos_por_cerrar) || 0
  return [
    movements &&
      (movements === 1
        ? __('1 movement to explain', null, 'Cartera')
        : __('{0} movements to explain', [movements], 'Cartera')),
    months &&
      (months === 1
        ? __('1 company to close', null, 'Cartera')
        : __('{0} companies to close', [months], 'Cartera')),
  ]
    .filter(Boolean)
    .join(', ')
})

// The one thing to do first is lit; the rest wait beside it.
const firstDoor = (empresa) => empresa.pendientes.findIndex((item) => item.to)
const amount = (value, empresa) =>
  money(value, empresa.currency || tenantCurrency())
const lastClose = (empresa) =>
  empresa.accounts_frozen_upto
    ? formatDate(empresa.accounts_frozen_upto, { relative: false })
    : __('Never', null, 'Cartera')
const doorName = (door, empresa) =>
  __(
    '{0} of {1}',
    [door.label(), empresa.company_name || empresa.company],
    'Cartera',
  )
const facts = (empresa) => [
  {
    label: __('Owed to it', null, 'Cartera'),
    value: amount(empresa.open_ar_total, empresa),
  },
  {
    label: __('It owes', null, 'Cartera'),
    value: amount(empresa.open_ap_total, empresa),
  },
  {
    label: __('Last close', null, 'Cartera'),
    value: lastClose(empresa),
  },
]

function toggle(empresa) {
  if (!table.value) opened.value = opened.value === empresa.id ? '' : empresa.id
}
function showAll() {
  estado.value = ''
  search.value = ''
}

let sequence = 0
async function load() {
  const mine = ++sequence
  loading.value = true
  problem.value = null
  try {
    const answer = await call('crm.api.cartera.resumen_cartera', {})
    if (mine === sequence) data.value = answer
  } catch (error) {
    // The companies already on screen stay; the next refresh may work.
    if (mine === sequence && !data.value)
      problem.value = {
        state: error?.exc_type === 'PermissionError' ? 'denied' : 'error',
        message: errorText(error),
      }
  } finally {
    if (mine === sequence) loading.value = false
  }
}
onMounted(load)
useReloadOnReturn(load, { minIntervalMs: 30000 })
</script>
