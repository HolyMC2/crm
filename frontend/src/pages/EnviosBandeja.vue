<template>
  <!-- Inventario › Envíos (/crm/inventario/envios): daily shipping tray with
       five queues, counts, search, company filter and batch print/pickup/manifest. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-envios-bandeja
  >
    <AppBar
      :back="{ name: 'Inventario' }"
      :back-label="__('Inventory', null, 'Envios')"
      :title="__('Shipping', null, 'Envios')"
      :bell="isPhone"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28">
      <FaltaEnvios v-if="missing" :who="missing" />
      <div v-else class="mx-auto w-full max-w-4xl space-y-4 px-4 pt-2 sm:px-6">
        <!-- Queue chips with counts -->
        <div
          class="flex flex-wrap gap-2"
          role="tablist"
          :aria-label="__('Shipping queues', null, 'Envios')"
          data-envios-vistas
        >
          <button
            v-for="tab in tabs"
            :key="tab.value"
            type="button"
            role="tab"
            class="press inline-flex min-h-11 items-center gap-2 rounded-4 px-3 text-sm"
            :class="
              view === tab.value
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] font-medium'
                : 'bg-surface-gray-2 text-ink-gray-8'
            "
            :aria-selected="view === tab.value"
            :data-envios-vista="tab.value"
            @click="switchView(tab.value)"
          >
            <span>{{ tab.label }}</span>
            <span class="num font-normal">{{ tab.count }}</span>
          </button>
        </div>

        <!-- Live search (250 ms debounce, no Search button) -->
        <div class="flex flex-wrap items-center gap-2">
          <div class="min-w-0 flex-1">
            <Field
              v-model="search"
              :label="
                __('Search order, person or tracking number', null, 'Envios')
              "
              data-envios-buscar
              @update:model-value="scheduleSearch"
            />
          </div>
          <Button
            v-if="rows.length"
            class="min-h-11 flex-none"
            :label="
              selecting
                ? __('Done', null, 'Envios')
                : __('Select', null, 'Envios')
            "
            data-envios-seleccionar
            @click="toggleSelect"
          />
        </div>

        <!-- Batch actions bar when parcels are selected -->
        <div
          v-if="selecting && selected.size"
          class="flex flex-wrap items-center justify-between gap-2 rounded-6 bg-surface-gray-1 px-4 py-3"
          data-envios-lote
        >
          <span class="num text-base font-medium text-ink-gray-9">
            {{ __('{0} selected', [selected.size], 'Envios') }}
          </span>
          <div class="flex flex-wrap gap-2">
            <Button
              variant="solid"
              class="min-h-11"
              :loading="batchBusy === 'print'"
              :label="__('Print label', null, 'Envios')"
              data-envios-lote-imprimir
              @click="batchPrint"
            />
            <Button
              class="min-h-11"
              :loading="batchBusy === 'pickup'"
              :label="__('Ask for a pickup', null, 'Envios')"
              data-envios-lote-recoleccion
              @click="batchPickup"
            />
            <Button
              class="min-h-11"
              :loading="batchBusy === 'manifest'"
              :label="__('List for the driver', null, 'Envios')"
              data-envios-lote-manifiesto
              @click="batchManifest"
            />
          </div>
        </div>

        <p v-if="batchMessage" role="status" class="text-sm text-ink-amber-8">
          {{ batchMessage }}
        </p>

        <EmptyState
          v-if="failure"
          v-bind="failure"
          data-envios-error
          @action="load()"
        />
        <EmptyState
          v-else-if="loading && !rows.length"
          state="loading"
          :title="__('Loading shipments…', null, 'Envios')"
        />
        <EmptyState
          v-else-if="!rows.length"
          :title="__('Nothing here right now', null, 'Envios')"
          data-envios-vacio
        />

        <ListGroup v-else tag="ul" data-envios-lista>
          <li
            v-for="row in rows"
            :key="row.shipment"
            class="flex items-center gap-3 px-4 py-3"
            :data-envio-fila="row.shipment"
          >
            <input
              v-if="selecting"
              type="checkbox"
              class="cb-token"
              :checked="selected.has(row.shipment)"
              :aria-label="titleOf(row)"
              @change="toggleRow(row.shipment)"
            />
            <RouterLink
              :to="{ name: 'EnvioPaquete', params: { name: row.shipment } }"
              class="min-w-0 flex-1"
            >
              <span class="flex flex-wrap items-center gap-2">
                <span class="text-base font-medium text-ink-gray-9">{{
                  titleOf(row)
                }}</span>
                <StatusChip
                  :label="stateOf(row).label"
                  :tone="stateOf(row).tone"
                />
              </span>
              <span
                class="block text-sm text-[var(--muelle-on-surface-variant)]"
              >
                {{ [whereOf(row), carrierOf(row)].filter(Boolean).join(' · ') }}
              </span>
              <span
                v-if="leavesOf(row)"
                class="block text-sm"
                :class="
                  leavesOf(row).late
                    ? 'text-ink-red-7'
                    : 'text-[var(--muelle-on-surface-variant)]'
                "
              >
                {{ leavesOf(row).label }}
              </span>
            </RouterLink>
            <div class="flex flex-none items-center gap-2">
              <span
                v-if="amountText(row)"
                class="num hidden text-sm text-ink-gray-8 sm:inline"
                >{{ amountText(row) }}</span
              >
              <Button
                v-if="!selecting && nextOf(row)"
                class="min-h-11"
                :label="actionLabel(nextOf(row))"
                :data-envio-rapida="row.shipment"
                @click="quickAction(row)"
              />
            </div>
          </li>
        </ListGroup>

        <div v-if="nextCursor" class="flex justify-center pt-2">
          <Button
            class="min-h-11"
            :loading="loading"
            :label="__('Load more', null, 'Envios')"
            data-envios-mas
            @click="load(nextCursor)"
          />
        </div>
      </div>
    </div>

    <EnvioSheet
      v-if="sheetMounted"
      v-model:open="sheetOpen"
      :shipment="sheetShipment"
      @changed="onRowChanged"
    />
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onMounted,
  onScopeDispose,
  reactive,
  ref,
} from 'vue'
import { RouterLink } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  Field,
  ListGroup,
  StatusChip,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import { newRequestId } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'
import { appState } from '@/utils/crmCapabilities'
import { readFailure } from '@/utils/readFailure'
import FaltaEnvios from '@/components/envios/FaltaEnvios.vue'
import { APP, enviosApi } from '@/components/envios/api'
import { printLabels } from '@/components/envios/impresion'
import { nextDay, shopDate } from '@/components/envios/momentos'
import {
  actionLabel,
  amountText,
  carrierOf,
  leavesOf,
  nextOf,
  stateOf,
  titleOf,
  viewsOf,
  whereOf,
} from '@/components/envios/palabras'

const EnvioSheet = defineAsyncComponent(
  () => import('@/components/envios/EnvioSheet.vue'),
)

const view = ref('to_ship')
const search = ref('')
const company = ref('')
const counts = ref({})
const rows = ref([])
const nextCursor = ref(null)
const loading = ref(false)
const failure = ref(null)
// Who adds the shipping app, on a shop without it.
const missing = ref('')
const selecting = ref(false)
const selected = reactive(new Set())
const batchBusy = ref('')
const batchMessage = ref('')
const sheetMounted = ref(false)
const sheetOpen = ref(false)
const sheetShipment = ref('')

let searchTimer = 0
const tabs = computed(() => viewsOf(counts.value))

/** The server answers whoever may change shipping; the others ask the owner. */
async function whoAddsIt() {
  if (!shellBoot.value?.user?.is_admin) return 'owner'
  return (await call('crm.api.envios.page')).setup
}

async function load(cursor = '') {
  loading.value = true
  failure.value = null
  try {
    if (appState(APP) === 'missing') {
      missing.value = await whoAddsIt()
      return
    }
    const answer = await enviosApi('tray', {
      view: view.value,
      search: search.value.trim(),
      company: company.value,
      cursor: cursor || '',
    })
    counts.value = answer?.counts || {}
    rows.value = cursor
      ? [...rows.value, ...(answer?.rows || [])]
      : answer?.rows || []
    nextCursor.value = answer?.next || null
  } catch (error) {
    if (!rows.value.length) failure.value = readFailure(error)
    else batchMessage.value = errorText(error)
  } finally {
    loading.value = false
  }
}

function switchView(next) {
  view.value = next
  selected.clear()
  load()
}

function scheduleSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => load(), 250)
}

function toggleSelect() {
  selecting.value = !selecting.value
  if (!selecting.value) selected.clear()
}
function toggleRow(name) {
  if (selected.has(name)) selected.delete(name)
  else selected.add(name)
}

async function quickAction(row) {
  const act = nextOf(row)
  if (act === 'print') {
    batchMessage.value = ''
    try {
      const out = await printLabels([row.shipment], { phone: isPhone.value })
      if (!out.ok) batchMessage.value = out.reason
      else load()
    } catch (error) {
      batchMessage.value = errorText(
        error,
        __('The label could not be printed.', null, 'Envios'),
      )
    }
    return
  }
  sheetShipment.value = row.shipment
  sheetMounted.value = true
  sheetOpen.value = true
}

function onRowChanged() {
  load()
}

async function batchPrint() {
  batchBusy.value = 'print'
  batchMessage.value = ''
  try {
    const out = await printLabels([...selected], { phone: isPhone.value })
    if (!out.ok) batchMessage.value = out.reason
    else {
      selected.clear()
      selecting.value = false
      load()
    }
  } catch (error) {
    batchMessage.value = errorText(
      error,
      __('The label could not be printed.', null, 'Envios'),
    )
  } finally {
    batchBusy.value = ''
  }
}

async function batchPickup() {
  batchBusy.value = 'pickup'
  batchMessage.value = ''
  try {
    const day = nextDay(shopDate())
    const answer = await enviosApi('pickup', {
      shipments: [...selected],
      window: { date: day, from_time: '09:00', to_time: '18:00' },
      request_id: newRequestId(),
    })
    if (answer?.result === 'refused') batchMessage.value = answer.message
    else {
      selected.clear()
      selecting.value = false
      load()
    }
  } catch (error) {
    batchMessage.value = errorText(error)
  } finally {
    batchBusy.value = ''
  }
}

async function batchManifest() {
  batchBusy.value = 'manifest'
  batchMessage.value = ''
  try {
    const answer = await enviosApi('manifest', {
      shipments: [...selected],
      request_id: newRequestId(),
    })
    if (answer?.result === 'refused') batchMessage.value = answer.message
    else {
      selected.clear()
      selecting.value = false
      load()
    }
  } catch (error) {
    batchMessage.value = errorText(error)
  } finally {
    batchBusy.value = ''
  }
}

onScopeDispose(() => clearTimeout(searchTimer))
onMounted(() => load())
</script>
