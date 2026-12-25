<!--
  ReviewQueue — the supervised WhatsApp Send Review list body, shared by
  Bandeja › Por aprobar (Inbox.vue, mounted bare) and the standalone
  /whatsapp-queue route (WhatsAppQueue.vue, which adds the title and way back).
  Data + actions: doco_marketing.api.review_queue.*
  Live updates follow WhatsApp Send Review via useLiveList; card decisions go
  through reviewSends.js (useTapWrites) so a decided card leaves at the tap.
-->
<template>
  <div
    class="scb flex min-h-0 w-full flex-1 flex-col overflow-y-auto bg-surface-gray-2"
    data-review-queue
  >
    <div :class="isMobile ? 'px-4 py-3' : 'p-5'">
      <div class="mx-auto w-full max-w-2xl">
        <!-- The customer cards one at a time, swiped (/crm/decidir, the Clientes
             area): the screen's one filled action — docked by the thumb on a
             phone, filled pill on desktop. -->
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
          <Button
            variant="solid"
            size="lg"
            :route="{ path: '/decidir', query: { area: 'clientes' } }"
            icon-left="lucide-layers"
            :label="__('Decide one by one')"
            class="min-h-11"
            data-inbox-mazo
          />
        </div>

        <FilterChips
          v-model="status"
          :class="isMobile ? '-mx-4 mb-3' : '-mx-4 mb-4'"
          :chips="chips"
          :deselectable="false"
          :label="__('Estado del mensaje')"
        />

        <EmptyState
          v-if="queue.loading && !rows.length"
          state="loading"
          :title="__('Loading…')"
        />
        <EmptyState
          v-else-if="errorMessage && !rows.length"
          state="error"
          :title="__('Could not load messages')"
          :message="errorDetail"
          :action="__('Retry')"
          data-review-error
          @action="read()"
        />
        <EmptyState
          v-else-if="!rows.length"
          state="empty"
          :title="emptyTitle"
        />
        <div v-else class="flex flex-col gap-3">
          <WhatsAppReviewCard
            v-for="row in rows"
            :key="row.name"
            :row="row"
            :hide-status="row.status === status"
            @decided="emit('decided', $event)"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import WhatsAppReviewCard from '@/components/doco/WhatsAppReviewCard.vue'
import { createResource } from 'frappe-ui'
import { computed, ref, watch } from 'vue'
import {
  countsNow,
  listRead,
  readCounts,
  reviewWrites,
  shownRows,
  useReviewList,
  warmFieldOptions,
} from '@/components/doco/reviewSends'
import { Button, EmptyState, Fab, FilterChips } from '@/components/ui'
import { isMobile } from '@/composables/breakpoint'
import { useLiveList } from '@/composables/liveList'
import { errorText } from '@/utils/errorText'

const emit = defineEmits(['decided'])

const HISTORY = 'Enviado,Cancelado'
const status = ref('Pendiente')
const loadError = ref('')

// The write generation the list's read started at (a decided card stays off a
// list read before its write ended), and the one on screen.
let readingFrom = reviewWrites.readFrom()
const shownFrom = ref(readingFrom)
const queue = createResource({
  url: 'doco_marketing.api.review_queue.get_queue',
  makeParams: () => ({ status: status.value, limit: 100 }),
  auto: true,
  onSuccess(data) {
    loadError.value = ''
    shownFrom.value = readingFrom
    listRead(readingFrom)
    // the rows carry their values; the field choices come once, behind the list
    warmFieldOptions(
      (data || []).filter((r) => r.variables).map((r) => r.reference_doctype),
    )
  },
  onError(err) {
    loadError.value = errorText(err, __('Could not load messages'))
  },
})

function read() {
  loadError.value = ''
  readingFrom = reviewWrites.readFrom()
  readCounts()
  return queue.reload()
}

useLiveList('WhatsApp Send Review', read)

const errorMessage = computed(
  () =>
    loadError.value ||
    (queue.error ? errorText(queue.error, __('Could not load messages')) : ''),
)
const errorDetail = computed(() =>
  errorMessage.value && errorMessage.value !== __('Could not load messages')
    ? errorMessage.value
    : '',
)

// a decided card shows again only where its new state belongs (the history)
const keeps = (s) => status.value.split(',').includes(s)
const rows = computed(() => shownRows(queue.data, shownFrom.value, keeps))
useReviewList((name) => rows.value.some((r) => r.name === name))

// pending / failed counts — independent of the active filter; a decided card
// counts one less at the tap
readCounts()
const counts = computed(countsNow)
const pendingCount = computed(() => counts.value.pendiente)
function badgeCount(filterValue) {
  const c = counts.value
  return { Pendiente: c.pendiente, Fallido: c.fallido }[filterValue] || 0
}

// One chip set at every width in plain words, counts where they matter. Sent
// and declined are both done, so they read as one «Historial» (the API takes a
// comma list of statuses).
const chips = computed(() => [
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

const emptyTitle = computed(() => {
  if (status.value === 'Fallido') return __('No failed messages')
  if (status.value === HISTORY) return __('No history yet')
  return __('Nothing to send')
})

watch(status, () => {
  loadError.value = ''
  readingFrom = reviewWrites.readFrom()
  queue.reload()
})
</script>
