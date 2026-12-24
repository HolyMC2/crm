<!--
  SongCutter — the part of a song that plays: the song drawn as bars, the part lit.
  Drag anywhere on it to move the part, choose how long it lasts, hear exactly that.
  It opens on the strongest part, which the server measures; «Parte más fuerte» goes back.
-->
<template>
  <div class="rounded-7 bg-surface-gray-2 p-3" data-testid="song-cutter">
    <div class="flex items-center gap-2.5">
      <button
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]"
        :aria-label="playing ? __('Detener') : __('Escuchar el tramo')"
        :title="playing ? __('Detener') : __('Escuchar el tramo')"
        @click="toggle"
      >
        <span
          :class="playing ? 'lucide-square' : 'lucide-play'"
          class="size-4"
          aria-hidden="true"
        />
      </button>
      <span class="min-w-0 flex-1">
        <span
          class="block truncate text-[0.8125rem] font-semibold text-ink-gray-9"
          >{{ song.track_name }}</span
        >
        <span
          v-if="song.artist"
          class="block truncate text-[0.75rem] text-ink-gray-7"
          >{{ song.artist }}</span
        >
      </span>
      <span class="num text-[0.8125rem] text-ink-gray-8" data-testid="part">{{
        partText(start, length)
      }}</span>
    </div>
    <div
      class="relative mt-2.5 h-14 rounded-4 focus-within:ring-2 focus-within:ring-[var(--muelle-accent)]"
    >
      <div class="flex h-full items-center gap-px" aria-hidden="true">
        <span
          v-for="(bar, i) in song.bars"
          :key="i"
          class="min-w-0 flex-1 rounded-full"
          :class="
            inPart(i, song.bars.length, song, start, length)
              ? 'bg-[var(--muelle-on-secondary-container)]'
              : 'bg-[var(--outline-gray-3)]'
          "
          :style="{ height: `${Math.max(6, bar)}%` }"
        />
      </div>
      <input
        type="range"
        min="0"
        :max="lastStart(song.seconds, length)"
        step="0.5"
        :value="start"
        :disabled="!lastStart(song.seconds, length)"
        class="absolute inset-0 size-full cursor-pointer touch-pan-y opacity-0"
        :aria-label="__('Dónde empieza el tramo')"
        :aria-valuetext="partText(start, length)"
        @input="move(Number($event.target.value))"
      />
    </div>
    <div class="mt-2.5 flex flex-wrap items-center gap-2">
      <Segmented
        class="min-w-0 flex-1"
        :model-value="length"
        :options="LENGTHS.map((n) => ({ value: n, label: __('{0} s', [n]) }))"
        :label="__('Cuánto dura')"
        @update:model-value="setLength"
      />
      <button
        v-if="start !== strongStart(song, length)"
        type="button"
        class="press min-h-10 rounded-full px-3 text-[0.78125rem] font-semibold text-ink-gray-8"
        @click="move(strongStart(song, length))"
      >
        {{ __('Parte más fuerte') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { Segmented } from '@/components/ui'
import {
  LENGTHS,
  inPart,
  lastStart,
  partText,
  strongStart,
} from '@/composables/songPart'

const props = defineProps({
  /** The server's open_song answer: track_name, artist, audio, seconds, bars, starts. */
  song: { type: Object, required: true },
  start: { type: Number, default: 0 },
  length: { type: Number, default: 15 },
})
const emit = defineEmits(['update:start', 'update:length', 'play'])

const playing = ref(false)
let audio = null

function stop() {
  audio?.pause()
  audio = null
  playing.value = false
}
defineExpose({ stop })
onBeforeUnmount(stop)
watch(() => props.song.name, stop)

function toggle() {
  if (playing.value) return stop()
  emit('play')
  audio = new Audio(props.song.audio)
  audio.loop = true // a song shorter than the part starts over, as in the reel
  audio.currentTime = props.start
  audio.addEventListener('timeupdate', () => {
    if (audio && audio.currentTime >= props.start + props.length)
      audio.currentTime = props.start
  })
  audio.play().catch(stop)
  playing.value = true
}

function move(start) {
  emit('update:start', start)
  if (audio) audio.currentTime = start
}

function setLength(length) {
  const suggested = props.start === strongStart(props.song, props.length)
  emit('update:length', length)
  move(
    suggested
      ? strongStart(props.song, length)
      : Math.min(props.start, lastStart(props.song.seconds, length)),
  )
}
</script>
