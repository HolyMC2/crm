<!--
  MusicPanel — «Música» in the composer. The ways to give a post music:
  · a song Meta clears for businesses (its Sound Collection: the most used, or a search);
  · a song of the shop's own (Social Music Track, with where its permission comes from).
    Either one opens in SongCutter, and the server renders the video with that part for
    the post's Reel channels and its Instagram story; the feed keeps its picture;
  · a chart hit, which Meta gives no business through its API: «La publico a mano con
    música de la app» marks the post to be published by a person in the app.
  A new song is uploaded here with its rights line. Emits `changed` / `manual`.
-->
<template>
  <section class="mb-4" data-testid="music-panel">
    <h3 class="mb-1.5 text-[0.75rem] font-semibold text-ink-gray-7">
      {{ __('Música') }}
    </h3>
    <p
      v-if="trackName || reel"
      class="mb-2 flex flex-wrap items-center gap-2 text-[0.78125rem] text-ink-gray-8"
    >
      <span class="lucide-music size-4 text-ink-gray-6" aria-hidden="true" />
      <span class="min-w-0 flex-1">
        {{
          trackName ? __('Reel con «{0}»', [trackName]) : __('Reel sin música')
        }}
      </span>
      <button
        v-if="editable"
        type="button"
        class="press min-h-9 rounded-6 px-2.5 text-[0.75rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
        :disabled="busy"
        @click="remove"
      >
        {{ __('Quitar reel') }}
      </button>
    </p>
    <template v-if="editable">
      <p v-if="loading" class="text-[0.75rem] text-ink-gray-5">
        {{ __('Cargando canciones…') }}
      </p>
      <template v-else>
        <Segmented
          v-model="view"
          class="mb-2"
          :options="[
            { value: 'meta', label: __('De Meta') },
            { value: 'shop', label: __('De la tienda') },
          ]"
          :label="__('De dónde es la canción')"
        />
        <template v-if="view === 'meta' && connected">
          <input
            v-model="query"
            type="search"
            class="mb-2 h-10 w-full rounded-6 bg-surface-gray-2 px-3 text-[0.8125rem]"
            :placeholder="__('Buscar canción o ritmo')"
            :aria-label="__('Buscar canción o ritmo')"
            data-testid="song-search"
          />
          <p
            v-if="query.trim()"
            class="mb-2 text-[0.75rem] text-ink-gray-6"
            data-testid="no-hits"
          >
            {{
              __(
                'Son las canciones que Meta deja usar a negocios; los éxitos de moda no están.',
              )
            }}
          </p>
        </template>
        <p
          v-if="notice"
          class="mb-2 text-[0.75rem] text-ink-gray-6"
          role="status"
        >
          {{ notice }}
          <button
            v-if="metaError"
            type="button"
            class="press min-h-9 rounded-6 px-2 font-semibold text-ink-gray-8"
            @click="searchMeta"
          >
            {{ __('Reintentar') }}
          </button>
        </p>
        <ul
          v-if="rows.length"
          class="mb-2 max-h-72 divide-y divide-outline-gray-1 overflow-y-auto rounded-7 border border-outline-gray-2"
          :class="searching && 'opacity-60'"
          :aria-label="
            view === 'meta'
              ? __('Canciones de Meta')
              : __('Canciones de la tienda')
          "
        >
          <li
            v-for="s in rows"
            :key="s.key"
            class="flex items-center gap-1 pr-1.5"
            :class="
              picked === s.key &&
              'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
            "
          >
            <button
              type="button"
              class="state-layer flex min-h-14 min-w-0 flex-1 items-center gap-2.5 px-2.5 py-1.5 text-left"
              :aria-pressed="String(picked === s.key)"
              :disabled="Boolean(opening)"
              @click="pick(s)"
            >
              <img
                v-if="s.cover"
                :src="s.cover"
                alt=""
                loading="lazy"
                class="size-10 flex-none rounded-4 bg-surface-gray-2 object-cover"
              />
              <span
                v-else
                class="flex size-10 flex-none items-center justify-center rounded-4 bg-surface-gray-2"
              >
                <span class="lucide-music size-4" aria-hidden="true" />
              </span>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-[0.8125rem]">{{
                  s.title
                }}</span>
                <span class="block truncate text-[0.75rem] text-ink-gray-7">{{
                  opening === s.key
                    ? __('Preparando la canción…')
                    : [s.sub, songLength(s.seconds)].filter(Boolean).join(' · ')
                }}</span>
              </span>
            </button>
            <button
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full"
              data-testid="hear"
              :aria-label="
                playing === s.key ? __('Pausar') : __('Escuchar {0}', [s.title])
              "
              :title="playing === s.key ? __('Pausar') : __('Escuchar')"
              @click="listen(s)"
            >
              <span
                class="flex size-8 items-center justify-center rounded-full border-2 border-[var(--muelle-on-surface-variant)]"
              >
                <span
                  :class="playing === s.key ? 'lucide-pause' : 'lucide-play'"
                  class="size-3.5"
                  aria-hidden="true"
                />
              </span>
            </button>
          </li>
        </ul>
        <SongCutter
          v-if="song"
          ref="cutter"
          v-model:start="start"
          v-model:length="length"
          class="mb-2"
          :song="song"
          :cover="cover"
          @play="stop"
        />
        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="press min-h-10 rounded-6 bg-surface-gray-10 px-3 text-[0.78125rem] font-semibold text-ink-base disabled:opacity-50"
            :disabled="busy || Boolean(opening) || !canRender"
            data-testid="make-reel"
            @click="makeReel"
          >
            {{
              busy
                ? __('Armando el reel…')
                : song
                  ? __('Hacer reel con este tramo')
                  : __('Hacer reel sin música')
            }}
          </button>
          <button
            v-if="!manual"
            type="button"
            class="press min-h-10 rounded-6 px-3 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
            @click="$emit('manual', true)"
          >
            {{ __('La publico a mano con música de la app') }}
          </button>
          <button
            type="button"
            class="press min-h-10 rounded-6 px-3 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
            @click="adding = !adding"
          >
            {{ __('Subir canción') }}
          </button>
        </div>
        <p v-if="!canRender" class="mt-1 text-[0.6875rem] text-ink-gray-5">
          {{
            __(
              'Este servidor no puede armar reels todavía; publícala a mano con música de la app.',
            )
          }}
        </p>
        <div
          v-if="adding"
          class="mt-2.5 space-y-2 rounded-7 border border-outline-gray-2 p-2.5"
        >
          <label class="block text-[0.75rem] text-ink-gray-7"
            >{{ __('Nombre de la canción') }}
            <input
              v-model="upload.name"
              type="text"
              class="mt-1 h-10 w-full rounded-6 bg-surface-gray-2 px-3 text-[0.8125rem]"
            />
          </label>
          <label class="block text-[0.75rem] text-ink-gray-7"
            >{{ __('De dónde es y con qué permiso se usa') }}
            <input
              v-model="upload.rights"
              type="text"
              class="mt-1 h-10 w-full rounded-6 bg-surface-gray-2 px-3 text-[0.8125rem]"
              :placeholder="
                __(
                  'Ej: licencia comercial de Epidemic Sound; grabada por la tienda',
                )
              "
            />
          </label>
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="press min-h-10 rounded-6 px-3 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
              @click="fileInput?.click()"
            >
              {{
                upload.file ? upload.file.name : __('Elegir archivo de audio')
              }}
            </button>
            <button
              type="button"
              class="press ml-auto min-h-10 rounded-6 bg-surface-gray-10 px-3 text-[0.78125rem] font-semibold text-ink-base disabled:opacity-50"
              :disabled="
                uploading ||
                !upload.file ||
                !upload.name.trim() ||
                !upload.rights.trim()
              "
              @click="save"
            >
              {{ uploading ? __('Subiendo…') : __('Guardar canción') }}
            </button>
          </div>
          <p class="text-[0.6875rem] text-ink-gray-5">
            {{
              __(
                'Solo música que la tienda puede usar en redes. Una canción comercial sin licencia puede hacer que Meta silencie o quite el post.',
              )
            }}
          </p>
          <input
            ref="fileInput"
            type="file"
            accept="audio/*"
            class="hidden"
            @change="onFile"
          />
        </div>
      </template>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { call, toast, FileUploadHandler } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { Segmented } from '@/components/ui'
import SongCutter from '@/components/doco/social/composer/SongCutter.vue'
import { songLength } from '@/composables/socialDaily'
import { USUAL, strongStarts } from '@/composables/songPart'

const props = defineProps({
  postName: { type: String, required: true },
  shop: { type: String, default: '' },
  trackName: { type: String, default: '' },
  reel: { type: Boolean, default: false },
  manual: { type: Boolean, default: false },
  editable: { type: Boolean, default: true },
})
const emit = defineEmits(['changed', 'manual'])

const tracks = ref([])
const canRender = ref(true)
const loading = ref(false)
const busy = ref(false)
const view = ref('meta')
const connected = ref(false)
const metaSongs = ref([])
const metaError = ref('')
const query = ref('')
const searching = ref(false)
const picked = ref('') // the row's key
const opening = ref('')
const song = ref(null) // the picked one, ready to cut
const cover = ref('')
const start = ref(0)
const length = ref(USUAL)
const cutter = ref(null)
const playing = ref('')
const adding = ref(false)
const uploading = ref(false)
const fileInput = ref(null)
const upload = ref({ name: '', rights: '', file: null })
let audio = null

const rows = computed(() =>
  view.value === 'meta'
    ? metaSongs.value.map((s) => ({
        key: `meta:${s.id}`,
        ask: { audio_id: s.id },
        title: s.title,
        sub: s.artist,
        cover: s.cover,
        seconds: s.seconds,
        audio: s.preview,
      }))
    : tracks.value.map((t) => ({
        key: t.name,
        ask: { track: t.name },
        title: t.track_name,
        sub: t.artist || t.rights,
        seconds: t.duration,
        audio: t.audio,
      })),
)
const notice = computed(() => {
  if (view.value === 'shop')
    return tracks.value.length
      ? ''
      : __('La tienda aún no tiene canciones propias. Sube una con permiso.')
  if (metaError.value) return metaError.value
  if (!connected.value)
    return __(
      'Conecta Instagram en los ajustes de Redes para usar la música de Meta.',
    )
  return searching.value || metaSongs.value.length
    ? ''
    : __('Ninguna canción con esas palabras. Prueba con un ritmo o un ánimo.')
})

let asked = 0
async function searchMeta() {
  const mine = ++asked
  searching.value = true
  metaError.value = ''
  try {
    const r = await call('doco_marketing.api.social_taller.meta_songs', {
      shop: props.shop || undefined,
      q: query.value.trim() || undefined,
    })
    if (mine !== asked) return
    connected.value = Boolean(r?.connected)
    metaSongs.value = r?.songs || []
  } catch (e) {
    if (mine !== asked) return
    metaError.value = errorText(e, __('Meta no respondió.'))
  } finally {
    if (mine === asked) searching.value = false
  }
}
let typing = null
watch(query, () => {
  clearTimeout(typing)
  typing = setTimeout(searchMeta, 250)
})

async function pick(row) {
  stop()
  cutter.value?.stop()
  if (picked.value === row.key) {
    picked.value = ''
    song.value = null
    return
  }
  opening.value = row.key
  try {
    song.value = await call('doco_marketing.api.social_taller.open_song', {
      shop: props.shop,
      ...row.ask,
    })
    picked.value = row.key
    cover.value = row.cover || ''
    start.value = strongStarts(song.value, length.value)[0] ?? 0
  } catch (e) {
    toast.error(errorText(e, __('No se pudo abrir la canción.')))
  } finally {
    opening.value = ''
  }
}

async function load() {
  loading.value = true
  await Promise.all([loadShop(), searchMeta()])
  if (!connected.value && !metaError.value) view.value = 'shop'
  loading.value = false
}
async function loadShop() {
  try {
    const r = await call('doco_marketing.api.social_taller.music_tracks', {
      shop: props.shop || undefined,
    })
    tracks.value = r?.tracks || []
    canRender.value = r?.can_render !== false
  } catch (e) {
    toast.error(errorText(e, __('No se pudieron cargar las canciones.')))
  }
}
onMounted(() => props.editable && load())

function stop() {
  audio?.pause()
  audio = null
  playing.value = ''
}
onBeforeUnmount(() => {
  clearTimeout(typing)
  stop()
})
function listen(row) {
  if (playing.value === row.key) return stop()
  stop()
  cutter.value?.stop()
  audio = new Audio(row.audio)
  audio.addEventListener('ended', stop)
  audio.play().catch(stop)
  playing.value = row.key
}

async function makeReel() {
  busy.value = true
  stop()
  cutter.value?.stop()
  try {
    const r = await call('doco_marketing.api.social_taller.make_reel', {
      post: props.postName,
      track: song.value?.name,
      start: song.value ? start.value : undefined,
      seconds: song.value ? length.value : undefined,
    })
    toast.success(
      song.value && r?.channels?.some((c) => c.endsWith('Story'))
        ? __('Listo: el reel y la historia llevan la canción')
        : __('Reel listo'),
    )
    emit('changed')
  } catch (e) {
    toast.error(errorText(e, __('No se pudo armar el reel.')))
  } finally {
    busy.value = false
  }
}

async function remove() {
  busy.value = true
  try {
    await call('doco_marketing.api.social_taller.remove_reel', {
      post: props.postName,
    })
    toast.success(__('Reel quitado'))
    emit('changed')
  } catch (e) {
    toast.error(errorText(e, __('No se pudo quitar el reel.')))
  } finally {
    busy.value = false
  }
}

function onFile(e) {
  const file = e.target.files?.[0]
  e.target.value = ''
  if (!file) return
  if (!file.type.startsWith('audio/')) {
    toast.error(__('Elige un archivo de audio (mp3, m4a, wav).'))
    return
  }
  upload.value.file = file
  if (!upload.value.name.trim())
    upload.value.name = file.name.replace(/\.[^.]+$/, '')
}

async function save() {
  uploading.value = true
  try {
    const up = await new FileUploadHandler().upload(upload.value.file, {
      private: false,
    })
    const r = await call('doco_marketing.api.social_taller.add_music_track', {
      track_name: upload.value.name.trim(),
      audio: up.file_url,
      rights: upload.value.rights.trim(),
      shop: props.shop || undefined,
    })
    toast.success(__('Canción guardada'))
    upload.value = { name: '', rights: '', file: null }
    adding.value = false
    await loadShop()
    view.value = 'shop'
    const mine = rows.value.find((s) => s.key === r?.name)
    if (mine) await pick(mine)
  } catch (e) {
    toast.error(errorText(e, __('No se pudo guardar la canción.')))
  } finally {
    uploading.value = false
  }
}
</script>
