<!--
  SongCutter — the part of a song that plays, moved the way Instagram does it: the frame
  stays in the middle and the song slides under it; letting go plays from there, over and
  over, and the frame fills as it plays. The circle is how long it lasts; the line under
  it is the whole song, its dots the strong parts the server found (a tap goes there).
  With a mouse the song is dragged too; with the keyboard, arrows move it by a second.
-->
<template>
  <div class="rounded-7 bg-surface-gray-2 py-3" data-testid="song-cutter">
    <div class="flex items-center gap-2.5 px-3">
      <img
        v-if="cover"
        :src="cover"
        alt=""
        class="size-11 flex-none rounded-4 object-cover"
      />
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
      <button
        type="button"
        class="press flex size-11 flex-none items-center justify-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]"
        :aria-label="playing ? __('Pausar') : __('Escuchar el tramo')"
        :title="playing ? __('Pausar') : __('Escuchar el tramo')"
        @click="playing ? stop() : play()"
      >
        <span
          :class="playing ? 'lucide-pause' : 'lucide-play'"
          class="size-4"
          aria-hidden="true"
        />
      </button>
    </div>
    <div class="relative mt-3">
      <div
        ref="strip"
        class="cursor-grab overflow-x-auto overscroll-x-contain outline-none [scrollbar-width:none]"
        role="slider"
        tabindex="0"
        aria-valuemin="0"
        :aria-valuemax="last"
        :aria-valuenow="start"
        :aria-valuetext="partText(start, length)"
        :aria-label="__('Dónde empieza el tramo')"
        data-testid="strip"
        @scroll.passive="onScroll"
        @pointerdown="grab"
        @pointermove="drag"
        @pointerup="held = null"
        @pointercancel="held = null"
        @keydown="onKey"
      >
        <svg
          class="block max-w-none"
          :width="wide + 2 * side"
          :height="TALL"
          aria-hidden="true"
        >
          <defs>
            <path :id="`${uid}-wave`" :d="wave" />
            <clipPath :id="`${uid}-played`">
              <rect
                :x="start * scale"
                y="0"
                :width="frame * progress"
                :height="TALL"
              />
            </clipPath>
          </defs>
          <g
            :transform="`translate(${side} 0)`"
            fill="none"
            stroke-width="3"
            stroke-linecap="round"
          >
            <use :href="`#${uid}-wave`" stroke="var(--outline-gray-4)" />
            <use
              :href="`#${uid}-wave`"
              stroke="var(--muelle-accent)"
              :clip-path="`url(#${uid}-played)`"
            />
          </g>
        </svg>
      </div>
      <span
        class="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 rounded-5 border-2 border-[var(--muelle-accent)]"
        :style="{ width: `${frame}px` }"
        aria-hidden="true"
      />
    </div>
    <div class="mt-2.5 flex items-center gap-3 px-3">
      <button
        type="button"
        class="press num flex size-11 flex-none items-center justify-center rounded-full border-2 border-[var(--muelle-on-surface-variant)] text-[0.875rem] font-semibold text-ink-gray-9"
        :aria-label="__('Cuánto dura: {0} segundos', [length])"
        :title="__('Cuánto dura')"
        :aria-expanded="String(choosing)"
        data-testid="length"
        @click="choosing = !choosing"
      >
        {{ length }}
      </button>
      <div class="relative h-11 min-w-0 flex-1">
        <span
          class="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-[var(--outline-gray-3)]"
          aria-hidden="true"
        />
        <span
          class="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-[var(--muelle-accent)]"
          :style="{ left: share(start), width: share(Math.min(length, whole)) }"
          aria-hidden="true"
        />
        <button
          v-for="(at, i) in strong"
          :key="at"
          type="button"
          class="absolute inset-y-0 flex w-8 -translate-x-1/2 items-center justify-center"
          :style="{ left: share(at + Math.min(length, whole) / 2) }"
          :aria-label="__('Ir a la parte fuerte {0}', [i + 1])"
          :title="__('Parte fuerte')"
          data-testid="strong"
          @click="jump(at)"
        >
          <span
            class="size-2.5 rounded-full border-2 border-[var(--muelle-accent)] bg-surface-base"
            aria-hidden="true"
          />
        </button>
      </div>
      <span
        class="num flex-none text-[0.8125rem] text-ink-gray-8"
        data-testid="part"
        >{{ partText(start, length) }}</span
      >
    </div>
    <Segmented
      v-if="choosing"
      class="mx-3 mt-2 !w-auto"
      :model-value="length"
      :options="LENGTHS.map((n) => ({ value: n, label: __('{0} s', [n]) }))"
      :label="__('Cuánto dura')"
      @update:model-value="setLength"
    />
  </div>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
} from 'vue'
import { Segmented } from '@/components/ui'
import {
  LENGTHS,
  clampStart,
  lastStart,
  partText,
  strongStarts,
  wavePath,
} from '@/composables/songPart'

const TALL = 56
const REST = 180 // ms without moving that count as letting go

const props = defineProps({
  /** The server's open_song answer: track_name, artist, audio, seconds, bars, starts. */
  song: { type: Object, required: true },
  cover: { type: String, default: '' },
  start: { type: Number, default: 0 },
  length: { type: Number, default: 15 },
})
const emit = defineEmits(['update:start', 'update:length', 'play'])

const uid = useId()
const strip = ref(null)
const room = ref(320) // the strip's width on screen
const choosing = ref(false)
const playing = ref(false)
const progress = ref(0)

const whole = computed(() => Number(props.song.seconds) || props.length)
const last = computed(() => lastStart(whole.value, props.length))
const strong = computed(() => strongStarts(props.song, props.length))
// The frame keeps its size whatever the length: the song stretches under it.
const frame = computed(() => Math.round(room.value * 0.62))
const side = computed(() => (room.value - frame.value) / 2)
const scale = computed(() => frame.value / props.length) // px a second
const wide = computed(() => Math.max(frame.value, whole.value * scale.value))
const wave = computed(() =>
  wavePath(props.song.bars, whole.value * scale.value, TALL),
)
const share = (seconds) => `${(100 * seconds) / whole.value}%`

let audio = null
let tick = 0
let rest = null
let resume = false

function stop() {
  cancelAnimationFrame(tick)
  clearTimeout(rest)
  audio?.pause()
  audio = null
  resume = false
  playing.value = false
  progress.value = 0
}
function play() {
  stop()
  emit('play')
  const mine = new Audio(props.song.audio)
  audio = mine
  mine.loop = true // a song shorter than the part starts over, as in the reel
  mine.currentTime = props.start
  playing.value = true
  // A phone may refuse sound that no tap asked for: the button is there.
  Promise.resolve(mine.play()).catch(() => audio === mine && stop())
  follow()
}
function follow() {
  if (!audio) return
  const heard = audio.currentTime - props.start
  if (heard >= props.length || heard < -0.5) audio.currentTime = props.start
  progress.value = Math.min(1, Math.max(0, heard / props.length))
  tick = requestAnimationFrame(follow)
}
defineExpose({ stop })

function place() {
  if (strip.value) strip.value.scrollLeft = props.start * scale.value
}
function onScroll() {
  const at = clampStart(
    strip.value.scrollLeft / scale.value,
    props.song,
    props.length,
  )
  if (Math.abs(at - props.start) * scale.value < 1) return
  moved(at)
}
/** The song slid: quiet while it moves, and it sounds again from where it rests. */
function moved(at) {
  const sounding = playing.value || resume
  stop()
  emit('update:start', at)
  resume = sounding
  rest = setTimeout(() => resume && play(), REST)
}
async function jump(at) {
  moved(clampStart(at, props.song, props.length))
  resume = true
  await nextTick()
  place()
}

let held = null
function grab(e) {
  // A finger scrolls by itself, with its own momentum; a mouse needs this.
  if (e.pointerType !== 'mouse' || e.button !== 0) return
  held = { x: e.clientX, from: strip.value.scrollLeft }
  strip.value.setPointerCapture?.(e.pointerId)
}
function drag(e) {
  if (held) strip.value.scrollLeft = held.from - (e.clientX - held.x)
}

const STEPS = {
  ArrowRight: () => props.start + 1,
  ArrowUp: () => props.start + 1,
  ArrowLeft: () => props.start - 1,
  ArrowDown: () => props.start - 1,
  PageUp: () => props.start + props.length,
  PageDown: () => props.start - props.length,
  Home: () => 0,
  End: () => last.value,
}
async function onKey(e) {
  if (!STEPS[e.key]) return
  e.preventDefault()
  moved(clampStart(STEPS[e.key](), props.song, props.length))
  await nextTick()
  place()
}

function setLength(length) {
  const suggested = strong.value.includes(props.start)
  const at = suggested
    ? strongStarts(props.song, length)[0] ?? 0
    : clampStart(props.start, props.song, length)
  choosing.value = false
  emit('update:length', length)
  moved(at)
}

let watching = null
onMounted(() => {
  const measure = () => {
    room.value = strip.value?.clientWidth || 320
  }
  measure()
  if (globalThis.ResizeObserver) {
    watching = new ResizeObserver(measure)
    watching.observe(strip.value)
  }
  nextTick(place)
  play()
})
onBeforeUnmount(() => {
  watching?.disconnect()
  stop()
})
watch(scale, () => nextTick(place))
watch(
  () => props.song.name,
  () => {
    choosing.value = false
    nextTick(() => {
      place()
      play()
    })
  },
)
</script>
