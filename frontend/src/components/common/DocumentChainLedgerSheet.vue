<template>
  <BottomSheet
    :open="open"
    :title="__('Accounting and inventory', null, CTX)"
    :subtitle="root?.name || ''"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-4 pb-2" data-testid="chain-ledger-sheet">
      <section
        v-if="ledger?.gl_count > 0"
        class="rounded-7 border border-outline-gray-1 bg-[var(--muelle-surface-container)] p-4"
        data-testid="chain-ledger-gl"
      >
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-semibold text-ink-gray-9">
            {{ __('Accounting entries', null, CTX) }}
          </h3>
          <span
            class="num rounded-full bg-[var(--muelle-secondary-container)] px-2.5 py-0.5 text-xs font-medium text-[var(--muelle-on-secondary-container)]"
          >
            {{ formatNumber(ledger.gl_count) }}
          </span>
        </div>
        <dl class="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt class="text-xs text-ink-gray-6">
              {{ __('Debits', null, CTX) }}
            </dt>
            <dd class="num font-semibold text-ink-gray-9">
              {{ money(ledger.gl_debit) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-ink-gray-6">
              {{ __('Credits', null, CTX) }}
            </dt>
            <dd class="num font-semibold text-ink-gray-9">
              {{ money(ledger.gl_credit) }}
            </dd>
          </div>
        </dl>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            v-if="ledger.auxiliar_route"
            type="button"
            class="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
            data-testid="chain-open-auxiliar"
            @click="goCrm(ledger.auxiliar_route)"
          >
            <span class="lucide-book-open size-4" aria-hidden="true" />
            {{ __('Open ledger in Bancos', null, CTX) }}
          </button>
          <a
            v-if="ledger.gl_route"
            :href="ledger.gl_route"
            class="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-gray-2 px-4 text-sm font-medium text-ink-gray-8"
            data-testid="chain-open-gl-desk"
          >
            <span class="lucide-external-link size-4" aria-hidden="true" />
            {{ __('Open accounting detail', null, CTX) }}
          </a>
        </div>
      </section>

      <section
        v-if="ledger?.sle_count > 0"
        class="rounded-7 border border-outline-gray-1 bg-[var(--muelle-surface-container)] p-4"
        data-testid="chain-ledger-sle"
      >
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-sm font-semibold text-ink-gray-9">
            {{ __('Inventory movements', null, CTX) }}
          </h3>
          <span
            class="num rounded-full bg-[var(--muelle-secondary-container)] px-2.5 py-0.5 text-xs font-medium text-[var(--muelle-on-secondary-container)]"
          >
            {{ formatNumber(ledger.sle_count) }}
          </span>
        </div>
        <dl class="mt-3 grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt class="text-xs text-ink-gray-6">
              {{ __('Quantity change', null, CTX) }}
            </dt>
            <dd class="num font-semibold text-ink-gray-9">
              {{ formatNumber(ledger.sle_qty_change) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-ink-gray-6">
              {{ __('Value change', null, CTX) }}
            </dt>
            <dd class="num font-semibold text-ink-gray-9">
              {{ money(ledger.sle_value_change) }}
            </dd>
          </div>
        </dl>
        <div class="mt-3 flex flex-wrap gap-2">
          <button
            v-if="ledger.movimientos_route"
            type="button"
            class="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
            data-testid="chain-open-movimientos"
            @click="goCrm(ledger.movimientos_route)"
          >
            <span class="lucide-package size-4" aria-hidden="true" />
            {{ __('Open inventory movements', null, CTX) }}
          </button>
          <a
            v-if="ledger.sle_route"
            :href="ledger.sle_route"
            class="press inline-flex min-h-11 items-center gap-1.5 rounded-full border border-outline-gray-2 px-4 text-sm font-medium text-ink-gray-8"
            data-testid="chain-open-sle-desk"
          >
            <span class="lucide-external-link size-4" aria-hidden="true" />
            {{ __('Open stock detail', null, CTX) }}
          </a>
        </div>
      </section>
    </div>
  </BottomSheet>
</template>

<script setup>
import { useRouter } from 'vue-router'
import { BottomSheet } from '@/components/ui'
import {
  formatCurrency,
  formatNumber,
  tenantCurrency,
} from '@/utils/tenantFormat'

const CTX = 'Cadena'

const props = defineProps({
  open: { type: Boolean, default: false },
  ledger: { type: Object, required: true },
  root: { type: Object, default: null },
})

const emit = defineEmits(['update:open'])
const router = useRouter()

function money(value) {
  return (
    formatCurrency(value, props.ledger?.currency || tenantCurrency()) || '—'
  )
}

function goCrm(route) {
  emit('update:open', false)
  const target = String(route || '').replace(/^\/crm/, '')
  if (target && router) router.push(target)
}
</script>
