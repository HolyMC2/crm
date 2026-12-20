<!--
  ConversationReviewStrip — pending/failed supervised WhatsApp sends for the OPEN
  conversation, shown above the message thread (Activities.vue WhatsApp tab → used by
  both the inbox Conversación tab and the Deal 360 page).

  Scope = this deal/lead OR the contact's phone (last-10), so a Repair-Order "ya está
  listo" that threads in by phone still surfaces here for one-tap approval. Renders
  nothing when the queue is empty. A decided card leaves at the tap (reviewSends.js);
  once a send is answered it emits `changed` so the parent reloads the thread.
-->
<template>
  <div
    v-if="rows.length"
    class="rounded-[10px] border border-amber-200 bg-surface-amber-1 p-2 dark:border-amber-900/40"
  >
    <div class="mb-1.5 flex items-center gap-1.5 px-1">
      <LucideClock class="size-3.5 text-ink-amber-9" />
      <span class="text-2xs-semibold uppercase tracking-wide text-ink-amber-9">
        {{ rows.length }}
        {{
          rows.length === 1
            ? __('mensaje por aprobar')
            : __('mensajes por aprobar')
        }}
      </span>
    </div>
    <div class="flex flex-col gap-2">
      <WhatsAppReviewCard
        v-for="row in rows"
        :key="row.name"
        :row="row"
        :show-context="false"
      />
    </div>
  </div>
</template>

<script setup>
import WhatsAppReviewCard from '@/components/doco/WhatsAppReviewCard.vue'
import { createResource } from 'frappe-ui'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import LucideClock from '~icons/lucide/clock'
import { afterThread } from '@/utils/threadGate'
import {
  listRead,
  onReviewAnswer,
  reviewWrites,
  shownRows,
  useReviewList,
  warmFieldOptions,
} from '@/components/doco/reviewSends'

const props = defineProps({
  referenceDoctype: { type: String, default: '' },
  referenceName: { type: String, default: '' },
  phone: { type: String, default: '' },
})
const emit = defineEmits(['changed'])

let readingFrom = reviewWrites.readFrom()
const shownFrom = ref(readingFrom)
const queue = createResource({
  url: 'doco_marketing.api.review_queue.get_queue',
  makeParams: () => ({
    status: 'Pendiente,Fallido',
    reference_doctype: props.referenceDoctype,
    reference_name: props.referenceName,
    phone: props.phone,
    limit: 25,
  }),
  onSuccess(rows) {
    shownFrom.value = readingFrom
    listRead(readingFrom)
    warmFieldOptions(
      (rows || []).filter((r) => r.variables).map((r) => r.reference_doctype),
    )
  },
})

// only the still-actionable rows (the backend already scopes to Pendiente/Fallido,
// but guard in case an approved row lingers in a cached payload), less the ones
// decided since the read
const rows = computed(() =>
  shownRows(queue.data, shownFrom.value).filter((r) =>
    ['Pendiente', 'Fallido'].includes(r.status),
  ),
)
const holds = (name) => (queue.data || []).some((r) => r.name === name)
useReviewList((name) => rows.value.some((r) => r.name === name))

function reload() {
  if (!props.referenceName && !props.phone) return
  readingFrom = reviewWrites.readFrom()
  queue.reload()
}

// fetch when the conversation changes (deal switch in the inbox, contact switch),
// after its messages (utils/threadGate)
watch(
  () => [props.referenceName, props.phone],
  () => afterThread(reload),
  { immediate: true },
)

// a send of this conversation went out: its thread shows the message now
const stop = onReviewAnswer(({ name, row }) => {
  if (holds(name) && row.status === 'Enviado') emit('changed')
})
onBeforeUnmount(stop)

defineExpose({ reload })
</script>
