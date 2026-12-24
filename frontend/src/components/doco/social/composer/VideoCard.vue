<!--
  VideoCard — the post's video in the composer: it plays from the moment it is picked,
  its cover is the frame under the slider, and it says how its upload and its preparation
  go and what each chosen network publishes. An upload keeps going without this card
  (composables/socialVideo.js); here it is only shown.
-->
<template>
  <div
    class="relative mb-3 flex flex-wrap gap-3 rounded-7 bg-surface-gray-1 p-3"
    data-testid="video-card"
  >
    <div :class="wide ? 'w-full' : 'w-36 flex-none'">
      <video
        v-if="source"
        ref="player"
        :key="source"
        :src="source"
        class="max-h-72 w-full rounded-6 bg-surface-gray-3"
        controls
        playsinline
        preload="metadata"
        :aria-label="__('Video de la publicación')"
        @loadedmetadata="onMeta"
        @error="broken.push(source)"
      />
      <div
        v-else
        class="flex aspect-[9/16] max-h-72 w-full flex-col items-center justify-center gap-2 rounded-6 bg-surface-gray-3 p-3 text-center text-[0.75rem] text-ink-gray-7"
      >
        <span class="lucide-video size-6" aria-hidden="true" />
        {{
          broken.includes(row.media_file)
            ? __('Este navegador no puede reproducirlo')
            : __('Se verá aquí cuando esté listo')
        }}
      </div>
    </div>
    <div class="min-w-[9.5rem] flex-1 space-y-3">
      <label
        v-if="editable && length && source"
        class="block"
        :class="!wide && 'pr-10'"
      >
        <span
          class="flex items-baseline justify-between gap-2 text-[0.75rem] font-semibold text-ink-gray-8"
        >
          {{ __('Portada') }}
          <span class="num font-normal">{{ clock(cover) }}</span>
        </span>
        <input
          type="range"
          class="mt-1 h-11 w-full accent-[var(--muelle-accent)]"
          min="0"
          :max="lastFrame"
          step="0.1"
          :value="cover"
          :aria-valuetext="clock(cover)"
          data-testid="video-cover"
          @input="pickCover(Number($event.target.value))"
        />
      </label>

      <div
        v-if="status"
        role="status"
        :class="editable && !wide && 'pr-10'"
        data-testid="video-status"
      >
        <p
          class="text-[0.8125rem]"
          :class="status.bad ? 'text-ink-red-7' : 'text-ink-gray-8'"
        >
          {{ status.text }}
        </p>
        <div
          v-if="status.percent != null"
          class="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-gray-3"
          role="progressbar"
          :aria-valuenow="status.percent"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="status.text"
        >
          <div
            class="h-full rounded-full bg-[var(--muelle-accent)] transition-[width] motion-reduce:transition-none"
            :style="{ width: `${status.percent}%` }"
          />
        </div>
        <button
          v-if="editable && status.action"
          type="button"
          class="press mt-2 min-h-10 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-[0.8125rem] font-semibold text-[var(--muelle-on-secondary-container)]"
          data-testid="video-action"
          @click="status.act()"
        >
          {{ status.action }}
        </button>
        <p v-if="wrong" role="alert" class="mt-1 text-[0.75rem] text-ink-red-7">
          {{ wrong }}
        </p>
      </div>

      <ul v-if="plan.length" class="space-y-1.5" data-testid="video-networks">
        <li
          v-for="p in plan"
          :key="p.channel"
          class="flex items-start gap-1.5 text-[0.8125rem]"
          :data-ok="String(p.ok)"
        >
          <span
            class="mt-0.5 size-4 flex-none"
            :class="
              p.ok
                ? 'lucide-check text-ink-gray-7'
                : 'lucide-circle-alert text-ink-red-7'
            "
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1">
            <span class="font-semibold text-ink-gray-9">{{ p.channel }}</span>
            <span
              class="block"
              :class="p.ok ? 'text-ink-gray-7' : 'text-ink-red-7'"
              >{{ p.text }}</span
            >
          </span>
          <button
            v-if="editable && !p.ok"
            type="button"
            class="press min-h-9 flex-none rounded-full px-2.5 text-[0.75rem] font-semibold text-ink-gray-8"
            :aria-label="__('Quitar {0}', [p.channel])"
            @click="$emit('drop-channel', p.channel)"
          >
            {{ __('Quitar') }}
          </button>
        </li>
      </ul>
    </div>

    <button
      v-if="editable"
      type="button"
      class="press absolute right-1 top-1 z-10 flex h-10 min-w-10 items-center justify-center rounded-full text-[0.75rem] font-semibold"
      :class="
        asking
          ? 'bg-surface-red-2 px-3 text-ink-red-8'
          : 'bg-surface-gray-3 text-ink-gray-8'
      "
      :aria-label="__('Quitar video')"
      :title="__('Quitar video')"
      data-testid="video-remove"
      @click="asking ? $emit('remove') : (asking = true)"
      @blur="asking = false"
    >
      <template v-if="asking">{{ __('Quitar') }}</template>
      <span v-else class="lucide-trash-2 size-4" aria-hidden="true" />
    </button>
    <input
      ref="again"
      type="file"
      accept="video/*"
      class="hidden"
      @change="onAgain"
    />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import {
  isSettled,
  refreshVideos,
  resumeVideo,
  retryVideo,
  sentPercent,
  videoPlan,
  videos,
} from '@/composables/socialVideo'
import { errorText } from '@/utils/errorText'
import { pollWhileVisible } from '@/utils/visiblePolling'

const FOLLOW_MS = 2500

const props = defineProps({
  row: { type: Object, required: true },
  media: { type: Array, default: () => [] },
  channels: { type: Array, default: () => [] },
  editable: { type: Boolean, default: false },
})
const emit = defineEmits(['remove', 'drop-channel', 'cover', 'ready'])

const player = ref(null)
const again = ref(null)
const broken = ref([]) // what this browser could not show, by URL
const asking = ref(false)
const wrong = ref('')
const seen = ref(0)

const video = computed(() => (props.row.video ? videos[props.row.video] : null))
// The picked file while this visit has it: changing to the finished one would cut the play.
const source = computed(
  () =>
    [video.value?.preview, props.row.media_file].find(
      (url) => url && !broken.value.includes(url),
    ) || '',
)
const length = computed(() => video.value?.seconds || seen.value)
// A cover has to be inside the video: at its very end there is no frame.
const lastFrame = computed(() =>
  Math.max(0, Math.ceil(length.value * 10 - 1) / 10),
)
const cover = computed(() =>
  Math.min(props.row.cover_second || 0, lastFrame.value),
)
const wide = computed(
  () => (video.value?.width || 0) > (video.value?.height || 0),
)
const plan = computed(() =>
  props.row.video && video.value && video.value.state !== 'Failed'
    ? videoPlan(props.channels, props.media, video.value.networks)
    : [],
)

function clock(seconds) {
  const total = Math.floor(seconds || 0)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const status = computed(() => {
  const v = video.value
  if (!v || v.state === 'Ready') return null
  if (v.state === 'Failed')
    return {
      bad: true,
      text: v.error || __('El video no quedó listo.'),
      action: __('Reintentar'),
      act: retry,
    }
  if (v.state === 'Queued') return { text: __('En fila para prepararse') }
  if (v.state === 'Converting') {
    const percent = Math.round(v.progress || 0)
    return { percent, text: __('Preparando el video, {0} %', [percent]) }
  }
  const percent = sentPercent(v)
  if (v.signal === 'refused') return { bad: true, text: v.error }
  if (v.signal === 'waiting')
    return {
      percent,
      text: __('Sin señal. Sigue en cuanto vuelva.'),
      action: __('Reintentar'),
      act: retry,
    }
  if (v.signal === 'stopped')
    return {
      percent,
      text: __('Se detuvo en {0} %.', [percent]),
      action: __('Reintentar'),
      act: retry,
    }
  if (v.signal === 'sending')
    return { percent, text: __('Subiendo, {0} %', [percent]) }
  return {
    percent,
    text: __('Se quedó en {0} %.', [percent]),
    action: __('Elegir el mismo video'),
    act: () => again.value?.click(),
  }
})

async function retry() {
  try {
    await retryVideo(props.row.video)
  } catch (error) {
    toast.error(errorText(error, __('No se pudo reintentar.')))
  }
}

function onAgain(event) {
  const [file] = event.target.files || []
  event.target.value = ''
  if (!file) return
  wrong.value = resumeVideo(props.row.video, file)
    ? ''
    : __('Ese es otro video. Elige el mismo, o quítalo y agrega el nuevo.')
}

function onMeta() {
  // Chrome plays the sound of a phone's HEVC and shows no picture: the finished file will show it.
  if (!player.value?.videoWidth) return broken.value.push(source.value)
  seen.value = Number.isFinite(player.value?.duration)
    ? player.value.duration
    : 0
  // a phone shows nothing until a frame is asked for
  show(cover.value || 0.01)
}

function show(second) {
  if (player.value) player.value.currentTime = second
}

function pickCover(second) {
  player.value?.pause?.()
  show(second)
  emit('cover', second)
}

// Followed only while the server works on it: an upload answers with every piece.
let stop = null
async function follow() {
  try {
    await refreshVideos([props.row.video])
  } catch {
    // no answer: the next turn asks again
  }
}
watch(
  () => [props.row.video, video.value?.state],
  ([name, state], [before] = []) => {
    if (name !== before && name && !state) follow()
    const working = name && state !== 'Uploading' && !isSettled(video.value)
    if (working && !stop) stop = pollWhileVisible(follow, FOLLOW_MS)
    if (!working) {
      stop?.()
      stop = null
    }
    if (state === 'Ready' && video.value.url !== props.row.media_file)
      emit('ready', video.value.url)
  },
  { immediate: true },
)
onBeforeUnmount(() => stop?.())
</script>
