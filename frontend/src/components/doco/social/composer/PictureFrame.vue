<!--
  PictureFrame — how the networks frame a picture, full screen: one crop for all of them, and
  another for the network picked above the tools. It walks the pictures it is given and tells
  each one's crops (`framed`); a Reel's cover comes through here too, upright from the start.
  The original stays as it is: the kit's PhotoEditor gives back numbers, drawn here small for
  the previews and on the server at full size (composables/socialFrame.js).
-->
<template>
  <MediaViewer
    :open="true"
    :items="[{ url: source, kind: 'image' }]"
    :title="title"
    editing
    layer="picture-frame"
    @update:open="$emit('close')"
    @update:editing="$emit('close')"
  >
    <template #editor>
      <PhotoEditor
        v-if="picture"
        :key="at"
        :src="source"
        :reader="reader"
        :start="start"
        :home="home"
        :shapes="shapes"
        :tools="['tilt']"
        :blocked="blocked"
        :bake="false"
        :save-label="
          at < queue.length - 1 ? __('Siguiente') : __('Usar recorte')
        "
        data-testid="picture-frame"
        @change="now = $event"
        @cancel="$emit('close')"
        @save="save"
      >
        <template v-if="targets.length > 1" #targets>
          <div
            class="flex gap-1.5 overflow-x-auto [scrollbar-width:none]"
            role="group"
            :aria-label="__('Recorte para')"
          >
            <button
              v-for="t in targets"
              :key="t"
              type="button"
              class="press min-h-11 flex-none rounded-full px-3.5 text-[0.8125rem]"
              :class="
                t === target
                  ? 'bg-white font-semibold text-black'
                  : 'bg-white/10 text-white'
              "
              :aria-pressed="t === target"
              :data-testid="`frame-for-${t}`"
              @click="pick(t)"
            >
              {{ t === ALL ? __('Todas') : channelName(t)
              }}<span v-if="t !== ALL && own(t)" class="sr-only">
                {{ __('con su propio recorte') }}</span
              ><span
                v-if="t !== ALL && own(t)"
                class="ml-1.5 inline-block size-1.5 rounded-full bg-current align-middle"
                aria-hidden="true"
              />
            </button>
          </div>
        </template>
      </PhotoEditor>
      <p
        v-else
        class="flex flex-1 items-center justify-center px-6 text-center text-sm text-white/80"
        :role="problem ? 'alert' : 'status'"
      >
        {{ problem || __('Abriendo la foto…') }}
      </p>
    </template>
  </MediaViewer>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import MediaViewer from '@/components/ui/MediaViewer.vue'
import PhotoEditor from '@/components/ui/PhotoEditor.vue'
import { openImage } from '@/components/ui/imageFiles'
import {
  bakeEdit,
  croppedRatio,
  isEdited,
  isFullCrop,
  newEdit,
  sameEdit,
  shapeEdit,
} from '@/components/ui/imageEdit'
import { channelName } from '@/composables/socialCalendar'
import {
  ALL,
  COVER,
  SHAPES,
  misfit,
  ratios,
  shapeNeeded,
  shapesFor,
} from '@/composables/socialFrame'

const props = defineProps({
  /** The pictures to frame, in order: media rows; for a cover, [{ media_file, crops }]. */
  queue: { type: Array, required: true },
  /** The chosen networks that publish them. */
  channels: { type: Array, default: () => [] },
  /** The one network, or the cover, this crop is for: the rest of the post stays as it is. */
  only: { type: String, default: '' },
})
const emit = defineEmits(['framed', 'close'])

const PREVIEW_SIDE = 1080
const NAMES = {
  '4:5': __('Vertical'),
  '1:1': __('Cuadrada'),
  '1.91:1': __('Horizontal'),
  '9:16': __('Pantalla completa'),
}

const at = ref(0)
const row = computed(() => props.queue[at.value])
const source = computed(() => row.value.media_file)
const cover = computed(() => props.only === COVER)
const title = computed(() => {
  if (cover.value) return __('Portada del reel')
  const n = props.queue.length
  return n > 1 ? __('Foto {0} de {1}', [at.value + 1, n]) : __('Recortar foto')
})

// Opened once here, and lent to the editor: its shape says which crop to propose.
const picture = shallowRef(null)
const problem = ref('')
const reader = async () => ({ ...picture.value, close: () => {} })
let turn = 0
async function open() {
  const mine = ++turn
  picture.value?.close?.()
  picture.value = null
  problem.value = ''
  try {
    const opened = await openImage(source.value)
    if (mine !== turn) return opened.close?.()
    picture.value = opened
    show(targets.value[0])
  } catch {
    if (mine === turn)
      problem.value = __('No se pudo abrir esta foto. Súbela otra vez en JPG.')
  }
}
onBeforeUnmount(() => {
  turn++
  picture.value?.close?.()
})

const targets = computed(() => {
  if (props.only) return [props.only]
  return props.channels.length > 1 ? [ALL, ...props.channels] : [ALL]
})
const target = ref(ALL)
// What was changed on this visit, by target; what is not here is as the post has it.
const edits = ref({})
const now = shallowRef(newEdit())
const start = shallowRef(newEdit())

const size = () => [picture.value.width, picture.value.height]
const fromCrop = (crop) =>
  crop && {
    ...newEdit(),
    turns: crop.turns || 0,
    tilt: crop.tilt || 0,
    crop: { x: crop.x, y: crop.y, w: crop.w, h: crop.h },
    ratio: SHAPES[crop.shape] || 0,
  }
const kept = (t) => edits.value[t] || fromCrop(row.value.crops?.[t])
const forAll = () => (cover.value ? null : kept(ALL))
const home = computed(() =>
  target.value !== ALL && forAll() ? forAll() : newEdit(),
)
/** The network has a crop of its own, other than everybody's. */
const own = (t) => {
  const edit = t === target.value ? now.value : kept(t)
  return Boolean(edit) && !sameEdit(edit, forAll() || newEdit())
}

/** Where a target opens: its crop, everybody's, or the shape its networks need. */
function opening(t) {
  const found = kept(t) || forAll()
  if (found && !why(t, found)) return found
  const [width, height] = size()
  const shape = cover.value
    ? '9:16'
    : shapeNeeded(affected(t), croppedRatio(width, height, newEdit()))
  return shape
    ? shapeEdit(newEdit(), SHAPES[shape], width, height)
    : found || newEdit()
}
// A crop for all reaches the networks that have none of their own.
const affected = (t) =>
  t === ALL ? props.channels.filter((c) => !kept(c)) : [t]

function pick(t) {
  if (t === target.value) return
  if (!sameEdit(now.value, kept(target.value) || forAll() || newEdit()))
    edits.value = { ...edits.value, [target.value]: now.value }
  show(t)
}
function show(t) {
  target.value = t
  start.value = opening(t)
  now.value = start.value
}

const shapes = computed(() => {
  const list = cover.value
    ? ['9:16']
    : shapesFor(target.value === ALL ? props.channels : [target.value])
  const named = list.map((key) => ({
    key,
    ratio: SHAPES[key],
    label: NAMES[key],
  }))
  return cover.value
    ? named
    : [{ key: 'free', ratio: 0, label: __('Libre') }, ...named]
})

/** Why a network would refuse this crop, or ''. A hand-drawn edge stays just inside the limit: a pixel over is refused. */
function why(t, edit) {
  if (!picture.value || t === COVER) return ''
  const ratio = croppedRatio(...size(), edit)
  const drawn = !isFullCrop(edit.crop) && !shapeOf(edit)
  for (const channel of affected(t)) {
    const no = misfit(channel, ratio, drawn ? -0.002 : undefined)
    if (no)
      return no === 'alta'
        ? __('{0} no la publica tan alta: elige una forma.', [
            channelName(channel),
          ])
        : __('{0} no la publica tan ancha: elige una forma.', [
            channelName(channel),
          ])
  }
  return ''
}
const blocked = computed(() => why(target.value, now.value))

/** The named shape a crop keeps, or '' for one drawn by hand. */
function shapeOf(edit) {
  const ratio = croppedRatio(...size(), edit)
  const named = Object.keys(SHAPES).find(
    (key) => Math.abs((edit.ratio || 0) - SHAPES[key]) < 1e-3,
  )
  return named && Math.abs(ratio / SHAPES[named] - 1) < 0.01 ? named : ''
}

const saving = ref(false)
async function save() {
  if (saving.value) return
  saving.value = true
  try {
    // A picture opened on a proposed crop takes it as it stands.
    edits.value = { ...edits.value, [target.value]: now.value }
    const crops = { ...row.value.crops }
    for (const t of Object.keys(edits.value)) {
      const edit = edits.value[t]
      if (t !== COVER && sameEdit(edit, (t !== ALL && forAll()) || newEdit()))
        delete crops[t]
      else crops[t] = await cropOf(edit)
    }
    emit('framed', { row: row.value, crops })
    edits.value = {}
    if (at.value < props.queue.length - 1) at.value += 1
    else emit('close')
  } catch {
    problem.value = __('No se pudo recortar esta foto. Súbela otra vez en JPG.')
    picture.value = null
  } finally {
    saving.value = false
  }
}

async function cropOf(edit) {
  const { turns, tilt, crop } = edit
  const [width, height] = size()
  const numbers = { shape: shapeOf(edit), turns, tilt, ...crop }
  if (cover.value) numbers.source = source.value
  else if (!isEdited(edit)) return numbers
  const blob = await bakeEdit(picture.value.source, width, height, edit, {
    maxSide: PREVIEW_SIDE,
  })
  const preview = URL.createObjectURL(blob)
  ratios[preview] = croppedRatio(width, height, edit)
  return { ...numbers, preview }
}

watch(at, open, { immediate: true })
</script>
