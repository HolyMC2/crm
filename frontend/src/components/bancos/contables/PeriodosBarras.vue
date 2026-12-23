<template>
  <!-- The account's last periods side by side: what each one moved, up or
       down from a common line. A bar opens its period. -->
  <div
    class="grid auto-cols-fr grid-flow-col gap-1"
    role="group"
    :aria-label="__('Movement per period', null, 'Contabilidad')"
    data-testid="auxiliar-comparison"
  >
    <button
      v-for="bar in bars"
      :key="bar.key"
      type="button"
      class="state-layer flex min-w-0 flex-col items-center gap-1 rounded-6 px-0.5 py-2 text-center"
      :class="
        bar.on
          ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
          : 'text-ink-gray-7'
      "
      :aria-pressed="String(bar.on)"
      :title="bar.title"
      data-testid="auxiliar-comparison-row"
      @click="$emit('pick', bar)"
    >
      <span class="relative h-14 w-full" aria-hidden="true">
        <span
          class="absolute left-1/2 w-5 -translate-x-1/2"
          :class="bar.on ? 'bg-current' : 'bg-surface-gray-5'"
          :style="bar.style"
        />
      </span>
      <span class="text-sm leading-tight">{{ bar.label }}</span>
      <span class="num text-sm font-semibold leading-tight">{{
        formatCurrencyCompact(bar.net, currency).replace('-', '−')
      }}</span>
      <span
        class="num hidden text-sm sm:block"
        :class="bar.on ? '' : 'text-ink-gray-6'"
        >{{ deltaText(bar.delta_pct) || '—' }}</span
      >
    </button>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { money } from '@/components/bancos/bancos'
import { deltaText } from '@/components/bancos/contables/contable'
import { formatCurrencyCompact } from '@/utils/tenantFormat'

const props = defineProps({
  buckets: { type: Array, default: () => [] },
  currency: { type: String, default: '' },
  from: { type: String, default: '' },
  to: { type: String, default: '' },
})
defineEmits(['pick'])

const bars = computed(() => {
  const nets = props.buckets.map((b) => Number(b.net) || 0)
  const up = Math.max(0, ...nets)
  const down = Math.min(0, ...nets)
  const span = up - down || 1
  const zero = (up / span) * 100
  // «dic 2026» inside one year reads «dic»: the period above names the year.
  const oneYear =
    new Set(props.buckets.map((b) => String(b.label).slice(-5))).size === 1
  return props.buckets.map((bucket, i) => {
    const size = (Math.abs(nets[i]) / span) * 100
    return {
      ...bucket,
      label: oneYear ? String(bucket.label).slice(0, -5) : bucket.label,
      on: bucket.from_date === props.from && bucket.to_date === props.to,
      title: __(
        '{0}: debits {1}, credits {2}',
        [
          bucket.label,
          money(bucket.debit, props.currency),
          money(bucket.credit, props.currency),
        ],
        'Contabilidad',
      ),
      style: {
        height: `max(2px, ${size}%)`,
        borderRadius: nets[i] < 0 ? '0 0 4px 4px' : '4px 4px 0 0',
        ...(nets[i] < 0 ? { top: `${zero}%` } : { bottom: `${100 - zero}%` }),
      },
    }
  })
})
</script>
