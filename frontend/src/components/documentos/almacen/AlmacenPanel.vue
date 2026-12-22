<template>
  <!-- What a warehouse holds: how much, what it is worth (for who may see
       costs), what is below zero, the products with the most pieces, and the
       places inside a group. -->
  <section
    v-if="data"
    class="flex flex-col gap-3 px-4"
    data-testid="almacen-panel"
  >
    <KpiGrid>
      <KpiTile v-for="tile in tiles" :key="tile.label" v-bind="tile" />
    </KpiGrid>
    <ListGroup v-if="data.children.length" tag="ul">
      <li v-for="row in data.children" :key="row.name">
        <ListRow
          icon="lucide-warehouse"
          :title="row.warehouse_name || row.name"
          :to="documentRoute('Warehouse', row.name, { boot: shellBoot })"
        />
      </li>
    </ListGroup>
    <ListGroup v-if="data.top.length" tag="ul">
      <li v-for="row in data.top" :key="row.name">
        <ListRow
          :title="row.item_name || row.name"
          :meta="number(row.qty)"
          :to="documentRoute('Item', row.name, { boot: shellBoot })"
        >
          <template v-if="row.image" #leading>
            <img
              :src="row.image"
              alt=""
              loading="lazy"
              class="-my-1 size-10 flex-none rounded-5 object-cover"
            />
          </template>
        </ListRow>
      </li>
    </ListGroup>
    <RouterLink
      :to="{ path: '/inventario/movimientos', query: { almacen: name } }"
      :class="['press self-start', BTN.tonal]"
    >
      <span class="lucide-arrow-left-right size-5" aria-hidden="true" />
      Ver movimientos
    </RouterLink>
  </section>
  <div
    v-else-if="!refused"
    role="status"
    aria-label="Contando lo que hay…"
    class="mx-4 h-28 animate-pulse rounded-7 bg-surface-gray-1"
  />
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { call } from 'frappe-ui'
import { KpiGrid, KpiTile, ListGroup, ListRow } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { BTN } from '@/documentos/tools'
import {
  formatCurrency,
  tenantCurrency,
  tenantLocale,
} from '@/utils/tenantFormat'

const props = defineProps({
  record: { type: Object, required: true },
  doctype: { type: String, default: '' },
  name: { type: String, required: true },
})
const data = ref(null)
const refused = ref(false)
let asked = 0
watch(
  () => props.name,
  async (name) => {
    const ticket = ++asked
    data.value = null
    refused.value = false
    try {
      const answer = await call('crm.api.documentos_almacen.contenido', {
        name,
      })
      if (ticket === asked) data.value = answer
    } catch {
      // Who may not read stock keeps the record's own data.
      if (ticket === asked) refused.value = true
    }
  },
  { immediate: true },
)
const number = (value) =>
  Number(value || 0).toLocaleString(tenantLocale(), {
    maximumFractionDigits: 2,
  })
const tiles = computed(() => {
  const { products, pieces, negative, value } = data.value
  return [
    { label: 'Piezas', value: number(pieces) },
    { label: 'Productos', value: number(products) },
    value !== null && {
      label: 'Valor a costo',
      // A warehouse's worth is read in whole units: cents break the tile.
      value: formatCurrency(value, tenantCurrency(), { decimals: 0 }),
    },
    negative && {
      label: 'En negativo',
      value: number(negative),
      tone: 'warning',
    },
  ].filter(Boolean)
})
</script>
