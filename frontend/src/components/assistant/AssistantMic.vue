<template>
  <!-- The composer's microphone (voiceNote.js): hold to talk and let go to send;
       a tap keeps recording with the hands free until «Enviar». With something
       already written the words join it and nothing is sent. The audio is never
       stored. Shown only when the shop has voice on. -->
  <button
    v-if="on"
    type="button"
    class="press flex size-11 flex-none touch-none select-none items-center justify-center rounded-full"
    :class="
      recording
        ? 'bg-surface-red-2 text-ink-red-7'
        : 'text-ink-gray-7 hover:bg-surface-gray-2'
    "
    :aria-label="__('Hold to talk')"
    :title="__('Hold to talk')"
    :aria-pressed="recording"
    data-testid="assistant-mic"
    v-on="hold"
  >
    <span class="lucide-mic size-5" aria-hidden="true" />
  </button>
</template>
<script setup>
import { call } from 'frappe-ui'
import { computed, onMounted, ref } from 'vue'
import { assistant, hearNote, sendVoice } from './useAssistant'
import { primeSound } from './readAloud'
import { holdToTalk, recordable, startNote, voice } from './voiceNote'

const emit = defineEmits(['text'])
// A server from before this button says it hears only when asked, and hears a
// note into the box: the words are read and sent by hand, as before.
const older = ref(null)
onMounted(async () => {
  if (assistant.status?.voice || !recordable()) return
  older.value = await call('doco.docoutils.assistant.voice_api.status').catch(
    () => null,
  )
})
const shop = computed(() => assistant.status?.voice || older.value)
const on = computed(() => shop.value?.enabled && recordable())
const recording = computed(() => ['recording', 'locked'].includes(voice.state))

function note() {
  primeSound()
  return { deliver, maxSeconds: shop.value?.max_seconds }
}
async function deliver(blob, about) {
  // half a message or files waiting: the words go beside them
  if (
    assistant.status?.voice &&
    !assistant.draft.trim() &&
    !assistant.attachments.length
  )
    return sendVoice(blob, about)
  const { text, wrong } = await hearNote(blob)
  if (text) emit('text', text)
  return wrong
}
const hold = holdToTalk({
  can: () => true,
  note,
  tap: () => startNote({ ...note(), locked: true }),
})
</script>
