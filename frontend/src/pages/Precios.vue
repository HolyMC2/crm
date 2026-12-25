<template>
  <div
    ref="scroller"
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    data-precios
  >
    <!-- Phone: the page's own bar (route meta.ownPhoneHeader). The title is
         the view and opens the others; the search opens the filters. -->
    <AppBar
      v-if="phone"
      :back="backTarget.to || true"
      :back-label="`Volver a ${backName}`"
      :context="phoneContext"
      :title="phoneTitle"
      :count="boot?.enabled && !rulesShown ? total : undefined"
      :scopes="mode.kind === 'view' ? viewScopes : []"
      :scope="view"
      scope-title="Precios"
      :loading="loading && !!rowCodes.length"
      searchable
      :search="search"
      :search-open="searchOpen"
      :search-label="searchLabel"
      :selecting="seleccion.active"
      :selected-count="seleccion.count"
      @back="onBarBack"
      @update:scope="setView"
      @update:search="(value) => (search = value)"
      @update:search-open="(value) => (searchOpen = value)"
      @select-all="seleccion.allOnPage(rowCodes)"
      @clear-selection="seleccion.clear()"
    >
      <template #actions>
        <button
          v-if="ready"
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          aria-label="Precios por tandas"
          title="Precios por tandas"
          data-precios-tandas-puerta
          @click="verTandas"
        >
          <span class="lucide-layers size-6" aria-hidden="true" />
        </button>
        <AccionesMenu
          v-if="ready"
          phone
          :groups="actionGroups"
          subtitle="Precios"
          @pick="onAction"
        />
      </template>
      <template #selection-actions>
        <button
          v-for="action in selectionActions"
          :key="action.key"
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-2"
          :aria-label="action.label"
          :title="action.label"
          @click="onAction({ key: action.key })"
        >
          <span :class="[action.icon, 'size-6']" aria-hidden="true" />
        </button>
      </template>
      <template
        v-if="ready && (!rulesShown || rulesCompanies.length > 1)"
        #search-panel
      >
        <Field
          v-if="rulesShown"
          v-model="rulesCompany"
          type="select"
          :label="__('Company', null, 'Ventas recurrentes')"
          :options="rulesCompanies"
          data-regla-empresa
        />
        <PreciosFiltros
          v-else
          :lists="listNames"
          :list="activeList"
          :supplier="supplier"
          :supplier-shown="mode.kind !== 'source'"
          :group="group"
          @update:list="setList"
          @update:supplier="(value) => (supplier = value)"
          @update:group="(value) => (group = value)"
        />
      </template>
      <template v-if="activeChips.length" #active>
        <div class="flex flex-wrap gap-1.5" data-precios-activos>
          <button
            v-for="chip in activeChips"
            :key="chip.key"
            type="button"
            :class="chipClass(true)"
            :aria-label="`Quitar filtro ${chip.label}`"
            @click="chip.remove()"
          >
            {{ chip.label }}
            <span class="lucide-x size-3 flex-none" aria-hidden="true" />
          </button>
        </div>
      </template>
    </AppBar>
    <header v-else class="px-6 pb-2 pt-6">
      <button
        type="button"
        class="mb-1 inline-flex min-h-8 items-center gap-1 text-sm text-ink-gray-6 hover:text-ink-gray-9"
        @click="goBack"
      >
        <span class="lucide-arrow-left size-4" aria-hidden="true" />
        {{ backName }}
      </button>
      <div class="flex items-start gap-3">
        <h1
          class="title-face min-w-0 flex-1 text-3xl font-semibold text-ink-gray-9"
        >
          {{ desktopTitle }}
        </h1>
        <Button
          v-if="ready"
          label="Por tandas"
          icon-left="lucide-layers"
          data-precios-tandas-puerta
          @click="verTandas"
        />
        <AccionesMenu
          v-if="ready"
          :groups="actionGroups"
          subtitle="Precios"
          @pick="onAction"
        />
      </div>
    </header>

    <EmptyState
      v-if="bootState"
      class="mx-auto my-8 max-w-md"
      :state="bootState.state"
      :title="bootState.title"
      :message="bootState.message"
      :action="bootState.action"
      @action="bootState.run"
    />

    <template v-else>
      <!-- Desktop: the search, the views and the filters in one row. -->
      <div v-if="!phone" class="space-y-2 px-6 pb-3">
        <label class="relative flex max-w-xl items-center">
          <span
            class="lucide-search pointer-events-none absolute left-3.5 size-4 text-ink-gray-5"
            aria-hidden="true"
          />
          <input
            v-model="search"
            type="search"
            autocomplete="off"
            class="h-11 w-full rounded-full border-0 bg-surface-gray-2 pl-10 pr-10 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-2 focus:ring-outline-gray-3"
            :placeholder="searchLabel"
            :aria-label="searchLabel"
            data-precios-buscar
          />
          <span
            v-if="loading && search"
            class="lucide-loader-circle absolute right-3.5 size-4 animate-spin text-ink-gray-5 motion-reduce:animate-none"
            aria-hidden="true"
          />
        </label>
        <FilterChips
          class="-mx-4"
          :model-value="mode.kind === 'view' ? view : ''"
          :chips="mode.kind === 'view' ? viewChips : []"
          :deselectable="false"
          label="Vistas"
          filters-label="Filtros"
          :filters-count="filtersCount"
          @update:model-value="setView"
          @clear-filters="clearFilters"
        >
          <template v-if="!rulesShown || rulesCompanies.length > 1" #filters>
            <Field
              v-if="rulesShown"
              v-model="rulesCompany"
              type="select"
              :label="__('Company', null, 'Ventas recurrentes')"
              :options="rulesCompanies"
              data-regla-empresa
            />
            <PreciosFiltros
              v-else
              :lists="listNames"
              :list="activeList"
              :supplier="supplier"
              :supplier-shown="mode.kind !== 'source'"
              :group="group"
              @update:list="setList"
              @update:supplier="(value) => (supplier = value)"
              @update:group="(value) => (group = value)"
            />
          </template>
        </FilterChips>
      </div>

      <div v-if="rulesShown" class="max-w-3xl flex-1 px-4 pb-24 pt-2 sm:px-6">
        <ReglasPrecio
          :search="search"
          :company="rulesCompany"
          @companies="onRulesCompanies"
        />
      </div>
      <div v-else class="flex-1 space-y-3 px-4 pb-4 pt-2 sm:px-6">
        <!-- Where these products come from, with the way to it. -->
        <section
          v-if="mode.kind !== 'view'"
          class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-8 bg-surface-gray-1 px-3 py-2 text-sm text-ink-gray-8"
          data-precios-origen
        >
          <span
            class="lucide-receipt size-4 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <!-- Its own line on a phone; the links wrap under it. -->
          <span class="min-w-0 flex-1 basis-60">{{ originLine }}</span>
          <RouterLink
            v-if="sourceRoute"
            :to="sourceRoute"
            class="press inline-flex min-h-9 items-center font-medium text-ink-gray-9 underline-offset-2 hover:underline"
          >
            Abrir {{ sourceName(mode.doctype).toLowerCase() }}
          </RouterLink>
          <button
            type="button"
            class="press inline-flex min-h-9 items-center font-medium text-ink-gray-9 underline-offset-2 hover:underline"
            @click="leaveOrigin"
          >
            Ver todos los precios
          </button>
        </section>

        <!-- The lists that show as fields on every product: the ones this
             purchase is priced in, not every list the shop has. -->
        <div
          v-if="listNames.length > 1"
          class="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Listas que se ven"
          data-precios-listas
        >
          <span class="text-sm text-ink-gray-6">Listas</span>
          <button
            v-for="name in listChips"
            :key="name"
            type="button"
            :class="chipClass(rowLists.includes(name))"
            :aria-pressed="rowLists.includes(name)"
            :title="
              rowLists.includes(name)
                ? `Quitar ${priceListLabel(name)} de la pantalla`
                : `Ver ${priceListLabel(name)}`
            "
            :data-precios-lista="name"
            @click="toggleList(name)"
          >
            <span
              v-if="rowLists.includes(name)"
              class="lucide-check size-3.5 flex-none"
              aria-hidden="true"
            />
            {{ priceListLabel(name) }}
          </button>
        </div>

        <p
          v-if="boot && !boot.can_write"
          class="rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-7"
          data-precios-solo-ver
        >
          {{ readOnlyNote(boot) }}
        </p>

        <p
          v-if="notice"
          role="status"
          class="flex items-start gap-2 rounded-6 p-3 text-sm"
          :class="
            notice.tone === 'warning'
              ? 'bg-surface-amber-1 text-ink-amber-8'
              : 'bg-surface-gray-1 text-ink-gray-8'
          "
          data-precios-aviso
        >
          <span class="min-w-0 flex-1">
            {{ notice.text }}
            <span
              v-for="(line, index) in notice.lines || []"
              :key="index"
              class="block"
              >{{ line }}</span
            >
          </span>
          <button
            v-if="notice.undo"
            type="button"
            class="press -my-1 min-h-9 flex-none px-2 font-medium underline"
            @click="notice.undo"
          >
            {{ notice.undoLabel || 'Deshacer' }}
          </button>
          <button
            type="button"
            class="press -my-1 flex size-9 flex-none items-center justify-center rounded-full"
            aria-label="Cerrar aviso"
            @click="notice = null"
          >
            <span class="lucide-x size-4" aria-hidden="true" />
          </button>
        </p>

        <p
          v-if="unknown.length"
          role="status"
          class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
        >
          No encontré {{ unknown.slice(0, 5).join(', ')
          }}<template v-if="unknown.length > 5">
            y {{ unknown.length - 5 }} más</template
          >. Revisa el código o búscalo por nombre.
        </p>

        <p
          v-if="loadProblem"
          role="alert"
          class="flex flex-wrap items-center gap-2 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          <span class="min-w-0 flex-1">{{ loadProblem }}</span>
          <button
            type="button"
            class="press min-h-9 px-2 font-medium underline"
            @click="load()"
          >
            Volver a intentar
          </button>
        </p>

        <!-- Desktop selection: what the chosen products can do together. -->
        <div
          v-if="!phone && seleccion.active"
          class="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-8 border border-outline-gray-2 bg-surface-base px-3 py-2 shadow-sm"
          data-precios-seleccion
        >
          <p class="min-w-0 flex-1 text-base font-medium text-ink-gray-9">
            {{
              seleccion.count === 1
                ? '1 producto'
                : `${seleccion.count} productos`
            }}
          </p>
          <button
            v-for="action in selectionActions"
            :key="action.key"
            type="button"
            class="press inline-flex min-h-9 items-center gap-1.5 rounded-6 bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-9"
            @click="onAction({ key: action.key })"
          >
            <span :class="[action.icon, 'size-4']" aria-hidden="true" />
            {{ action.label }}
          </button>
          <button
            type="button"
            class="press inline-flex min-h-9 items-center rounded-6 px-3 text-sm text-ink-gray-7 hover:bg-surface-gray-2"
            @click="seleccion.allOnPage(rowCodes)"
          >
            Todos los de la página
          </button>
          <button
            type="button"
            class="press inline-flex min-h-9 items-center rounded-6 px-3 text-sm text-ink-gray-7 hover:bg-surface-gray-2"
            @click="seleccion.clear()"
          >
            Quitar selección
          </button>
        </div>

        <ul
          v-if="loading && !rowCodes.length"
          class="grid gap-3 lg:grid-cols-2"
          aria-hidden="true"
        >
          <li
            v-for="n in 4"
            :key="n"
            class="h-44 animate-pulse rounded-8 bg-surface-gray-2 motion-reduce:animate-none"
          />
        </ul>
        <EmptyState
          v-else-if="!rowCodes.length && !loadProblem"
          class="mx-auto max-w-md py-6"
          :title="emptyText.title"
          :message="emptyText.message"
          :action="emptyText.action"
          @action="emptyText.run"
        />
        <div
          v-else
          class="grid items-start gap-3 lg:grid-cols-2"
          data-precios-filas
          @keydown="onPriceKey"
        >
          <PrecioRow
            v-for="row in shownRows"
            :key="row.item_code"
            :row="row"
            :lists="rowLists"
            :currency="currency"
            :drafts="drafts"
            :acks="acks"
            :kept="keep.has(row.item_code)"
            :selecting="seleccion.active"
            :selected="seleccion.isSelected(row.item_code)"
            :rounding="rounding"
            :result="results.get(row.item_code) || null"
            :page-reason="pageReason"
            @draft="onDraft"
            @keep="onKeep"
            @ack="onAck"
            @history="openHistory"
            @quote="openSimulator"
            @select="(code) => seleccion.toggle(code)"
            @discard="discard"
          />
        </div>
        <div v-if="more" class="flex justify-center pt-1">
          <button
            type="button"
            class="press inline-flex min-h-11 items-center gap-2 rounded-full bg-surface-gray-2 px-5 text-base font-medium text-ink-gray-9 disabled:opacity-60"
            :disabled="loading"
            data-precios-mas
            @click="load({ append: true })"
          >
            <span
              v-if="loading"
              class="lucide-loader-circle size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            Cargar más ({{ total - rowCodes.length }})
          </button>
        </div>
      </div>

      <!-- What is pending, at the thumb, until it is saved or discarded. -->
      <div
        v-if="pendingCount"
        class="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-outline-gray-1 bg-surface-base px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-6"
        data-precios-pendientes
      >
        <!-- Below ~400 px the count takes its own line above the buttons. -->
        <p class="min-w-0 flex-1 basis-28 text-sm text-ink-gray-8">
          <span class="block font-medium text-ink-gray-9">{{
            pendingText
          }}</span>
          <span v-if="missingAcks" class="block text-ink-amber-8">
            {{
              missingAcks === 1 ? '1 pide tu OK' : `${missingAcks} piden tu OK`
            }}
          </span>
        </p>
        <button
          type="button"
          class="press ml-auto min-h-11 flex-none rounded-6 px-3 text-sm font-medium"
          :class="
            confirmDiscard
              ? 'bg-surface-red-1 text-ink-red-7'
              : 'text-ink-gray-7 hover:bg-surface-gray-2'
          "
          @click="discardAll"
          @blur="confirmDiscard = false"
        >
          {{ confirmDiscard ? 'Descartar todo' : 'Descartar' }}
        </button>
        <button
          ref="reviewButton"
          type="button"
          class="press inline-flex min-h-11 flex-none items-center rounded-6 bg-[var(--muelle-accent)] px-4 text-base font-medium text-[var(--muelle-accent-ink)]"
          data-precios-revisar
          @click="openReview"
        >
          Revisar y guardar
        </button>
      </div>
    </template>

    <input
      ref="fileInput"
      type="file"
      accept=".csv,text/csv"
      class="hidden"
      aria-hidden="true"
      tabindex="-1"
      @change="onFile"
    />

    <SimuladorSheet
      v-if="simulatorMounted"
      v-model:open="simulatorOpen"
      :row="simulatorRow"
      :lists="listNames"
    />
    <HistorySheet
      v-if="historyMounted"
      v-model:open="historyOpen"
      :item="historyItem"
      :list="activeList"
      :lists="rowLists"
      :currency="currency"
    />
    <BulkSheet
      v-if="bulkMounted"
      v-model:open="bulkOpen"
      :rows="bulkRows"
      :selection="seleccion.count > 0"
      :lists="listNames"
      :list="activeList"
      :currency="currency"
      :cost-visible="!!boot?.cost_visible"
      :rounding="rounding"
      @update:rounding="setRounding"
      @apply="onBulk"
    />
    <ReviewSheet
      v-if="reviewMounted"
      v-model:open="reviewOpen"
      :entries="review.entries"
      :kept="keptEntries"
      :blocked="review.blocked"
      :currency="currency"
      :problem="saveProblem"
      :outcome="outcome"
      :labels-to="labelsTo"
      :return-label="returnLabel"
      @ack="onAck"
      @save="save"
      @show-failed="showFailed"
      @labels="labelsAfterSave"
      @back="goBack"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { useDebounceFn } from '@vueuse/core'
import { Button, toast } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  Field,
  FilterChips,
  chipClass,
} from '@/components/ui'
import AccionesMenu from '@/components/documentos/AccionesMenu.vue'
import PrecioRow from '@/components/precios/PrecioRow.vue'
import PreciosFiltros from '@/components/precios/PreciosFiltros.vue'
import { useSeleccion } from '@/components/masivo/useSeleccion'
import { isMobile as phone } from '@/composables/breakpoint'
import { useLiveList } from '@/composables/liveList'
import { useTapWrites } from '@/composables/useTapWrites'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { formatDate } from '@/utils/display'
import { etiquetasHref } from '@/composables/useEtiquetas'
import {
  outcomeUnknown,
  plain,
  problemOf,
  safeReturn,
} from '@/composables/useProductos'
import {
  RULES_VIEW,
  VIEWS,
  draftKey,
  importDrafts,
  parseCsv,
  pendingLine,
  preciosApi,
  readOnlyNote,
  requestId,
  reviewEntries,
  savePayload,
  sourceName,
  startFrom,
  toCsv,
  viewLabel,
} from '@/composables/usePrecios'
import { priceListLabel } from '@/utils/priceList'
import { scrollWithin } from '@/utils/scrollWithin'
import { tenantCurrency } from '@/utils/tenantFormat'

const ReglasPrecio = defineAsyncComponent(
  () => import('@/components/precios/ReglasPrecio.vue'),
)
const SimuladorSheet = defineAsyncComponent(
  () => import('@/components/precios/SimuladorSheet.vue'),
)
const HistorySheet = defineAsyncComponent(
  () => import('@/components/precios/HistorySheet.vue'),
)
const BulkSheet = defineAsyncComponent(
  () => import('@/components/precios/BulkSheet.vue'),
)
const ReviewSheet = defineAsyncComponent(
  () => import('@/components/precios/ReviewSheet.vue'),
)

const route = useRoute()
const router = useRouter()
const DRAFT_KEY = 'muelle:precios:borrador'
const ROUNDING_KEY = 'muelle:precios:redondeo'
const LISTS_KEY = 'muelle:precios:listas'
const MAX_FETCH_PAGES = 20
const MAX_IMPORT = 300

const boot = ref(null)
const bootProblem = ref('')
const listNames = computed(() =>
  (boot.value?.price_lists || []).map((list) => list.name),
)
const activeList = ref('')
const currency = computed(
  () =>
    boot.value?.price_lists?.find((list) => list.name === activeList.value)
      ?.currency || tenantCurrency(),
)
const ready = computed(() =>
  Boolean(boot.value?.enabled && listNames.value.length),
)

const bootState = computed(() => {
  if (bootProblem.value)
    return {
      state: 'error',
      title: 'No pude abrir Precios',
      message: bootProblem.value,
      action: 'Volver a intentar',
      run: start,
    }
  if (!boot.value) return { state: 'loading', title: 'Abriendo Precios…' }
  if (!boot.value.enabled)
    return {
      state: 'denied',
      title: 'No puedes ver precios',
      message: boot.value.reason,
      action: 'Volver a Productos',
      run: () => router.push({ name: 'Productos' }),
    }
  if (!listNames.value.length)
    return {
      state: 'empty',
      title: 'No hay listas de precios de venta',
      message:
        boot.value.price_setup?.reason ||
        'Pide al encargado que configure la lista de precios de tu tienda.',
      action: 'Volver a Productos',
      run: () => router.push({ name: 'Productos' }),
    }
  return null
})

const mode = ref({ kind: 'view' })
const sourceInfo = ref(null)
const returnTarget = computed(() => safeReturn(route.query.return_to))
// «Tandas», one tap away, on the same document or products.
function verTandas() {
  const query = { ...route.query }
  delete query.vista
  router.push({ name: 'Precios', query })
}
const backTarget = computed(() => {
  const target = returnTarget.value
  if (target?.startsWith('/crm/')) return { to: target.slice('/crm'.length) }
  if (target) return { href: target }
  return { to: { name: 'Productos' } }
})
const returnLabel = computed(() => {
  const label = String(route.query.return_label || '').trim()
  if (label) return label
  return mode.value.kind === 'source' && returnTarget.value
    ? sourceName(mode.value.doctype)
    : ''
})
const backName = computed(() => returnLabel.value || 'Productos')
// The bar's arrow follows a route itself; a Desk page needs a full load.
function onBarBack(event) {
  if (!backTarget.value.href) return
  event?.preventDefault?.()
  window.location.assign(backTarget.value.href)
}
function goBack() {
  const target = backTarget.value
  if (target.href) window.location.assign(target.href)
  else router.push(target.to)
}

const sourceRoute = computed(() =>
  mode.value.kind === 'source'
    ? documentRoute(mode.value.doctype, mode.value.name, {
        boot: shellBoot.value,
      })
    : null,
)
const originLine = computed(() => {
  if (mode.value.kind === 'codes') {
    const n = mode.value.codes.length
    const what = n === 1 ? '1 producto' : `${n} productos`
    return mode.value.title
      ? `${mode.value.title}: ${what}`
      : `${what} elegidos`
  }
  const info = sourceInfo.value
  const bits = [sourceName(mode.value.doctype)]
  if (info?.party) bits[0] = `${bits[0]} de ${info.party}`
  if (info?.date) bits.push(formatDate(info.date))
  if (info?.products !== undefined)
    bits.push(info.products === 1 ? '1 producto' : `${info.products} productos`)
  if (info?.docstatus === 0) bits.push('borrador')
  return bits.join(' · ')
})
const phoneContext = computed(() =>
  mode.value.kind === 'view' ? 'Precios' : 'Productos',
)
const phoneTitle = computed(() =>
  mode.value.kind === 'view' ? viewLabel(view.value) || 'Precios' : 'Precios',
)
const desktopTitle = computed(() =>
  mode.value.kind === 'source'
    ? `Precios de ${sourceName(mode.value.doctype).toLowerCase()}`
    : 'Precios',
)

const view = ref('')
const counts = ref({})
const search = ref('')
const searchOpen = ref(false)
const supplier = ref('')
const group = ref('')
// The other lists shown beside the active one (remembered on this device).
const alsoLists = ref([])

const shownViews = computed(() =>
  VIEWS.filter(
    (entry) =>
      entry.value === RULES_VIEW ||
      (boot.value?.views || []).includes(entry.value),
  ),
)
const rulesShown = computed(
  () => mode.value.kind === 'view' && view.value === RULES_VIEW,
)
// The rules are per company: the shop with several picks it in the filters.
const rulesCompany = ref('')
const rulesCompanies = ref([])
function onRulesCompanies({ list, company }) {
  rulesCompanies.value = list
  rulesCompany.value = company
}
const searchLabel = computed(() =>
  rulesShown.value
    ? __('Search discount, product or customer', null, 'Ventas recurrentes')
    : 'Buscar producto, código o marca',
)
const viewChips = computed(() =>
  shownViews.value.map((entry) => ({
    value: entry.value,
    label: entry.label,
    count: counts.value[entry.value] ?? undefined,
  })),
)
const viewScopes = viewChips
const filtersCount = computed(
  () =>
    [supplier.value, group.value].filter(Boolean).length +
    (activeList.value && activeList.value !== boot.value?.default_price_list
      ? 1
      : 0),
)
const activeChips = computed(() => {
  const chips = []
  if (activeList.value && activeList.value !== boot.value?.default_price_list)
    chips.push({
      key: 'lista',
      label: priceListLabel(activeList.value),
      remove: () => setList(boot.value.default_price_list),
    })
  if (supplier.value)
    chips.push({
      key: 'proveedor',
      label: supplier.value,
      remove: () => (supplier.value = ''),
    })
  if (group.value)
    chips.push({
      key: 'grupo',
      label: group.value,
      remove: () => (group.value = ''),
    })
  return chips
})
function clearFilters() {
  supplier.value = ''
  group.value = ''
  if (boot.value?.default_price_list) setList(boot.value.default_price_list)
}
function setView(value) {
  if (!value || value === view.value) return
  view.value = value
  router.replace({ query: { ...route.query, vista: value } })
  load()
}
function setList(name) {
  if (!name || name === activeList.value) return
  alsoLists.value = alsoLists.value.filter((other) => other !== name)
  activeList.value = name
  rememberLists()
  router.replace({
    query: {
      ...route.query,
      lista: name === boot.value?.default_price_list ? undefined : name,
    },
  })
  load()
  loadCounts()
}
function leaveOrigin() {
  const query = { ...route.query }
  for (const key of ['desde', 'codigos', 'return_to', 'return_label'])
    delete query[key]
  mode.value = { kind: 'view' }
  sourceInfo.value = null
  router.replace({ query })
  load()
  loadCounts()
}
const rowLists = computed(() => [
  activeList.value,
  ...listNames.value.filter(
    (name) => name !== activeList.value && alsoLists.value.includes(name),
  ),
])
// The chips in the fields' order: the main list first, then the shop's order.
const listChips = computed(() => [
  activeList.value,
  ...listNames.value.filter((name) => name !== activeList.value),
])
function rememberLists() {
  try {
    localStorage.setItem(LISTS_KEY, JSON.stringify(rowLists.value))
  } catch {
    // Just not remembered.
  }
}
// A chip shows or hides a list. Hiding the active one hands its place to the
// next list on screen (views and the cost line follow it); the last one stays.
function toggleList(name) {
  if (name === activeList.value) {
    const next = rowLists.value.find((other) => other !== name)
    if (next) setList(next)
    return
  }
  alsoLists.value = alsoLists.value.includes(name)
    ? alsoLists.value.filter((other) => other !== name)
    : [...alsoLists.value, name]
  rememberLists()
}

// In a price field, Tab, Enter and ↓ go to the next price on the page and
// Shift+Tab, Shift+Enter and ↑ to the one before, skipping the buttons
// between them. Enter on the last one goes to «Revisar y guardar».
const reviewButton = ref(null)
const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
function reveal(el) {
  const box = scroller.value
  if (!box?.getBoundingClientRect) return
  const area = box.getBoundingClientRect()
  const bar =
    box.querySelector('[data-precios-pendientes]')?.getBoundingClientRect()
      ?.height || 0
  const rect = el.getBoundingClientRect()
  const bottom = area.bottom - bar - 12
  if (rect.top >= area.top + 12 && rect.bottom <= bottom) return
  const top =
    box.scrollTop +
    rect.top -
    area.top -
    (area.height - bar) / 2 +
    rect.height / 2
  box.scrollTo?.({
    top: Math.max(0, top),
    behavior: reducedMotion() ? 'auto' : 'smooth',
  })
}
function onPriceKey(event) {
  const input = event.target
  if (!input?.matches?.('[data-precio-input]') || event.isComposing) return
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const forward =
    (event.key === 'Tab' || event.key === 'Enter') && !event.shiftKey
      ? true
      : (event.key === 'Tab' || event.key === 'Enter') && event.shiftKey
        ? false
        : event.key === 'ArrowDown'
          ? true
          : event.key === 'ArrowUp'
            ? false
            : null
  if (forward === null) return
  const fields = [
    ...event.currentTarget.querySelectorAll('[data-precio-input]'),
  ].filter((field) => !field.disabled)
  const next = fields[fields.indexOf(input) + (forward ? 1 : -1)]
  if (next) {
    event.preventDefault()
    next.focus({ preventScroll: true })
    next.select?.()
    reveal(next)
  } else if (event.key === 'Enter' && forward && reviewButton.value) {
    event.preventDefault()
    reviewButton.value.focus()
  }
}

// Every product the page has read stays known (code → row), so a draft on a
// product that left the view still reviews and saves.
const known = reactive(new Map())
const rowCodes = ref([])
const shownRows = computed(() =>
  rowCodes.value.map((code) => known.get(code)).filter(Boolean),
)
const total = ref(0)
const more = ref(false)
const loading = ref(false)
const loadProblem = ref('')
const unknown = ref([])
let ticket = 0

// «Guardar» answers at the tap: its save runs in this queue and its answer
// carries the saved rows and the view counts, so nothing is read after it.
const writes = useTapWrites()
// code → the write generation its save ended at: a read that started before
// it carries the price from before the save.
const savedAt = new Map()

/** Keep the rows a read brought; `from` (writes.readFrom() when it started) skips a product saved since. */
function remember(rows, from) {
  for (const row of rows || []) {
    const code = row.item_code
    if (writes.pending.has(code) || (savedAt.get(code) ?? -1) > from) continue
    known.set(code, row)
  }
}
function scopeArgs() {
  const args = {
    price_list: activeList.value,
    search: search.value.trim(),
    group: group.value,
    supplier: supplier.value,
  }
  if (mode.value.kind === 'source')
    return { ...args, doctype: mode.value.doctype, name: mode.value.name }
  if (mode.value.kind === 'codes')
    return { ...args, items: JSON.stringify(mode.value.codes) }
  return { ...args, view: view.value }
}

// `quiet` (a live refresh): no spinner, and a failed read keeps the rows.
async function load({ append = false, quiet = false } = {}) {
  const mine = ++ticket
  if (rulesShown.value) return void (loading.value = false)
  loading.value = !quiet
  if (!quiet) loadProblem.value = ''
  const from = writes.readFrom()
  try {
    const answer = await preciosApi('rows', {
      ...scopeArgs(),
      start: append ? rowCodes.value.length : 0,
    })
    if (mine !== ticket) return
    remember(answer?.rows, from)
    const codes = (answer?.rows || []).map((row) => row.item_code)
    rowCodes.value = append
      ? [...new Set([...rowCodes.value, ...codes])]
      : codes
    total.value = answer?.total || 0
    more.value = Boolean(answer?.more)
    unknown.value = answer?.unknown || []
    if (answer?.source) sourceInfo.value = answer.source
    if (!append) seleccion.prune?.(codes)
  } catch (error) {
    if (mine === ticket && !quiet) loadProblem.value = problemOf(error).detail
  } finally {
    if (mine === ticket) loading.value = false
  }
}

/** Every page of a scope (or of some codes), for export, import and refresh. */
async function fetchAll(args) {
  const rows = []
  let start = 0
  for (let page = 0; page < MAX_FETCH_PAGES; page++) {
    const answer = await preciosApi('rows', { ...args, start })
    rows.push(...(answer?.rows || []))
    if (!answer?.more || !answer?.rows?.length)
      return { rows, unknown: answer?.unknown || [] }
    start += answer.rows.length
  }
  return { rows, unknown: [] }
}
function fetchCodes(codes) {
  return fetchAll({
    price_list: activeList.value,
    items: JSON.stringify(codes),
  })
}

let countsTicket = 0
async function loadCounts() {
  if (!activeList.value) return
  const mine = ++countsTicket
  try {
    const answer =
      (await preciosApi('counts', { price_list: activeList.value })) || {}
    // A save that ended meanwhile brought newer counts.
    if (mine === countsTicket) counts.value = answer
  } catch {
    // The chips just go without their numbers.
  }
}

// A price or a product a teammate saves elsewhere shows without a reload. One
// page is read again; a longer list keeps its rows and reads their prices.
// While prices are being edited the list stays as it is: each save checks the
// price against the one the worker saw.
const LIVE_PAGE = 30
const LIVE_CODES = 300
useLiveList(
  () => (activeList.value ? ['Item Price', 'Item'] : ''),
  async () => {
    if (
      route.name !== 'PreciosTabla' ||
      drafts.size ||
      keep.size ||
      writes.queued
    )
      return
    loadCounts()
    if (rowCodes.value.length <= LIVE_PAGE) return load({ quiet: true })
    const from = writes.readFrom()
    try {
      remember(
        (await fetchCodes(rowCodes.value.slice(0, LIVE_CODES))).rows,
        from,
      )
    } catch {
      // The prices on screen stay; the next change or visit reads them.
    }
  },
)

const reload = useDebounceFn(() => load(), 250)
watch(search, reload)
watch([supplier, group], () => load())

const emptyText = computed(() => {
  const filtered = search.value.trim() || supplier.value || group.value
  if (filtered)
    return {
      title: 'Nada con esa búsqueda',
      message: 'Quita un filtro o busca con otras palabras.',
      action: 'Quitar filtros',
      run: () => {
        search.value = ''
        clearFilters()
      },
    }
  if (mode.value.kind === 'source')
    return {
      title: 'Sin productos que revisar',
      message: 'Este documento no tiene productos que puedas ver.',
      action: 'Ver todos los precios',
      run: leaveOrigin,
    }
  const views = {
    costo: {
      title: 'Ningún costo cambió',
      message: 'Lo que compraste desde que pusiste los precios costó lo mismo.',
    },
    'sin-precio': {
      title: 'Todo tiene precio',
      message:
        'Lo que tienes en existencia o compraste ya tiene precio en esta lista.',
    },
    'bajo-costo': {
      title: 'Nada se vende bajo costo',
      message: 'Se compara con lo que costó la última compra.',
    },
    recientes: {
      title: 'Nadie cambió precios esta semana',
      message: 'Los precios cambiados en los últimos 7 días aparecen aquí.',
    },
  }
  return {
    ...(views[view.value] || { title: 'Sin productos', message: '' }),
    action: view.value === 'todos' ? '' : 'Ver todos',
    run: () => setView('todos'),
  }
})

const drafts = reactive(new Map())
const acks = reactive(new Set())
const keep = reactive(new Set())
const results = reactive(new Map())
const notice = ref(null)
const rounding = ref('centavos')

function forgetResult(code) {
  results.delete(code)
}
function onDraft({ code, list, value }) {
  // A product whose save is on its way takes no new draft until it answers.
  if (writes.pending.has(code)) return
  const key = draftKey(code, list)
  const text = String(value ?? '').trim()
  if (text) drafts.set(key, { code, list, value: text })
  else drafts.delete(key)
  acks.delete(key)
  keep.delete(code)
  forgetResult(code)
}
function onKeep({ code, value }) {
  if (writes.pending.has(code)) return
  if (value) {
    keep.add(code)
    for (const key of [...drafts.keys()])
      if (key.startsWith(`${code}|`)) drafts.delete(key)
  } else keep.delete(code)
  forgetResult(code)
}
function onAck({ key, value }) {
  if (value) acks.add(key)
  else acks.delete(key)
}
function discard(code) {
  for (const key of [...drafts.keys()])
    if (key.startsWith(`${code}|`)) {
      drafts.delete(key)
      acks.delete(key)
    }
  keep.delete(code)
  forgetResult(code)
}
const confirmDiscard = ref(false)
// A small delete is two taps in place: «Descartar», then «Descartar todo».
function discardAll() {
  if (!confirmDiscard.value) {
    confirmDiscard.value = true
    return
  }
  confirmDiscard.value = false
  drafts.clear()
  acks.clear()
  keep.clear()
}

const review = computed(() => reviewEntries(drafts, known, acks))
const keptEntries = computed(() =>
  [...keep]
    .filter(
      (code) => !review.value.entries.some((entry) => entry.code === code),
    )
    .map((code) => ({ code, name: known.get(code)?.item_name || code })),
)
const pendingCount = computed(
  () => review.value.entries.length + keptEntries.value.length,
)
const pendingText = computed(() =>
  pendingLine(review.value.entries.length, keptEntries.value.length),
)
const missingAcks = computed(
  () =>
    review.value.entries.filter((entry) => entry.needsAck && !entry.acked)
      .length,
)

// The drafts survive a trip to a product or a reload (this tab only).
function persistDrafts() {
  try {
    if (drafts.size || keep.size)
      sessionStorage.setItem(
        DRAFT_KEY,
        JSON.stringify({
          drafts: [...drafts.values()],
          keep: [...keep],
          acks: [...acks],
        }),
      )
    else sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    // Private mode: the drafts are just not kept.
  }
}
watch(
  () => [
    drafts.size,
    keep.size,
    acks.size,
    [...drafts.values()].map((d) => d.value).join(),
  ],
  persistDrafts,
)
async function restoreDrafts() {
  let saved
  try {
    saved = JSON.parse(sessionStorage.getItem(DRAFT_KEY) || 'null')
  } catch {
    return
  }
  const entries = saved?.drafts || []
  const kept = saved?.keep || []
  if (!entries.length && !kept.length) return
  const codes = [...new Set([...entries.map((draft) => draft.code), ...kept])]
  const from = writes.readFrom()
  try {
    remember((await fetchCodes(codes)).rows, from)
  } catch {
    return
  }
  for (const draft of entries)
    if (known.has(draft.code))
      drafts.set(draftKey(draft.code, draft.list), draft)
  for (const code of kept) if (known.has(code)) keep.add(code)
  for (const key of saved.acks || []) if (drafts.has(key)) acks.add(key)
  const n = drafts.size + keep.size
  if (n)
    notice.value = {
      text:
        n === 1
          ? 'Recuperé 1 cambio sin guardar.'
          : `Recuperé ${n} cambios sin guardar.`,
      undo: () => {
        drafts.clear()
        acks.clear()
        keep.clear()
        notice.value = null
      },
      undoLabel: 'Descartarlos',
    }
}
function beforeUnload(event) {
  if (drafts.size || keep.size || writes.queued) event.preventDefault()
}

const seleccion = useSeleccion({
  max: 200,
  onLimit: (max) =>
    (notice.value = {
      tone: 'warning',
      text: `Elige hasta ${max} productos a la vez.`,
    }),
})
const selectedRows = computed(() =>
  seleccion.names.map((code) => known.get(code)).filter(Boolean),
)
const bulkOpen = ref(false)
const bulkMounted = ref(false)
const bulkRows = computed(() =>
  seleccion.count ? selectedRows.value : shownRows.value,
)
function openBulk() {
  bulkMounted.value = true
  bulkOpen.value = true
}
function onBulk(changes) {
  for (const change of changes)
    onDraft({
      code: change.code,
      list: change.list,
      value: String(change.price),
    })
  seleccion.clear()
  notice.value = {
    text:
      changes.length === 1
        ? 'Puse 1 precio nuevo. Revísalo y guarda.'
        : `Puse ${changes.length} precios nuevos. Revísalos y guarda.`,
    undo: () => {
      for (const change of changes)
        onDraft({ code: change.code, list: change.list, value: '' })
      notice.value = null
    },
  }
}
const keepable = (row) =>
  !!row &&
  Object.values(row.prices || {}).some(
    (cell) => cell.can_write && cell.rate !== null && cell.rate !== undefined,
  )
function keepRows(rows) {
  const marked = rows.filter(
    (row) =>
      keepable(row) &&
      ![...drafts.values()].some((draft) => draft.code === row.item_code),
  )
  for (const row of marked) onKeep({ code: row.item_code, value: true })
  seleccion.clear()
  notice.value = {
    text:
      marked.length === 1
        ? '1 producto sigue igual.'
        : `${marked.length} productos siguen igual.`,
    lines:
      rows.length > marked.length
        ? [
            'Los que tienen un precio escrito o no tienen precio se quedan como están.',
          ]
        : [],
  }
}
function setRounding(value) {
  rounding.value = value
  try {
    localStorage.setItem(ROUNDING_KEY, value)
  } catch {
    // Just not remembered.
  }
}

const exporting = ref(false)
const fileInput = ref(null)
const canWrite = computed(() => Boolean(boot.value?.can_write))
// Said once over the list (readOnlyNote), so the rows do not repeat it.
const pageReason = computed(() =>
  canWrite.value ? '' : plain(boot.value?.write_reason),
)
const actionGroups = computed(() =>
  rulesShown.value
    ? [quoteGroup()]
    : [
        quoteGroup(),
        {
          key: 'precios',
          title: 'Precios',
          items: [
            {
              key: 'ajustar',
              label: 'Ajustar precios',
              icon: 'lucide-percent',
              hint: seleccion.count
                ? 'A los productos elegidos'
                : 'A los productos que ves, con una regla',
              reason: 'Necesitas permiso de precios',
              allowed: canWrite.value && shownRows.value.length > 0,
            },
            {
              key: 'siguen-igual',
              label: 'Todos siguen igual',
              icon: 'lucide-check',
              hint: 'Confirma el precio de los que ves',
              reason: 'Necesitas permiso de precios',
              allowed: canWrite.value && shownRows.value.length > 0,
            },
            {
              key: 'seleccionar',
              label: 'Seleccionar varios',
              icon: 'lucide-square-check-big',
              hint: 'Para ajustarlos o confirmarlos juntos',
              allowed: shownRows.value.length > 0,
            },
          ],
        },
        {
          key: 'archivo',
          title: 'Hoja de cálculo',
          items: [
            {
              key: 'exportar',
              label: exporting.value ? 'Exportando…' : 'Exportar CSV',
              icon: 'lucide-download',
              hint: 'Los productos de esta vista con su costo y precios',
              allowed: !exporting.value,
            },
            {
              key: 'importar',
              label: 'Importar CSV',
              icon: 'lucide-upload',
              hint: 'Columnas «codigo» y una por lista; los revisas antes de guardar',
              reason: 'Necesitas permiso de precios',
              allowed: canWrite.value,
            },
          ],
        },
      ],
)
function quoteGroup() {
  return {
    key: 'cotizar',
    title: '',
    items: [
      {
        key: 'cotizar',
        label: __('What do I charge?', null, 'Ventas recurrentes'),
        icon: 'lucide-calculator',
        hint: __(
          'With this customer’s list and discounts',
          null,
          'Ventas recurrentes',
        ),
        allowed: true,
      },
    ],
  }
}
const selectionActions = computed(() =>
  [
    canWrite.value && {
      key: 'ajustar',
      label: 'Ajustar precios',
      icon: 'lucide-percent',
    },
    canWrite.value && {
      key: 'siguen-igual',
      label: 'Siguen igual',
      icon: 'lucide-check',
    },
    { key: 'etiquetas', label: 'Etiquetas', icon: 'lucide-tag' },
  ].filter(Boolean),
)
function onAction({ key }) {
  if (key === 'cotizar') openSimulator(null)
  else if (key === 'ajustar') openBulk()
  else if (key === 'siguen-igual')
    keepRows(seleccion.count ? selectedRows.value : shownRows.value)
  else if (key === 'seleccionar') seleccion.start()
  else if (key === 'exportar') exportCsv()
  else if (key === 'importar') fileInput.value?.click()
  else if (key === 'etiquetas') router.push(etiquetasHref(seleccion.names))
}

function download(text, name) {
  const url = URL.createObjectURL(
    new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }),
  )
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
async function exportCsv() {
  if (exporting.value) return
  exporting.value = true
  try {
    const { rows } = seleccion.count
      ? { rows: selectedRows.value }
      : await fetchAll(scopeArgs())
    const lists = [
      activeList.value,
      ...listNames.value.filter((name) => name !== activeList.value),
    ]
    const slug =
      (mode.value.kind === 'view' ? view.value : 'seleccion') || 'precios'
    download(
      toCsv(rows, lists),
      `precios-${slug}-${boot.value?.today || 'hoy'}.csv`,
    )
    notice.value = {
      text:
        rows.length === 1
          ? 'Exporté 1 producto.'
          : `Exporté ${rows.length} productos.`,
      lines: [
        'Cambia los precios en la hoja y usa «Importar CSV» para revisarlos aquí.',
      ],
    }
  } catch (error) {
    notice.value = {
      tone: 'warning',
      text: `No pude exportar: ${problemOf(error).detail}`,
    }
  } finally {
    exporting.value = false
  }
}
async function onFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  let text
  try {
    text = await file.text()
  } catch {
    notice.value = {
      tone: 'warning',
      text: 'No pude leer el archivo. Guárdalo como CSV y vuelve a intentar.',
    }
    return
  }
  const parsed = parseCsv(text, listNames.value)
  if (!parsed.rows.length) {
    notice.value = {
      tone: 'warning',
      text: 'El archivo no trae precios que pueda usar.',
      lines: parsed.problems.slice(0, 3),
    }
    return
  }
  const lines = parsed.rows.slice(0, MAX_IMPORT)
  const codes = lines.map((line) => line.code)
  loading.value = true
  const from = writes.readFrom()
  try {
    const fetched = await fetchCodes(codes)
    remember(fetched.rows, from)
    const result = importDrafts({ rows: lines }, known)
    for (const draft of result.drafts) onDraft(draft)
    const changed = [...new Set(result.drafts.map((draft) => draft.code))]
    mode.value = {
      kind: 'codes',
      codes: changed.length ? changed : codes,
      title: 'Del archivo',
    }
    await load()
    const notes = []
    if (result.same)
      notes.push(
        result.same === 1
          ? '1 precio ya era igual.'
          : `${result.same} precios ya eran iguales.`,
      )
    const missing = [...new Set([...fetched.unknown, ...result.missing])]
    if (missing.length)
      notes.push(
        `No encontré ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ` y ${missing.length - 5} más` : ''}.`,
      )
    if (parsed.rows.length > MAX_IMPORT)
      notes.push(
        `Usé las primeras ${MAX_IMPORT} filas; importa el resto después.`,
      )
    notes.push(...parsed.problems.slice(0, 3))
    notice.value = {
      tone: missing.length || parsed.problems.length ? 'warning' : '',
      text:
        result.drafts.length === 1
          ? '1 precio nuevo del archivo. Revísalo y guarda.'
          : `${result.drafts.length} precios nuevos del archivo. Revísalos y guarda.`,
      lines: notes,
    }
  } catch (error) {
    notice.value = {
      tone: 'warning',
      text: `No pude importar: ${problemOf(error).detail}`,
    }
  } finally {
    loading.value = false
  }
}

const simulatorOpen = ref(false)
const simulatorMounted = ref(false)
const simulatorRow = ref(null)
function openSimulator(row) {
  simulatorRow.value = row
  simulatorMounted.value = true
  simulatorOpen.value = true
}

const historyOpen = ref(false)
const historyMounted = ref(false)
const historyItem = ref('')
function openHistory(code) {
  historyItem.value = code
  historyMounted.value = true
  historyOpen.value = true
}

const reviewOpen = ref(false)
const reviewMounted = ref(false)
const saveProblem = ref(null)
const outcome = ref(null)
let lost = null // { id, key }: a save whose answer never came resends with the same id
let unmounted = false
// Lost answers ask again with the same request id: the server replays what it kept.
const RESEND_MS = [1000, 3000]

function openReview() {
  outcome.value = null
  saveProblem.value = null
  reviewMounted.value = true
  reviewOpen.value = true
}
const labelsTo = computed(() => {
  const codes = (outcome.value?.results || [])
    .filter((entry) => entry.ok && !entry.kept)
    .map((entry) => entry.item)
  return codes.length ? etiquetasHref(codes) : ''
})
// Labels print the prices the server keeps: while the save is on its way they wait for it.
async function labelsAfterSave() {
  await writes.enqueue(() => {})
  if (labelsTo.value && !unmounted) router.push(labelsTo.value)
}

function dropDrafts(code) {
  for (const key of [...drafts.keys()])
    if (drafts.get(key).code === code) {
      drafts.delete(key)
      acks.delete(key)
    }
}
// What goes back on its row when a save does not keep a product.
function snapshot(code) {
  const own = [...drafts].filter(([, draft]) => draft.code === code)
  return {
    row: known.get(code),
    drafts: own,
    acks: own.map(([key]) => key).filter((key) => acks.has(key)),
    kept: keep.has(code),
  }
}
function putBack(code, was, prices = null) {
  if (was.row)
    known.set(
      code,
      prices && Object.keys(prices).length ? { ...was.row, prices } : was.row,
    )
  for (const [key, draft] of was.drafts) drafts.set(key, draft)
  for (const key of was.acks) acks.add(key)
  if (was.kept) keep.add(code)
}

// «Guardar»: «Listo» and the new prices show at the tap; the save runs in the
// queue and its answer brings the saved rows and the counts. A product it does
// not keep comes back on its row with the reason and the draft.
function save() {
  const payload = savePayload(drafts, known, acks, keep)
  if (!payload.changes.length && !payload.keep.length) return
  const changes = [...payload.changes].sort((a, b) =>
    a.item < b.item ? -1 : a.item > b.item ? 1 : 0,
  )
  const body = {
    changes: JSON.stringify(changes),
    keep: JSON.stringify(payload.keep),
  }
  const key = `${body.changes}\n${body.keep}`
  const id = lost?.key === key ? lost.id : requestId()
  lost = null
  const list = activeList.value
  const kept = new Set(payload.keep)
  const codes = [...changes.map((change) => change.item), ...payload.keep]
  const before = new Map(codes.map((code) => [code, snapshot(code)]))
  for (const change of changes) {
    const row = known.get(change.item)
    const prices = { ...row.prices }
    for (const [name, rate] of Object.entries(change.prices))
      prices[name] = { ...prices[name], rate }
    known.set(change.item, { ...row, prices })
  }
  for (const code of codes) {
    dropDrafts(code)
    keep.delete(code)
    writes.pending.add(code)
    results.set(code, {
      item: code,
      ok: true,
      kept: kept.has(code),
      saving: true,
    })
  }
  saveProblem.value = null
  outcome.value = {
    id,
    saving: true,
    saved: changes.length,
    kept: payload.keep.length,
    failed: 0,
    results: codes.map((code) => results.get(code)),
  }
  writes.run(
    async () => {
      try {
        const answer = await send({ request_id: id, price_list: list, ...body })
        await settle(answer, { id, list, before })
      } catch (error) {
        if (outcomeUnknown(error)) lost = { id, key }
        refused(problemOf(error), { id, before })
      } finally {
        for (const code of codes) writes.pending.delete(code)
      }
    },
    { settle: false },
  )
}
async function send(args) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await preciosApi('save', args)
    } catch (error) {
      if (!outcomeUnknown(error) || attempt >= RESEND_MS.length) throw error
      await new Promise((resolve) => setTimeout(resolve, RESEND_MS[attempt]))
    }
  }
}
function keepRow(code, row) {
  known.set(code, { ...row, line: known.get(code)?.line ?? row.line })
}
async function settle(answer, { id, list, before }) {
  // the generation this save ends at: a read that started earlier is older
  const ended = writes.readFrom() + 1
  const rows = new Map((answer?.rows || []).map((row) => [row.item_code, row]))
  const failed = []
  const unread = []
  for (const entry of answer?.results || []) {
    const code = entry.item
    savedAt.set(code, ended)
    results.set(code, entry)
    const row = rows.get(code)
    if (entry.ok && row) keepRow(code, row)
    else if (entry.ok) unread.push(code)
    else if (before.has(code)) {
      putBack(code, before.get(code), entry.prices)
      failed.push(code)
    }
  }
  // An answer without a saved product's row (a server that does not send
  // them yet): read it now, inside the write, so its revision is the saved one.
  if (unread.length)
    try {
      for (const row of (await fetchCodes(unread)).rows)
        keepRow(row.item_code, row)
    } catch {
      // The row keeps the new price; the next read brings its revision.
    }
  if (answer?.counts && list === activeList.value) {
    countsTicket++
    counts.value = answer.counts
  } else loadCounts()
  // The sheet tells this save's answer only while it shows this save.
  const told = reviewOpen.value && outcome.value?.id === id
  if (outcome.value?.id === id) outcome.value = { ...answer, id }
  if (!failed.length) return
  const many = failed.length > 1
  const words = many
    ? `${failed.length} productos no se guardaron`
    : '1 producto no se guardó'
  if (unmounted) {
    persistDrafts()
    toast.error(
      `${words}. ${many ? 'Tus precios siguen en Precios para revisarlos.' : 'Tu precio sigue en Precios para revisarlo.'}`,
    )
  } else if (!told)
    notice.value = {
      tone: 'warning',
      text: `${words}.`,
      undo: showFailed,
      undoLabel: 'Revisar los que faltan',
    }
}
function refused(problem, { id, before }) {
  for (const [code, was] of before) {
    putBack(code, was)
    results.delete(code)
  }
  // The sheet says it when it shows this save, or the review it goes back to.
  const told = reviewOpen.value && (!outcome.value || outcome.value.id === id)
  if (outcome.value?.id === id) outcome.value = null
  const words = `${problem.title}. ${problem.detail}`
  if (unmounted) {
    persistDrafts()
    toast.error(words)
  } else if (told) saveProblem.value = problem
  else notice.value = { tone: 'warning', text: words }
}
async function showFailed() {
  reviewOpen.value = false
  if (notice.value?.undo === showFailed) notice.value = null
  const first = [...results.values()].find((entry) => !entry.ok)
  if (!first) return
  if (!rowCodes.value.includes(first.item))
    rowCodes.value = [first.item, ...rowCodes.value]
  await nextTick()
  const row = scroller.value?.querySelector(
    `[data-precio-row="${CSS.escape(first.item)}"]`,
  )
  if (row) scrollWithin(row, { block: 'start', behavior: 'smooth' })
}

const scroller = ref(null)
async function start() {
  boot.value = null
  bootProblem.value = ''
  try {
    boot.value = await preciosApi('bootstrap')
  } catch (error) {
    bootProblem.value = problemOf(error).detail
    return
  }
  if (!ready.value) return
  const wanted = String(route.query.lista || '')
  activeList.value = listNames.value.includes(wanted)
    ? wanted
    : boot.value.default_price_list || listNames.value[0]
  try {
    const saved = JSON.parse(localStorage.getItem(LISTS_KEY) || '[]')
    alsoLists.value = Array.isArray(saved)
      ? saved.filter(
          (name) => listNames.value.includes(name) && name !== activeList.value,
        )
      : []
  } catch {
    alsoLists.value = []
  }
  const from = startFrom(route.query)
  const views = boot.value.views || []
  view.value =
    from.view === RULES_VIEW || views.includes(from.view)
      ? from.view
      : views[0] || 'todos'
  mode.value =
    from.kind === 'source'
      ? { kind: 'source', doctype: from.doctype, name: from.name }
      : from.kind === 'codes'
        ? { kind: 'codes', codes: from.codes }
        : { kind: 'view' }
  try {
    rounding.value = localStorage.getItem(ROUNDING_KEY) || 'centavos'
  } catch {
    rounding.value = 'centavos'
  }
  await Promise.all([load(), loadCounts(), restoreDrafts()])
}
onMounted(() => {
  window.addEventListener('beforeunload', beforeUnload)
  start()
})
onBeforeUnmount(() => {
  unmounted = true
  window.removeEventListener('beforeunload', beforeUnload)
})
</script>
