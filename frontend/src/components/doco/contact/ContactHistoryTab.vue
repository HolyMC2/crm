<!--
  Contact 360 · Historial importado: what was said with this person in the
  service the shop used before (Intercom, Freshdesk). Read-only; a message
  here was never sent from Muelle and cannot be answered from here.
-->
<template>
  <section class="flex min-h-0 flex-1 flex-col overflow-hidden bg-surface-base">
    <p
      v-if="loading && !rows"
      role="status"
      class="flex items-center gap-2 p-6 text-sm text-ink-gray-6"
    >
      <span
        class="lucide-loader-circle size-4 animate-spin"
        aria-hidden="true"
      />
      {{ __('Loading…', null, CTX) }}
    </p>
    <div v-else-if="problem && !rows" role="alert" class="space-y-3 p-6">
      <p class="text-base text-ink-gray-8">{{ problem }}</p>
      <button type="button" :class="['press', BTN.tonal]" @click="load">
        {{ __('Retry', null, CTX) }}
      </button>
    </div>
    <p
      v-else-if="rows && !rows.length"
      class="p-6 text-base text-ink-gray-7"
      data-historial-vacio
    >
      {{ __('This contact has no imported conversations.', null, CTX) }}
    </p>
    <div
      v-else-if="rows"
      class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3 md:p-6"
    >
      <ListGroup tag="ul" class="mx-auto max-w-3xl">
        <li v-for="row in rows" :key="row.name">
          <button
            type="button"
            class="state-layer flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left"
            :data-conversacion="row.name"
            @click="openThread(row)"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-base text-ink-gray-9">{{
                row.subject || __('Conversation', null, CTX)
              }}</span>
              <span
                class="num block truncate text-sm text-[var(--muelle-on-surface-variant)]"
                >{{ lineOf(row) }}</span
              >
            </span>
            <StatusChip
              v-if="conversationStatus(row.status)"
              :label="conversationStatus(row.status).label"
              :tone="conversationStatus(row.status).tone"
            />
          </button>
        </li>
      </ListGroup>
    </div>

    <BottomSheet
      :open="!!shown"
      :title="shown?.subject || __('Conversation', null, CTX)"
      :subtitle="shown ? lineOf(shown) : ''"
      @update:open="(value) => !value && (shown = null)"
    >
      <p
        v-if="threadLoading"
        role="status"
        class="flex items-center gap-2 py-6 text-sm text-ink-gray-6"
      >
        <span
          class="lucide-loader-circle size-4 animate-spin"
          aria-hidden="true"
        />
        {{ __('Loading…', null, CTX) }}
      </p>
      <p v-else-if="threadProblem" role="alert" class="py-4 text-ink-red-7">
        {{ threadProblem }}
      </p>
      <ol v-else class="space-y-3 pb-2" data-historial-mensajes>
        <li
          v-for="message in messages"
          :key="message.name"
          class="flex flex-col"
          :class="
            message.direction === 'Incoming' ? 'items-start' : 'items-end'
          "
          :data-sentido="message.direction"
        >
          <div
            :class="[
              'max-w-[85%] rounded-6 px-3 py-2',
              BUBBLE[message.direction],
            ]"
          >
            <!-- Plain text from the export: never rendered as markup. -->
            <p class="whitespace-pre-wrap break-words text-base">
              {{ message.text }}
            </p>
          </div>
          <span
            class="num mt-1 px-1 text-xs text-[var(--muelle-on-surface-variant)]"
            >{{ signature(message) }}</span
          >
        </li>
      </ol>
    </BottomSheet>
  </section>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { BottomSheet, ListGroup, StatusChip } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { formatDateTime } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import {
  CTX,
  conversationStatus,
  historialApi,
  messagesLabel,
} from '@/components/importar/historial'

const props = defineProps({
  docname: { type: String, required: true },
  selectedCustomer: { type: String, default: '' },
})

// The customer's words on the neutral container, the shop's on the secondary
// one, a note between workers on the amber tint.
const BUBBLE = {
  Incoming: 'bg-surface-gray-3 text-ink-gray-9',
  Outgoing:
    'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]',
  Note: 'bg-[var(--muelle-status-orange-bg)] text-[var(--muelle-status-orange-ink)]',
}

const rows = ref(null)
const loading = ref(false)
const problem = ref('')
const shown = ref(null)
const messages = ref([])
const threadLoading = ref(false)
const threadProblem = ref('')
let alive = true

function lineOf(row) {
  const when = row.last_message_at || row.started_at
  return [
    row.source,
    when ? formatDateTime(when) : '',
    row.message_count ? messagesLabel(row.message_count) : '',
  ]
    .filter(Boolean)
    .join(', ')
}

function signature(message) {
  return [
    message.direction === 'Note' ? __('Internal note', null, CTX) : '',
    message.author_name,
    message.sent_at ? formatDateTime(message.sent_at) : '',
  ]
    .filter(Boolean)
    .join(', ')
}

async function load() {
  loading.value = true
  problem.value = ''
  try {
    const answer = await historialApi.contactHistory(props.docname)
    if (alive) rows.value = answer?.conversations || []
  } catch (error) {
    if (alive)
      problem.value = errorText(
        error,
        __('It did not load. Try again.', null, CTX),
      )
  } finally {
    loading.value = false
  }
}

async function openThread(row) {
  shown.value = row
  messages.value = []
  threadProblem.value = ''
  threadLoading.value = true
  try {
    const answer = await historialApi.thread(props.docname, row.name)
    if (alive && shown.value?.name === row.name)
      messages.value = answer?.messages || []
  } catch (error) {
    if (alive && shown.value?.name === row.name)
      threadProblem.value = errorText(
        error,
        __('It did not load. Try again.', null, CTX),
      )
  } finally {
    threadLoading.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => {
  alive = false
})
</script>
