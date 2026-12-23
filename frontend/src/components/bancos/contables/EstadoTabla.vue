<template>
  <!-- A financial statement read top to bottom, once: each section with its
       accounts under it, each result where the sum reaches it. A group opens
       its accounts in place; an account opens its ledger. -->
  <section data-testid="estados-sections">
    <div
      class="flex items-center gap-3 border-b border-outline-gray-1 py-1 text-sm text-ink-gray-6 md:grid"
      :style="COLUMNS"
    >
      <button
        type="button"
        class="press -ml-2 flex min-h-11 items-center gap-1.5 justify-self-start rounded-full px-2 text-sm font-medium text-ink-gray-7"
        :aria-pressed="String(detail)"
        data-testid="estados-detalle"
        @click="$emit('detail', !detail)"
      >
        <span
          :class="
            detail ? 'lucide-chevrons-down-up' : 'lucide-chevrons-up-down'
          "
          class="size-4 flex-none"
          aria-hidden="true"
        />
        {{
          detail
            ? __('Fold accounts', null, 'Contabilidad')
            : __('Open every account', null, 'Contabilidad')
        }}
      </button>
      <span class="ml-auto text-right">
        <span class="block text-ink-gray-8">{{ data.period_label }}</span>
        <span class="block text-xs md:hidden">{{ data.prior_label }}</span>
      </span>
      <span class="hidden text-right md:block">{{ data.prior_label }}</span>
      <span class="hidden text-right md:block">{{
        __('Change', null, 'Contabilidad')
      }}</span>
    </div>

    <ul class="divide-y divide-outline-gray-1">
      <li
        v-for="row in rows"
        :key="row.key"
        class="relative"
        :class="
          row.kind === 'total' ? '-mx-3 rounded-6 bg-surface-gray-1 px-3' : ''
        "
        :data-testid="`estados-${row.kind}`"
        :data-row="row.key"
      >
        <component
          :is="
            row.kind === 'total' || !(row.opens || row.account) ? 'div' : Tap
          "
          class="flex w-full items-center gap-3 py-2 text-left md:grid"
          :class="row.kind === 'account' ? 'min-h-11' : 'min-h-14'"
          :style="COLUMNS"
          :aria-expanded="row.opens ? String(row.open) : undefined"
          @click="press(row)"
        >
          <span
            class="flex min-w-0 flex-1 items-center gap-1.5"
            :style="{ paddingLeft: `${row.depth * 14}px` }"
          >
            <span
              v-if="row.kind !== 'total'"
              class="size-4 flex-none text-ink-gray-6"
              :class="
                row.opens
                  ? row.open
                    ? 'lucide-chevron-down'
                    : 'lucide-chevron-right'
                  : ''
              "
              aria-hidden="true"
            />
            <span class="min-w-0" :class="labelClass(row)">
              <span
                v-if="row.account_number"
                class="num mr-1 font-normal text-ink-gray-6"
                >{{ row.account_number }}</span
              >{{ row.label }}
              <span
                v-if="row.margin_pct !== undefined && row.margin_pct !== null"
                class="num ml-1 whitespace-nowrap text-sm font-normal text-ink-gray-6"
                >{{
                  __('{0}% of sales', [row.margin_pct], 'Contabilidad')
                }}</span
              >
            </span>
            <span
              v-if="row.opens && row.account"
              class="ml-auto hidden size-9 flex-none md:block"
              aria-hidden="true"
            />
          </span>
          <span class="flex-none text-right">
            <span
              class="num block whitespace-nowrap text-ink-gray-9"
              :class="amountClass(row)"
              >{{ money(row.current, currency) }}</span
            >
            <span
              class="num block whitespace-nowrap text-xs text-ink-gray-6 md:hidden"
              >{{ money(row.prior, currency) }}
              <span
                v-if="deltaText(row.delta_pct)"
                :class="deltaTone(row.delta_pct, row.good)"
                >{{ deltaText(row.delta_pct) }}</span
              ></span
            >
          </span>
          <span
            class="num hidden whitespace-nowrap text-right text-base text-ink-gray-6 md:block"
            >{{ money(row.prior, currency) }}</span
          >
          <span
            class="num hidden whitespace-nowrap text-right text-base md:block"
            :class="deltaTone(row.delta_pct, row.good)"
            >{{ deltaText(row.delta_pct) }}</span
          >
        </component>
        <!-- A group's own ledger, beside the row that opens its accounts. -->
        <button
          v-if="row.opens && row.account"
          type="button"
          :style="LEDGER"
          class="press absolute top-1/2 hidden size-9 -translate-y-1/2 items-center justify-center rounded-full text-ink-gray-6 md:flex"
          :aria-label="__('Ledger of {0}', [row.label], 'Contabilidad')"
          :title="__('Ledger of {0}', [row.label], 'Contabilidad')"
          data-testid="estados-row-auxiliar"
          @click="$emit('ledger', row.account)"
        >
          <span class="lucide-book-open-text size-4" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </section>
</template>

<script setup>
import { computed, h, reactive, watch } from 'vue'
import { money } from '@/components/bancos/bancos'
import { deltaText, deltaTone } from '@/components/bancos/contables/contable'

// The three figures and their gaps: the button ends the name's column.
const LEDGER = { right: '26.25rem' }
const COLUMNS = { gridTemplateColumns: 'minmax(0, 1fr) 9.5rem 9.5rem 5rem' }
// The result each section completes; any other result closes the statement.
const AFTER = { utilidad_bruta: 'costo_ventas' }
// Said already by its own section.
const REPEATED = new Set(['total_activo'])
// Where more is better (1), where less is (-1); the rest take no side.
const GOOD = {
  ingresos: 1,
  utilidad_bruta: 1,
  utilidad_neta: 1,
  costo_ventas: -1,
  gastos: -1,
}
// A native button: `<component :is="'button'">` would resolve to the kit's.
// It hands every attribute on: by itself a function component keeps aria-* back.
const Tap = (_, { slots, attrs }) =>
  h('button', { type: 'button', ...attrs }, slots.default?.())
Tap.inheritAttrs = false

const props = defineProps({
  data: { type: Object, required: true },
  currency: { type: String, default: '' },
  /** Every account open. */
  detail: { type: Boolean, default: false },
  /** The sections start open (there is room for their accounts). */
  sectionsOpen: { type: Boolean, default: false },
})
const emit = defineEmits(['ledger', 'detail'])

const touched = reactive({})
watch(
  () => [props.data, props.detail],
  () => Object.keys(touched).forEach((key) => delete touched[key]),
)
const isOpen = (key, start) => (key in touched ? touched[key] : start)

const rows = computed(() => {
  const out = []
  const results = (props.data.summary_rows || []).filter(
    (row) => !REPEATED.has(row.key),
  )
  // Without that section the result still closes the statement.
  const after = (row) =>
    (props.data.sections || []).some((s) => s.key === AFTER[row.key])
      ? AFTER[row.key]
      : ''
  const total = (row) =>
    out.push({ ...row, kind: 'total', depth: 0, good: GOOD[row.key] || 0 })
  function walk(nodes, prefix, depth, good) {
    for (const node of nodes || []) {
      const key = `${prefix}:${node.account || node.label}`
      const opens = Boolean(node.children?.length)
      const open = opens && isOpen(key, props.detail)
      out.push({ ...node, key, kind: 'account', opens, open, depth, good })
      if (open) walk(node.children, key, depth + 1, good)
    }
  }
  for (const section of props.data.sections || []) {
    const good = GOOD[section.key] || 0
    const opens = Boolean(section.rows?.length)
    const open =
      opens && isOpen(section.key, props.detail || props.sectionsOpen)
    out.push({ ...section, kind: 'section', opens, open, depth: 0, good })
    if (open) walk(section.rows, section.key, 1, good)
    results.filter((row) => after(row) === section.key).forEach(total)
  }
  results.filter((row) => !after(row)).forEach(total)
  return out
})

function press(row) {
  if (row.kind === 'total') return
  if (row.opens) touched[row.key] = !row.open
  else if (row.account) emit('ledger', row.account)
}

function labelClass(row) {
  if (row.kind === 'total')
    return 'title-face text-lg font-semibold leading-tight text-ink-gray-9'
  if (row.kind === 'section')
    return 'text-md font-semibold leading-tight text-ink-gray-9'
  return `line-clamp-2 break-words text-base leading-tight text-ink-gray-8 ${row.is_group ? 'font-medium' : ''}`
}
function amountClass(row) {
  if (row.kind === 'total') return 'text-xl font-semibold'
  if (row.kind === 'section') return 'text-md font-semibold'
  return `text-base ${row.is_group ? 'font-medium' : ''}`
}
</script>
