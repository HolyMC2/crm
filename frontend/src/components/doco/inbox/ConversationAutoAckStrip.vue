<!--
  In-conversation auto-ack review strip (#22). When the open deal/lead has a pending
  auto-acuse, show it HERE — above the thread — so the reviewer approves it with the full
  conversation, calls, items and deal/lead context in view (the "Por aprobar" list just
  navigates here). Editable before sending; Aprobar y enviar is the only customer-facing path.
-->
<template>
  <div
    v-if="rows.length"
    class="mx-3 mb-2 rounded-6 border border-outline-amber-4 bg-surface-amber-1 px-3 py-2.5 sm:mx-10"
  >
    <div
      class="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-ink-amber-9"
    >
      ⏳ {{ title }}
    </div>
    <div
      v-for="r in rows"
      :key="r.name"
      class="mt-1.5 first:mt-0"
      :data-acuse="r.name"
    >
      <AgentActionSummary :row="r" />
      <textarea
        v-model="drafts[r.name]"
        rows="2"
        class="scb mb-1.5 w-full resize-none rounded-5 border border-outline-amber-4 bg-surface-base px-2 py-1.5 text-[12.5px] text-ink-gray-8 focus:outline-none dark:bg-surface-gray-2"
      />
      <ProductCards
        v-if="r.cards?.length"
        class="mb-1.5"
        compact
        :cards="productCards(r.cards)"
      />
      <!-- a refused decision: the server's reason, the card as it was -->
      <p
        v-if="ackRefused.get(r.name)"
        class="mb-1.5 text-xs text-ink-red-7"
        role="alert"
        data-acuse-motivo
      >
        {{ ackRefused.get(r.name).reason }}
      </p>
      <!-- Manager-eyes policy: only managers act (server enforces _APPROVER_ROLES) -->
      <div v-if="canAct" class="flex items-center justify-end gap-1.5">
        <button
          class="rounded-5 px-2 py-1 text-[11px] font-semibold text-ink-gray-6 hover:bg-surface-amber-2"
          @click="discardAutoAck(r)"
        >
          {{ isHold(r) ? __('No apartar') : __('Descartar') }}
        </button>
        <button
          class="rounded-5 px-2.5 py-1 text-[11px] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
          :disabled="!((drafts[r.name] || '').trim() || r.cards?.length)"
          @click="approveAutoAck(r, drafts[r.name])"
        >
          {{ approveLabel(r) }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, watch } from 'vue'
import { productCards } from '@/components/asistente/clientes'
import ProductCards from '@/components/asistente/ProductCards.vue'
import AgentActionSummary from '@/components/doco/inbox/AgentActionSummary.vue'
import { isHold } from '@/components/doco/inbox/agentDraft'
import {
  ackRefused,
  autoAckForConvo,
  approveAutoAck,
  discardAutoAck,
  useAckCards,
} from '@/composables/inbox'
import { usersStore } from '@/stores/users'

const { isManager } = usersStore()
const canAct = computed(() => isManager())
const rows = computed(() => autoAckForConvo.data || [])
const title = computed(() =>
  rows.value.length && rows.value.every(isHold)
    ? __('Apartado por confirmar')
    : __('Acuse automático por aprobar'),
)
const drafts = reactive({})
useAckCards('convo')

watch(
  rows,
  (list) => {
    for (const r of list)
      if (!(r.name in drafts)) drafts[r.name] = r.draft_body || ''
  },
  { immediate: true },
)

// A refused send offers to try again; otherwise the card's own decision.
function approveLabel(r) {
  if (ackRefused.get(r.name)?.kind === 'approve') return __('Retry')
  return isHold(r) ? __('Apartar') : __('Aprobar y enviar')
}
</script>
