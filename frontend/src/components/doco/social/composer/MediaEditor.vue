<!--
  MediaEditor — the composer's pictures and its video. Owns the tile grid (add, remove,
  drag to reorder), the public unattached picture uploads (Meta fetches the URL, so never
  private; save_post adopts them), the alt text of each picture (Meta takes none for a
  video) and the one video of the post, after its pictures: recorded, picked or replaced
  here, checked against the chosen networks before a byte travels. Each picture is framed
  for its networks (PictureFrame), and one that some chosen network would refuse says so
  here and opens on the shape that network takes. It emits replacement
  arrays through v-model so the form and the preview stay current without mutating a prop.
  Read-only once the post is live (canCancel=false).
-->
<template>
  <section v-if="media.length || canCancel" class="mb-3">
    <h3 class="mb-1 text-[0.6875rem] font-semibold text-ink-gray-6">
      {{ __('Fotos y video') }}
    </h3>
    <div class="mb-2 flex flex-wrap gap-2">
      <div
        v-for="(m, i) in pictures"
        :key="m.media_file + ':' + i"
        class="relative size-20 overflow-hidden rounded-6 border"
        :class="
          mediaOver === i && mediaDrag !== i
            ? 'border-green-500 dark:border-green-400 ring-2 ring-green-300 dark:ring-green-500'
            : 'border-outline-gray-2'
        "
        :draggable="canCancel"
        :title="canCancel ? __('arrastra para ordenar') : ''"
        @dragstart="mediaDrag = i"
        @dragend="clearDrag"
        @dragover.prevent="mediaOver = i"
        @dragleave="mediaOver = mediaOver === i ? -1 : mediaOver"
        @drop.prevent="onMediaDrop(i)"
      >
        <img
          :src="fileFor(m)"
          class="size-full object-cover"
          :alt="m.alt_text || ''"
        />
        <span
          v-if="pictures.length > 1"
          class="num absolute bottom-0 left-0 rounded-tr-4 bg-black/60 px-1.5 text-[0.6875rem] font-bold text-white"
          >{{ i + 1 }}</span
        >
        <button
          v-if="canCancel"
          type="button"
          class="absolute right-0 top-0 flex size-9 items-start justify-end p-1"
          :aria-label="__('Quitar foto')"
          :title="__('Quitar foto')"
          @click="removeMedia(i)"
        >
          <span
            class="flex size-6 items-center justify-center rounded-full bg-black/60 text-white"
          >
            <span class="lucide-x size-3.5" aria-hidden="true" />
          </span>
        </button>
        <button
          v-if="canCancel && m.media_file"
          type="button"
          class="absolute bottom-0 right-0 flex size-9 items-end justify-end p-1"
          :aria-label="__('Recortar foto {0}', [i + 1])"
          :title="__('Recortar foto')"
          :data-testid="`frame-${i}`"
          @click="open([m])"
        >
          <span
            class="flex size-6 items-center justify-center rounded-full"
            :class="
              refusals.some((r) => r.row === m)
                ? 'bg-surface-red-7 text-white'
                : 'bg-black/60 text-white'
            "
          >
            <span class="lucide-crop size-3.5" aria-hidden="true" />
          </span>
        </button>
      </div>
      <template v-if="canCancel">
        <button
          v-if="pictures.length < most"
          type="button"
          class="press flex size-20 flex-col items-center justify-center gap-1 rounded-6 border border-dashed border-outline-gray-3 text-[0.75rem] font-semibold text-ink-gray-7 disabled:opacity-50"
          :disabled="uploadBusy > 0"
          @click="mediaInput?.click()"
        >
          <span class="lucide-image size-5" aria-hidden="true" />
          {{ uploadBusy ? __('Subiendo…') : __('Foto') }}
        </button>
        <template v-if="!clip">
          <button
            type="button"
            class="press flex size-20 flex-col items-center justify-center gap-1 rounded-6 border border-dashed border-outline-gray-3 text-[0.75rem] font-semibold text-ink-gray-7 disabled:opacity-50"
            :disabled="checking"
            data-testid="add-video"
            @click="videoInput?.click()"
          >
            <span class="lucide-video size-5" aria-hidden="true" />
            {{ checking ? __('Revisando…') : __('Video') }}
          </button>
          <button
            v-if="hasCamera"
            type="button"
            class="press flex size-20 flex-col items-center justify-center gap-1 rounded-6 border border-dashed border-outline-gray-3 text-[0.75rem] font-semibold text-ink-gray-7 disabled:opacity-50"
            :disabled="checking"
            data-testid="record-video"
            @click="cameraInput?.click()"
          >
            <span class="lucide-camera size-5" aria-hidden="true" />
            {{ __('Grabar') }}
          </button>
        </template>
      </template>
    </div>

    <div
      v-if="canCancel && refusals.length"
      role="status"
      class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-7 bg-surface-amber-1 p-3 text-[0.8125rem] text-ink-amber-9 dark:bg-amber-300/10 dark:text-amber-200"
      data-testid="picture-refused"
    >
      <div class="min-w-0 flex-1 basis-48">
        <p v-for="line in refusalLines" :key="line">{{ line }}</p>
      </div>
      <button
        type="button"
        class="press min-h-10 flex-none rounded-full bg-[var(--muelle-secondary-container)] px-4 font-semibold text-[var(--muelle-on-secondary-container)]"
        data-testid="frame-refused"
        @click="frame()"
      >
        {{ __('Recortar') }}
      </button>
    </div>

    <VideoCard
      v-if="clip"
      :row="clip"
      :media="media"
      :channels="channels"
      :editable="canCancel"
      @remove="removeVideo"
      @cover="(second) => patchVideo({ cover_second: second })"
      @cover-photo="
        (crop) => patchVideo({ crops: crop ? { cover: crop } : {} })
      "
      @ready="(url) => patchVideo({ media_file: url })"
      @swap="patchVideo"
      @drop-channel="(c) => (channels = channels.filter((x) => x !== c))"
    />
    <div
      v-else-if="refused"
      role="alert"
      class="mb-3 rounded-7 bg-surface-red-1 p-3 text-[0.8125rem]"
      data-testid="video-refused"
    >
      <p class="font-semibold text-ink-red-8">
        {{ __('Este video no se subió: tus redes no lo admiten.') }}
      </p>
      <p
        v-for="no in refused.why"
        :key="no.channel"
        class="mt-1 text-ink-red-8"
      >
        {{ no.channel }}: {{ no.text }}
      </p>
      <div class="mt-2 flex flex-wrap gap-2">
        <button
          v-for="c in refused.others"
          :key="c"
          type="button"
          class="press min-h-10 rounded-full bg-[var(--muelle-secondary-container)] px-4 font-semibold text-[var(--muelle-on-secondary-container)]"
          @click="useInstead(c)"
        >
          {{ __('Publicarlo en {0}', [c]) }}
        </button>
        <button
          type="button"
          class="press min-h-10 rounded-full px-4 font-semibold text-ink-gray-8"
          @click="videoInput?.click()"
        >
          {{ __('Elegir otro') }}
        </button>
      </div>
    </div>
    <p
      v-if="problem"
      role="alert"
      class="mb-3 text-[0.8125rem] text-ink-red-7"
      data-testid="video-problem"
    >
      {{ problem }}
    </p>

    <input
      ref="mediaInput"
      type="file"
      accept="image/*"
      multiple
      class="hidden"
      @change="onMediaPick"
    />
    <input
      ref="videoInput"
      type="file"
      accept="video/*"
      class="hidden"
      data-testid="video-input"
      @change="onVideoPick"
    />
    <input
      ref="cameraInput"
      type="file"
      accept="video/*"
      capture="environment"
      class="hidden"
      @change="onVideoPick"
    />

    <template v-if="pictures.length">
      <h3 class="mb-1.5 text-[0.6875rem] font-semibold text-ink-gray-6">
        {{ __('Texto alternativo') }}
      </h3>
      <div
        v-for="(m, i) in pictures"
        :key="'alt-' + m.media_file + ':' + i"
        class="mb-1.5 flex items-center gap-2"
      >
        <img
          :src="fileFor(m)"
          class="size-8 flex-none rounded-4 object-cover"
          alt=""
        />
        <input
          :value="m.alt_text"
          type="text"
          :disabled="!canCancel"
          :data-testid="`alt-text-input-${i}`"
          class="fld w-full rounded-5 border border-outline-gray-2 px-2 py-1 text-[0.75rem] disabled:opacity-60"
          :placeholder="
            __('Foto') + ' ' + (i + 1) + ' — ' + __('describe la imagen…')
          "
          @input="updateAlt(i, $event.target.value)"
        />
      </div>
    </template>
    <PictureFrame
      v-if="framing"
      v-bind="framing"
      @framed="setCrops"
      @close="framing = null"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { toast, FileUploadHandler } from 'frappe-ui'
import {
  VIDEO_CHANNELS,
  addVideo,
  channelsWithVideo,
  dropVideo,
  isVideo,
  mostPictures,
  needsVideo,
  piecesOf,
} from '@/composables/socialVideo'
import { channelName } from '@/composables/socialCalendar'
import {
  fileFor,
  learnRatio,
  pictureChannels,
  refusedBy,
  refusedPictures,
} from '@/composables/socialFrame'
import { errorText } from '@/utils/errorText'

const PictureFrame = defineAsyncComponent(
  () => import('@/components/doco/social/composer/PictureFrame.vue'),
)
const VideoCard = defineAsyncComponent(
  () => import('@/components/doco/social/composer/VideoCard.vue'),
)

const props = defineProps({
  canCancel: { type: Boolean, default: false },
  shop: { type: String, default: '' },
})

const media = defineModel('media', { type: Array, default: () => [] })
const channels = defineModel('channels', { type: Array, default: () => [] })

const pictures = computed(() => media.value.filter((m) => !isVideo(m)))
const clip = computed(() => media.value.find(isVideo) || null)
const most = computed(() => mostPictures(channels.value, media.value))
// The pictures first and the video last, the order music.py leaves with its Reel.
const setPictures = (rows) =>
  (media.value = [...rows, ...media.value.filter(isVideo)])

const mediaInput = ref(null)
const uploadBusy = ref(0) // uploads in flight
async function onMediaPick(e) {
  const files = Array.from(e.target.files || [])
  e.target.value = '' // allow re-picking the same file
  const room = most.value - pictures.value.length
  if (files.length > room)
    toast.error(__('Máximo {0} fotos por publicación.', [most.value]))
  for (const f of files.slice(0, Math.max(room, 0))) {
    if (!f.type.startsWith('image/')) {
      toast.error(__('Solo imágenes (JPG/PNG)') + ': ' + f.name)
      continue
    }
    uploadBusy.value++
    try {
      const up = await new FileUploadHandler().upload(f, { private: false })
      setPictures([
        ...pictures.value,
        { media_file: up.file_url, media_type: 'Image', alt_text: '' },
      ])
    } catch {
      toast.error(__('No se pudo subir') + ': ' + f.name)
    } finally {
      uploadBusy.value--
    }
  }
}
function removeMedia(i) {
  setPictures(pictures.value.filter((_, index) => index !== i))
}
function updateAlt(i, value) {
  setPictures(
    pictures.value.map((row, index) =>
      index === i ? { ...row, alt_text: value } : row,
    ),
  )
}

// ── each picture in the shape its networks take ──
const showing = computed(() => pictureChannels(channels.value, media.value))
watch(
  () => [
    ...pictures.value.map((m) => m.media_file),
    ...pictures.value.flatMap((m) => showing.value.map((c) => fileFor(m, c))),
  ],
  (files) => files.forEach(learnRatio),
  { immediate: true },
)
const refusals = computed(() => refusedPictures(channels.value, media.value))
const refusalLines = computed(() => [
  ...new Set(
    refusals.value.map(({ channel, n, why }) => {
      const words = [channelName(channel), n]
      return why === 'alta'
        ? __('{0} no publica la foto {1}: es muy alta.', words)
        : __('{0} no publica la foto {1}: es muy ancha.', words)
    }),
  ),
])

const framing = ref(null)
function open(queue, only = '') {
  framing.value = { queue, only, channels: showing.value }
}
/** Frame what the chosen networks would refuse; with a channel, the pictures it refused of a post already sent. */
function frame(channel = '') {
  const found = channel
    ? refusedBy(channel, media.value).map((r) => r.row)
    : refusals.value.map((r) => r.row)
  const all = piecesOf(channel, media.value).filter((m) => !isVideo(m))
  const queue = found.length ? [...new Set(found)] : all
  if (queue.length) open(queue, channel)
}
function setCrops({ row, crops }) {
  setPictures(pictures.value.map((m) => (m === row ? { ...m, crops } : m)))
}
defineExpose({ frame })

const videoInput = ref(null)
const cameraInput = ref(null)
const hasCamera = globalThis.matchMedia?.('(pointer: coarse)')?.matches ?? false
const checking = ref(false)
const problem = ref('')
const refused = ref(null)

function onVideoPick(event) {
  const [file] = event.target.files || []
  event.target.value = ''
  if (file) check(file, channelsWithVideo(channels.value, media.value))
}

async function check(file, wanted) {
  problem.value = ''
  refused.value = null
  checking.value = true
  try {
    const aimed = wanted.filter((c) => needsVideo(c, media.value))
    const answer = await addVideo(file, { shop: props.shop, channels: aimed })
    if (!answer.name) return refuse(file, wanted, answer.networks)
    channels.value = wanted
    media.value = [
      ...pictures.value,
      {
        media_file: '',
        media_type: 'Video',
        video: answer.name,
        cover_second: 0,
      },
    ]
  } catch (error) {
    problem.value = errorText(
      error,
      __('No se pudo revisar el video. Intenta de nuevo.'),
    )
  } finally {
    checking.value = false
  }
}

function refuse(file, wanted, networks) {
  const chosen = wanted.filter((c) => needsVideo(c, media.value))
  refused.value = {
    file,
    wanted,
    why: (chosen.length ? chosen : VIDEO_CHANNELS).map((channel) => ({
      channel,
      text: networks[channel],
    })),
    others: VIDEO_CHANNELS.filter((c) => networks[c] === ''),
  }
}

/** Swap the networks that refused it for one that takes it, and upload. */
function useInstead(channel) {
  const { file, wanted, why } = refused.value
  const out = new Set(why.map((no) => no.channel))
  check(file, [...wanted.filter((c) => !out.has(c)), channel])
}

function removeVideo() {
  const { video } = clip.value
  media.value = pictures.value
  if (video) dropVideo(video)
}
function patchVideo(values) {
  media.value = media.value.map((m) => (isVideo(m) ? { ...m, ...values } : m))
}

// drag-to-reorder tiles (same idiom as the calendar's drag-reschedule)
const mediaDrag = ref(-1)
const mediaOver = ref(-1)
function clearDrag() {
  mediaDrag.value = -1
  mediaOver.value = -1
}
function onMediaDrop(i) {
  const from = mediaDrag.value
  clearDrag()
  if (from < 0 || from === i) return
  const arr = [...pictures.value]
  arr.splice(i, 0, arr.splice(from, 1)[0])
  setPictures(arr)
}
</script>
