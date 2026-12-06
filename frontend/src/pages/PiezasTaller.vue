<template>
  <!-- «Piezas en el taller» (Marco 2026-12-05): every unit in the workshop's
       WIP warehouses with the order that holds it (a repair, a deal, a sale),
       by order or by the person who answers for it; the units no order holds
       first, each with its one-tap fixes: link it to an order, back to a
       store and its cajón, merma, count. Taller answers (taller.api.wip). -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      v-model:search="search"
      v-model:search-open="searchOpen"
      :back="{ name: 'Inventario' }"
      back-label="Inventario"
      context="Inventario"
      title="Piezas en el taller"
      searchable
      search-label="Buscar pieza, orden o cliente"
      :loading="loading && loaded"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <div class="mx-auto w-full max-w-3xl pt-2">
        <EmptyState
          v-if="guard"
          role="alert"
          state="error"
          :title="guard.title"
          :message="guard.detail"
          action="Reintentar"
          @action="load"
        />
        <EmptyState
          v-else-if="loading && !loaded"
          role="status"
          state="loading"
          title="Leyendo el taller…"
        />
        <EmptyState
          v-else-if="loaded && !data.warehouses.length"
          title="No hay almacén del taller"
          message="Cuando el taller aparte piezas para sus órdenes, aquí verás de quién es cada una."
        />
        <template v-else-if="loaded">
          <div class="space-y-3 px-4 pb-3">
            <FilterChips
              v-model="view"
              :chips="viewChips"
              label="Vista"
              data-piezas-vistas
            />
            <Segmented
              v-model="grouping"
              :options="groupings"
              label="Agrupar"
              class="w-full sm:max-w-xs"
            />
            <p class="num text-sm text-ink-gray-6" data-piezas-totales>
              {{ totals }}
            </p>
          </div>

          <EmptyState
            v-if="!groups.length"
            :title="emptyTitle"
            :message="
              search
                ? 'Prueba con el nombre de la pieza, la orden o el cliente.'
                : ''
            "
          />

          <section
            v-for="group in groups"
            :key="group.key"
            class="border-t border-outline-gray-1 first:border-t-0"
            :data-piezas-grupo="group.kind"
          >
            <component
              :is="groupLink(group) ? 'a' : 'div'"
              v-bind="groupLink(group) || {}"
              class="flex items-start gap-3 px-4 pb-1 pt-3"
              :class="groupLink(group) ? 'state-layer' : ''"
            >
              <span class="min-w-0 flex-1">
                <span class="flex flex-wrap items-center gap-2">
                  <span
                    class="text-base font-semibold"
                    :class="
                      group.kind === 'orphans'
                        ? 'text-ink-amber-7'
                        : 'text-ink-gray-9'
                    "
                    >{{ group.title }}</span
                  >
                  <StatusChip
                    v-if="group.old"
                    label="Lleva días"
                    tone="warning"
                  />
                </span>
                <span
                  v-if="group.subtitle"
                  class="block truncate text-sm text-ink-gray-6"
                  >{{ group.subtitle }}</span
                >
              </span>
              <span class="num flex-none text-right text-sm text-ink-gray-7">
                <span class="block">{{ qtyText(group.units) }} pz</span>
                <span v-if="group.money" class="block text-ink-gray-6">{{
                  group.money
                }}</span>
              </span>
            </component>

            <ul class="pb-2">
              <li
                v-for="line in group.lines"
                :key="`${line.slot.warehouse}:${line.slot.item}:${line.hold?.name || 'sin'}`"
                class="px-4 py-2"
                data-piezas-linea
              >
                <div class="flex items-start gap-3">
                  <img
                    v-if="line.slot.image"
                    :src="line.slot.image"
                    alt=""
                    loading="lazy"
                    class="size-10 flex-none rounded-5 bg-surface-gray-2 object-cover"
                  />
                  <span
                    v-else
                    class="flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-4 text-ink-gray-7"
                    aria-hidden="true"
                    ><span class="lucide-package size-5"
                  /></span>
                  <span class="min-w-0 flex-1">
                    <router-link
                      :to="productRoute(line.slot.item)"
                      class="block truncate text-md font-medium text-ink-gray-9 hover:underline"
                      >{{ line.slot.item_name }}</router-link
                    >
                    <span class="block text-sm text-ink-gray-6">{{
                      lineText(group, line)
                    }}</span>
                    <span
                      v-if="!line.hold && entryLine(line.slot.entered)"
                      class="block text-sm text-ink-gray-6"
                      >{{ entryLine(line.slot.entered) }}</span
                    >
                  </span>
                  <span class="num flex-none text-md text-ink-gray-8">{{
                    qtyText(line.qty)
                  }}</span>
                </div>

                <!-- The orphan's fixes, one tap each. -->
                <div
                  v-if="!line.hold"
                  class="mt-2 flex flex-wrap items-center gap-2 pl-[3.25rem]"
                  data-piezas-arreglos
                >
                  <Button
                    v-if="can.link"
                    class="min-h-11 sm:min-h-8"
                    label="Ligar a orden"
                    data-piezas-ligar
                    @click="fix(line.slot, 'ligar')"
                  />
                  <span
                    v-if="can.bin || mermaOk(line.slot) || escaner"
                    class="flex items-center rounded-full bg-surface-gray-1 p-0.5"
                  >
                    <button
                      v-if="can.bin"
                      type="button"
                      :class="ICON"
                      aria-label="A la tienda"
                      title="A la tienda"
                      data-piezas-tienda
                      @click="fix(line.slot, 'cajon')"
                    >
                      <span class="lucide-store size-5" aria-hidden="true" />
                    </button>
                    <button
                      v-if="mermaOk(line.slot)"
                      type="button"
                      :class="ICON"
                      aria-label="Merma"
                      title="Merma"
                      data-piezas-merma
                      @click="merma(line.slot)"
                    >
                      <span
                        class="lucide-package-x size-5"
                        aria-hidden="true"
                      />
                    </button>
                    <button
                      v-if="escaner"
                      type="button"
                      :class="ICON"
                      aria-label="Contar"
                      title="Contar"
                      data-piezas-contar
                      @click="count(line.slot)"
                    >
                      <span
                        class="lucide-list-checks size-5"
                        aria-hidden="true"
                      />
                    </button>
                  </span>
                  <p
                    v-if="!can.link && !can.bin && !can.merma"
                    class="text-sm text-ink-gray-6"
                  >
                    Pide al encargado del taller que la ligue a su orden.
                  </p>
                </div>

                <!-- A part linked while it sat here waits for its technician. -->
                <div
                  v-else-if="
                    line.hold.pending_confirm &&
                    line.hold.doctype === 'Repair Order'
                  "
                  class="mt-2 flex flex-wrap items-center gap-2 pl-[3.25rem]"
                  data-piezas-confirmar
                >
                  <StatusChip label="Por confirmar" tone="warning" />
                  <Button
                    class="min-h-11 sm:min-h-8"
                    label="Confirmar"
                    :loading="busy === line.hold.pending_rows?.[0]"
                    @click="confirm(line.hold)"
                  />
                  <Button
                    class="min-h-11 sm:min-h-8"
                    variant="ghost"
                    label="Quitar de la orden"
                    :loading="busy === `x:${line.hold.pending_rows?.[0]}`"
                    @click="undo(line.hold)"
                  />
                </div>
              </li>
            </ul>
          </section>

          <p
            v-if="notice"
            role="status"
            class="px-4 py-3 text-sm text-ink-gray-7"
          >
            {{ notice }}
          </p>
        </template>
      </div>
    </div>

    <WipFixSheet
      v-model:open="fixOpen"
      :piece="fixPiece"
      :start="fixMode"
      :can="can"
      @done="fixed"
    />
    <MermaSheet
      v-if="mermaPiece"
      v-model:open="mermaOpen"
      :item="mermaPiece.item"
      :item-name="mermaPiece.item_name"
      :uom="mermaPiece.uom || ''"
      :rows="[
        {
          warehouse: mermaPiece.warehouse,
          label: mermaPiece.warehouse_label,
          actual_qty: mermaPiece.orphan,
        },
      ]"
      :store="mermaPiece.warehouse"
      :action="{
        mode: can.merma_confirm ? 'confirm' : 'draft',
        reasons: MERMA_REASONS,
      }"
      @saved="mermaSaved"
      @refresh="load"
    />
    <CountDialog
      v-if="countPiece"
      v-model="countOpen"
      :groups="[
        {
          warehouse: countPiece.warehouse,
          label: countPiece.warehouse_label,
          items: [{ name: countPiece.item, title: countPiece.item_name }],
        },
      ]"
      :store="countPiece.warehouse"
      @sent="load"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, toast } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  FilterChips,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { comprasApi, problemOf } from '@/composables/useCompras'
import { documentRoute } from '@/documentos/registry'
import { tallerOrderHref } from '@/utils/repairOrders'
import { errorText } from '@/utils/errorText'
import { MERMA_REASONS } from '@/components/productos/merma'
import {
  API,
  GROUPINGS,
  VIEWS,
  entryLine,
  groupSlots,
  qtyText,
  sinceText,
  totalsLine,
  viewCounts,
  viewSlots,
} from '@/utils/piezasTaller'

const WipFixSheet = defineAsyncComponent(
  () => import('@/components/taller/WipFixSheet.vue'),
)
const MermaSheet = defineAsyncComponent(
  () => import('@/components/productos/MermaSheet.vue'),
)
const CountDialog = defineAsyncComponent(
  () => import('@/components/productos/CountDialog.vue'),
)

const route = useRoute()
const router = useRouter()
const text = (value) =>
  typeof value === 'string' && value.length <= 140 ? value.trim() : ''
const VIEW_KEYS = VIEWS.map((v) => v.value)

const data = ref({ warehouses: [], slots: [], totals: null, can: {} })
const loading = ref(false)
const loaded = ref(false)
const guard = ref(null)
const notice = ref('')
const busy = ref('')
const search = ref(text(route.query.q))
const searchOpen = ref(Boolean(search.value))
const view = ref(VIEW_KEYS.includes(route.query.vista) ? route.query.vista : '')
const grouping = ref(route.query.agrupar === 'persona' ? 'persona' : 'orden')
const groupings = GROUPINGS.map((g) => ({ ...g }))
let ticket = 0
let timer = 0

// The island's icon buttons (RecordIsland's): 44 px targets, the state layer on press.
const ICON =
  'press flex size-10 flex-none items-center justify-center rounded-full text-ink-gray-7 active:bg-surface-gray-3 [@media(hover:hover)]:hover:bg-surface-gray-3'
function mermaOk(slot) {
  return Boolean(can.value.merma && !slot.serial && !slot.batch)
}
const escaner = Array.isArray(globalThis.window?.installed_apps)
  ? globalThis.window.installed_apps.includes('scanner_kit')
  : false
const can = computed(() => data.value.can || {})
const slots = computed(() => data.value.slots || [])
const counts = computed(() => viewCounts(slots.value))
const viewChips = computed(() =>
  VIEWS.map((v) => ({
    value: v.value,
    label: v.label,
    count: v.value ? counts.value[v.value] : undefined,
  })),
)
const shown = computed(() => viewSlots(slots.value, view.value, search.value))
const groups = computed(() => groupSlots(shown.value, grouping.value))
const totals = computed(() =>
  totalsLine(data.value.totals, slots.value[0]?.currency),
)
const emptyTitle = computed(() => {
  if (search.value) return `Nada en el taller con «${search.value}»`
  if (view.value === 'sin-orden')
    return 'Todas las piezas del taller tienen orden'
  if (view.value === 'viejas') return 'Ninguna pieza lleva demasiados días'
  if (view.value === 'por-confirmar') return 'No hay piezas por confirmar'
  return 'No hay piezas en el taller'
})

function lineText(group, line) {
  const slot = line.slot
  if (!line.hold)
    return [slot.warehouse_label, sinceText(slot.orphan_days)]
      .filter(Boolean)
      .join(' · ')
  const hold = line.hold
  const bits =
    group.kind === 'person'
      ? [hold.readable && hold.name, hold.title, hold.who]
      : [slot.warehouse_label]
  return [...bits, sinceText(hold.days)].filter(Boolean).join(' · ')
}
function productRoute(item) {
  return { name: 'Producto', params: { item } }
}
function groupLink(group) {
  const hold = group.hold
  if (!hold || !hold.readable || !hold.name) return null
  if (hold.doctype === 'Repair Order')
    return { href: tallerOrderHref(hold.name, 'Piezas en el taller') }
  const to = documentRoute(hold.doctype, hold.name)
  return to ? { href: router.resolve(to).href } : null
}

async function load() {
  const mine = ++ticket
  loading.value = true
  guard.value = null
  try {
    const out = await comprasApi(`${API}.piezas`, {})
    if (mine !== ticket) return
    data.value = out || data.value
    loaded.value = true
  } catch (error) {
    if (mine !== ticket) return
    const p = problemOf(error)
    guard.value = {
      title:
        p.kind === 'permission'
          ? 'No puedes ver las piezas del taller'
          : 'No pude leer las piezas del taller',
      detail: p.detail,
    }
  } finally {
    if (mine === ticket) loading.value = false
  }
}

// The URL keeps the view, the grouping and the search.
function syncQuery() {
  const query = {}
  if (view.value) query.vista = view.value
  if (grouping.value !== 'orden') query.agrupar = grouping.value
  if (search.value) query.q = search.value
  router.replace({ query })
}
watch([view, grouping], syncQuery)
watch(search, () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(syncQuery, 250)
})

// The fixes.
const fixOpen = ref(false)
const fixPiece = ref(null)
const fixMode = ref('ligar')
function fix(slot, mode) {
  fixPiece.value = slot
  fixMode.value = mode
  fixOpen.value = true
}
function fixed({ message }) {
  toast.success(message)
  notice.value = ''
  load()
}
const mermaOpen = ref(false)
const mermaPiece = ref(null)
function merma(slot) {
  mermaPiece.value = slot
  mermaOpen.value = true
}
function mermaSaved(result) {
  toast.success(
    result?.confirmed
      ? 'Merma registrada: la pieza salió del taller'
      : 'Merma guardada como borrador: la confirma quien lleva el inventario',
  )
  load()
}
const countOpen = ref(false)
const countPiece = ref(null)
function count(slot) {
  countPiece.value = slot
  countOpen.value = true
}
async function confirm(hold) {
  const row = hold.pending_rows?.[0]
  if (!row) return
  busy.value = row
  try {
    await comprasApi(`${API}.confirmar`, { repair_order: hold.name, row })
    toast.success(`Confirmada en ${hold.name}`)
    await load()
  } catch (error) {
    notice.value = errorText(error, 'No se pudo confirmar.')
  } finally {
    busy.value = ''
  }
}
async function undo(hold) {
  const row = hold.pending_rows?.[0]
  if (!row) return
  busy.value = `x:${row}`
  try {
    await comprasApi(`${API}.quitar_de_orden`, {
      repair_order: hold.name,
      row,
    })
    toast.success(`Salió de ${hold.name}: vuelve a estar sin orden`)
    await load()
  } catch (error) {
    notice.value = errorText(error, 'No se pudo quitar de la orden.')
  } finally {
    busy.value = ''
  }
}

onMounted(load)
onBeforeUnmount(() => window.clearTimeout(timer))
</script>
