<template>
  <!-- «Decidir N»: the deck fanned out. On a phone a grid of tiles (two
       columns from 360 px, rows below), each chosen with a tap and changed
       with its «⋯»; on a desk a table whose option, note, person and time are
       edited in place, a range chosen with shift. After «Aplicar» each card
       shows how it went. -->
  <div data-decidir-lote>
    <table
      v-if="wide"
      class="w-full table-fixed border-separate border-spacing-y-1 text-sm"
      data-lote-tabla
    >
      <colgroup>
        <col class="w-10" />
        <col />
        <col class="w-28" />
        <col class="w-48" />
        <col class="w-56" />
        <col class="w-40" />
      </colgroup>
      <thead class="text-left text-xs text-ink-gray-6">
        <tr>
          <th class="w-10 px-2 font-normal">
            <span class="sr-only">{{ __('Chosen') }}</span>
          </th>
          <th class="px-2 font-normal">{{ __('Card') }}</th>
          <th class="px-2 text-right font-normal">{{ __('Amount') }}</th>
          <th class="px-2 font-normal">{{ __('Option') }}</th>
          <th class="px-2 font-normal">{{ __('Note') }}</th>
          <th class="px-2 font-normal">{{ __('Who or when') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="view in views"
          :key="view.id"
          :class="
            selected.has(view.id)
              ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
              : 'bg-surface-gray-1 text-ink-gray-8'
          "
          :data-lote-fila="view.id"
        >
          <td class="rounded-l-5 px-2 py-1">
            <input
              type="checkbox"
              class="size-5 accent-[var(--muelle-accent)]"
              :checked="selected.has(view.id)"
              :aria-label="view.title"
              @click="(e) => $emit('pick', view.id, e.shiftKey)"
            />
          </td>
          <td class="px-2 py-1">
            <span class="block truncate font-medium">{{ view.title }}</span>
            <span class="block truncate text-xs text-ink-gray-6">{{
              results[view.id]?.recibo || view.sourceLabel
            }}</span>
          </td>
          <td class="num whitespace-nowrap px-2 py-1 text-right">
            {{ view.amount !== null ? money(view.amount, view.currency) : '' }}
          </td>
          <td class="px-2 py-1">
            <select
              class="h-9 w-full rounded-4 border border-outline-gray-2 bg-surface-base px-2 text-sm text-ink-gray-8"
              :value="tiles[view.id]?.opcion || ''"
              :aria-label="__('Option')"
              :disabled="!view.act || Boolean(results[view.id])"
              @change="$emit('set', view.id, { opcion: $event.target.value })"
            >
              <option v-for="o in view.options" :key="o.key" :value="o.key">
                {{ o.label }}
              </option>
            </select>
          </td>
          <td class="px-2 py-1">
            <input
              class="h-9 w-full rounded-4 border border-outline-gray-2 bg-surface-base px-2 text-sm text-ink-gray-8"
              :value="tiles[view.id]?.nota || ''"
              :aria-label="__('Note')"
              maxlength="1000"
              :disabled="Boolean(results[view.id])"
              @change="$emit('set', view.id, { nota: $event.target.value })"
            />
          </td>
          <td class="rounded-r-5 px-2 py-1">
            <button
              type="button"
              class="press min-h-9 max-w-full truncate rounded-full px-3 text-left text-sm text-ink-gray-7"
              :disabled="Boolean(results[view.id])"
              @click="$emit('more', view.id)"
            >
              {{ whoOrWhen(view) || __('Nobody') }}
            </button>
          </td>
        </tr>
      </tbody>
    </table>

    <ul
      v-else
      class="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2"
      data-lote-mosaico
    >
      <li
        v-for="view in views"
        :key="view.id"
        class="relative"
        :data-lote-tile="view.id"
      >
        <button
          type="button"
          class="state-layer flex min-h-24 w-full flex-col items-start gap-1 rounded-7 p-3 pr-11 text-left"
          :class="
            selected.has(view.id)
              ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
              : 'bg-surface-gray-1 text-ink-gray-8'
          "
          :aria-pressed="selected.has(view.id) ? 'true' : 'false'"
          @click="(e) => $emit('pick', view.id, e.shiftKey)"
        >
          <span class="line-clamp-2 text-sm font-medium">{{ view.title }}</span>
          <span
            v-if="view.amount !== null"
            class="num text-base font-semibold"
            >{{ money(view.amount, view.currency) }}</span
          >
          <span class="flex items-center gap-1 text-xs">
            <span
              v-if="selected.has(view.id) && !results[view.id]"
              class="lucide-check size-4"
              aria-hidden="true"
            />
            <span
              v-else-if="results[view.id]"
              :class="[stateIcon(results[view.id]), 'size-4']"
              aria-hidden="true"
            />
            <span class="line-clamp-2">{{
              results[view.id]?.recibo || tileLabel(view, tiles[view.id])
            }}</span>
          </span>
        </button>
        <button
          v-if="!results[view.id]"
          type="button"
          class="press absolute right-1 top-1 grid size-11 place-items-center rounded-full text-ink-gray-7"
          :aria-label="__('Change this card')"
          :title="__('Change this card')"
          @click="$emit('more', view.id)"
        >
          <span class="lucide-ellipsis size-5" aria-hidden="true" />
        </button>
      </li>
    </ul>
  </div>
</template>
<script setup>
import { resultState, tileLabel } from '@/utils/lote'

const props = defineProps({
  /** The cards on screen (decision.ts cardView). */
  views: { type: Array, default: () => [] },
  /** id → what the card carries (utils/lote tileFor). */
  tiles: { type: Object, default: () => ({}) },
  selected: { type: Set, default: () => new Set() },
  /** id → the line of the result after «Aplicar». */
  results: { type: Object, default: () => ({}) },
  wide: { type: Boolean, default: false },
  money: { type: Function, required: true },
})
defineEmits(['pick', 'set', 'more'])

function whoOrWhen(view) {
  const tile = props.tiles[view.id]
  if (tile?.pasar?.usuario) return tile.pasar.label || ''
  if (tile?.despues || tile?.programar) return tileLabel(view, tile)
  return ''
}

function stateIcon(line) {
  return (
    {
      hecha: 'lucide-circle-check',
      espera: 'lucide-hourglass',
      pospuesta: 'lucide-calendar-clock',
      pasada: 'lucide-user-round',
      fallida: 'lucide-circle-x',
      fuera: 'lucide-ban',
    }[resultState(line)] || 'lucide-check'
  )
}
</script>
