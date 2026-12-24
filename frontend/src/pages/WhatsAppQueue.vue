<!--
  Mensajes por revisar — the supervised WhatsApp Send Review queue, in the SPA so it
  no longer lives only in Desk. Auto rows (orden_recibida) self-send and show as
  Enviado; supervised rows (e.g. "ya está listo") wait here as Pendiente for a human
  to approve. Data + actions: doco_marketing.api.review_queue.*
  Each waiting message is also a card of the deck (/crm/decidir, area Clientes), sent
  as edited or not sent in place; «Decidir una por una» opens it from here.
-->
<template>
  <div
    class="scb flex min-h-0 w-full flex-1 flex-col overflow-y-auto bg-surface-gray-2"
  >
    <!-- toolbar (a phone has the title in the shell bar and the count on the
         chip; it keeps only the way back when it was opened from elsewhere) -->
    <div
      v-if="!isMobile || back"
      class="flex min-h-13 flex-none flex-wrap items-center justify-between gap-2 border-b border-outline-gray-1 bg-surface-base px-5 py-1.5"
    >
      <div class="flex min-w-0 items-center gap-2">
        <button
          v-if="back"
          class="flex min-h-11 items-center gap-1 rounded-6 pr-2 text-sm text-ink-gray-7 hover:text-ink-gray-9 sm:min-h-8"
          @click="goBack"
        >
          <LucideArrowLeft class="h-4 w-4" />
          {{ __('Back to {0}', [back.label]) }}
        </button>
        <span
          v-if="!isMobile"
          class="truncate text-[0.9375rem] font-bold text-ink-gray-9"
          >{{ __('Messages to review') }}</span
        >
        <span
          v-if="pendingCount && !isMobile"
          class="rounded-full bg-surface-amber-1 px-2 py-0.5 text-[0.6875rem] font-semibold text-ink-amber-9"
          >{{ pendingCount }} {{ __('pendientes') }}</span
        >
      </div>
      <button
        v-if="!isMobile"
        class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7"
        :disabled="queue.loading"
        @click="read()"
      >
        {{ queue.loading ? __('Cargando…') : __('Actualizar') }}
      </button>
    </div>

    <div :class="isMobile ? 'px-4 py-3' : 'p-5'">
      <!-- The customer cards one at a time, swiped (/crm/decidir, the Clientes
           area): on a phone the queue's one action, in the bar by the thumb,
           in one word so it fits at 305px. -->
      <Fab
        v-if="pendingCount && isMobile"
        :to="{ path: '/decidir', query: { area: 'clientes' } }"
        :label="__('Decide')"
        icon="lucide-layers"
        dock="extended"
        data-testid="inbox-mazo"
        data-inbox-mazo
      />
      <div v-else-if="pendingCount" class="mb-3">
        <RouterLink
          :to="{ path: '/decidir', query: { area: 'clientes' } }"
          class="press inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
          data-inbox-mazo
        >
          <span class="lucide-layers size-4" aria-hidden="true" />
          {{ __('Decide one by one') }}
        </RouterLink>
      </div>
      <FilterChips
        v-if="isMobile"
        v-model="status"
        class="mb-3"
        :chips="phoneChips"
        :deselectable="false"
        :label="__('Estado del mensaje')"
      />
      <!-- status filter pills -->
      <div v-else class="mb-4 flex flex-wrap gap-1.5">
        <button
          v-for="f in filters"
          :key="f.value"
          class="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[0.78125rem] font-semibold transition-colors"
          :class="
            status === f.value
              ? 'bg-surface-gray-10 text-ink-base'
              : 'bg-surface-base text-ink-gray-7 border border-outline-gray-2 hover:bg-surface-gray-2'
          "
          @click="status = f.value"
        >
          {{ __(f.label) }}
          <span
            v-if="badgeCount(f.value)"
            class="rounded-full px-1.5 text-[0.65625rem] leading-4"
            :class="
              status === f.value
                ? 'bg-surface-base/20'
                : f.value === 'Fallido'
                  ? 'bg-surface-red-1 text-ink-red-8'
                  : 'bg-surface-amber-1 text-ink-amber-9'
            "
            >{{ badgeCount(f.value) }}</span
          >
        </button>
      </div>

      <div
        v-if="queue.loading && !rows.length"
        class="py-16 text-center text-sm text-ink-gray-4"
      >
        {{ __('Cargando…') }}
      </div>
      <div
        v-else-if="!rows.length"
        class="py-16 text-center text-sm text-ink-gray-4"
      >
        {{ __('No hay mensajes en') }} «{{ __(currentLabel) }}».
      </div>
      <div v-else class="mx-auto flex max-w-[760px] flex-col gap-2.5">
        <WhatsAppReviewCard
          v-for="row in rows"
          :key="row.name"
          :row="row"
          :hide-status="row.status === status"
          @decided="acted = true"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import WhatsAppReviewCard from '@/components/doco/WhatsAppReviewCard.vue'
import { createResource } from 'frappe-ui'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { completeTo, goTo, ownerReturn } from '@/composables/useAprobaciones'
import {
  countsNow,
  listRead,
  readCounts,
  reviewWrites,
  shownRows,
  useReviewList,
  warmFieldOptions,
} from '@/components/doco/reviewSends'
import { Fab, FilterChips } from '@/components/ui'
import { isMobile } from '@/composables/breakpoint'
import LucideArrowLeft from '~icons/lucide/arrow-left'

const filters = [
  { label: 'Todos', value: 'Todos' },
  { label: 'Pendiente', value: 'Pendiente' },
  { label: 'Fallido', value: 'Fallido' },
  { label: 'Enviado', value: 'Enviado' },
  { label: 'Cancelado', value: 'Cancelado' },
]
const route = useRoute()
const router = useRouter()
const status = ref('Pendiente')
const HISTORY = 'Enviado,Cancelado'
const currentLabel = computed(() =>
  status.value === HISTORY
    ? 'Historial'
    : filters.find((f) => f.value === status.value)?.label || status.value,
)
// Opened from Pendientes «Por aprobar» (or Hoy): the way back, validated.
const back = computed(() => ownerReturn(route.query))
// Something was sent or cancelled here: the way back says so.
const acted = ref(false)

// The write generation the list's read started at (a decided card stays off a
// list read before its write ended), and the one on screen.
let readingFrom = reviewWrites.readFrom()
const shownFrom = ref(readingFrom)
const queue = createResource({
  url: 'doco_marketing.api.review_queue.get_queue',
  makeParams: () => ({ status: status.value, limit: 100 }),
  auto: true,
  onSuccess(rows) {
    shownFrom.value = readingFrom
    listRead(readingFrom)
    // the rows carry their values; the field choices come once, behind the list
    warmFieldOptions(
      (rows || []).filter((r) => r.variables).map((r) => r.reference_doctype),
    )
  },
})
function read() {
  readingFrom = reviewWrites.readFrom()
  queue.reload()
  readCounts()
}
// a sent card shows again where its new state belongs (all, or the history)
const keeps = (s) =>
  status.value === 'Todos' || status.value.split(',').includes(s)
const rows = computed(() => shownRows(queue.data, shownFrom.value, keeps))
useReviewList((name) => rows.value.some((r) => r.name === name))

// pending / failed badges (toolbar + filter pills) — independent of the active
// filter; a decided card counts one less at the tap
readCounts()
const counts = computed(countsNow)
const pendingCount = computed(() => counts.value.pendiente)
function badgeCount(filterValue) {
  const c = counts.value
  return { Pendiente: c.pendiente, Fallido: c.fallido }[filterValue] || 0
}
// Phone chips: three in plain words, counts where they matter. Sent and
// cancelled are both done, so they read as one «Historial» (the API takes a
// comma list of statuses).
const phoneChips = computed(() => [
  {
    value: 'Pendiente',
    label: __('Por enviar'),
    count: badgeCount('Pendiente') || undefined,
  },
  {
    value: 'Fallido',
    label: __('Fallidos'),
    count: badgeCount('Fallido') || undefined,
  },
  { value: HISTORY, label: __('Historial') },
])

watch(status, () => {
  readingFrom = reviewWrites.readFrom()
  queue.reload()
})

function goBack() {
  if (!back.value) return
  goTo(
    router,
    acted.value
      ? completeTo(back.value.to, 'WhatsApp Send Review', 'Pendiente')
      : back.value.to,
  )
}
</script>
