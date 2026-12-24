<!-- A voice note in a bubble: play, where it goes, how long it is, and its speed
     while it plays. The file loads on the first play. -->
<template>
  <div class="flex w-60 max-w-full items-center gap-2 pt-0.5">
    <button
      type="button"
      class="press -ml-1 flex size-10 flex-none items-center justify-center rounded-full"
      :aria-label="playing ? __('Pausar') : __('Reproducir')"
      data-testid="voice-play"
      @click="toggle"
    >
      <span
        :class="playing ? 'lucide-pause' : 'lucide-play'"
        class="size-6"
        aria-hidden="true"
      />
    </button>
    <div class="min-w-0 flex-1">
      <input
        type="range"
        class="voice-track block w-full"
        min="0"
        :max="total || 1"
        step="0.01"
        :value="at"
        :disabled="!total"
        :style="{ '--done': `${total ? (at / total) * 100 : 0}%` }"
        :aria-label="__('Nota de voz')"
        @input="seek(+$event.target.value)"
      />
      <span class="num text-[0.71875rem] text-[var(--meta)]">{{
        clock(playing || at ? at : total)
      }}</span>
    </div>
    <button
      v-if="playing"
      type="button"
      class="press num flex-none rounded-full bg-[var(--chat-quote)] px-2 py-1 text-xs font-semibold"
      :aria-label="__('Velocidad')"
      @click="faster"
    >
      {{ speed }}×
    </button>
    <span
      v-else
      class="lucide-mic size-5 flex-none text-[var(--chat-accent)]"
      aria-hidden="true"
    />
    <audio
      ref="audio"
      :src="src || undefined"
      preload="metadata"
      class="hidden"
      @loadedmetadata="measure"
      @durationchange="measure"
      @timeupdate="at = audio.currentTime"
      @play="playing = true"
      @pause="playing = false"
      @ended="at = 0"
    />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { toast } from 'frappe-ui'

defineProps({ src: { type: String, default: '' } })

const audio = ref(null)
const playing = ref(false)
const at = ref(0)
const total = ref(0)
const speed = ref(1)

function measure() {
  // a recording made here says Infinity until it was read to its end
  const d = audio.value?.duration
  total.value = Number.isFinite(d) ? d : 0
}
async function toggle() {
  const el = audio.value
  if (!el.paused) return el.pause()
  // one note at a time
  document.querySelectorAll('audio').forEach((a) => a !== el && a.pause())
  try {
    await el.play()
  } catch {
    toast.error(__('No se pudo reproducir'))
  }
}
function seek(to) {
  audio.value.currentTime = to
  at.value = to
}
function faster() {
  speed.value = speed.value === 1 ? 1.5 : speed.value === 1.5 ? 2 : 1
  audio.value.playbackRate = speed.value
}
function clock(seconds) {
  const s = Math.round(seconds || 0)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
</script>

<style scoped>
.voice-track {
  appearance: none;
  height: 1.25rem;
  background: linear-gradient(
      to right,
      var(--chat-accent) var(--done),
      color-mix(in srgb, var(--meta) 45%, transparent) var(--done)
    )
    center / 100% 3px no-repeat;
  cursor: pointer;
}
.voice-track::-webkit-slider-thumb {
  appearance: none;
  width: 0.8rem;
  height: 0.8rem;
  border-radius: 999px;
  background: var(--chat-accent);
}
.voice-track::-moz-range-thumb {
  width: 0.8rem;
  height: 0.8rem;
  border: 0;
  border-radius: 999px;
  background: var(--chat-accent);
}
</style>
