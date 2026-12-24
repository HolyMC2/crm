<template>
  <section
    aria-labelledby="cuenta-portabilidad-titulo"
    class="space-y-5 rounded-xl border border-outline-gray-2 bg-surface-base p-4 sm:p-5"
    data-testid="cuenta-portabilidad"
  >
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="flex min-w-0 flex-1 items-start gap-3">
        <span
          class="lucide-shield-check mt-0.5 size-5 flex-none text-ink-green-8"
          aria-hidden="true"
        />
        <div class="min-w-0 flex-1">
          <h2
            id="cuenta-portabilidad-titulo"
            class="text-base font-semibold text-ink-gray-9"
          >
            {{ __('Accountants & data portability', null, 'Cuenta') }}
          </h2>
          <p class="mt-0.5 text-sm text-ink-gray-7">
            {{
              __(
                'Zero lock-in: invite your external accounting firm at no cost and export your records anytime.',
                null,
                'Cuenta',
              )
            }}
          </p>
        </div>
      </div>
      <Button
        v-if="portabilidad"
        variant="subtle"
        size="sm"
        :loading="loading"
        :label="__('Refresh', null, 'Cuenta')"
        :aria-label="__('Refresh', null, 'Cuenta')"
        data-testid="cuenta-portabilidad-recargar"
        @click="load"
      >
        <template #prefix>
          <span class="lucide-refresh-cw size-3.5" aria-hidden="true" />
        </template>
      </Button>
    </div>

    <p
      v-if="loading && !portabilidad"
      role="status"
      class="text-sm text-ink-gray-7"
      data-testid="cuenta-portabilidad-cargando"
    >
      {{ __('Loading portability details…', null, 'Cuenta') }}
    </p>

    <div
      v-else-if="error"
      class="space-y-4"
      data-testid="cuenta-portabilidad-degradado"
    >
      <div
        role="alert"
        class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-outline-gray-1 bg-surface-gray-1 p-3"
        data-testid="cuenta-portabilidad-error"
      >
        <p class="min-w-0 flex-1 text-sm text-ink-red-7">{{ error }}</p>
        <Button
          variant="subtle"
          size="sm"
          :label="__('Try again', null, 'Cuenta')"
          @click="load"
        />
      </div>

      <div
        class="space-y-3 rounded-lg border border-outline-gray-1 bg-surface-gray-1 p-3.5"
        data-testid="cuenta-portabilidad-fallback"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="lucide-users size-4 flex-none text-ink-gray-7"
              aria-hidden="true"
            />
            <h3 class="text-base font-semibold text-ink-gray-9">
              {{ __('External accountant seats', null, 'Cuenta') }}
            </h3>
          </div>
          <span
            class="inline-flex items-center rounded-full bg-surface-green-1 px-2.5 py-0.5 text-xs font-medium text-ink-green-8"
            data-testid="cuenta-portabilidad-badge"
          >
            {{ seatBadge }}
          </span>
        </div>
        <p class="text-sm text-ink-gray-7">
          Invita a tu despacho contable con {{ zeroCostLabel }} de costo en
          asientos y exporta tu información en formatos abiertos cuando lo
          necesites.
        </p>
        <div class="flex flex-wrap gap-2 pt-1">
          <router-link
            to="/cartera"
            class="press inline-flex min-h-9 items-center gap-1.5 rounded-md border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm font-medium text-ink-gray-9"
            data-testid="cuenta-portabilidad-cartera"
          >
            <span>{{ __('Open firm portfolio', null, 'Cuenta') }}</span>
            <span class="lucide-arrow-right size-4" aria-hidden="true" />
          </router-link>
          <router-link
            to="/equipo"
            class="press inline-flex min-h-9 items-center gap-1.5 rounded-md border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm font-medium text-ink-gray-9"
            data-testid="cuenta-portabilidad-equipo"
          >
            <span>{{ __('Manage team & roles', null, 'Cuenta') }}</span>
            <span class="lucide-arrow-right size-4" aria-hidden="true" />
          </router-link>
        </div>
      </div>
    </div>

    <template v-else-if="portabilidad">
      <p
        v-if="fallbackMode"
        role="status"
        class="rounded-lg border border-outline-gray-1 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-7"
        data-testid="cuenta-portabilidad-fallback-aviso"
      >
        Mostrando portabilidad en modo local: tus contadores externos siguen sin
        costo y puedes descargar tus catálogos en formato abierto.
      </p>
      <div
        class="space-y-3 rounded-lg border border-outline-gray-1 bg-surface-gray-1 p-3.5"
        data-testid="cuenta-portabilidad-despacho"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="lucide-users size-4 flex-none text-ink-gray-7"
              aria-hidden="true"
            />
            <h3 class="text-base font-semibold text-ink-gray-9">
              {{ __('External accountant seats', null, 'Cuenta') }}
            </h3>
          </div>
          <span
            class="inline-flex items-center rounded-full bg-surface-green-1 px-2.5 py-0.5 text-xs font-medium text-ink-green-8"
            data-testid="cuenta-portabilidad-badge"
          >
            {{ seatBadge }}
          </span>
        </div>

        <p
          class="text-sm text-ink-gray-7"
          data-testid="cuenta-portabilidad-resumen-asientos"
        >
          {{ seatSummary }}
        </p>

        <ul
          v-if="externalUsers.length"
          class="divide-y divide-outline-gray-1 rounded-md border border-outline-gray-1 bg-surface-base"
          data-testid="cuenta-portabilidad-contadores"
        >
          <li
            v-for="person in externalUsers"
            :key="person.email"
            class="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
          >
            <div class="min-w-0">
              <p class="truncate text-sm font-medium text-ink-gray-9">
                {{ person.full_name || person.email }}
              </p>
              <p class="truncate text-sm text-ink-gray-7">
                {{ person.email }}
              </p>
            </div>
            <span
              class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-xs font-medium text-ink-gray-8"
            >
              {{ (person.roles || []).join(', ') }}
            </span>
          </li>
        </ul>

        <p
          v-else
          class="text-sm text-ink-gray-7"
          data-testid="cuenta-portabilidad-sin-contadores"
        >
          {{
            __(
              'No external accountants added yet. Assign the «Contador Externo» or «Despacho» role to invite your firm for free.',
              null,
              'Cuenta',
            )
          }}
        </p>

        <div class="flex flex-wrap gap-2 pt-1">
          <router-link
            to="/cartera"
            class="press inline-flex min-h-9 items-center gap-1.5 rounded-md border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm font-medium text-ink-gray-9"
            data-testid="cuenta-portabilidad-cartera"
          >
            <span>{{ __('Open firm portfolio', null, 'Cuenta') }}</span>
            <span class="lucide-arrow-right size-4" aria-hidden="true" />
          </router-link>
          <router-link
            to="/equipo"
            class="press inline-flex min-h-9 items-center gap-1.5 rounded-md border border-outline-gray-2 bg-surface-base px-3 py-1.5 text-sm font-medium text-ink-gray-9"
            data-testid="cuenta-portabilidad-equipo"
          >
            <span>{{ __('Manage team & roles', null, 'Cuenta') }}</span>
            <span class="lucide-arrow-right size-4" aria-hidden="true" />
          </router-link>
        </div>
      </div>

      <div class="space-y-3" data-testid="cuenta-portabilidad-export">
        <div class="flex flex-wrap items-baseline justify-between gap-2">
          <div class="flex items-center gap-2">
            <span
              class="lucide-download size-4 flex-none text-ink-gray-7"
              aria-hidden="true"
            />
            <h3 class="text-base font-semibold text-ink-gray-9">
              {{ __('Portable data export', null, 'Cuenta') }}
            </h3>
          </div>
          <p
            class="text-sm text-ink-gray-7"
            data-testid="cuenta-portabilidad-total-registros"
          >
            {{
              __(
                'Total records: {0} · Open formats (CSV & full data)',
                [formatNumber(estimatedRecords)],
                'Cuenta',
              )
            }}
          </p>
        </div>

        <ul
          class="divide-y divide-outline-gray-1 rounded-lg border border-outline-gray-1 bg-surface-base"
          data-testid="cuenta-portabilidad-catalogo"
        >
          <li
            v-for="entry in exportEntries"
            :key="entry.key"
            class="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
            :data-testid="`cuenta-export-${entry.key}`"
          >
            <div class="min-w-0 flex-1 basis-40">
              <p class="text-sm font-medium text-ink-gray-9">
                {{ entry.label }}
              </p>
              <p class="text-sm text-ink-gray-7">
                {{
                  entry.available
                    ? formatRecordCount(entry.record_count)
                    : __('Not available on this site', null, 'Cuenta')
                }}
              </p>
            </div>
            <div
              v-if="entry.available"
              class="flex flex-none items-center gap-2 large-text:flex-initial large-text:flex-wrap"
            >
              <a
                :href="entry.csv_url"
                download
                class="press inline-flex min-h-9 items-center gap-1 rounded-md border border-outline-gray-2 bg-surface-gray-1 px-2.5 py-1 text-sm font-medium text-ink-gray-9"
                :aria-label="`${__('Download CSV', null, 'Cuenta')} — ${entry.label}`"
                :data-testid="`export-csv-${entry.key}`"
              >
                <span
                  class="lucide-file-spreadsheet size-3.5"
                  aria-hidden="true"
                />
                <span>{{ __('Download CSV', null, 'Cuenta') }}</span>
              </a>
              <a
                :href="entry.json_url"
                target="_blank"
                rel="noopener"
                class="press inline-flex min-h-9 items-center gap-1 rounded-md border border-outline-gray-2 bg-surface-gray-1 px-2.5 py-1 text-sm font-medium text-ink-gray-9"
                :aria-label="`${__('Download full data', null, 'Cuenta')} — ${entry.label}`"
                :data-testid="`export-json-${entry.key}`"
              >
                <span class="lucide-braces size-3.5" aria-hidden="true" />
                <span>{{ __('Download full data', null, 'Cuenta') }}</span>
              </a>
            </div>
          </li>
        </ul>

        <p class="text-sm text-ink-gray-7">
          {{
            __(
              'Your data is 100% yours: export anytime with zero exit fees.',
              null,
              'Cuenta',
            )
          }}
        </p>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { Button, call } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import {
  formatCurrency,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'

const ENDPOINT = 'crm.api.cuenta_portabilidad.get_portabilidad'

const FALLBACK_DATASETS = [
  { key: 'customers', label: 'Clientes', doctype: 'Customer' },
  { key: 'suppliers', label: 'Proveedores', doctype: 'Supplier' },
  { key: 'items', label: 'Productos', doctype: 'Item' },
  { key: 'invoices', label: 'Facturas', doctype: 'Sales Invoice' },
  {
    key: 'journal_entries',
    label: 'Pólizas contables',
    doctype: 'Journal Entry',
  },
  {
    key: 'bank_transactions',
    label: 'Movimientos bancarios',
    doctype: 'Bank Transaction',
  },
]

function buildFallbackPayload() {
  return {
    accountant_seats: {
      billable_seats: 0,
      external_accountant_seats: 0,
      external_accountant_seat_price: 0,
      unlimited: true,
      external_accountant_users: [],
    },
    export_manifest: {
      estimated_records: 0,
      entries: FALLBACK_DATASETS.map((item) => ({
        key: item.key,
        label: item.label,
        doctype: item.doctype,
        record_count: 0,
        available: true,
        csv_url: `/api/method/frappe.desk.reportview.export_query?doctype=${encodeURIComponent(item.doctype)}&file_format_type=CSV&title=${encodeURIComponent(item.label)}`,
        json_url: `/api/resource/${encodeURIComponent(item.doctype)}?limit_page_length=0`,
      })),
    },
  }
}

const loading = ref(false)
const error = ref('')
const portabilidad = ref(null)
const fallbackMode = ref(false)

const accountantSeats = computed(
  () => portabilidad.value?.accountant_seats || {},
)
const exportManifest = computed(() => portabilidad.value?.export_manifest || {})
const externalUsers = computed(() =>
  Array.isArray(accountantSeats.value.external_accountant_users)
    ? accountantSeats.value.external_accountant_users
    : [],
)
const exportEntries = computed(() =>
  Array.isArray(exportManifest.value.entries)
    ? exportManifest.value.entries
    : [],
)
const estimatedRecords = computed(() =>
  Number(exportManifest.value.estimated_records || 0),
)
const seatBadge = computed(
  () =>
    accountantSeats.value.badge ||
    __('0 cost / unlimited firm seats', null, 'Cuenta'),
)
const zeroCostLabel = computed(() => {
  const code = tenantCurrency()
  return code ? formatCurrency(0, code, { decimals: 0 }) : '$0'
})
const seatSummary = computed(() =>
  __(
    'Active firm users: {0} ({1} cost) · Billable team seats: {2}',
    [
      formatNumber(accountantSeats.value.external_accountant_seats ?? 0),
      zeroCostLabel.value,
      formatNumber(accountantSeats.value.billable_seats ?? 0),
    ],
    'Cuenta',
  ),
)

function formatRecordCount(count) {
  const n = Number(count || 0)
  if (n === 0) return __('0 records', null, 'Cuenta')
  if (n === 1) return __('1 record', null, 'Cuenta')
  return __('{0} records', [formatNumber(n)], 'Cuenta')
}

async function load() {
  loading.value = true
  error.value = ''
  fallbackMode.value = false
  try {
    const response = await call(ENDPOINT)
    if (
      response &&
      typeof response === 'object' &&
      (response.accountant_seats || response.export_manifest)
    ) {
      portabilidad.value = response
    } else {
      portabilidad.value = buildFallbackPayload()
      fallbackMode.value = true
    }
  } catch (err) {
    error.value = errorText(
      err,
      __('We could not load portability details.', null, 'Cuenta'),
    )
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  load()
})
</script>
