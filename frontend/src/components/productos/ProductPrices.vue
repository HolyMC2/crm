<template>
  <!-- «Listas de precios» as open rows: the list, its unit (and its currency
       when not the shop's), validity and next scheduled price; the price and
       its status at the end. No sideways scroll at 305px. -->
  <ul class="divide-y divide-outline-gray-1" data-producto-prices>
    <li
      v-for="row in rows"
      :key="row.price_list"
      class="flex items-start gap-3 py-3"
      data-price-row
    >
      <span class="min-w-0 flex-1">
        <span class="block break-words text-base-medium text-ink-gray-9">{{
          priceListLabel(row.price_list)
        }}</span>
        <span class="block text-sm text-ink-gray-6">{{ facts(row) }}</span>
        <span
          v-for="next in row.scheduled || []"
          :key="next.name"
          class="mt-0.5 block text-sm text-ink-blue-7"
          >{{
            __(
              'From {0}: {1}',
              [formatDate(next.valid_from), money(next.rate, row.currency)],
              CTX,
            )
          }}</span
        >
        <span
          v-if="row.blocked_reason && hasRate(row)"
          class="mt-0.5 block text-sm text-ink-gray-6"
          >{{ plain(row.blocked_reason) }}</span
        >
      </span>
      <span class="flex flex-none flex-col items-end gap-1 text-right">
        <span
          class="num flex items-center gap-1.5 whitespace-nowrap text-base font-semibold"
          :class="hasRate(row) ? 'text-ink-gray-9' : 'text-ink-gray-5'"
          ><Guardando v-if="saving.includes(row.price_list)" />{{
            hasRate(row)
              ? money(row.rate, row.currency)
              : __('No price', null, CTX)
          }}</span
        >
        <Badge
          v-if="hasRate(row)"
          :theme="priceStatus(row).theme"
          :label="priceStatus(row).text"
        />
      </span>
    </li>
  </ul>
</template>
<script setup>
import { Badge } from 'frappe-ui'
import Guardando from '@/components/productos/Guardando.vue'
import { money, plain, priceStatus } from '@/composables/useProductos'
import { priceListLabel } from '@/utils/priceList'
import { formatDate, unitLabel } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

const CTX = 'Productos'
defineProps({
  rows: { type: Array, default: () => [] },
  // The lists whose new price is still on its way to the server.
  saving: { type: Array, default: () => [] },
})

const hasRate = (row) => row && row.rate !== null && row.rate !== undefined

/** «pza · desde 29 may hasta 31 dic»; a list in another currency leads with it («USD · pza»). */
function facts(row) {
  const foreign = row.currency && row.currency !== tenantCurrency()
  const parts = [foreign && row.currency, unitLabel(row.uom || row.stock_uom)]
  if (hasRate(row)) {
    if (row.valid_from && row.valid_upto)
      parts.push(
        __(
          'from {0} to {1}',
          [formatDate(row.valid_from), formatDate(row.valid_upto)],
          CTX,
        ),
      )
    else if (row.valid_upto)
      parts.push(__('until {0}', [formatDate(row.valid_upto)], CTX))
    else if (row.valid_from)
      parts.push(__('since {0}', [formatDate(row.valid_from)], CTX))
  }
  return parts.filter(Boolean).join(' · ')
}
</script>
