<!--
  ReelCover — the cover of the post's video: the frame under the slider, or a photo. The photo
  is one of the post's or a new one, framed upright (PictureFrame); the networks that take
  no photo (a story, a carousel) keep the second.
-->
<template>
  <div>
    <div
      v-if="photo"
      class="flex items-center gap-3"
      data-testid="cover-photo-chosen"
    >
      <img
        :src="photo"
        class="aspect-[9/16] w-14 flex-none rounded-5 object-cover"
        :alt="__('Portada del reel')"
      />
      <div class="min-w-0">
        <p class="text-[0.75rem] font-semibold text-ink-gray-8">
          {{ __('Portada') }}
        </p>
        <div class="-ml-2.5 flex flex-wrap">
          <button
            type="button"
            :class="PLAIN"
            data-testid="cover-photo-edit"
            @click="framing = [{ media_file: crop.source, crops: row.crops }]"
          >
            {{ __('Recortar') }}
          </button>
          <button
            type="button"
            :class="PLAIN"
            data-testid="cover-photo-remove"
            @click="$emit('photo', null)"
          >
            {{ __('Quitar') }}
          </button>
        </div>
      </div>
    </div>
    <template v-else>
      <label class="block">
        <span
          class="flex items-baseline justify-between gap-2 text-[0.75rem] font-semibold text-ink-gray-8"
        >
          {{ __('Portada') }}
          <span class="num font-normal">{{ clock(second) }}</span>
        </span>
        <input
          type="range"
          class="mt-1 h-11 w-full accent-[var(--muelle-accent)]"
          min="0"
          :max="last"
          step="0.1"
          :value="second"
          :aria-valuetext="clock(second)"
          data-testid="video-cover"
          @input="$emit('second', Number($event.target.value))"
        />
      </label>
      <button
        v-if="reel"
        type="button"
        class="-ml-2.5"
        :class="PLAIN"
        :aria-expanded="choosing"
        :disabled="uploading"
        data-testid="cover-photo"
        @click="pictures.length ? (choosing = !choosing) : input?.click()"
      >
        {{ uploading ? __('Subiendo…') : __('Usar una foto') }}
      </button>
      <div
        v-if="choosing"
        class="flex flex-wrap gap-2"
        role="group"
        :aria-label="__('Foto para la portada')"
      >
        <button
          v-for="(m, i) in pictures"
          :key="m.media_file + i"
          type="button"
          class="press size-14 overflow-hidden rounded-5"
          :aria-label="__('Foto {0}', [i + 1])"
          :data-testid="`cover-from-${i}`"
          @click="framing = [{ media_file: m.media_file, crops: {} }]"
        >
          <img :src="fileFor(m)" class="size-full object-cover" alt="" />
        </button>
        <button
          type="button"
          class="press flex size-14 items-center justify-center rounded-5 border border-dashed border-outline-gray-3 text-ink-gray-7"
          :aria-label="__('Subir otra foto')"
          :title="__('Subir otra foto')"
          @click="input?.click()"
        >
          <span class="lucide-image size-5" aria-hidden="true" />
        </button>
      </div>
    </template>
    <input
      ref="input"
      type="file"
      accept="image/*"
      class="hidden"
      data-testid="cover-input"
      @change="onPick"
    />
    <PictureFrame
      v-if="framing"
      :queue="framing"
      :only="COVER"
      @framed="onFramed"
      @close="framing = null"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { FileUploadHandler, toast } from 'frappe-ui'
import { COVER, coverOf, fileFor } from '@/composables/socialFrame'
import { REELS, isVideo } from '@/composables/socialVideo'

const PictureFrame = defineAsyncComponent(
  () => import('@/components/doco/social/composer/PictureFrame.vue'),
)
const PLAIN =
  'press min-h-10 rounded-full px-2.5 text-[0.75rem] font-semibold text-ink-gray-8'

const props = defineProps({
  /** The post's video row. */
  row: { type: Object, required: true },
  media: { type: Array, default: () => [] },
  channels: { type: Array, default: () => [] },
  second: { type: Number, default: 0 },
  /** The last second with a frame in it. */
  last: { type: Number, default: 0 },
  clock: { type: Function, required: true },
})
const emit = defineEmits(['second', 'photo'])

const crop = computed(() => props.row.crops?.[COVER])
const photo = computed(() => coverOf(props.row))
const reel = computed(() => props.channels.some((c) => REELS.includes(c)))
const pictures = computed(() =>
  props.media.filter((m) => !isVideo(m) && m.media_file),
)

const input = ref(null)
const choosing = ref(false)
const uploading = ref(false)
const framing = ref(null)
async function onPick(event) {
  const [file] = event.target.files || []
  event.target.value = ''
  if (!file) return
  uploading.value = true
  try {
    const up = await new FileUploadHandler().upload(file, { private: false })
    framing.value = [{ media_file: up.file_url, crops: {} }]
  } catch {
    toast.error(__('No se pudo subir') + ': ' + file.name)
  } finally {
    uploading.value = false
  }
}
function onFramed({ crops }) {
  choosing.value = false
  emit('photo', crops[COVER])
}
</script>
