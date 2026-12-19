<template>
  <!-- One supplier's options, from its block in Por comprar: its page, each of
       its current lists (the cases and the micas are different lists), its
       delivery days and the draft it already has. -->
  <BottomSheet
    :open="open"
    :title="block?.label || __('Supplier', null, 'PorComprar')"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="block" class="space-y-0.5" data-pc-opciones>
      <RouterLink
        :to="sourceRoute('Supplier', block.supplier)"
        class="state-layer flex min-h-14 w-full items-center gap-3 rounded-6 bg-surface-gray-2 px-4 text-left text-base text-ink-gray-9"
        data-pc-opcion-proveedor
      >
        <span
          class="lucide-building-2 size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">{{
          __('Supplier page', null, 'PorComprar')
        }}</span>
        <span
          class="lucide-chevron-right size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
      </RouterLink>

      <template v-if="chips.length">
        <div class="px-1 pt-3 text-sm font-semibold text-ink-gray-7">
          {{ __('Price lists', null, 'PorComprar') }}
        </div>
        <RouterLink
          v-for="chip in chips"
          :key="chip.name"
          :to="chip.to"
          class="state-layer flex min-h-14 w-full items-center gap-3 rounded-6 bg-surface-gray-2 px-4 text-left"
          :data-pc-opcion-lista="chip.name"
        >
          <span
            class="lucide-file-spreadsheet size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-base text-ink-gray-9">{{
              chip.title || chip.name
            }}</span>
            <span
              class="block text-sm"
              :class="chip.warn ? 'text-ink-amber-8' : 'text-ink-gray-6'"
            >
              {{ chip.text }}
            </span>
          </span>
          <span
            class="lucide-chevron-right size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
        </RouterLink>
      </template>

      <template v-if="credit">
        <div class="px-1 pt-3 text-sm font-semibold text-ink-gray-7">
          {{ __('Credit', null, 'PorComprar') }}
        </div>
        <RouterLink
          :to="sourceRoute('Supplier', block.supplier)"
          class="state-layer flex min-h-14 w-full items-center gap-3 rounded-6 bg-surface-gray-2 px-4 text-left text-base"
          :class="credit.warn ? 'text-ink-amber-8' : 'text-ink-gray-9'"
          data-pc-opcion-credito
        >
          <span
            class="lucide-wallet size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">{{ credit.text }}</span>
          <span
            class="lucide-chevron-right size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
        </RouterLink>
      </template>

      <div class="px-1 pt-3 text-sm font-semibold text-ink-gray-7">
        {{ __('Delivery', null, 'PorComprar') }}
      </div>
      <div
        class="flex min-h-14 items-center gap-3 rounded-6 bg-surface-gray-2 px-4"
      >
        <span
          class="lucide-truck size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1 text-base text-ink-gray-9">
          {{ __('Delivery days', null, 'PorComprar') }}
        </span>
        <DiasStepper
          v-if="canConfigure"
          :model-value="leadDays"
          :large="false"
          :max="365"
          :label="__('Delivery days', null, 'PorComprar')"
          data-pc-opcion-entrega
          @update:model-value="emit('lead', $event)"
        />
        <span v-else class="text-base text-ink-gray-7">{{
          daysText(leadDays)
        }}</span>
      </div>

      <RouterLink
        v-if="block.draft"
        :to="{ name: 'CompraOrden', params: { name: block.draft.order } }"
        class="state-layer flex min-h-14 w-full items-center gap-3 rounded-6 bg-surface-gray-2 px-4 text-left text-base text-ink-gray-9"
        data-pc-opcion-borrador
      >
        <span
          class="lucide-clipboard-list size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">{{
          __('Draft {0} of {1}', [block.added, block.total], 'PorComprar')
        }}</span>
        <span
          class="lucide-chevron-right size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
      </RouterLink>
    </div>
  </BottomSheet>
</template>

<script setup>
import { computed } from 'vue'
import { BottomSheet } from '@/components/ui'
import { sourceRoute } from '@/utils/shellRoutes'
import DiasStepper from './DiasStepper.vue'
import { creditChip, daysText, listChips } from './porComprar'

const props = defineProps({
  open: { type: Boolean, default: false },
  block: { type: Object, default: null },
  canConfigure: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'lead'])

const chips = computed(() =>
  listChips(props.block).map((row) => ({
    ...row,
    to: { name: 'CompraLista', params: { name: row.name } },
  })),
)
const credit = computed(() => creditChip(props.block))
const leadDays = computed(() => Number(props.block?.lead) || 0)
</script>
