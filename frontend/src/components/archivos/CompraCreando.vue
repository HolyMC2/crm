<template>
  <article
    v-if="entry"
    class="flex min-h-0 flex-1 flex-col"
    aria-busy="true"
    data-compra-creando
  >
    <header
      class="flex shrink-0 items-start gap-2 border-b border-outline-gray-2 px-4 py-3"
    >
      <Button
        class="min-h-11 min-w-11 lg:hidden"
        :icon="LucideArrowLeft"
        variant="ghost"
        :aria-label="__('Back')"
        @click="$emit('back')"
      />
      <div class="min-w-0 flex-1">
        <h2 class="truncate text-xl font-semibold text-ink-gray-9">
          {{ draft.issuer || draft.rfc }}
        </h2>
        <p
          class="flex items-center gap-1.5 text-sm text-ink-gray-7"
          role="status"
        >
          <span
            class="lucide-loader-circle size-4 flex-none animate-spin"
            aria-hidden="true"
          />{{ __('Creating the purchase…') }}
        </p>
      </div>
      <p class="num shrink-0 text-xl font-semibold text-ink-gray-9">
        {{ money(draft.total, draft.currency) }}
      </p>
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto p-4">
      <ul class="divide-y divide-outline-gray-1 text-sm">
        <li
          v-for="(line, index) in draft.lines"
          :key="index"
          class="flex items-start gap-3 py-2"
        >
          <span class="min-w-0 flex-1">
            <span class="block break-words text-ink-gray-9">{{
              line.descripcion
            }}</span>
            <span class="block text-ink-gray-6"
              >{{ quantity(line.cantidad) }} ×
              {{ money(line.valor_unitario, draft.currency) }}</span
            >
          </span>
          <span class="num whitespace-nowrap text-ink-gray-9">{{
            money(line.importe, draft.currency)
          }}</span>
        </li>
      </ul>
    </div>
  </article>
</template>
<script setup>
import { onMounted } from 'vue'
import { Button } from 'frappe-ui'
import { compraFor } from './compraCreando'
import { money, quantity } from './fiscalFormat'
import LucideArrowLeft from '~icons/lucide/arrow-left'

// The purchase of a CFDI while it is created: who issued it, its total and its
// lines, from the card the worker tapped. The purchase page (or the document,
// on a refusal) replaces it; until then it stays as it was painted.
const props = defineProps({ uuid: { type: String, required: true } })
const emit = defineEmits(['back', 'missing'])

const found = compraFor(props.uuid)
const entry = found?.state === 'creating' ? found : null
const draft = entry?.draft || {}
// Opened with nothing being created (a reload): back to the document.
onMounted(() => entry || emit('missing'))
</script>
