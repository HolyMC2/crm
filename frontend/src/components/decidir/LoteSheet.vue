<template>
  <!-- Before «Aplicar N»: the money per currency, the cards that make one
       document, each card with what it will do (a send with the words it
       sends) and the ones left out with why and the way out. After: how each
       went, and «Deshacer todo» while every line still allows it. -->
  <BottomSheet
    :open="open"
    :title="title"
    :dismissible="!busy"
    @update:open="(v) => !v && $emit('close')"
  >
    <div v-if="progress" role="status" class="space-y-2" data-lote-progreso>
      <p class="num text-base text-ink-gray-8">
        {{ __('{0} of {1}', [progress.hechas || 0, progress.total || 0]) }}
      </p>
      <div class="h-2 overflow-hidden rounded-full bg-surface-gray-3">
        <div
          class="h-full rounded-full bg-[var(--muelle-accent)] transition-[width]"
          :style="{ width: `${pct}%` }"
        />
      </div>
    </div>

    <template v-else-if="result">
      <p class="text-base text-ink-gray-8" data-lote-resumen>
        {{ resultSummary(result) }}
      </p>
      <ul class="mt-3 space-y-1" data-lote-resultado>
        <li
          v-for="line in result.lineas"
          :key="line.card"
          class="flex min-h-11 items-start gap-2 rounded-5 bg-surface-gray-1 px-3 py-2 text-sm"
        >
          <span
            :class="[icon(line), 'mt-0.5 size-4 flex-none']"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium text-ink-gray-9">{{
              line.titulo
            }}</span>
            <span class="block text-ink-gray-7">{{ line.recibo }}</span>
          </span>
          <button
            v-if="line.arreglo && fixable(line)"
            type="button"
            class="press min-h-9 flex-none rounded-full px-3 font-medium text-ink-gray-9"
            @click="$emit('fix', line)"
          >
            {{ line.arreglo.label || __('Open') }}
          </button>
        </li>
      </ul>
    </template>

    <template v-else-if="plan">
      <ul
        v-if="parts.totals.length || parts.groups.length"
        class="mb-3 space-y-1"
        data-lote-totales
      >
        <li
          v-for="row in parts.totals"
          :key="row.moneda || 'site'"
          class="flex min-h-11 items-center justify-between rounded-5 bg-surface-gray-1 px-3 text-base"
        >
          <span class="text-ink-gray-7">{{
            row.n === 1 ? __('1 card') : __('{0} cards', [row.n])
          }}</span>
          <span class="num font-semibold text-ink-gray-9">{{
            money(row.monto, row.moneda)
          }}</span>
        </li>
        <li
          v-for="group in parts.groups"
          :key="group.clave"
          class="flex min-h-11 items-center gap-2 rounded-5 bg-surface-gray-1 px-3 text-sm text-ink-gray-8"
        >
          <span class="lucide-layout-grid size-4" aria-hidden="true" />
          {{ group.label }}
        </li>
      </ul>
      <ul class="space-y-1" data-lote-van>
        <li
          v-for="line in parts.goes"
          :key="line.card"
          class="rounded-5 bg-surface-gray-1 px-3 py-2 text-sm"
          :data-lote-linea="line.estado"
        >
          <span class="flex items-start gap-2">
            <span class="min-w-0 flex-1">
              <span class="block truncate font-medium text-ink-gray-9">{{
                line.titulo
              }}</span>
              <span class="block text-ink-gray-7">{{
                [line.opcion_label, verdictLabel(line.estado)]
                  .filter(Boolean)
                  .join(', ')
              }}</span>
            </span>
            <span
              v-if="line.monto && line.efecto !== 'read'"
              class="num flex-none text-ink-gray-9"
              >{{ money(line.monto, line.moneda) }}</span
            >
          </span>
          <blockquote
            v-if="line.mensaje"
            class="mt-2 whitespace-pre-line rounded-4 bg-surface-base px-3 py-2 text-ink-gray-8"
            data-lote-mensaje
          >
            {{ line.mensaje }}
          </blockquote>
        </li>
      </ul>
      <ul v-if="parts.out.length" class="mt-3 space-y-1" data-lote-fuera>
        <li
          v-for="line in parts.out"
          :key="line.card"
          class="flex min-h-11 items-start gap-2 rounded-5 px-3 py-2 text-sm"
        >
          <span
            class="lucide-ban mt-0.5 size-4 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate text-ink-gray-8">{{
              line.titulo
            }}</span>
            <span class="block text-ink-gray-6">{{
              line.por_que || verdictLabel(line.estado)
            }}</span>
          </span>
          <button
            v-if="line.arreglo && fixable(line)"
            type="button"
            class="press min-h-9 flex-none rounded-full px-3 font-medium text-ink-gray-9"
            @click="$emit('fix', line)"
          >
            {{ line.arreglo.label || __('Open') }}
          </button>
        </li>
      </ul>
    </template>

    <p v-if="error" role="alert" class="mt-3 text-sm text-ink-red-7">
      {{ error }}
    </p>

    <template #actions>
      <template v-if="result">
        <Button
          v-if="result.deshacer_todo"
          :label="__('Undo all')"
          :loading="busy"
          data-lote-deshacer
          @click="$emit('undo-all')"
        />
        <Button
          variant="solid"
          :label="__('Done')"
          :disabled="busy"
          @click="$emit('close')"
        />
      </template>
      <template v-else-if="!progress">
        <Button
          :label="__('Cancel')"
          :disabled="busy"
          @click="$emit('close')"
        />
        <Button
          variant="solid"
          :label="
            parts.goes.length === 1
              ? __('Apply 1')
              : __('Apply {0}', [parts.goes.length])
          "
          :loading="busy"
          :disabled="!parts.goes.length || busy"
          data-dialog-submit
          data-lote-aplicar
          @click="$emit('apply')"
        />
      </template>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import {
  previewParts,
  resultState,
  resultSummary,
  verdictLabel,
} from '@/utils/lote'

const props = defineProps({
  open: { type: Boolean, default: false },
  /** mesa.preview / mesa.sugeridas */
  plan: { type: Object, default: null },
  /** mesa.aplicar_lote's answer */
  result: { type: Object, default: null },
  /** a batch running in the background: {hechas, total} */
  progress: { type: Object, default: null },
  busy: { type: Boolean, default: false },
  error: { type: String, default: '' },
  money: { type: Function, required: true },
})
defineEmits(['close', 'apply', 'undo-all', 'fix'])

const parts = computed(() => previewParts(props.plan))
const title = computed(() => {
  if (props.progress) return __('Applying')
  if (props.result) return __('Decided')
  return __('Review and apply')
})
const pct = computed(() => {
  const total = props.progress?.total || 0
  return total ? Math.round(((props.progress.hechas || 0) * 100) / total) : 0
})

function fixable(line) {
  return ['card', 'route', 'pedir', 'nota', 'opcion'].includes(
    line.arreglo?.kind,
  )
}

function icon(line) {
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
