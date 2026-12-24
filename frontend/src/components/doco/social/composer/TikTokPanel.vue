<!--
  TikTokPanel — «Mandar a TikTok» in the composer. The post's video or photos go to the
  drafts of its branch's TikTok; a person adds the music there and publishes. The panel
  is the state of the last send: what would go, on its way, the steps left in TikTok's
  app, published with its link, or why not. A shop with the drafts off sees nothing.
-->
<template>
  <section
    v-if="info?.available"
    class="mb-4 rounded-7 bg-surface-gray-1 p-3"
    data-testid="tiktok-panel"
  >
    <h3
      class="flex min-h-7 items-center gap-2 text-[0.8125rem] font-semibold text-ink-gray-9"
    >
      <TikTokIcon class="size-4 flex-none" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate">{{
        info.account?.title || 'TikTok'
      }}</span>
      <StatusChip v-if="chip" v-bind="chip" role="status" />
    </h3>

    <template v-if="!info.account?.can_draft">
      <p class="mt-1.5 text-[0.78125rem] text-ink-gray-8">
        {{ missing }}
      </p>
      <Button
        v-if="info.can_connect"
        class="mt-2 min-h-11 sm:min-h-0"
        :label="__('Abrir Canales')"
        :href="info.connect_at"
        data-testid="tiktok-connect"
      />
    </template>

    <template v-else>
      <ol
        v-if="state === 'inbox'"
        class="mt-1.5 space-y-1 text-[0.78125rem] text-ink-gray-8"
        data-testid="tiktok-steps"
      >
        <li
          v-for="(step, n) in steps"
          :key="step.text"
          class="flex min-h-11 items-center gap-2 sm:min-h-9"
        >
          <span
            class="num flex size-6 flex-none items-center justify-center rounded-full bg-surface-gray-3 text-xs"
            aria-hidden="true"
            >{{ n + 1 }}</span
          >
          <span class="min-w-0 flex-1">{{ step.text }}</span>
          <Button
            v-if="step.act"
            class="min-h-11 sm:min-h-0"
            :icon-left="step.icon"
            :label="step.label"
            :aria-expanded="step.id === 'songs' ? String(listening) : undefined"
            :data-testid="`tiktok-${step.id}`"
            @click="step.act"
          />
        </li>
      </ol>
      <p
        v-else-if="state === 'failed'"
        role="alert"
        class="mt-1.5 text-[0.78125rem] text-ink-gray-8"
        data-testid="tiktok-why"
      >
        {{ info.draft.why }}
      </p>
      <ul
        v-if="notes.length"
        class="mt-1.5 space-y-1 text-[0.78125rem] text-ink-gray-8"
        data-testid="tiktok-notes"
      >
        <li v-for="note in notes" :key="note.text" class="flex gap-2">
          <span
            :class="note.icon"
            class="mt-0.5 size-4 flex-none"
            aria-hidden="true"
          />
          {{ note.text }}
        </li>
      </ul>

      <div class="mt-2 flex flex-wrap items-center gap-2">
        <Button
          v-if="state === 'posted' && info.draft.link"
          class="min-h-11 sm:min-h-0"
          icon-left="lucide-external-link"
          :label="__('Ver en TikTok')"
          :href="info.draft.link"
        />
        <Button
          v-if="!moving"
          class="min-h-11 sm:min-h-0"
          :variant="['inbox', 'posted'].includes(state) ? 'ghost' : 'subtle'"
          :label="again ? __('Mandar otra vez') : __('Mandar a TikTok')"
          :loading="sending"
          :disabled="Boolean(stop)"
          data-testid="tiktok-send"
          @click="send"
        />
        <Button
          v-if="info.songs && !['inbox', 'posted'].includes(state)"
          class="min-h-11 sm:min-h-0"
          variant="ghost"
          icon-left="lucide-headphones"
          :label="__('Canciones de moda')"
          :aria-expanded="String(listening)"
          data-testid="tiktok-songs"
          @click="toggleSongs"
        />
      </div>
      <p
        v-if="stop && !moving"
        class="mt-1.5 text-[0.75rem] text-ink-gray-7"
        data-testid="tiktok-stop"
      >
        {{ stop }}
      </p>
      <TikTokSongs v-if="listening" class="mt-2" :shop="shop" />
    </template>
  </section>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  ref,
  watch,
} from 'vue'
import { call, toast } from 'frappe-ui'
import { Button, StatusChip } from '@/components/ui'
import TikTokIcon from '@/components/Icons/TikTokIcon.vue'
import { copyText } from '@/documentos/tools'
import { errorText } from '@/utils/errorText'

const TikTokSongs = defineAsyncComponent(() => import('./TikTokSongs.vue'))

const props = defineProps({
  postName: { type: String, required: true },
  shop: { type: String, default: '' },
  /** The composer's rows and text, to tell a change that is not saved yet. */
  media: { type: Array, default: () => [] },
  caption: { type: String, default: '' },
})

const SERVICE = 'doco_marketing.api.tiktok.'
const MOVING = ['queued', 'sending', 'processing']
const info = ref(null)
const sending = ref(false)
const listening = ref(false)

const state = computed(() => info.value?.draft?.state || '')
const moving = computed(() => MOVING.includes(state.value))
const again = computed(() =>
  ['inbox', 'posted', 'failed'].includes(state.value),
)

const chip = computed(
  () =>
    ({
      queued: { label: __('Enviando…'), tone: 'info' },
      sending: { label: __('Enviando…'), tone: 'info' },
      processing: { label: __('TikTok la prepara…'), tone: 'info' },
      inbox: { label: __('Falta publicarla'), tone: 'warning' },
      posted: { label: __('Publicada'), tone: 'success' },
      failed: { label: __('No se mandó'), tone: 'danger' },
    })[state.value],
)

const missing = computed(() => {
  const what = info.value.account?.connected
    ? __('Falta el permiso de dejar borradores en esta cuenta.')
    : __('Esta sucursal no tiene TikTok conectado.')
  return info.value.can_connect
    ? what
    : `${what} ${__('Pídeselo a un responsable de marketing.')}`
})

// Each step carries what helps with it: the text to paste, the songs to choose from.
const steps = computed(() => [
  { text: __('Abre el aviso en la bandeja de TikTok') },
  ...(info.value.kind === 'video'
    ? [
        {
          text: __('Pega el texto'),
          ...(props.caption && {
            id: 'copy',
            icon: 'lucide-copy',
            label: __('Copiar'),
            act: copyCaption,
          }),
        },
      ]
    : []),
  {
    text: __('Ponle una canción'),
    ...(info.value.songs && {
      id: 'songs',
      icon: 'lucide-headphones',
      label: __('De moda'),
      act: toggleSongs,
    }),
  },
  { text: __('Publícala') },
])

const notes = computed(() => {
  if (moving.value || ['inbox', 'posted'].includes(state.value)) return []
  const out = []
  if (info.value.silent)
    out.push({
      icon: 'lucide-volume-x',
      text: __(
        'Va sin sonido: su canción solo se permite en Facebook e Instagram.',
      ),
    })
  if (info.value.branded)
    out.push({
      icon: 'lucide-triangle-alert',
      text: __(
        'Lleva el nombre de la tienda y TikTok puede quitar videos con marca.',
      ),
    })
  return out
})

// What TikTok would get is what the server has: the panel never sends one thing and shows another.
const unsaved = computed(() => {
  const files = (video) =>
    props.media
      .filter((m) => (m.media_type === 'Video') === video)
      .map((m) => m.video || m.media_file)
  const videos = files(true)
  const shown = videos.length ? videos.slice(0, 1) : files(false)
  return (
    shown.join() !== info.value.media.join() ||
    (info.value.kind === 'photos' &&
      props.caption.trim() !== info.value.caption)
  )
})
const stop = computed(() =>
  unsaved.value
    ? __('Guarda la publicación para mandarla como la ves.')
    : info.value.problem,
)

let timer = null
let asked = 0
let looks = 0
function later() {
  clearTimeout(timer)
  if (moving.value) timer = setTimeout(load, looks++ < 30 ? 4000 : 20000)
}
async function load(method = 'draft') {
  const mine = ++asked
  try {
    const found = await call(
      SERVICE + (typeof method === 'string' ? method : 'draft'),
      {
        post: props.postName,
      },
    )
    if (mine === asked) info.value = found
  } catch {
    // The composer works without this panel: a read that failed leaves it as it was.
    if (mine !== asked) return
  }
  later()
}

async function open() {
  looks = 0
  await load()
  const followed =
    ['processing', 'inbox'].includes(state.value) ||
    (state.value === 'posted' && !info.value.draft.link)
  if (!followed) return
  await load('check_draft')
  clearTimeout(timer)
  timer = setTimeout(load, 4000)
}

async function send() {
  sending.value = true
  try {
    asked++
    info.value = await call(SERVICE + 'send_draft', { post: props.postName })
    looks = 0
    later()
  } catch (e) {
    toast.error(errorText(e, __('No se pudo mandar a TikTok.')))
  } finally {
    sending.value = false
  }
}

function toggleSongs() {
  listening.value = !listening.value
}

async function copyCaption() {
  if (await copyText(props.caption)) toast.success(__('Texto copiado'))
}

// Canales opens apart, so that what is written here stays: coming back shows the permission just given.
function back() {
  if (info.value?.available && !info.value.account?.can_draft) load()
}
window.addEventListener('focus', back)

watch(
  () => [props.postName, props.media.map((m) => m.media_file).join()],
  (now, before) => {
    if (now[0] !== before?.[0]) {
      info.value = null
      listening.value = false
    }
    open()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  asked++
  clearTimeout(timer)
  window.removeEventListener('focus', back)
})
</script>
