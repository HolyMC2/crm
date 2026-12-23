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
import { computed } from 'vue'
import { assistant, hearNote, sendVoice } from './useAssistant'
import { primeSound } from './readAloud'
import { holdToTalk, recordable, startNote, voice } from './voiceNote'

const emit = defineEmits(['text'])
const on = computed(() => assistant.status?.voice?.enabled && recordable())
const recording = computed(() => ['recording', 'locked'].includes(voice.state))

function note() {
  primeSound()
  return { deliver, maxSeconds: assistant.status?.voice?.max_seconds }
}
async function deliver(blob, about) {
  // half a message or files waiting: the words go beside them
  if (!assistant.draft.trim() && !assistant.attachments.length)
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
