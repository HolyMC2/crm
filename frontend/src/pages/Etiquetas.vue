<template>
  <div
    ref="scroller"
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto"
    :style="{
      '--etq-bar': `${barRoom}px`,
      '--etq-head': `${headRoom}px`,
      scrollPaddingTop: `${headRoom}px`,
      scrollPaddingBottom: `${barRoom}px`,
    }"
    data-etiquetas
  >
    <!-- Phone: the page's own bar (route meta.ownPhoneHeader), back to Productos. -->
    <AppBar
      v-if="phone"
      ref="appBar"
      :back="{ name: 'Productos' }"
      back-label="Volver a Productos"
      context="Productos"
      title="Etiquetas"
    />
    <header
      v-else
      class="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-6 pb-3 pt-6"
    >
      <div class="min-w-0">
        <RouterLink
          :to="{ name: 'Productos' }"
          class="mb-1 inline-flex min-h-8 items-center gap-1 text-sm text-ink-gray-6 hover:text-ink-gray-9"
        >
          <span class="lucide-arrow-left size-4" aria-hidden="true" />
          Productos
        </RouterLink>
        <h1 class="title-face text-3xl font-semibold text-ink-gray-9">
          Etiquetas
        </h1>
      </div>
      <Segmented
        v-if="boot && !bootState"
        :model-value="vista"
        label="Etiquetas"
        :options="vistas"
        class="w-full max-w-sm"
        @update:model-value="setVista"
      />
    </header>

    <EmptyState
      v-if="bootState"
      class="mx-auto my-8 max-w-md"
      :state="bootState.state"
      :title="bootState.title"
      :message="bootState.message"
      :action="bootState.action"
      @action="bootState.run"
    >
      <a
        v-if="bootState.href"
        :href="bootState.href"
        target="_blank"
        rel="noopener"
        class="press inline-flex min-h-11 items-center rounded-6 bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-9"
        >{{ bootState.hrefLabel }}</a
      >
    </EmptyState>

    <template v-else-if="boot">
      <div v-if="phone" class="px-4 pb-3 pt-2">
        <Segmented
          :model-value="vista"
          label="Etiquetas"
          :options="vistas"
          @update:model-value="setVista"
        />
      </div>

      <!-- ── Imprimir ─────────────────────────────────────────────────
           Phone: the label, its design (a sheet), the list, the print at
           the thumb. Tablet: the list beside the label and its design.
           Desk: list · label · design, the print under the label. -->
      <div
        v-if="vista === 'imprimir'"
        class="grid flex-1 grid-cols-1 items-start gap-4 px-4 pb-4 sm:px-6 md:grid-cols-2 lg:grid-cols-[minmax(18rem,22rem)_minmax(0,1fr)_minmax(17rem,20rem)] lg:gap-6"
        data-etq-imprimir
      >
        <!-- The label as it prints. It stays in place while the search is
             open, so the field never moves under the thumb that tapped it;
             the results open below the field. -->
        <section
          class="min-w-0 space-y-2 md:col-start-2 md:row-start-1 lg:sticky lg:top-4"
          aria-label="Así sale"
          data-etq-preview
        >
          <EtqStage
            v-model:index="shownIndex"
            v-model:view="stageView"
            class="h-72 lg:h-[min(28rem,calc(100dvh-15rem))]"
            :html="stageHtml"
            :size="previewSize"
            :designed="isSize"
            :count="previewShown"
            :offset="previewOffset"
            :total="rows.length"
            :loading="previewing || stale"
            :label="layoutName(currentLayout)"
            :title="stageTitle"
            :empty="previewProblem || 'Elige una medida para ver la etiqueta.'"
            :caption="caption"
          />
          <!-- Desk: the print under the label, in sight. -->
          <div v-if="wide" class="space-y-2 pt-1" data-etq-desk-print>
            <EtqPrintBar
              :label="printLabel(rows)"
              :blocked="blocked"
              :busy="busy"
              :result="result"
              :share="false"
              :pdf="hasSize"
              @print="print"
              @pdf="pdf"
              @retry="retry"
              @download="download"
              @dialog="printWithDialog"
              @again="sendAgain"
              @job="openJob"
              @clear="clearList(true)"
              @dismiss="result = null"
            />
            <div
              class="flex items-start gap-2 px-1 text-xs text-ink-gray-6"
              data-etq-printer-line
            >
              <Icon icon="printer" class="mt-0.5 size-4 flex-none" />
              <p v-if="printerText" class="min-w-0 flex-1">{{ printerText }}</p>
              <button
                type="button"
                class="press -my-2 min-h-9 flex-none rounded-6 px-2 font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                data-etq-printer-change
                @click="printersOpen = true"
              >
                {{ labelPrinter ? 'Cambiar' : 'Elegir impresora' }}
              </button>
            </div>
          </div>
          <ul
            v-if="fit.text || fit.notes?.length"
            class="space-y-1 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-9"
            data-etq-fit
          >
            <li v-if="fit.text">{{ fit.text }}</li>
            <li v-for="note in fit.notes || []" :key="note.key">
              {{ note.text }}
            </li>
          </ul>
          <button
            v-if="narrow"
            type="button"
            class="press flex min-h-14 w-full items-center gap-3 rounded-8 border border-outline-gray-2 px-4 py-2 text-left hover:bg-surface-gray-1"
            data-etq-layout
            @click="designOpen = true"
          >
            <Icon icon="sliders-horizontal" class="size-5 text-ink-gray-7" />
            <span class="min-w-0 flex-1">
              <span
                class="block break-words text-base leading-snug text-ink-gray-9"
                >{{ layoutName(currentLayout) || 'Elige la medida' }}</span
              >
              <span
                class="block break-words text-sm leading-snug text-ink-gray-6"
                data-etq-layout-parts
                >{{
                  isSize
                    ? partsSummary(design, designMeta.parts)
                    : 'Diseño propio'
                }}</span
              >
            </span>
            <span class="text-sm font-medium text-ink-gray-8">Diseño</span>
          </button>
          <ul v-if="warnings.length" class="space-y-2" data-etq-warnings>
            <li
              v-for="warning in warnings"
              :key="warning.key"
              class="space-y-2 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-9"
            >
              <p>{{ warning.text }}</p>
              <div
                v-if="warning.key === 'sin_precio'"
                class="flex flex-wrap gap-2"
              >
                <Button
                  class="press min-h-11"
                  :label="`Quitar ${warning.items.length === 1 ? 'el que no tiene' : `los ${warning.items.length} sin`} precio`"
                  @click="removeUnpriced"
                />
                <Button
                  v-if="warning.items.length === 1"
                  class="press min-h-11"
                  label="Ponerle precio"
                  @click="
                    router.push({
                      name: 'Producto',
                      params: { item: warning.items[0] },
                    })
                  "
                />
              </div>
            </li>
          </ul>
        </section>

        <!-- What to label: one search (type, paste or scan a code), the
             everyday sources, and the list. -->
        <div
          class="min-w-0 space-y-4 md:col-start-1 md:row-span-2 md:row-start-1"
        >
          <section aria-label="Qué etiquetar" class="scroll-mt-2 space-y-2">
            <label class="relative flex items-center">
              <span
                class="lucide-search pointer-events-none absolute left-3.5 size-4 text-ink-gray-5"
                aria-hidden="true"
              />
              <input
                ref="searchBox"
                v-model="query"
                type="search"
                enterkeyhint="done"
                autocomplete="off"
                class="h-12 w-full rounded-full border-0 bg-surface-gray-2 pl-10 pr-10 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-2 focus:ring-outline-gray-3"
                placeholder="Nombre, código o escanea"
                aria-label="Agrega un producto: nombre, código o escanea"
                data-etq-search
                @focus="openSearch"
                @blur="closeSearchSoon"
                @keydown.enter.prevent="addTyped"
                @keydown.esc="closeSearch"
              />
              <span
                v-if="searching"
                class="lucide-loader-circle absolute right-3.5 size-4 animate-spin text-ink-gray-5 motion-reduce:animate-none"
                aria-hidden="true"
              />
            </label>
            <ExpandTransition>
              <div
                v-if="panelOpen"
                class="overflow-hidden rounded-8 border border-outline-gray-2 bg-surface-base"
                data-etq-results
              >
                <ul v-if="query.trim()" aria-label="Productos encontrados">
                  <li v-for="item in results" :key="item.item_code">
                    <ListRow
                      :title="item.item_name"
                      :subtitle="resultLine(item)"
                      icon="lucide-package"
                      @click="pickResult(item)"
                    >
                      <template #trailing>
                        <span
                          class="lucide-plus size-5 text-ink-gray-7"
                          aria-hidden="true"
                        />
                      </template>
                    </ListRow>
                  </li>
                  <li
                    v-if="panelState === 'searching'"
                    role="status"
                    class="px-4 py-3 text-sm text-ink-gray-6"
                    data-etq-searching
                  >
                    Buscando…
                  </li>
                  <li
                    v-else-if="panelState === 'none'"
                    class="px-4 py-3 text-sm text-ink-gray-6"
                    data-etq-none
                  >
                    Ningún producto se llama así. Si es un código, presiona
                    Enter para buscarlo como serie o lote.
                  </li>
                </ul>
                <template v-else>
                  <RecentPicks
                    class="px-3 pt-2"
                    :picks="recent.picks.value"
                    @pick="pickRecent"
                    @clear="recent.clear()"
                  />
                  <p
                    v-if="suggestions.length"
                    class="px-4 pb-1 pt-3 text-xs font-medium text-ink-gray-6"
                  >
                    Editados hace poco
                  </p>
                  <ul v-if="suggestions.length" aria-label="Editados hace poco">
                    <li v-for="item in suggestions" :key="item.item_code">
                      <ListRow
                        :title="item.item_name"
                        :subtitle="resultLine(item)"
                        icon="lucide-package"
                        @click="pickResult(item)"
                      >
                        <template #trailing>
                          <span
                            class="lucide-plus size-5 text-ink-gray-7"
                            aria-hidden="true"
                          />
                        </template>
                      </ListRow>
                    </li>
                  </ul>
                  <p
                    v-else-if="!recent.picks.value.length"
                    class="px-4 py-3 text-sm text-ink-gray-6"
                  >
                    Escribe el nombre o el código, o escanea la etiqueta del
                    proveedor.
                  </p>
                </template>
              </div>
            </ExpandTransition>
            <div class="flex flex-wrap gap-2">
              <button
                v-for="entry in SOURCES"
                :key="entry.key"
                type="button"
                class="press inline-flex min-h-11 items-center gap-2 rounded-full border border-outline-gray-2 px-4 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-1"
                :title="entry.hint"
                @click="openSource(entry)"
              >
                <Icon :icon="entry.icon" class="size-4" aria-hidden="true" />
                {{ entry.label }}
              </button>
            </div>
          </section>

          <p
            v-if="unknown.length"
            role="status"
            class="flex flex-wrap items-center gap-2 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-9"
          >
            <span class="min-w-0 flex-1">
              No encontré {{ unknown.join(', ') }}. Revisa el código o búscalo
              por nombre.
            </span>
            <button
              type="button"
              class="press min-h-11 px-2 font-medium"
              @click="unknown = []"
            >
              Entendido
            </button>
          </p>
          <p
            v-if="loadProblem"
            role="alert"
            class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          >
            {{ loadProblem }}
          </p>
          <p
            v-if="more"
            role="status"
            class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-9"
          >
            Traje los primeros {{ MAX_ROWS }}: es lo más que sale en una
            impresión. Imprime estos y trae el resto por grupo.
          </p>

          <!-- What will print -->
          <section aria-labelledby="etq-lista" class="space-y-2">
            <div class="flex min-h-11 items-center gap-2">
              <h2
                id="etq-lista"
                class="min-w-0 flex-1 text-base font-semibold text-ink-gray-9"
              >
                Por imprimir
                <span
                  v-if="rows.length"
                  class="num ml-1 font-normal text-ink-gray-6"
                  >{{ labelsText(total) }}</span
                >
              </h2>
              <button
                v-if="rows.length"
                type="button"
                class="press min-h-11 rounded-full px-3 text-sm font-medium"
                :class="
                  confirmClear
                    ? 'bg-surface-red-1 text-ink-red-7'
                    : 'text-ink-gray-7 hover:bg-surface-gray-2'
                "
                @click="clearList"
                @blur="confirmClear = false"
              >
                {{ confirmClear ? 'Vaciar lista' : 'Vaciar' }}
              </button>
            </div>
            <p
              v-if="source"
              class="flex items-center gap-2 text-sm text-ink-gray-7"
              data-etq-source-line
            >
              <span class="lucide-package-open size-4" aria-hidden="true" />
              <RouterLink
                v-if="sourceRoute"
                :to="sourceRoute"
                class="min-w-0 truncate underline-offset-2 hover:underline"
                >{{ source.title }}</RouterLink
              >
              <span v-else class="min-w-0 truncate">{{ source.title }}</span>
            </p>
            <ul
              v-if="loadingRows && !rows.length"
              class="space-y-1"
              aria-hidden="true"
            >
              <li
                v-for="n in 3"
                :key="n"
                class="h-16 animate-pulse rounded-6 bg-surface-gray-2 motion-reduce:animate-none"
              />
            </ul>
            <div
              v-else-if="!rows.length"
              class="rounded-8 border border-dashed border-outline-gray-3 px-4 py-6 text-center text-sm text-ink-gray-6"
            >
              Busca o escanea un producto, o trae lo que llegó, lo que cambió de
              precio o lo que hay en tienda.
            </div>
            <EtqRows
              v-else
              ref="rowList"
              :rows="rows"
              :shown="stageView === 'todas' ? -1 : shownIndex"
              @qty="setQty"
              @remove="removeRow"
              @rename="rename"
              @pieces="openPieces"
              @show="showRow"
            />
          </section>
        </div>

        <!-- Tablet and desk: the design beside the label. -->
        <aside
          v-if="!narrow"
          class="min-w-0 md:col-start-2 md:row-start-2 lg:sticky lg:top-4 lg:col-start-3 lg:row-start-1 lg:max-h-[calc(100dvh-2rem)] lg:overflow-y-auto lg:pr-1"
          aria-label="Diseño"
        >
          <EtqDesign
            v-model:layout="layout"
            v-model:design="design"
            :layouts="boot.layouts || []"
            :meta="designMeta"
            :dropped="droppedKeys"
            :rows="rows"
            :price-list="boot.price_list || ''"
          />
        </aside>

        <!-- Phone and tablet: the print at the thumb, over the list. -->
        <div
          v-if="!wide"
          ref="printBar"
          class="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-outline-gray-1 bg-surface-base px-4 pb-3 pt-2 sm:-mx-6 sm:px-6 md:col-span-2"
        >
          <EtqPrintBar
            :label="printLabel(rows)"
            :blocked="blocked"
            :busy="busy"
            :result="result"
            :share="phone"
            :pdf="hasSize"
            @print="print"
            @pdf="pdf"
            @retry="retry"
            @download="download"
            @dialog="printWithDialog"
            @again="sendAgain"
            @job="openJob"
            @clear="clearList(true)"
            @dismiss="result = null"
          />
        </div>
      </div>

      <!-- ── Trabajos ─────────────────────────────────────────────── -->
      <div v-else-if="vista === 'trabajos'" class="px-0 pb-6 sm:px-6">
        <EtqJobs
          :filter="String(route.query.filtro || '')"
          :all="!!boot.capabilities?.all_jobs"
          @update:filter="setFilter"
          @counts="(value) => (counts = value)"
          @print="setVista('imprimir')"
        />
      </div>

      <!-- ── Plantillas ───────────────────────────────────────────── -->
      <div v-else class="pb-6 sm:px-6">
        <EtqTemplates
          :layouts="boot.layouts || []"
          :in-use="layout"
          :design="design"
          :new-template-url="boot.new_template_url"
          @use="useLayout"
        />
      </div>
    </template>

    <EtqDesignSheet
      v-if="designMounted"
      v-model:open="designOpen"
      v-model:layout="layout"
      v-model:design="design"
      v-model:index="shownIndex"
      :subtitle="layoutName(currentLayout)"
      :layouts="boot?.layouts || []"
      :meta="designMeta"
      :dropped="droppedKeys"
      :rows="rows"
      :price-list="boot?.price_list || ''"
      :html="stageHtml"
      :size="previewSize"
      :designed="isSize"
      :count="previewShown"
      :offset="previewOffset"
      :total="rows.length"
      :loading="previewing || stale"
    />
    <EtqSourceSheet
      v-if="sourceMounted"
      v-model:open="sourceOpen"
      :source="sourceKind"
      @pick="pickSource"
    />
    <EtqUnitsSheet
      v-if="piecesMounted"
      v-model:open="piecesOpen"
      :row="piecesRow"
      @pick="pickPieces"
    />
    <EtqPrinterSheet
      v-if="printersMounted"
      v-model:open="printersOpen"
      :current="labelPrinter"
      @pick="chooseLabelPrinter"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  ref,
  watch,
} from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import { useDebounceFn, useResizeObserver } from '@vueuse/core'
import {
  AppBar,
  EmptyState,
  ListRow,
  RecentPicks,
  Segmented,
} from '@/components/ui'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import Icon from '@/components/Icon.vue'
import EtqStage from '@/components/etiquetas/EtqStage.vue'
import EtqRows from '@/components/etiquetas/EtqRows.vue'
import EtqPrintBar from '@/components/etiquetas/EtqPrintBar.vue'
import {
  isMobile as phone,
  isNarrow as narrow,
  isWide as wide,
} from '@/composables/breakpoint'
import { useRecentPicks } from '@/composables/useRecentPicks'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  chooseLabelPrinter,
  labelPrinter,
  printDirect,
  printsDirect,
} from '@/composables/etiquetasDirecto'
import { documentRoute } from '@/documentos/registry'
import {
  SOURCES,
  answerLost,
  clampQty,
  cleanDesign,
  downloadHtml,
  etiquetasApi,
  findLayout,
  labelsText,
  layoutName,
  mergeRows,
  partsSummary,
  pdfFile,
  previewStale,
  printBlock,
  printHtml,
  printOpening,
  PREVIEW_ROWS,
  printLabel,
  problemText,
  rememberDesign,
  rememberLayout,
  rememberSize,
  rememberedDesign,
  rememberedLayout,
  requestId,
  rowKey,
  rowPrice,
  keptScroll,
  searchState,
  sendPdf,
  startFrom,
  startLayout,
  totalLabels,
} from '@/composables/useEtiquetas'

const EtqJobs = defineAsyncComponent(
  () => import('@/components/etiquetas/EtqJobs.vue'),
)
const EtqTemplates = defineAsyncComponent(
  () => import('@/components/etiquetas/EtqTemplates.vue'),
)
const EtqDesign = defineAsyncComponent(
  () => import('@/components/etiquetas/EtqDesign.vue'),
)
const EtqDesignSheet = defineAsyncComponent(
  () => import('@/components/etiquetas/EtqDesignSheet.vue'),
)
const EtqSourceSheet = defineAsyncComponent(
  () => import('@/components/etiquetas/EtqSourceSheet.vue'),
)
const EtqUnitsSheet = defineAsyncComponent(
  () => import('@/components/etiquetas/EtqUnitsSheet.vue'),
)
const EtqPrinterSheet = defineAsyncComponent(
  () => import('@/components/etiquetas/EtqPrinterSheet.vue'),
)

const route = useRoute()
const router = useRouter()
const LIST_KEY = 'muelle:etiquetas:lista'
// The most rows one print takes (doco's MAX_ROWS).
const MAX_ROWS = 300

const boot = ref(null)
const bootProblem = ref('')
const counts = ref({})

async function loadBoot() {
  bootProblem.value = ''
  try {
    boot.value = await etiquetasApi('bootstrap')
    counts.value = boot.value?.counts || {}
  } catch (error) {
    boot.value = null
    bootProblem.value = problemText(error)
  }
}

// The parts a size can carry, in the worker's words (older servers send
// them as `fields` only).
const designMeta = computed(() => {
  const meta = boot.value?.design || {}
  return { ...meta, parts: meta.parts || boot.value?.fields || [] }
})
// Where the labels go: the chosen printer, or why it is skipped. With none
// chosen the line is only «Elegir impresora».
const printerText = computed(() => {
  if (direct.value) return labelPrinter.value
  if (labelPrinter.value)
    return 'Esta plantilla no dice su medida: sale con el diálogo de impresión.'
  return ''
})

// The whole screen's guard: it says why and offers the way on.
const bootState = computed(() => {
  if (bootProblem.value)
    return {
      state: 'error',
      title: 'No pude abrir Etiquetas',
      message: bootProblem.value,
      action: 'Volver a intentar',
      run: start,
    }
  if (!boot.value) return { state: 'loading', title: 'Abriendo Etiquetas…' }
  const caps = boot.value.capabilities || {}
  if (!caps.print && !caps.design)
    return {
      state: 'denied',
      title: 'No puedes imprimir etiquetas',
      message: caps.reason,
      action: 'Volver a Productos',
      run: () => router.push({ name: 'Productos' }),
    }
  if (!boot.value.layouts?.some((entry) => !entry.problem))
    return {
      state: 'empty',
      title: 'Aún no hay plantillas de etiqueta',
      message: boot.value.new_template_url
        ? 'Diseña la primera en el escritorio: medidas de la etiqueta, textos y códigos.'
        : 'Pide al encargado que active las etiquetas de la tienda o que diseñe una plantilla.',
      href: boot.value.new_template_url,
      hrefLabel: 'Crear plantilla en el escritorio',
      action: 'Volver a Productos',
      run: () => router.push({ name: 'Productos' }),
    }
  return null
})

const vista = computed(() =>
  ['trabajos', 'plantillas'].includes(route.query.vista)
    ? route.query.vista
    : 'imprimir',
)
const vistas = computed(() => [
  { value: 'imprimir', label: 'Imprimir' },
  {
    value: 'trabajos',
    label: 'Trabajos',
    // Prints that did not go out this week, so they get a second look.
    count: counts.value.failed || undefined,
  },
  { value: 'plantillas', label: 'Plantillas' },
])
function setVista(value) {
  const query = {
    ...route.query,
    vista: value === 'imprimir' ? undefined : value,
  }
  if (value !== 'trabajos') delete query.filtro
  router.replace({ query })
}
function setFilter(value) {
  router.replace({ query: { ...route.query, filtro: value || undefined } })
}

const layout = ref('')
const design = ref(cleanDesign(null))
const designOpen = ref(false)
const designMounted = ref(false)
watch(designOpen, (open) => open && (designMounted.value = true))
const currentLayout = computed(() =>
  findLayout(layout.value, boot.value?.layouts || [], designMeta.value.custom),
)
const isSize = computed(() => currentLayout.value?.kind === 'size')
const hasSize = computed(
  () => currentLayout.value?.w_mm > 0 && currentLayout.value?.h_mm > 0,
)
watch(layout, (key) => {
  if (!key) return
  rememberLayout(key)
  rememberSize(key)
})
watch(design, (value) => rememberDesign(value), { deep: true })
function useLayout(key) {
  layout.value = key
  setVista('imprimir')
}

const rows = ref([])
const unknown = ref([])
const source = ref(null)
const title = ref('')
const more = ref(false)
const loadingRows = ref(false)
const loadProblem = ref('')
const confirmClear = ref(false)
const total = computed(() => totalLabels(rows.value))
const sourceRoute = computed(() =>
  source.value ? documentRoute(source.value.doctype, source.value.name) : null,
)
const recent = useRecentPicks('muelle:etiquetas-recent')

// Rows land on the list (a product already there adds its copies) and the
// first of them shows on the stage. A product added by hand and out of
// sight is scrolled above the print bar, its copies at the thumb, as it
// lands (once the search panel has folded), so the page moves with the
// pick and never later: the stage and its caption keep their box while the
// label draws. Only if what the drawing brings (warnings, notes) pushes the
// row out of sight again does it move once more. What the page opens with
// stays put, so the page opens at its top with the label.
let starting = false
function land(incoming, { replace = false } = {}) {
  rows.value = mergeRows(replace ? [] : rows.value, incoming)
  if (!incoming.length) return
  const first = rows.value.findIndex(
    (row) => rowKey(row) === rowKey(incoming[0]),
  )
  if (first < 0) return
  showRow(first)
  if (replace || starting) return
  revealKey = rowKey(incoming[0])
  reveal(revealKey)
}

// At the top; back from a product («ponle precio») it returns to where
// the worker was.
const SCROLL_KEY = 'muelle:etiquetas:scroll'
const scroller = ref(null)
let entry = null
function keepScroll() {
  try {
    sessionStorage.setItem(
      SCROLL_KEY,
      JSON.stringify({ at: entry, top: scroller.value?.scrollTop || 0 }),
    )
  } catch {
    // Private mode: the page opens at the top.
  }
}
onBeforeRouteLeave(keepScroll)
async function placeScroll() {
  let saved
  try {
    saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || 'null')
  } catch {
    saved = null
  }
  const top = keptScroll(saved, window.history.state)
  await nextTick()
  if (scroller.value) scroller.value.scrollTop = top
}

// The sticky bar covers the bottom of the scroller: its height is the
// scroller's bottom scroll padding (and `--etq-bar`), so whatever is
// scrolled into sight (a row just added, a focused field) stops above it,
// from any scroll position.
const printBar = ref(null)
const rowList = ref(null)
const barRoom = ref(0)
useResizeObserver(printBar, () => {
  barRoom.value = Math.ceil(printBar.value?.offsetHeight || 0)
})
watch(printBar, (el) => {
  barRoom.value = Math.ceil(el?.offsetHeight || 0)
})
// The phone's sticky bar covers the top the same way: its height is the
// top scroll padding (and `--etq-head`), so nothing revealed hides under it.
const appBar = ref(null)
const headRoom = ref(0)
// (AppBar renders a comment before its header: find the header itself.)
const headEl = computed(() =>
  appBar.value ? scroller.value?.querySelector('[data-appbar]') || null : null,
)
useResizeObserver(headEl, () => {
  headRoom.value = Math.ceil(headEl.value?.offsetHeight || 0)
})
watch(headEl, (el) => {
  headRoom.value = Math.ceil(el?.offsetHeight || 0)
})
// The row just added: brought into sight as it lands, checked again once
// its label is drawn.
let revealKey = ''
async function reveal(key) {
  await nextTick()
  await folded()
  rowList.value?.reveal(key, { scroller: scroller.value })
}
async function recheckReveal() {
  const key = revealKey
  revealKey = ''
  if (!key) return
  await nextTick()
  rowList.value?.reveal(key, { scroller: scroller.value, recheck: true })
}
// The search panel folds as a product is picked: wait for it, so the row
// is measured where it ends up.
async function folded() {
  const panel = scroller.value?.querySelector('[data-etq-results]')
  const running = panel?.getAnimations?.() || []
  await Promise.all(running.map((anim) => anim.finished.catch(() => null)))
}

async function load(args, { replace = false } = {}) {
  loadingRows.value = true
  loadProblem.value = ''
  try {
    const answer = await etiquetasApi('rows', args)
    land(answer?.rows || [], { replace })
    unknown.value = answer?.unknown || []
    more.value = !!answer?.more
    result.value = null
    return answer
  } catch (error) {
    loadProblem.value = problemText(error)
    return null
  } finally {
    loadingRows.value = false
  }
}

async function addItems(items) {
  if (!items.length) return null
  return load({ items: JSON.stringify(items) })
}

async function addFrom({ doctype, name }) {
  // A document is its own batch: its lines replace the list.
  const answer = await load({ doctype, name }, { replace: true })
  if (!answer) return
  source.value = answer.source || { doctype, name, title: name }
  title.value = source.value.title
}

async function fromJob(name) {
  loadingRows.value = true
  try {
    const job = await etiquetasApi('job', { name })
    rows.value = mergeRows([], job?.rows || [])
    if (job?.layout && findLayout(job.layout, boot.value?.layouts || []))
      layout.value = job.layout
    if (job?.design) design.value = cleanDesign(job.design, designMeta.value)
    source.value = job?.source ? { ...job.source, title: job.title } : null
    title.value = job?.title || ''
  } catch (error) {
    loadProblem.value = problemText(error)
  } finally {
    loadingRows.value = false
  }
}

function setQty(row, value) {
  rows.value = rows.value.map((entry) =>
    rowKey(entry) === rowKey(row) ? { ...entry, qty: clampQty(value) } : entry,
  )
}
// The name a label prints, for this print only.
function rename(row, name) {
  rows.value = rows.value.map((entry) =>
    rowKey(entry) === rowKey(row)
      ? {
          ...entry,
          base_name: entry.base_name || entry.item_name,
          item_name: name,
        }
      : entry,
  )
}
function removeRow(row) {
  rows.value = rows.value.filter((entry) => rowKey(entry) !== rowKey(row))
  if (!rows.value.length) forgetSource()
}
function removeUnpriced() {
  rows.value = rows.value.filter((row) => rowPrice(row))
  if (!rows.value.length) forgetSource()
}
// A small delete is two taps in place: «Vaciar», then «Vaciar lista».
function clearList(now = false) {
  if (!now && !confirmClear.value) {
    confirmClear.value = true
    return
  }
  confirmClear.value = false
  rows.value = []
  unknown.value = []
  more.value = false
  result.value = null
  forgetSource()
}
function forgetSource() {
  source.value = null
  title.value = ''
}

// The list survives a trip to «ponle precio» and back (this tab only).
watch(
  [rows, source, title],
  () => {
    try {
      if (rows.value.length)
        sessionStorage.setItem(
          LIST_KEY,
          JSON.stringify({
            rows: rows.value,
            source: source.value,
            title: title.value,
          }),
        )
      else sessionStorage.removeItem(LIST_KEY)
    } catch {
      // Private mode: the list is just not kept.
    }
  },
  { deep: true },
)
async function restore() {
  let saved
  try {
    saved = JSON.parse(sessionStorage.getItem(LIST_KEY) || 'null')
  } catch {
    return
  }
  if (!saved?.rows?.length) return
  rows.value = saved.rows
  source.value = saved.source || null
  title.value = saved.title || ''
  // Prices may have changed meanwhile («ponle precio»): read them again.
  try {
    const answer = await etiquetasApi('rows', {
      items: JSON.stringify(
        saved.rows.map((row) => ({
          code: row.serial_no || row.batch_no || row.item_code,
          qty: row.qty,
        })),
      ),
    })
    const fresh = new Map((answer?.rows || []).map((row) => [rowKey(row), row]))
    rows.value = rows.value.map((row) => {
      const hit = fresh.get(rowKey(row))
      return hit ? { ...row, price: hit.price, barcode: hit.barcode } : row
    })
  } catch {
    // Keep the saved prices; the preview still shows what prints.
  }
}

const piecesOpen = ref(false)
const piecesMounted = ref(false)
const piecesRow = ref(null)
function openPieces(row) {
  piecesRow.value = row
  piecesMounted.value = true
  piecesOpen.value = true
}
// The picked pieces take the product's place on the list.
function pickPieces({ row, units }) {
  piecesOpen.value = false
  const at = rows.value.findIndex((entry) => rowKey(entry) === rowKey(row))
  const kept = rows.value.filter((entry) => rowKey(entry) !== rowKey(row))
  const merged = mergeRows(kept.slice(0, Math.max(0, at)), units)
  rows.value = mergeRows(merged, kept.slice(Math.max(0, at)))
  if (at >= 0) showRow(at)
}

const query = ref('')
const results = ref([])
const searching = ref(false)
const searchFocused = ref(false)
const searchBox = ref(null)
const suggestions = ref([])
let suggested = false
const panelOpen = computed(() => !!query.value.trim() || searchFocused.value)
let searchTicket = 0
// The text the last finished search answered: until the debounced search
// answers what is typed now, the panel says «Buscando…», never «ninguno».
const answered = ref('')
const panelState = computed(() =>
  searchState({
    query: query.value,
    answered: answered.value,
    searching: searching.value,
    count: results.value.length,
  }),
)
const search = useDebounceFn(async () => {
  const text = query.value.trim()
  if (!text) {
    // Retire any search still in flight so its answer cannot fill the
    // cleared field.
    ++searchTicket
    searching.value = false
    results.value = []
    answered.value = ''
    return
  }
  const mine = ++searchTicket
  searching.value = true
  try {
    const answer = await etiquetasApi('candidates', {
      kind: 'productos',
      query: text,
    })
    if (mine === searchTicket) results.value = (answer?.rows || []).slice(0, 6)
  } catch {
    if (mine === searchTicket) results.value = []
  } finally {
    if (mine === searchTicket) {
      answered.value = text
      searching.value = false
    }
  }
}, 250)
watch(query, search)

// Before a word is typed: what this device labelled lately and the
// products edited last.
async function openSearch() {
  searchFocused.value = true
  if (suggested) return
  suggested = true
  try {
    const answer = await etiquetasApi('candidates', { kind: 'productos' })
    suggestions.value = (answer?.rows || []).slice(0, 6)
  } catch {
    suggested = false
  }
}
let blurTimer
function closeSearchSoon() {
  // A tap on a suggestion lands before the panel folds.
  clearTimeout(blurTimer)
  blurTimer = setTimeout(() => (searchFocused.value = false), 180)
}
function closeSearch() {
  clearTimeout(blurTimer)
  searchFocused.value = false
  query.value = ''
  searchBox.value?.blur()
}
// What the worker picked by hand comes back as a «Reciente».
function pickResult(item) {
  closeSearch()
  recent.touch({ name: item.item_code, label: item.item_name })
  addItems([{ code: item.item_code }])
}
function pickRecent(pick) {
  closeSearch()
  recent.touch(pick)
  addItems([{ code: pick.name }])
}

// A scanner types the code and presses Enter: add it as it is.
async function addTyped() {
  const text = query.value.trim()
  if (!text) return
  const exact = results.value.find(
    (item) => item.item_code.toLowerCase() === text.toLowerCase(),
  )
  query.value = ''
  const answer = await addItems([{ code: exact?.item_code || text }])
  const [row] = answer?.rows || []
  if (row) recent.touch({ name: row.item_code, label: row.item_name })
}
function resultLine(item) {
  const kind =
    item.units === 'serie'
      ? 'por serie'
      : item.units === 'lote'
        ? 'por lote'
        : ''
  return [item.item_code, kind].filter(Boolean).join(' · ')
}

const sourceOpen = ref(false)
const sourceMounted = ref(false)
const sourceKind = ref(null)
function openSource(entry) {
  sourceKind.value = entry
  sourceMounted.value = true
  sourceOpen.value = true
}
async function pickSource(pick) {
  sourceOpen.value = false
  if (pick.doctype) await addFrom(pick)
  else if (pick.stock) {
    await load({ stock: JSON.stringify(pick.stock) })
    if (pick.title && !source.value) title.value = pick.title
  } else {
    await addItems(pick.items || [])
    if (pick.title && !source.value) title.value = pick.title
  }
}

const previewHtml = ref('')
const previewing = ref(false)
const previewShown = ref(0)
// Where the drawing on the stage starts in the list.
const previewOffset = ref(0)
const previewSize = ref({ w_mm: 0, h_mm: 0 })
const previewProblem = ref('')
// The row keys the drawing on the stage is of ([]: the sample).
const drawnKeys = ref(null)
const stale = computed(() =>
  previewStale({
    drawn: drawnKeys.value,
    rows: rows.value,
    index: shownIndex.value,
    offset: previewOffset.value,
    view: stageView.value,
  }),
)
// What the stage shows: never the sample (or another product) under the
// caption of the product picked; while that one draws, «Dibujando…».
const stageHtml = computed(() => (stale.value ? '' : previewHtml.value))
const warnings = ref([])
const fit = ref({ dropped: [], text: '', notes: [] })
const shownIndex = ref(0)
const stageView = ref('una')
const droppedKeys = computed(() => (fit.value.dropped || []).map((p) => p.key))
const shownRow = computed(() =>
  rows.value.length ? rows.value[shownIndex.value] : null,
)
const stageTitle = computed(() =>
  shownRow.value
    ? `Etiqueta de ${shownRow.value.item_name}`
    : 'Etiqueta de ejemplo',
)
const caption = computed(() => {
  if (!previewHtml.value || !rows.value.length) return ''
  if (stageView.value === 'todas') {
    const from = previewOffset.value
    return rows.value.length > previewShown.value
      ? `Del ${from + 1} al ${from + previewShown.value} de ${rows.value.length}`
      : ''
  }
  const row = shownRow.value
  if (!row) return ''
  // Only the copies: the label and the marked row in «Por imprimir» name it.
  return row.serial_no
    ? '1 pieza'
    : row.qty === 1
      ? '1 copia'
      : `${row.qty} copias`
})
function showRow(position) {
  if (stageView.value === 'todas') stageView.value = 'una'
  shownIndex.value = Math.max(0, position)
}
// A long list draws the window of products around the one on the stage.
const windowStart = computed(() =>
  rows.value.length > PREVIEW_ROWS
    ? Math.floor(shownIndex.value / PREVIEW_ROWS) * PREVIEW_ROWS
    : 0,
)

// The whole selection as it prints, drawn by the stage's read (its
// print_html), and the selection it is of: «Imprimir» prints it at the tap.
let ahead = null
function printKey() {
  return JSON.stringify([
    layout.value,
    isSize.value ? design.value : null,
    rows.value,
    title.value,
    source.value?.doctype || '',
    source.value?.name || '',
  ])
}

let previewTicket = 0
const drawPreview = useDebounceFn(async () => {
  if (!layout.value) {
    previewHtml.value = ''
    drawnKeys.value = null
    warnings.value = []
    ahead = null
    recheckReveal()
    return
  }
  const mine = ++previewTicket
  const start = windowStart.value
  const drawn = rows.value.slice(start, start + PREVIEW_ROWS)
  // A direct print sends the server's PDF: only the browser's dialog prints
  // from the stage's drawing.
  const printable = drawn.length > 0 && !direct.value
  const key = printKey()
  previewing.value = true
  try {
    const answer = await etiquetasApi('preview', {
      layout: layout.value,
      rows: drawn.length
        ? JSON.stringify(printable ? rows.value : drawn)
        : null,
      start: printable ? start : 0,
      printable: printable ? 1 : 0,
      title: title.value,
      source_doctype: source.value?.doctype || '',
      source_name: source.value?.name || '',
      design: isSize.value ? JSON.stringify(design.value) : null,
    })
    if (mine !== previewTicket) return
    ahead = answer?.print_html ? { key, html: answer.print_html } : null
    previewProblem.value = ''
    previewHtml.value = answer?.html || ''
    drawnKeys.value = drawn.map(rowKey)
    previewShown.value = answer?.shown || 0
    previewOffset.value = drawn.length ? start : 0
    previewSize.value = answer?.size || {
      w_mm: currentLayout.value?.w_mm || 0,
      h_mm: currentLayout.value?.h_mm || 0,
    }
    fit.value = answer?.fit || { dropped: [], text: '', notes: [] }
    warnings.value = answer?.warnings || []
  } catch (error) {
    if (mine === previewTicket) {
      ahead = null
      previewHtml.value = ''
      drawnKeys.value = null
      previewProblem.value = problemText(error)
      fit.value = { dropped: [], text: '', notes: [] }
      warnings.value = []
    }
  } finally {
    if (mine === previewTicket) {
      previewing.value = false
      recheckReveal()
    }
  }
}, 250)
// The stage says it is drawing from the change on, not from the request.
watch(
  [rows, layout, design, windowStart, title, source],
  () => {
    if (layout.value) previewing.value = true
    drawPreview()
  },
  { deep: true },
)

const busy = ref('')
const result = ref(null)
const blocked = computed(() =>
  printBlock({ rows: rows.value, layout: layout.value, busy: !!busy.value }),
)

function printArgs(output) {
  return {
    layout: layout.value,
    rows: JSON.stringify(rows.value),
    design: isSize.value ? JSON.stringify(design.value) : null,
    title: title.value,
    source_doctype: source.value?.doctype || '',
    source_name: source.value?.name || '',
    request_key: requestId(),
    output,
  }
}

// This computer's label printer, through Muelle QZ, when it has one and the
// label says its size; the browser's dialog otherwise.
const printersOpen = ref(false)
const printersMounted = ref(false)
watch(printersOpen, (open) => open && (printersMounted.value = true))
const direct = computed(() =>
  printsDirect({
    printer: labelPrinter.value,
    layout: currentLayout.value,
    phone: phone.value,
  }),
)

// One tap on «Imprimir»: what it asks the server (its request_key goes with
// every resend, so a lost answer never makes a second job), the labels the
// browser prints, and its job once recorded.
function press(output, html = '') {
  return { args: printArgs(output), html, job: null, printed: null }
}
const writes = useTapWrites()
function printHtmlNow(pressed) {
  pressed.printed = printHtml(pressed.html)
}

function print() {
  // A second tap while the print it started is still opening does nothing.
  if (blocked.value || printOpening()) return
  const html = !direct.value && ahead?.key === printKey() ? ahead.html : ''
  if (html) return printNow(press('none', html))
  return printFromServer(press(direct.value ? 'pdf' : 'html'))
}

// The labels the stage's read drew print at the tap; the job is recorded
// behind, in the page's write queue, and marked when the print ends.
function printNow(pressed) {
  result.value = null
  printHtmlNow(pressed)
  writes.run(() => keep(pressed), { settle: false })
}

// Records the tap's job (once) and marks it with how the print went. A job
// the server refuses shows beside the button with its reason; one whose
// answer is still lost after a resend also offers «Volver a intentar», which
// sends the same request again.
async function keep(pressed) {
  if (!pressed.job) {
    try {
      pressed.job = await recordJob(pressed.args)
    } catch (error) {
      const outcome = await pressed.printed
      result.value = outcome.ok
        ? {
            ok: false,
            unsaved: answerLost(error) ? 'lost' : 'refused',
            reason: problemText(error),
            pressed,
          }
        : { ok: false, reason: outcome.reason, html: pressed.html, pressed }
      return
    }
  }
  await finish(pressed.job, await pressed.printed, {
    html: pressed.html,
    pressed,
  })
}

// A lost answer goes once more on its own, with the same request_key (the
// server answers it with the job it made), after this wait.
const RESEND_MS = 1500
async function recordJob(args) {
  try {
    return (await etiquetasApi('print_labels', args))?.job || null
  } catch (error) {
    if (!answerLost(error)) throw error
    await new Promise((resolve) => setTimeout(resolve, RESEND_MS))
    return (await etiquetasApi('print_labels', args))?.job || null
  }
}

// Nothing drawn for this list yet (it is still drawing, it is too big to draw
// ahead, or it goes straight to the label printer): the server draws it now.
async function printFromServer(pressed) {
  busy.value = 'print'
  result.value = null
  try {
    const answer = await etiquetasApi('print_labels', pressed.args)
    pressed.job = answer?.job || null
    if (pressed.args.output === 'pdf') await sendDirect(answer, pressed)
    else {
      pressed.html = answer?.html || ''
      printHtmlNow(pressed)
      await finish(pressed.job, await pressed.printed, {
        html: pressed.html,
        pressed,
      })
    }
  } catch (error) {
    result.value = { ok: false, reason: problemText(error), pressed }
  } finally {
    busy.value = ''
  }
}

// The browser prints; the job learns how it went.
async function send(answer) {
  const outcome = await printHtml(answer?.html || '')
  await finish(answer?.job, outcome, { html: answer?.html })
}

// Marks the job with what the print saw and shows it beside the button.
async function finish(job, outcome, { html = '', printer = '', pressed } = {}) {
  try {
    const marked = await etiquetasApi('mark', {
      job: job?.name,
      outcome: outcome.ok ? 'printed' : 'failed',
      error: outcome.reason || '',
    })
    job = marked?.job || job
  } catch {
    // The labels went to the printer; the job's state catches up later.
  }
  result.value = outcome.ok
    ? { ok: true, job, printer }
    : { ok: false, reason: outcome.reason, job, html, printer, pressed }
  counts.value = {
    ...counts.value,
    today: (counts.value.today || 0) + 1,
    failed: (counts.value.failed || 0) + (outcome.ok ? 0 : 1),
  }
}

// QZ sends the PDF to the printer with no dialog; the job learns how it went.
async function sendDirect(answer, pressed) {
  const printer = labelPrinter.value
  const outcome = await printDirect(answer?.pdf || '', {
    printer,
    layout: currentLayout.value,
    title: answer?.job?.title,
  })
  await finish(answer?.job, outcome, { printer, pressed })
}

async function retry() {
  const last = result.value
  const pressed = last?.pressed
  // The labels this tap printed, or tried to: again at the tap, same job.
  if (pressed?.html && !last.printer) {
    result.value = null
    if (!last.unsaved) printHtmlNow(pressed)
    writes.run(() => keep(pressed), { settle: false })
    return
  }
  // Nothing printed and no job: the same request again.
  if (pressed && !pressed.job) return printFromServer(pressed)
  if (!last?.job) return print()
  const again = !!result.value.printer && direct.value
  busy.value = 'print'
  try {
    const answer = await etiquetasApi('reprint', {
      job: result.value.job.name,
      output: again ? 'pdf' : 'html',
    })
    if (again) await sendDirect(answer)
    else await send(answer)
  } catch (error) {
    result.value = { ...result.value, reason: problemText(error) }
  } finally {
    busy.value = ''
  }
}
// The way on when the direct print fails: the same labels, with the dialog.
async function printWithDialog() {
  if (!result.value?.job) return
  busy.value = 'print'
  try {
    await send(await etiquetasApi('reprint', { job: result.value.job.name }))
  } catch (error) {
    result.value = { ...result.value, reason: problemText(error) }
  } finally {
    busy.value = ''
  }
}
function download() {
  if (result.value?.html)
    downloadHtml(
      result.value.html,
      `${result.value.job?.name || 'etiquetas'}.html`,
    )
}

// A PDF, one label a page at the label's size: a phone shares it (the
// printer's app, WhatsApp), a computer saves it.
let lastPdf = null
async function pdf() {
  if (blocked.value) return
  busy.value = 'pdf'
  result.value = null
  try {
    const answer = await etiquetasApi('print_labels', printArgs('pdf'))
    lastPdf = pdfFile(answer?.pdf, answer?.filename || 'etiquetas.pdf')
    const how = await sendPdf(lastPdf, { share: phone.value })
    if (how !== 'cancelled')
      result.value = { ok: true, pdf: how, job: answer?.job }
  } catch (error) {
    result.value = { ok: false, reason: problemText(error) }
  } finally {
    busy.value = ''
  }
}
async function sendAgain() {
  if (lastPdf) await sendPdf(lastPdf, { share: phone.value })
}
function openJob() {
  if (result.value?.job)
    router.push({
      name: 'EtiquetasTrabajo',
      params: { name: result.value.job.name },
    })
}

async function start() {
  boot.value = null
  await loadBoot()
  if (!boot.value) return
  layout.value = startLayout(
    boot.value.layouts,
    rememberedLayout(),
    boot.value.default_layout,
    designMeta.value.custom,
  )
  design.value = cleanDesign(rememberedDesign(), designMeta.value)
  if (!boot.value.capabilities?.print) return
  const from = startFrom(route.query)
  starting = true
  try {
    if (route.query.trabajo) await fromJob(String(route.query.trabajo))
    else if (from.doctype) await addFrom(from)
    else if (from.items.length) await addItems(from.items)
    else await restore()
  } finally {
    starting = false
  }
  await placeScroll()
  // The start is done: a reload must not add the same products again.
  if (route.query.codigos || route.query.desde || route.query.trabajo) {
    const query = { ...route.query }
    delete query.codigos
    delete query.desde
    delete query.trabajo
    router.replace({ query })
  }
}
onMounted(() => {
  entry = window.history.state?.position ?? null
  start()
})
</script>
