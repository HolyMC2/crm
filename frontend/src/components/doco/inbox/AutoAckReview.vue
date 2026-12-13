<!--
  "Por aprobar" panel (#22). The review gate for auto-acuses: the */5 sweep DRAFTS an
  acknowledgement for every unanswered inbound, and it lands here as Pendiente. NOTHING
  has been sent. A human reads it, optionally edits the text, then "Aprobar y enviar"
  (the only path that messages the customer) or "Descartar". Lives in the left queue
  pane, swapped in when the Por-aprobar tab is active.
-->
<template>
  <div class="px-0.5">
    <!-- The same drafts and holds one at a time, swiped (/crm/decidir, the Clientes area). -->
    <div v-if="rows.length" class="px-1 pb-2">
      <RouterLink
        :to="{ path: '/decidir', query: { area: 'clientes' } }"
        class="press inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
        data-inbox-mazo
      >
        <span class="lucide-layers size-4" aria-hidden="true" />
        {{ __('Decide one by one') }}
      </RouterLink>
    </div>
    <div
      v-if="autoAcks.loading && !rows.length"
      class="px-2 py-6 text-center text-xs text-ink-gray-4"
    >
      {{ __('Cargando…') }}
    </div>
    <div
      v-else-if="autoAcks.error && !rows.length"
      class="px-2 py-6 text-center text-xs text-ink-red-7"
    >
      {{ __('No se pudo cargar la lista.') }}
      <button
        class="ml-1 font-semibold underline hover:text-ink-red-7"
        @click="reloadAutoAcks"
      >
        {{ __('Reintentar') }}
      </button>
    </div>
    <div
      v-else-if="!rows.length"
      class="px-2 py-8 text-center text-xs text-ink-gray-4"
    >
      ✅ {{ __('Nada por aprobar') }}
      <div class="mt-1 text-[10.5px] text-ink-gray-4">
        {{
          __(
            'Los acuses automáticos pendientes aparecen aquí antes de enviarse.',
          )
        }}
      </div>
    </div>

    <div
      v-for="r in rows"
      :key="r.name"
      class="mb-1.5 rounded-[11px] border border-outline-gray-2 bg-surface-base p-[11px]"
    >
      <div class="mb-1 flex items-center gap-2">
        <span
          class="inline-flex flex-none items-center rounded-4 px-1.5 py-0.5 text-[10px] font-semibold text-white"
          :style="`background:${chColor(r.channel)}`"
        >
          {{ chLabel(r.channel) }}
        </span>
        <button
          class="group min-w-0 flex-1 text-left"
          :title="
            __('Abrir la conversación para revisar con contexto completo')
          "
          @click="openConvo(r)"
        >
          <!-- name first, number second: the backend resolves identity through the
               contact chain, so a bare phone here means we genuinely don't know them. -->
          <div
            class="truncate text-[12.5px] font-semibold text-ink-gray-9 group-hover:text-ink-blue-9"
          >
            {{ displayName(r) }}
            <span
              class="text-[10px] font-normal text-ink-blue-9 opacity-0 group-hover:opacity-100"
              >↗ {{ __('abrir') }}</span
            >
          </div>
          <div
            class="flex items-center gap-1.5 truncate text-[10.5px] text-ink-gray-5"
          >
            <span class="truncate">{{ addressOf(r) }}</span>
            <span
              v-if="r.status"
              class="flex-none rounded-4 px-1 py-px text-[9.5px] font-semibold"
              :style="statusChip(r)"
            >
              {{ recordStageLabel(r.status, r.reference_doctype) }}
            </span>
          </div>
        </button>
        <span
          class="flex-none text-[10px] font-semibold text-ink-amber-9"
          :title="__('Esperando desde el entrante')"
        >
          {{ timeAgo(r.last_inbound_at || r.creation) }}
        </span>
      </div>

      <!-- The customer agent wrote this reply (S46) or the customer asked for a hold
           (S49): say why it waits for a person, and what approving it also does. -->
      <p
        v-if="r.source === 'customer_agent' || isHold(r)"
        class="mb-1 flex items-center gap-1.5 text-xs text-ink-gray-7"
        data-testid="agent-draft"
      >
        <span class="lucide-sparkles size-3.5 flex-none" aria-hidden="true" />
        {{ agentReason(r.trigger) }}
      </p>
      <p
        v-else-if="r.room"
        class="mb-1 flex items-center gap-1.5 text-xs text-ink-gray-7"
        data-testid="room-draft"
      >
        <span
          class="lucide-messages-square size-3.5 flex-none"
          aria-hidden="true"
        />
        {{ roomReason(r) }}
      </p>
      <p
        v-else-if="isConsulta(r)"
        class="mb-1 flex items-center gap-1.5 text-xs text-ink-gray-7"
        data-testid="consulta-answer"
      >
        <span class="lucide-wrench size-3.5 flex-none" aria-hidden="true" />
        {{ consultaReason(r.trigger) }}
      </p>
      <AgentActionSummary :row="r" />
      <!-- editable draft — the reviewer adjusts the wording before sending -->
      <textarea
        v-model="drafts[r.name]"
        :rows="isHold(r) ? 3 : 2"
        class="scb mb-1.5 w-full resize-none rounded-5 border border-outline-gray-2 bg-surface-gray-1 px-2 py-1.5 text-[12px] text-ink-gray-8 focus:outline-none focus:ring-1 focus:ring-outline-gray-3 dark:bg-surface-gray-2"
        :placeholder="__('Mensaje del acuse…')"
      />
      <!-- The agent's product cards go out after the text, as shown (S49c). -->
      <ProductCards
        v-if="r.cards?.length"
        class="mb-1.5"
        compact
        :cards="productCards(r.cards)"
      />

      <!-- Manager-eyes policy: only managers act (server enforces _APPROVER_ROLES) -->
      <div v-if="canAct" class="flex items-center justify-end gap-1.5">
        <button
          class="rounded-5 px-2 py-1 text-[11px] font-semibold text-ink-gray-6 hover:bg-surface-gray-2 disabled:opacity-50"
          :disabled="busy[r.name]"
          :data-testid="isHold(r) ? 'hold-decline' : undefined"
          @click="onDiscard(r)"
        >
          {{ isHold(r) ? __('No apartar') : __('Descartar') }}
        </button>
        <button
          class="rounded-5 px-2.5 py-1 text-[11px] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
          :disabled="
            busy[r.name] || !((drafts[r.name] || '').trim() || r.cards?.length)
          "
          :data-testid="isHold(r) ? 'hold-confirm' : undefined"
          @click="onApprove(r)"
        >
          {{
            busy[r.name]
              ? '…'
              : isHold(r)
                ? __('Apartar')
                : __('Aprobar y enviar')
          }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import AgentActionSummary from '@/components/doco/inbox/AgentActionSummary.vue'
import {
  agentReason,
  holdDone,
  isHold,
  consultaReason,
  isConsulta,
} from '@/components/doco/inbox/agentDraft'
import { productCards } from '@/components/asistente/clientes'
import ProductCards from '@/components/asistente/ProductCards.vue'

import { computed, reactive, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import {
  autoAcks,
  reloadAutoAcks,
  approveAutoAck,
  discardAutoAck,
  selectDeal,
  timeAgo,
  CHANNEL_META,
} from '@/composables/inbox'
import { formatPhone } from '@/composables/crmFormat'
import { usersStore } from '@/stores/users'
import { statusesStore } from '@/stores/statuses'
import { recordStageLabel } from '@/utils/stageLabel'

const router = useRouter()
const { isManager } = usersStore()
const { getDealStatus, getLeadStatus } = statusesStore()
const canAct = computed(() => isManager())
const rows = computed(() => autoAcks.data || [])
// Per-row local edit buffer (so editing one draft never mutates the shared resource)
// + a busy flag to disable the row while its action is in flight.
const drafts = reactive({})
const busy = reactive({})

// Seed/refresh the edit buffers whenever the list reloads, preserving any in-progress
// edit the reviewer hasn't sent yet (don't clobber typing on a background refresh).
watch(
  rows,
  (list) => {
    for (const r of list)
      if (!(r.name in drafts)) drafts[r.name] = r.draft_body || ''
  },
  { immediate: true },
)

// Open the conversation so the reviewer sees the full thread/calls/items/deal before
// approving (the acuse then appears in the in-conversation strip).
function openConvo(r) {
  // a room's message for someone outside opens its room; one for the customer, their conversation
  if (r.reference_doctype === 'Sala' && r.room)
    router.push(`/salas/${encodeURIComponent(r.room)}`)
  else if (r.reference_doctype && r.reference_name)
    selectDeal(r.reference_name, r.reference_doctype)
}

// Who wrote it, in which room (crm salas): «Desde la sala «PO-0001» · Ana».
function roomReason(r) {
  const from = `Desde la sala «${r.room_title}»`
  return r.room_by ? `${from} · ${r.room_by}` : from
}

function addressOf(r) {
  return (r.channel || '').toLowerCase() === 'email'
    ? r.to || ''
    : formatPhone(r.mobile_no || r.to)
}

// contact_name is server-resolved (Contact → deal fields → primary contact → lead);
// only fall through to the raw number when nothing named this customer.
function displayName(r) {
  return r.contact_name || formatPhone(r.mobile_no || r.to) || '—'
}
// Deal and lead statuses live in separate stores; the row's reference tells us which.
// Hue as text + 10% wash (same treatment as the queue), so it stays readable in dark.
function statusChip(r) {
  const store =
    r.reference_doctype === 'CRM Lead' ? getLeadStatus : getDealStatus
  const c = store(r.status)?.color || '#5b6472'
  return `color:${c};background:${c}1a`
}

function chColor(channel) {
  const k = (channel || '').toLowerCase()
  return CHANNEL_META[k]?.[1] || (k === 'comment' ? '#1877f2' : '#9aa2ae')
}
function chLabel(channel) {
  const k = (channel || '').toLowerCase()
  return k === 'whatsapp'
    ? 'WA'
    : k === 'messenger'
      ? 'Msgr'
      : k === 'comment'
        ? 'FB'
        : k === 'email'
          ? 'Correo'
          : channel
}

async function onApprove(r) {
  busy[r.name] = true
  const hold = isHold(r)
  try {
    const out = await approveAutoAck(r.name, drafts[r.name])
    delete drafts[r.name]
    if (hold) {
      const done = holdDone(out)
      if (done.ok) toast.success(done.text)
      else toast.error(done.text)
    } else toast.success(r.room ? __('Enviado') : __('Acuse enviado'))
  } catch (e) {
    toast.error(
      e?.messages?.[0] ||
        (hold ? __('No se pudo apartar') : __('No se pudo enviar el acuse')),
    )
  } finally {
    busy[r.name] = false
  }
}

async function onDiscard(r) {
  busy[r.name] = true
  try {
    const out = await discardAutoAck(r.name)
    delete drafts[r.name]
    if (isHold(r) && out?.notified) toast.success(__('Le avisamos al cliente'))
    else if (isHold(r))
      toast.error(__('No se pudo avisar al cliente, escríbele por el chat'))
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo descartar'))
  } finally {
    busy[r.name] = false
  }
}
</script>
