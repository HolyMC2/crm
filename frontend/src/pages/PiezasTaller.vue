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
                :key="lineKey(line)"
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
                    @click="confirm(line)"
                  />
                  <Button
                    class="min-h-11 sm:min-h-8"
                    variant="ghost"
                    label="Quitar de la orden"
                    @click="undo(line)"
                  />
                </div>
                <p
                  v-if="line.hold && refusals[lineKey(line)]"
                  role="alert"
                  class="mt-1 pl-[3.25rem] text-sm text-ink-red-7"
                  data-piezas-rechazo
                >
                  {{ refusals[lineKey(line)] }}
                </p>
              </li>
            </ul>
          </section>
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
  reactive,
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
import { comprasApi, outcomeUnknown, problemOf } from '@/composables/useCompras'
import { useTapWrites } from '@/composables/useTapWrites'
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
// Taps close together share the one read after them.
const SETTLE_MS = 800
// «Confirmar» and «Quitar de la orden» answer on the line at the tap: the part
// row is confirmed or out of its order (`tapped`: row → what the tap did) over
// every read that started before its write ended. The writes go one by one and
// one quiet read follows a run of taps.
const writes = useTapWrites({
  settle: () => !gone && load({ quiet: true }),
  settleMs: SETTLE_MS,
})
const tapped = reactive(new Map())
// the write generation the list on screen was read at
const painted = ref(0)
// rows whose answer was lost: the first read from `after` says what was saved
const unsure = new Map()
// a line's refused tap: the reason, until its next tap or a full read
const refusals = reactive({})
let gone = false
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
const taps = computed(() => {
  const list = data.value.slots || []
  const totals = data.value.totals
  const done = new Map()
  for (const [row, action] of tapped)
    if (writes.isHidden(row, painted.value)) done.set(row, action)
  return done.size ? withTaps(list, totals, done) : { slots: list, totals }
})
const slots = computed(() => taps.value.slots)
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
  totalsLine(taps.value.totals, slots.value[0]?.currency),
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
function lineKey(line) {
  return `${line.slot.warehouse}:${line.slot.item}:${line.hold?.name || 'sin'}`
}
/** The slots as the taps in `done` (row → what the tap did) left them: a confirmed row leaves its order's «por confirmar», and an order that lost every row gives its units back to the orphans (with fewer rows left, the next read says how many). */
function withTaps(list, totals, done) {
  let freed = 0
  const slots = list.map((slot) => {
    const holds = []
    let back = 0
    let changed = false
    for (const hold of slot.holds || []) {
      const rows = hold.rows || []
      if (!rows.some((row) => done.has(row))) {
        holds.push(hold)
        continue
      }
      changed = true
      const left = rows.filter((row) => done.get(row) !== 'quitar')
      if (!left.length) {
        back += Number(hold.qty) || 0
        continue
      }
      const pending = (hold.pending_rows || []).filter((row) => !done.has(row))
      holds.push({
        ...hold,
        rows: left,
        pending_rows: pending,
        pending_confirm: pending.length > 0,
      })
    }
    if (!changed) return slot
    freed += back
    const orphan = (Number(slot.orphan) || 0) + back
    const costHidden = slot.rate === null || slot.rate === undefined
    return {
      ...slot,
      holds,
      orphan,
      held: (Number(slot.held) || 0) - back,
      orphan_value: costHidden ? null : Number(slot.rate) * orphan,
      old: holds.some((hold) => hold.old),
    }
  })
  return {
    slots,
    totals:
      totals && freed
        ? { ...totals, orphans: (Number(totals.orphans) || 0) + freed }
        : totals,
  }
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

// quiet: the read after a run of taps, over what is on screen
async function load({ quiet = false } = {}) {
  const mine = ++ticket
  const from = writes.readFrom()
  if (!quiet) {
    loading.value = true
    guard.value = null
  }
  try {
    const out = await comprasApi(`${API}.piezas`, {})
    if (mine !== ticket) return
    // a tap while it was read: the read after that run paints
    if (quiet && !writes.isFresh(from)) return
    data.value = out || data.value
    painted.value = from
    loaded.value = true
    settleTaps(from)
    if (!quiet) for (const key of Object.keys(refusals)) delete refusals[key]
  } catch (error) {
    if (mine !== ticket) return
    lostRead(from)
    if (quiet) return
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
// A part row a technician has to confirm: «Confirmar» or «Quitar de la orden».
const TAPS = {
  confirmar: {
    method: 'confirmar',
    refused: 'No se pudo confirmar.',
  },
  quitar: {
    method: 'quitar_de_orden',
    refused: 'No se pudo quitar de la orden.',
    saved: (name) => `Salió de ${name}: vuelve a estar sin orden`,
  },
}
// a lost answer the read after the run found unsaved, or could not read at all
const NOT_SAVED = 'No llegó la respuesta y no se guardó.'
const UNKNOWN = 'Sin conexión: no se pudo saber si se guardó.'

// Only a lost answer leaves the outcome open: no connection, or a server fault.
// A 4xx is the server's reasoned «no».
function answerLost(error) {
  const status = Number(error?.status || 0)
  return outcomeUnknown(error) || !(status >= 400 && status < 500)
}
function tapDone(row, action) {
  return !(data.value.slots || []).some((slot) =>
    (slot.holds || []).some((hold) =>
      (action === 'quitar' ? hold.rows : hold.pending_rows)?.includes(row),
    ),
  )
}
/** A read from `from` landed: the taps it shows need no overlay, and each lost answer it covers is saved or back with why. */
function settleTaps(from) {
  writes.release(from)
  for (const row of [...tapped.keys()])
    if (!unsure.has(row) && !writes.isHidden(row, from)) tapped.delete(row)
  for (const [row, lost] of [...unsure]) {
    if (from < lost.after) continue
    unsure.delete(row)
    tapped.delete(row)
    writes.show(row)
    if (!tapDone(row, lost.action)) refusals[lost.key] = lost.reason
  }
}
/** A read from `from` failed: each lost answer it would have settled goes back, saying so. */
function lostRead(from) {
  for (const [row, lost] of [...unsure]) {
    if (from < lost.after) continue
    unsure.delete(row)
    tapped.delete(row)
    writes.show(row)
    refusals[lost.key] = UNKNOWN
  }
}
function tap(line, action) {
  const hold = line.hold
  const row = hold.pending_rows?.[0]
  if (!row || tapped.has(row)) return
  const key = lineKey(line)
  const words = TAPS[action]
  delete refusals[key]
  tapped.set(row, action)
  writes.hide(row)
  writes.run(async () => {
    try {
      await comprasApi(`${API}.${words.method}`, {
        repair_order: hold.name,
        row,
      })
      writes.leaves(row)
      if (words.saved && !gone) toast.success(words.saved(hold.name))
    } catch (error) {
      const lost = answerLost(error)
      if (lost && !gone) {
        const reason = outcomeUnknown(error)
          ? NOT_SAVED
          : errorText(error, NOT_SAVED)
        unsure.set(row, { key, action, reason, after: writes.readFrom() + 1 })
        return
      }
      tapped.delete(row)
      writes.show(row)
      const reason = lost ? UNKNOWN : errorText(error, words.refused)
      if (gone) toast.error(`${hold.name}: ${reason}`)
      else refusals[key] = reason
    }
  })
}
function confirm(line) {
  tap(line, 'confirmar')
}
function undo(line) {
  tap(line, 'quitar')
}

onMounted(load)
onBeforeUnmount(() => {
  gone = true
  writes.reset()
  window.clearTimeout(timer)
})
</script>
