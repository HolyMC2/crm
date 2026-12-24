<!--
  NetworkOptionsSheet — «Más opciones» of a post. Everything it changes is on the composer's
  form at the tap; the composer's own buttons save it.
-->
<template>
  <BottomSheet
    :open="open"
    :title="__('Más opciones')"
    @update:open="$emit('update:open', $event)"
  >
    <div class="space-y-3" data-testid="options-sheet">
      <div
        v-if="groups.story || groups.carousel"
        class="rounded-7 bg-surface-gray-1"
      >
        <div v-if="groups.story" class="px-4 py-3">
          <p :id="storyId" class="text-base text-ink-gray-9">
            {{ __('En la historia') }}
          </p>
          <div
            role="radiogroup"
            :aria-labelledby="storyId"
            class="-mx-1 mt-1 flex gap-1 overflow-x-auto p-1"
          >
            <button
              v-for="(m, i) in form.media"
              :key="i"
              type="button"
              role="radio"
              :aria-checked="String(m === story)"
              :aria-label="
                isVideo(m) ? __('El video') : __('Foto {0}', [i + 1])
              "
              class="press relative h-24 w-14 flex-none overflow-hidden rounded-5 bg-surface-gray-4"
              :class="
                m === story &&
                'outline outline-[3px] outline-offset-1 outline-[var(--muelle-accent)]'
              "
              :data-testid="`story-${i}`"
              @click="tellWith(m)"
            >
              <video
                v-if="isVideo(m) && sourceOf(m)"
                :src="`${sourceOf(m)}#t=${m.cover_second || 0.1}`"
                class="size-full object-cover"
                muted
                playsinline
                preload="metadata"
                tabindex="-1"
              />
              <img
                v-else-if="sourceOf(m)"
                :src="sourceOf(m)"
                alt=""
                class="size-full object-cover"
              />
              <span
                v-if="isVideo(m)"
                class="absolute bottom-1 left-1 flex size-6 items-center justify-center rounded-full bg-black/60 text-white"
              >
                <span class="lucide-video size-3.5" aria-hidden="true" />
              </span>
              <span
                v-if="m === story"
                class="absolute right-1 top-1 flex size-6 items-center justify-center rounded-full bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]"
              >
                <span class="lucide-check size-4" aria-hidden="true" />
              </span>
            </button>
          </div>
          <p
            v-for="line in storyNotes"
            :key="line.text"
            role="status"
            class="mt-1.5 text-sm"
            :class="line.bad ? 'text-ink-red-7' : 'text-ink-gray-7'"
          >
            {{ line.text }}
          </p>
        </div>
        <Switch
          v-if="groups.carousel"
          class="px-4 py-1.5"
          :label="__('El video también en el carrusel de Instagram')"
          :model-value="Boolean(video.in_carousel)"
          data-testid="in-carousel"
          @update:model-value="
            (on) => patch(video, { in_carousel: on ? 1 : 0 })
          "
        />
      </div>

      <div
        v-if="groups.place"
        class="flex items-center gap-1 rounded-7 bg-surface-gray-1 py-1.5 pl-4 pr-2"
      >
        <Switch
          v-if="place.name"
          class="min-w-0 flex-1"
          :label="__('Ubicación')"
          :description="place.name"
          :model-value="options.place"
          data-testid="use-place"
          @update:model-value="(on) => $emit('change', { place: on })"
        />
        <button
          v-if="place.can_set"
          type="button"
          :class="
            place.name
              ? 'press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7'
              : 'state-layer flex min-h-11 flex-1 items-center gap-3 rounded-5 text-left text-base text-ink-gray-9'
          "
          :aria-label="place.name ? __('Cambiar la ubicación') : undefined"
          :title="place.name ? __('Cambiar la ubicación') : undefined"
          data-testid="choose-place"
          @click="choosing = true"
        >
          <span
            :class="place.name ? 'lucide-pencil' : 'lucide-map-pin'"
            class="size-5"
            aria-hidden="true"
          />
          <template v-if="!place.name">{{
            __('Poner la ubicación de la sucursal')
          }}</template>
        </button>
      </div>

      <template v-if="groups.people">
        <div class="rounded-7 bg-surface-gray-1 p-3">
          <div
            v-if="options.collaborators.length"
            class="flex flex-wrap gap-x-2"
          >
            <button
              v-for="name in options.collaborators"
              :key="name"
              type="button"
              :class="chipClass(false)"
              :aria-label="__('Quitar a @{0}', [name])"
              :data-testid="`person-${name}`"
              @click="invite(options.collaborators.filter((n) => n !== name))"
            >
              @{{ name }}
              <span class="lucide-x size-3.5" aria-hidden="true" />
            </button>
          </div>
          <form
            v-if="options.collaborators.length < MAX_COLLABORATORS"
            class="flex items-start gap-2"
            @submit.prevent="add"
          >
            <Field
              v-model="account"
              class="min-w-0 flex-1"
              :label="__('Colaborador en Instagram')"
              placeholder="@cuenta"
              autocapitalize="none"
              autocorrect="off"
              spellcheck="false"
              data-enter-keeps
              :error="wrong"
              data-testid="person"
            />
            <Button
              type="submit"
              size="lg"
              class="mt-1.5 min-h-11 sm:mt-1"
              :label="__('Invitar')"
              :disabled="!account.trim()"
              data-testid="invite"
            />
          </form>
        </div>

        <div class="space-y-2 rounded-7 bg-surface-gray-1 p-3">
          <Segmented
            :model-value="options.addon"
            :options="[
              { value: '', label: __('Sin encuesta') },
              { value: POLL, label: __('Encuesta') },
              { value: QUESTION, label: __('Pregunta') },
            ]"
            :label="__('Encuesta o pregunta en Instagram')"
            @update:model-value="(addon) => $emit('change', { addon })"
          />
          <template v-if="options.addon">
            <p
              class="line-clamp-3 px-1 text-base"
              :class="question ? 'text-ink-gray-9' : 'text-ink-red-7'"
              :role="question ? undefined : 'alert'"
              data-testid="question"
            >
              {{
                question || __('Escribe el texto de Instagram: es la pregunta.')
              }}
            </p>
            <template v-if="options.addon === POLL">
              <Field
                v-for="(choice, i) in choices"
                :key="i"
                :model-value="choice"
                :label="__('Opción {0}', [i + 1])"
                :maxlength="MAX_CHOICE"
                :data-testid="`choice-${i}`"
                @update:model-value="(text) => write(i, text)"
              />
            </template>
          </template>
        </div>
      </template>
    </div>
    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-12"
        :label="__('Listo')"
        @click="$emit('update:open', false)"
      />
    </template>
    <PlaceSheet
      v-if="choosing || chosenOnce"
      v-model:open="choosing"
      :shop="form.shop"
      :current="place.name"
      @chosen="onPlace"
    />
  </BottomSheet>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, useId, watch } from 'vue'
import {
  BottomSheet,
  Button,
  Field,
  Segmented,
  Switch,
  chipClass,
} from '@/components/ui'
import { channelName } from '@/composables/socialCalendar'
import {
  MAX_CHOICE,
  MAX_CHOICES,
  MAX_COLLABORATORS,
  POLL,
  QUESTION,
  accountOf,
  questionOf,
} from '@/composables/postOptions'
import { STORIES, isVideo, piecesOf, videos } from '@/composables/socialVideo'

const PlaceSheet = defineAsyncComponent(() => import('./PlaceSheet.vue'))

const props = defineProps({
  open: { type: Boolean, default: false },
  form: { type: Object, required: true },
  /** { place, collaborators, addon, poll } */
  options: { type: Object, required: true },
  /** Which of them the chosen networks take. */
  groups: { type: Object, required: true },
  /** The branch's place: { name, can_set }. */
  place: { type: Object, required: true },
})
const emit = defineEmits(['update:open', 'change', 'media', 'place'])

const storyId = useId()
const video = computed(() => props.form.media.find(isVideo) || {})
const stories = computed(() =>
  props.form.channels.filter((c) => STORIES.includes(c)),
)
const story = computed(() => piecesOf(stories.value[0], props.form.media)[0])
const sourceOf = (m) => videos[m.video]?.preview || m.media_file

/** Why a story does not take the video: an obstacle when it was chosen, the reason for the photo when it was not. */
const storyNotes = computed(() => {
  const networks = videos[video.value.video]?.networks || {}
  const no = stories.value.filter((c) => networks[c])
  const alike = new Set(stories.value.map((c) => networks[c])).size === 1
  return (alike ? no.slice(0, 1) : no).map((channel) => ({
    bad: isVideo(piecesOf(channel, props.form.media)[0]),
    text: alike
      ? __('El video no cabe en la historia. {0}', [networks[channel]])
      : __('{0} no admite el video. {1}', [
          channelName(channel),
          networks[channel],
        ]),
  }))
})

const patch = (row, values) =>
  emit(
    'media',
    props.form.media.map((m) => (m === row ? { ...m, ...values } : m)),
  )
const tellWith = (row) =>
  emit(
    'media',
    props.form.media.map((m) => ({ ...m, to_story: m === row ? 1 : 0 })),
  )

const choosing = ref(false)
const chosenOnce = ref(false)
watch(choosing, (on) => (chosenOnce.value ||= on))
function onPlace(next) {
  emit('place', next)
  if (next.name) emit('change', { place: true })
}

const account = ref('')
const wrong = ref('')
watch(account, () => (wrong.value = ''))
const invite = (collaborators) => emit('change', { collaborators })
function add() {
  const name = accountOf(account.value)
  if (!name) {
    wrong.value = __('Así no se escribe una cuenta de Instagram.')
    return
  }
  account.value = ''
  invite([...new Set([...props.options.collaborators, name])])
}

const question = computed(() => questionOf(props.form))
// One empty field after the ones written, up to what a poll takes.
const written = ref([...props.options.poll])
const choices = computed(() => {
  const count = Math.min(MAX_CHOICES, Math.max(2, written.value.length + 1))
  return Array.from({ length: count }, (_, i) => written.value[i] || '')
})
function write(i, text) {
  const next = [...choices.value]
  next[i] = text.slice(0, MAX_CHOICE)
  while (next.length && !next.at(-1)) next.pop()
  written.value = next
  emit('change', { poll: next.map((t) => t.trim()).filter(Boolean) })
}
// Another post, or this one read again: what is written here no longer is what it has.
watch(
  () => props.options.poll,
  (poll) => {
    const mine = written.value.map((t) => t.trim()).filter(Boolean)
    if (poll.join('\n') !== mine.join('\n')) written.value = [...poll]
  },
)
</script>
