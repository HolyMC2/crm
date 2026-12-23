<template>
  <!-- What one payment settles: each open invoice, how much of it this payment
       takes and what it still owes. Oldest first, or the amounts by hand.
       Cobranza's «Registrar pago» and Gastos' «Pagar» draw the same list. -->
  <div data-reparto>
    <ChipGroup
      v-if="chosen.length > 1"
      :model-value="typed ? 'hand' : 'oldest'"
      :options="WAYS"
      :allow-empty="false"
      testid="reparto"
      @update:model-value="setWay"
    />
    <ul class="num" :aria-label="label">
      <li
        v-for="row in rows"
        :key="row.name"
        class="border-b border-outline-gray-1 py-2.5"
        :data-reparto-fila="row.name"
      >
        <label class="flex min-h-11 items-center gap-3">
          <input
            v-if="rows.length > 1"
            type="checkbox"
            class="size-5 flex-none rounded-4 border-outline-gray-3"
            :checked="chosen.includes(row.name)"
            @change="toggle(row.name)"
          />
          <span class="min-w-0 flex-1">
            <span
              class="block text-base"
              :class="row.overdue ? 'text-ink-red-7' : 'text-ink-gray-9'"
              >{{ row.title }}</span
            >
            <span
              class="block break-words text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ row.folio }}</span
            >
          </span>
          <span class="flex-none text-right">
            <span class="block text-base font-medium text-ink-gray-9">{{
              money(row.outstanding)
            }}</span>
            <span
              v-if="split.amounts[row.name]"
              class="block text-sm text-[var(--muelle-on-surface-variant)]"
              data-reparto-toma
              >{{
                split.after[row.name] > 0
                  ? __(
                      '{0} now, {1} left',
                      [
                        money(split.amounts[row.name]),
                        money(split.after[row.name]),
                      ],
                      'Planeación',
                    )
                  : __(
                      '{0} now, paid off',
                      [money(split.amounts[row.name])],
                      'Planeación',
                    )
              }}</span
            >
          </span>
        </label>
        <Field
          v-if="typed && chosen.includes(row.name)"
          class="mt-1 sm:ml-8 sm:w-60"
          :model-value="typed[row.name] ?? ''"
          type="money"
          :currency="currency"
          :label="__('To this one', null, 'Planeación')"
          :data-reparto-monto="row.name"
          @update:model-value="
            emit('update:typed', { ...typed, [row.name]: $event })
          "
        />
      </li>
    </ul>
  </div>
</template>

<script setup>
import { ChipGroup, Field } from '@/components/ui'
import { formatCurrency } from '@/utils/tenantFormat'

const WAYS = [
  { value: 'oldest', label: __('Oldest first', null, 'Planeación') },
  { value: 'hand', label: __('I split it', null, 'Planeación') },
]

const props = defineProps({
  // [{name, title, folio, outstanding, overdue}], the oldest due first
  rows: { type: Array, required: true },
  // utils/reparto.js splitOf() of these rows
  split: { type: Object, required: true },
  currency: { type: String, default: '' },
  label: { type: String, default: '' },
  chosen: { type: Array, required: true },
  // {name: text} while the person splits by hand, null for oldest first
  typed: { type: Object, default: null },
})
const emit = defineEmits(['update:chosen', 'update:typed'])

const money = (value) => formatCurrency(value, props.currency)

function toggle(name) {
  emit(
    'update:chosen',
    props.chosen.includes(name)
      ? props.chosen.filter((n) => n !== name)
      : [...props.chosen, name],
  )
}

// Splitting by hand starts from what «oldest first» gave each one.
function setWay(way) {
  if (way === 'oldest') return emit('update:typed', null)
  if (props.typed) return
  emit(
    'update:typed',
    Object.fromEntries(
      props.chosen.map((name) => [
        name,
        props.split.amounts[name] ? String(props.split.amounts[name]) : '',
      ]),
    ),
  )
}
</script>
