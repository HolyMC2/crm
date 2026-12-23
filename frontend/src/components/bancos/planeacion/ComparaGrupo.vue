<template>
  <!-- Several companies (or branches) compared: each one's result as a bar,
       best first, and the statement under it. A tap on one narrows the
       statement to it; with room for them, every one is a column. -->
  <div ref="box" class="space-y-5">
    <ListGroup
      v-if="lines.length > 1"
      data-testid="compara-lista"
      role="group"
      :aria-label="allLabel"
    >
      <button
        v-for="line in lines"
        :key="line.key"
        type="button"
        class="state-layer block w-full px-4 py-3 text-left"
        :class="
          line.key === lens
            ? '!bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
            : ''
        "
        :aria-pressed="String(line.key === lens)"
        :data-linea="line.key"
        @click="lens = line.key === lens ? '' : line.key"
      >
        <span class="flex items-baseline justify-between gap-3">
          <span
            class="min-w-0 break-words text-base font-medium text-ink-gray-9"
            >{{ line.label }}</span
          >
          <span
            class="num flex-none text-lg font-semibold"
            :class="line.amount < 0 ? 'text-ink-red-7' : 'text-ink-gray-9'"
            >{{ whole(line.amount, currency) }}</span
          >
        </span>
        <span
          class="my-2 block h-1.5 rounded-full"
          :class="line.amount < 0 ? 'bg-surface-red-5' : 'bg-surface-gray-7'"
          :style="{ width: `${share(line)}%` }"
          aria-hidden="true"
        />
        <span
          class="num block text-sm text-[var(--muelle-on-surface-variant)]"
          >{{ line.detail }}</span
        >
      </button>
    </ListGroup>

    <div>
      <button
        v-if="lens"
        type="button"
        :class="chipClass(true)"
        aria-pressed="true"
        data-testid="compara-todas"
        @click="lens = ''"
      >
        {{ lines.find((line) => line.key === lens)?.label }}
        <span class="lucide-x -mr-1 size-4 flex-none" aria-hidden="true" />
      </button>
      <table
        class="num w-full table-fixed text-base"
        data-testid="compara-tabla"
      >
        <colgroup v-if="!wide">
          <col class="w-3/5" />
          <col />
        </colgroup>
        <thead v-if="wide">
          <tr class="text-sm text-[var(--muelle-on-surface-variant)]">
            <th scope="col" class="py-2 text-left font-normal">
              <span class="sr-only">{{
                __('Account', null, 'Planeación')
              }}</span>
            </th>
            <th
              v-for="column in columns"
              :key="column.key"
              scope="col"
              class="truncate py-2 pl-3 text-right font-normal"
              :title="column.label"
            >
              {{ column.short }}
            </th>
            <th
              v-if="hasBetween"
              scope="col"
              class="py-2 pl-3 text-right font-normal"
            >
              {{ __('Between them', null, 'Planeación') }}
            </th>
            <th scope="col" class="truncate py-2 pl-3 text-right font-normal">
              {{ allLabel }}
            </th>
          </tr>
        </thead>
        <tbody v-for="part in sections" :key="part.key" :data-parte="part.key">
          <tr>
            <th
              scope="rowgroup"
              :colspan="span"
              class="pb-1 pt-4 text-left text-base font-semibold text-ink-gray-9"
            >
              {{ part.title }}
            </th>
          </tr>
          <tr
            v-for="row in visible(part)"
            :key="row.key"
            class="border-b border-outline-gray-1 align-top"
          >
            <td class="break-words py-2.5 pr-2 text-ink-gray-8">
              {{ row.label }}
              <span
                v-if="!wide && !lens && row.between"
                class="block text-sm text-[var(--muelle-on-surface-variant)]"
                >{{
                  __(
                    '{0} between them',
                    [whole(row.between, currency)],
                    'Planeación',
                  )
                }}</span
              >
            </td>
            <Cifras
              :row="row"
              :columns="wide ? columns : []"
              :between="wide && hasBetween"
              :lens="lens"
              :currency="currency"
            />
          </tr>
          <tr v-if="hidden(part)">
            <td :colspan="span">
              <Button
                variant="ghost"
                class="-ml-2 min-h-11"
                :label="
                  __('See all {0} accounts', [counted(part)], 'Planeación')
                "
                :data-testid="`compara-ver-${part.key}`"
                @click="opened = [...opened, part.key]"
              />
            </td>
          </tr>
          <tr class="font-semibold text-ink-gray-9">
            <td class="py-2.5 pr-2">{{ part.totalLabel }}</td>
            <Cifras
              :row="part.total"
              :columns="wide ? columns : []"
              :between="wide && hasBetween"
              :lens="lens"
              :currency="currency"
              :data-testid="`total-${part.key}`"
            />
          </tr>
        </tbody>
        <tfoot>
          <tr
            class="border-t-2 border-outline-gray-3 text-lg font-semibold text-ink-gray-9"
          >
            <td class="py-3 pr-2">{{ closing.label }}</td>
            <Cifras
              :row="closing"
              :columns="wide ? columns : []"
              :between="wide && hasBetween"
              :lens="lens"
              :currency="currency"
              data-testid="total-cierre"
            />
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>

<script setup>
import { computed, h, ref, watch } from 'vue'
import { useElementSize } from '@vueuse/core'
import { Button, ListGroup, chipClass } from '@/components/ui'
import { whole } from './lectura'

const props = defineProps({
  // [{ key, label, amount, detail }], best first
  lines: { type: Array, default: () => [] },
  // [{ key, label, short }]
  columns: { type: Array, default: () => [] },
  sections: { type: Array, default: () => [] },
  closing: { type: Object, required: true },
  allLabel: { type: String, default: '' },
  currency: { type: String, default: '' },
})

const SHORT = 8
// The least a figure's column and the account's name need, in px.
const FIGURE = 112
const NAME = 180

const box = ref(null)
const { width } = useElementSize(box)
const lens = ref('')
const opened = ref([])

const hasBetween = computed(() =>
  props.sections.some(
    (part) => part.total.between || part.rows.some((row) => row.between),
  ),
)
const wide = computed(
  () =>
    !lens.value &&
    props.columns.length > 1 &&
    width.value >=
      NAME + FIGURE * (props.columns.length + 1 + Number(hasBetween.value)),
)
const span = computed(() =>
  wide.value ? props.columns.length + 2 + Number(hasBetween.value) : 2,
)
const most = computed(() =>
  Math.max(1, ...props.lines.map((line) => Math.abs(line.amount))),
)

function share(line) {
  return Math.max(1, (Math.abs(line.amount) / most.value) * 100)
}
const inLens = (part) =>
  lens.value
    ? part.rows.filter((row) => Number(row.values[lens.value]))
    : part.rows
const counted = (part) => inLens(part).length
const hidden = (part) =>
  counted(part) > SHORT + 1 && !opened.value.includes(part.key)
const visible = (part) =>
  hidden(part) ? inLens(part).slice(0, SHORT) : inLens(part)

// One row's figures: each column when there is room, then the one that counts.
function Cifras({ row, columns, between, lens: only, currency }, { attrs }) {
  const cell = (value, { last = false, owed = value < 0 } = {}) =>
    h(
      'td',
      {
        ...(last ? attrs : {}),
        class: [
          'py-2.5 pl-3 text-right',
          owed ? 'text-ink-red-7' : '',
          last && columns.length ? 'font-semibold' : '',
        ],
      },
      value ? whole(value, currency) : '—',
    )
  return [
    ...columns.map((column) => cell(Number(row.values[column.key]) || 0)),
    ...(between ? [cell(row.between, { owed: false })] : []),
    cell(only ? Number(row.values[only]) || 0 : row.total, { last: true }),
  ]
}
Cifras.props = ['row', 'columns', 'between', 'lens', 'currency']
Cifras.inheritAttrs = false

// A company that left the page's selection cannot stay the lens.
watch(
  () => props.lines,
  (lines) => {
    if (lens.value && !lines.some((line) => line.key === lens.value))
      lens.value = ''
  },
)
</script>
