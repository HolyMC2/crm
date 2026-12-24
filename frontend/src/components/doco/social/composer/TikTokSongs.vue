<!--
  TikTokSongs — what people use on TikTok this week, in the shop's country or everywhere.
  To listen and to look for by name in TikTok's editor: its library is licensed for TikTok
  only, so no song from here goes into a video.
-->
<template>
  <div data-testid="tiktok-song-list">
    <Segmented
      v-if="country"
      v-model="place"
      class="mb-2"
      :options="[
        { value: 'country', label: country },
        { value: 'world', label: __('Mundo') },
      ]"
      :label="__('Dónde están de moda')"
    />
    <p class="mb-1.5 text-[0.75rem] text-ink-gray-7">
      {{
        __('Solo para TikTok. Búscala por su nombre al terminar el borrador.')
      }}
    </p>
    <p v-if="note" class="text-[0.78125rem] text-ink-gray-8" role="status">
      {{ note }}
      <button
        v-if="problem"
        type="button"
        class="press min-h-9 rounded-6 px-2 font-semibold text-ink-gray-8"
        @click="load"
      >
        {{ __('Reintentar') }}
      </button>
    </p>
    <ol
      v-else
      class="max-h-72 divide-y divide-outline-gray-1 overflow-y-auto rounded-7 bg-surface-base"
      :aria-label="__('Canciones de moda')"
    >
      <li
        v-for="(s, n) in songs"
        :key="s.id"
        class="flex min-h-14 items-center gap-2 py-1 pl-2.5 pr-1"
      >
        <span
          class="num w-6 flex-none text-right text-[0.75rem] text-ink-gray-7"
          >{{ n + 1 }}</span
        >
        <img
          v-if="s.cover"
          :src="s.cover"
          alt=""
          loading="lazy"
          referrerpolicy="no-referrer"
          class="size-10 flex-none rounded-4 bg-surface-gray-2 object-cover max-[359px]:hidden"
          @error="s.cover = ''"
        />
        <span class="min-w-0 flex-1">
          <span class="line-clamp-2 text-[0.8125rem] text-ink-gray-9">{{
            s.title
          }}</span>
          <span class="block truncate text-[0.75rem] text-ink-gray-7">{{
            s.artist
          }}</span>
        </span>
        <button
          v-if="s.preview"
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
          :aria-label="
            playing === s.id ? __('Pausar') : __('Escuchar {0}', [s.title])
          "
          :title="playing === s.id ? __('Pausar') : __('Escuchar')"
          data-testid="tiktok-hear"
          @click="listen(s)"
        >
          <span
            :class="playing === s.id ? 'lucide-pause' : 'lucide-play'"
            class="size-4"
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
          :aria-label="__('Copiar {0}', [s.title])"
          :title="__('Copiar nombre')"
          data-testid="tiktok-copy-song"
          @click="copy(s)"
        >
          <span class="lucide-copy size-4" aria-hidden="true" />
        </button>
      </li>
    </ol>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { Segmented } from '@/components/ui'
import { copyText } from '@/documentos/tools'
import { errorText } from '@/utils/errorText'

const props = defineProps({ shop: { type: String, default: '' } })

const place = ref('country')
const country = ref('')
const songs = ref([])
const loading = ref(false)
const problem = ref('')
const playing = ref('')
let audio = null

const note = computed(() => {
  if (problem.value) return problem.value
  if (songs.value.length) return ''
  if (loading.value) return __('Cargando canciones…')
  return place.value === 'country' && country.value
    ? __('TikTok no tiene lista de {0}. Mira la del mundo.', [country.value])
    : __('TikTok no dio canciones esta semana.')
})

let asked = 0
async function load() {
  const mine = ++asked
  stop()
  songs.value = []
  loading.value = true
  problem.value = ''
  try {
    const found = await call('doco_marketing.api.tiktok.songs', {
      shop: props.shop || undefined,
      world: place.value === 'world' ? 1 : 0,
    })
    if (mine !== asked) return
    country.value = found.country?.name || ''
    songs.value = found.songs
  } catch (e) {
    if (mine === asked) problem.value = errorText(e, __('TikTok no respondió.'))
  } finally {
    if (mine === asked) loading.value = false
  }
}
watch(place, load, { immediate: true })

function stop() {
  audio?.pause()
  audio = null
  playing.value = ''
}
function listen(song) {
  const same = playing.value === song.id
  stop()
  if (same) return
  audio = new Audio(song.preview)
  audio.addEventListener('ended', stop)
  audio.play().catch(stop)
  playing.value = song.id
}
onBeforeUnmount(stop)

async function copy(song) {
  const name = [song.title, song.artist].filter(Boolean).join(' ')
  if (await copyText(name)) toast.success(__('Nombre copiado'))
}
</script>
