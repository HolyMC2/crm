<template>
  <!-- Documentos (and Inventario) hub, Shell SPEC §6 DD2: the lists this worker
       reads, grouped (Ventas, Compras, Pagos, Inventario), each with what asks
       for action; «Todos los tipos» opens any other readable doctype. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar :title="moduleLabel" :bell="phone" />
    <!-- ≥1024 Inventario is master-detail (as Documentos lists): the hub and
         its stores on the left, the picked store's movements on the right. -->
    <div class="flex min-h-0 flex-1 overflow-hidden">
      <div
        class="min-h-0 overflow-y-auto pb-10"
        :class="
          split
            ? 'inventario-master flex-none border-r border-outline-gray-1'
            : 'flex-1'
        "
        data-testid="hub-master"
      >
        <div
          class="flex w-full flex-col gap-4 pt-2"
          :class="split ? '' : 'mx-auto max-w-3xl'"
        >
          <EmptyState
            v-if="!groups.length"
            state="denied"
            :title="`No hay listas de ${moduleLabel.toLowerCase()} para tu usuario`"
            message="Pide al dueño o al encargado que revise tu usuario."
          />
          <section
            v-for="group in groups"
            :key="group.key"
            :aria-labelledby="`hub-${group.key}`"
          >
            <h2
              :id="`hub-${group.key}`"
              class="px-4 pb-1 pt-2 text-sm font-medium text-ink-gray-6"
            >
              {{ group.label }}
            </h2>
            <ListRow
              v-for="item in group.items"
              :key="item.key"
              :icon="item.icon"
              :title="item.label"
              :subtitle="item.subtitle"
              :subtitle-tone="item.tone"
              :meta="item.meta"
              :to="item.to"
              data-testid="documentos-hub-row"
            />
          </section>
          <!-- Inventario's stores (Shell D4.3): what each holds; the value only
             for whoever may see cost. A row opens the store's movements. -->
          <!-- No store assigned (Mercado scope): say so, not «Sin existencias». -->
          <section
            v-if="!isDocumentos && storesUnassigned"
            aria-labelledby="hub-almacenes"
            data-testid="inventario-stores-unassigned"
          >
            <h2
              id="hub-almacenes"
              class="px-4 pb-1 pt-2 text-sm font-medium text-ink-gray-6"
            >
              Almacenes
            </h2>
            <ListRow
              icon="lucide-warehouse"
              title="No tienes almacenes asignados"
              subtitle="Pide al encargado que te asigne una tienda"
            />
          </section>
          <section
            v-if="!isDocumentos && stores.length"
            aria-labelledby="hub-almacenes"
            data-testid="inventario-stores"
          >
            <h2
              id="hub-almacenes"
              class="px-4 pb-1 pt-2 text-sm font-medium text-ink-gray-6"
            >
              Almacenes
            </h2>
            <ListRow
              v-for="store in stocked"
              :key="store.warehouse"
              icon="lucide-warehouse"
              :title="storeTitle(store)"
              :subtitle="storeLine(store)"
              :meta="store.value === undefined ? '' : formatMoney(store.value)"
              :to="storeTo(store)"
              :selected="split && route.query.almacen === store.warehouse"
              data-testid="inventario-store"
            />
            <!-- Empty stores fold into one row, not a wall (the lab mirror has dozens). -->
            <ListRow
              v-if="emptyStores"
              icon="lucide-warehouse"
              :title="`Sin existencias (${emptyStores})`"
              :subtitle="`${emptyStores === 1 ? 'Un almacén vacío' : 'Almacenes vacíos'}: ver todos los almacenes`"
              :to="floorRoute('Warehouse')"
              data-testid="inventario-stores-empty"
            />
          </section>
          <section
            v-if="isDocumentos && enabled"
            aria-labelledby="hub-todos"
            class="pt-2"
          >
            <h2
              id="hub-todos"
              class="px-4 pb-2 text-sm font-medium text-ink-gray-6"
            >
              Todos los tipos
            </h2>
            <div class="px-4 pb-1">
              <TextInput
                v-model="typeSearch"
                type="search"
                placeholder="Buscar un tipo de documento"
                aria-label="Buscar un tipo de documento"
                data-testid="documentos-types-search"
              />
            </div>
            <p
              v-if="
                typeSearch.trim().length >= 2 && !types.length && !typesLoading
              "
              class="px-4 py-3 text-sm text-ink-gray-6"
            >
              Ningún tipo de documento que puedas abrir se llama así.
            </p>
            <ListRow
              v-for="type in types"
              :key="type.doctype"
              icon="lucide-file"
              :title="type.label"
              :subtitle="type.module"
              :to="floorRoute(type.doctype)"
              data-testid="documentos-type"
            />
          </section>
        </div>
      </div>
      <div
        v-if="split"
        class="relative flex min-w-0 flex-1 flex-col overflow-hidden"
        data-testid="hub-detail"
      >
        <InventarioMovimientos pane />
      </div>
    </div>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { TextInput } from 'frappe-ui'
import { AppBar, EmptyState, ListRow } from '@/components/ui'
import { isMobile, isWide } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import { docApi } from '@/documentos/api'
import { conteosDoor } from '@/components/inventario/conteosDoor'
import {
  GROUPS,
  PROFILES,
  floorRoute,
  listRoute,
  readableDoctypes,
} from '@/documentos/registry'
import { moduleEnabled } from '@/vendor/muelle-shell/contracts'
import { shopUses } from '@/utils/shopUses'
import { hasApp } from '@/utils/crmCapabilities'
import { formatMoney } from '@/utils/display'
import InventarioMovimientos from './InventarioMovimientos.vue'
import { tenantLocale } from '@/utils/tenantFormat'

const route = useRoute()
const router = useRouter()
const phone = isMobile
const isDocumentos = computed(() => !route.path.startsWith('/inventario'))
const moduleKey = computed(() =>
  isDocumentos.value ? 'documentos' : 'inventario',
)
const moduleLabel = computed(() =>
  isDocumentos.value ? 'Documentos' : 'Inventario',
)
const enabled = computed(() => moduleEnabled(shellBoot.value, moduleKey.value))

const stats = ref({})
// May this worker open «Conteos del día», and are the counts on.
const conteos = ref(null)
const stores = ref([])
const storesUnassigned = ref(false)
// Stores that hold stock, the most valuable (else the fullest) first.
const stocked = computed(() =>
  stores.value
    .filter((store) => store.items > 0)
    .sort(
      (a, b) =>
        (Number(b.value) || 0) - (Number(a.value) || 0) || b.items - a.items,
    ),
)
const emptyStores = computed(() => stores.value.length - stocked.value.length)
// ≥1024 with stores: pick one on the left, its movements on the right.
const split = computed(
  () => isWide.value && !isDocumentos.value && stores.value.length > 0,
)
// Two stores may share a name across companies (or a company): tell them apart.
const sharedLabels = computed(() => {
  const seen = new Map()
  for (const store of stores.value)
    seen.set(store.label, (seen.get(store.label) || 0) + 1)
  return seen
})
function storeTitle(store) {
  if ((sharedLabels.value.get(store.label) || 0) < 2) return store.label
  const companies = new Set(
    stores.value.filter((s) => s.label === store.label).map((s) => s.company),
  )
  return companies.size > 1 && store.company
    ? `${store.label} · ${store.company}`
    : store.warehouse
}
// The split opens on the most valuable store: its movements read without a
// «Tienda» column, and the hub's «Movimientos» row keeps the all-stores page.
watch(split, (on) => {
  if (on && !route.query.almacen && stocked.value.length)
    router.replace({
      path: route.path,
      query: { ...route.query, almacen: stocked.value[0].warehouse },
    })
})
function storeTo(store) {
  return split.value
    ? { path: route.path, query: { almacen: store.warehouse } }
    : { name: 'InventarioMovimientos', query: { almacen: store.warehouse } }
}
const typeSearch = ref('')
const types = ref([])
const typesLoading = ref(false)

// The Documentos hub lists every module's documents (Inventario's too); the
// Inventario hub only its own, plus its stores.
const groups = computed(() => {
  const readable = readableDoctypes(shellBoot.value) || new Set()
  return GROUPS.filter((g) => isDocumentos.value || g.key === 'inventario')
    .map((group) => {
      const items = PROFILES.filter(
        (p) => p.group === group.key && readable.has(p.doctype),
      ).map((p) => {
        const s = stats.value[p.doctype] || {}
        const attention =
          p.attention && s.attention ? `${s.attention} ${p.attention}` : ''
        return {
          key: p.slug,
          icon: p.icon,
          label: p.label,
          subtitle: attention || p.hint,
          tone: attention && /vencid/.test(p.attention) ? 'danger' : '',
          meta: s.drafts
            ? `${s.drafts} ${s.drafts === 1 ? 'borrador' : 'borradores'}`
            : '',
          to: listRoute(p),
        }
      })
      // Inventario's own pages (Shell D4.3): who moved what, and what to reorder.
      if (group.key === 'inventario' && readable.has('Stock Ledger Entry'))
        items.unshift({
          key: 'movimientos',
          icon: 'lucide-history',
          label: 'Movimientos',
          subtitle: 'Quién movió qué, y cuándo',
          to: { name: 'InventarioMovimientos' },
        })
      if (
        group.key === 'inventario' &&
        readable.has('Envia Shipment') &&
        hasApp('envia_connector')
      )
        items.push({
          key: 'envios',
          icon: 'lucide-truck',
          label: __('Shipping', null, 'Envios'),
          subtitle: __('Parcels to send, labels and tracking', null, 'Envios'),
          to: { name: 'EnviosBandeja' },
        })
      if (group.key === 'inventario' && readable.has('Stock Ledger Entry'))
        items.push({
          key: 'valuacion',
          icon: 'lucide-calculator',
          label: __('Inventory value', null, 'Inventario'),
          subtitle: __(
            'What stands still, to prepare and freight',
            null,
            'Inventario',
          ),
          to: '/inventario/valuacion',
        })
      if (
        group.key === 'inventario' &&
        (readable.has('Quality Inspection') || readable.has('Batch')) &&
        shopUses(shellBoot.value, 'lots', 'serials', 'quality')
      )
        items.push({
          key: 'calidad',
          icon: 'lucide-shield-check',
          label: __('Quality', null, 'Inventario'),
          subtitle: __('Expiry, inspections and lots', null, 'Inventario'),
          to: '/inventario/calidad',
        })
      if (
        group.key === 'inventario' &&
        (readable.has('Work Order') || readable.has('Stock Entry')) &&
        shopUses(shellBoot.value, 'makes')
      )
        items.push({
          key: 'manufactura-piso',
          icon: 'lucide-factory',
          label: 'Piso de producción',
          subtitle: 'Órdenes de producción y avance en piso',
          to: '/manufactura/piso',
        })
      // «Conteos del día», for whoever its page opens for (its own door).
      if (group.key === 'inventario' && conteos.value?.can_open)
        items.push({
          key: 'conteos',
          icon: 'lucide-list-checks',
          label: 'Conteos del día',
          subtitle: conteos.value.on ? 'Encendidos' : 'Apagados',
          to: { name: 'InventarioConteos' },
        })
      // «Piezas en el taller»: the workshop's WIP units and their orders.
      if (group.key === 'inventario' && hasApp('taller'))
        items.push({
          key: 'piezas-taller',
          icon: 'lucide-wrench',
          label: 'Piezas en el taller',
          subtitle: 'De qué orden es cada pieza del taller',
          to: { name: 'PiezasTaller' },
        })
      if (
        group.key === 'inventario' &&
        moduleEnabled(shellBoot.value, 'productos')
      )
        items.push({
          key: 'bajo-minimo',
          icon: 'lucide-trending-down',
          label: 'Bajo mínimo',
          subtitle: 'Artículos por debajo de su nivel de reorden',
          to: {
            name: 'Productos',
            query: {
              vista: 'bajo-minimo',
              return_to: '/crm/inventario',
              return_label: 'Inventario',
            },
          },
        })
      // The Inventario hub lists each store below; Documentos keeps one row.
      if (
        group.key === 'inventario' &&
        readable.has('Warehouse') &&
        (isDocumentos.value ||
          (!stores.value.length && !storesUnassigned.value))
      )
        items.push({
          key: 'almacenes',
          icon: 'lucide-package-open',
          label: 'Almacenes',
          subtitle: 'Tiendas y bodegas',
          to: floorRoute('Warehouse'),
        })
      return { ...group, items }
    })
    .filter((group) => group.items.length)
})

async function loadStats() {
  const out = {}
  const modules = isDocumentos.value
    ? ['documentos', 'inventario']
    : ['inventario']
  for (const key of modules) {
    if (!moduleEnabled(shellBoot.value, key)) continue
    try {
      Object.assign(out, await docApi('hub', { module: key }))
    } catch {
      /* the hub still lists the documents without their counts */
    }
  }
  stats.value = out
  if (!isDocumentos.value) loadStores()
  if (moduleEnabled(shellBoot.value, 'inventario'))
    conteosDoor().then((door) => (conteos.value = door))
}

/** «12 productos · 340 piezas» (a store with nothing says so). */
function storeLine(store) {
  if (!store.items) return 'Sin existencias'
  const products = `${store.items.toLocaleString(tenantLocale())} ${store.items === 1 ? 'producto' : 'productos'}`
  const units = Number(store.units) || 0
  return `${products} · ${units.toLocaleString(tenantLocale())} ${units === 1 ? 'pieza' : 'piezas'}`
}

async function loadStores() {
  try {
    const { kardexApi } = await import('@/components/inventario/kardex')
    const answer = await kardexApi('stores')
    stores.value = answer?.readable ? answer.rows || [] : []
    storesUnassigned.value = !!answer?.unassigned
  } catch {
    stores.value = [] // the hub keeps its one «Almacenes» row
  }
}

let timer = null
let seq = 0
watch(typeSearch, (value) => {
  clearTimeout(timer)
  const term = value.trim()
  if (term.length < 2) {
    types.value = []
    return
  }
  timer = setTimeout(async () => {
    const mine = ++seq
    typesLoading.value = true
    try {
      const found = await docApi('doctypes', { search: term })
      if (mine === seq) types.value = found || []
    } catch {
      if (mine === seq) types.value = []
    } finally {
      if (mine === seq) typesLoading.value = false
    }
  }, 250)
})
watch(
  () => [shellBoot.value, route.path],
  () => {
    if (shellBoot.value) loadStats()
  },
  { immediate: true },
)
onBeforeUnmount(() => clearTimeout(timer))
</script>
<style scoped>
/* scoped, not Tailwind arbitrary values (as DocumentosSplit) */
.inventario-master {
  width: 24rem;
}
@media (min-width: 1280px) {
  .inventario-master {
    width: 28rem;
  }
}
</style>
