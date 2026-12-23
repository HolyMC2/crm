<template>
  <!-- One supplier's price for one product, per piece and in the shop's
       currency, with how far it is from the best; what they wrote goes under
       it when it was for another unit or in another currency. -->
  <span class="flex flex-col items-end">
    <span v-if="!known(bid.landed_unit_rate)" class="text-sm text-ink-gray-7">{{
      bid.is_lowest_price ? __('The cheapest', null, CTX) : ''
    }}</span>
    <span v-else-if="!wrote(bid)" class="text-sm text-ink-amber-8">{{
      __('No price', null, CTX)
    }}</span>
    <template v-else>
      <span
        class="num whitespace-nowrap text-md"
        :class="[
          bid.is_lowest_price ? 'font-semibold' : '',
          bid.expired ? 'text-ink-gray-5 line-through' : 'text-ink-gray-9',
        ]"
        >{{
          priced(bid)
            ? formatCurrency(unitPrice(bid), currency)
            : formatCurrency(bid.landed_unit_rate, bid.currency)
        }}</span
      >
      <span
        class="whitespace-nowrap text-sm"
        :class="bid.is_lowest_price ? 'text-ink-green-8' : 'text-ink-gray-6'"
        >{{ note }}</span
      >
      <span v-if="written" class="text-right text-xs text-ink-gray-6">{{
        written
      }}</span>
    </template>
  </span>
</template>

<script setup>
import { computed } from 'vue'
import { known } from '@/components/inventario/profundo'
import { unitLabel } from '@/utils/display'
import { formatCurrency } from '@/utils/tenantFormat'
import { CTX, over, priced, signedPercent, unitPrice, wrote } from './comparar'

const props = defineProps({
  bid: { type: Object, required: true },
  /** The product's group: { lowest_unit_rate, stock_uom, bids }. */
  group: { type: Object, required: true },
  currency: { type: String, required: true },
})

const note = computed(() => {
  if (props.bid.expired) return __('expired', null, CTX)
  if (!priced(props.bid)) return __('without an exchange rate', null, CTX)
  if (props.bid.is_lowest_price)
    return props.group.bids.length > 1
      ? __('The cheapest', null, CTX)
      : __('The only one', null, CTX)
  const dearer = over(props.bid, props.group)
  return dearer === null ? '' : signedPercent(dearer)
})
// «$145.00 por caja» or «USD 0.62»: what the supplier's own list says.
const written = computed(() => {
  const { bid, currency } = props
  const foreign = bid.currency && bid.currency !== currency
  const pack = Number(bid.conversion_factor) > 1
  if (!foreign && !pack) return ''
  const price = formatCurrency(bid.rate, bid.currency || currency)
  return pack
    ? __(
        '{0} per {1} of {2}',
        [price, unitLabel(bid.uom, 1), bid.conversion_factor],
        CTX,
      )
    : price
})
</script>
