<template>
  <!-- Buttons keep the composer focused on mousedown: blurring it collapses the
       composer, moves this strip and loses the click (seen on the lab). -->
  <div
    v-if="view"
    class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-5 px-2.5 py-1.5 text-xs"
    :class="toneClass"
    role="status"
    :aria-label="__('Control de la conversación')"
  >
    <span class="min-w-0 flex-1 truncate font-medium">{{ view.text }}</span>
    <template v-if="reasonFor">
      <input
        v-model="reason"
        class="min-w-0 flex-1 rounded-4 border border-outline-gray-2 bg-surface-base px-2 py-0.5 text-xs text-ink-gray-8"
        :placeholder="__('Motivo')"
        :aria-label="__('Motivo')"
        @keydown.enter.prevent="apply(reasonFor, reason)"
      />
      <button
        type="button"
        class="font-semibold underline"
        :disabled="busy || !reason.trim()"
        @mousedown.prevent
        @click="apply(reasonFor, reason)"
      >
        {{ __('Confirmar') }}
      </button>
      <button
        type="button"
        class="underline"
        :disabled="busy"
        @mousedown.prevent
        @click="reasonFor = ''"
      >
        {{ __('Cancelar') }}
      </button>
    </template>
    <template v-else>
      <button
        v-for="a in view.actions"
        :key="a.action"
        type="button"
        class="font-semibold underline"
        :disabled="busy"
        @mousedown.prevent
        @click="choose(a.action)"
      >
        {{ a.label }}
      </button>
    </template>
    <RouterLink
      :to="{
        name: 'Inbox',
        query: { workspace: 'conversations', conversation: control.name },
      }"
      class="text-ink-gray-5 underline"
    >
      {{ __('Gestionar') }}
    </RouterLink>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { call, toast } from 'frappe-ui'
import { globalStore } from '@/stores/global'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  controlAfter,
  controlView,
  needsReason,
} from '@/utils/conversationControl'
import { errorText, saidNo } from '@/utils/errorText'
import { afterThread } from '@/utils/threadGate'

const props = defineProps({
  referenceDoctype: { type: String, required: true },
  referenceName: { type: String, required: true },
  phone: { type: String, default: '' },
  whatsappAccount: { type: String, default: '' },
})
const emit = defineEmits(['changed'])

const control = ref(null)
const reasonFor = ref('')
const reason = ref('')
// A change shows at the tap; its write queues, and one quiet read of the
// control follows the run (the actions a person may take come from it).
const writes = useTapWrites({ settle: () => load() })
const busy = computed(() => writes.pending.size > 0)
const view = computed(() => controlView(control.value, __))
const toneClass = computed(
  () =>
    ({
      green: 'bg-surface-green-1 text-ink-green-8',
      blue: 'bg-surface-blue-1 text-ink-blue-9',
      amber: 'bg-surface-amber-1 text-ink-amber-9',
      gray: 'bg-surface-gray-2 text-ink-gray-7',
    })[view.value?.tone] || 'bg-surface-gray-2 text-ink-gray-7',
)

const readArgs = () => ({
  reference_doctype: props.referenceDoctype,
  reference_name: props.referenceName,
  phone: props.phone,
  whatsapp_account: props.whatsappAccount || undefined,
})

// conversation → the write count from which a read of it sees its last write
// (Infinity while that write runs)
const writtenFrom = new Map()

let seq = 0
async function load() {
  const mine = ++seq
  if (!props.phone) {
    control.value = null
    return
  }
  const from = writes.readFrom()
  // A read that crossed a write on its own conversation paints nothing (the
  // read after the run does); another conversation's read paints at once.
  const crossed = (name) =>
    !writes.isFresh(from) && writtenFrom.get(name) > from
  try {
    const result = await call(
      'crm.api.outbox_bridge.thread_control',
      readArgs(),
    )
    if (mine === seq && !crossed(result?.name)) control.value = result
  } catch {
    // The strip is advisory; the composer still explains any refused send.
    if (mine === seq && writes.isFresh(from)) control.value = null
  }
}

function choose(action) {
  reason.value = ''
  if (needsReason(control.value, action)) reasonFor.value = action
  else apply(action)
}

// The new owner shows at the tap, and the write carries the generation that
// was on screen. A refusal (the conversation changed meanwhile) puts the strip
// back as it was, with the server's sentence and the reason typed for it.
function apply(action, why) {
  const before = control.value
  if (busy.value || !before?.name) return
  const request = {
    name: before.name,
    action,
    expected_generation: before.generation,
    command_id: crypto.randomUUID(),
    reason: why?.trim() || undefined,
  }
  const shown = controlAfter(before, action)
  reasonFor.value = ''
  control.value = shown
  writes.pending.add(before.name)
  writtenFrom.set(before.name, Infinity)
  return writes.run(async () => {
    const here = () => control.value?.name === before.name
    try {
      const out = await call('crm.api.conversations.apply_control', request)
      if (here()) control.value = { ...control.value, ...out }
      emit('changed')
    } catch (error) {
      if (!saidNo(error)) {
        // no answer: the control read again says whether it went through
        const now = await call(
          'crm.api.outbox_bridge.thread_control',
          readArgs(),
        ).catch(() => null)
        if (
          now?.generation > before.generation &&
          now.control_state === shown.control_state &&
          now.human_owner === shown.human_owner
        ) {
          if (here()) control.value = now
          emit('changed')
          return
        }
      }
      if (here()) {
        control.value = before
        if (request.reason) {
          reasonFor.value = action
          reason.value = request.reason
        }
      }
      toast.error(
        errorText(
          error,
          __('La conversación cambió. Revisa su estado y vuelve a intentarlo.'),
        ),
      )
    } finally {
      writes.pending.delete(before.name)
      // reads that start once this write has ended see it
      writtenFrom.set(before.name, writes.readFrom() + 1)
    }
  })
}

// Another person's change (or this tab's own, once its answer is in) reads the
// control again; the echo of a generation already on screen reads nothing.
function onUpdated(event) {
  if (!event?.name || event.name !== control.value?.name) return
  if (event.generation && event.generation <= control.value.generation) return
  load()
}

watch(
  () => [
    props.referenceDoctype,
    props.referenceName,
    props.phone,
    props.whatsappAccount,
  ],
  load,
)
const { $socket } = globalStore()
onMounted(() => {
  afterThread(load) // after the conversation's messages (utils/threadGate)
  $socket?.on('crm_conversation_updated', onUpdated)
})
onBeforeUnmount(() => $socket?.off('crm_conversation_updated', onUpdated))
defineExpose({ load })
</script>
