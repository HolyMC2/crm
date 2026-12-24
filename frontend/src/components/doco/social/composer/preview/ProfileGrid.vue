<!--
  ProfileGrid — the shop's Instagram profile once what is planned is out, with this post in
  its place, and what the profile's tile leaves out of the picked publication.
-->
<template>
  <div>
    <p
      v-if="failed"
      role="alert"
      class="flex flex-wrap items-center gap-2 text-[0.8125rem] text-ink-red-7"
    >
      {{ failed }}
      <button
        type="button"
        class="press min-h-10 rounded-full bg-[var(--muelle-secondary-container)] px-4 font-semibold text-[var(--muelle-on-secondary-container)]"
        @click="load"
      >
        {{ __('Reintentar') }}
      </button>
    </p>
    <div v-else class="flex flex-wrap items-start gap-3" :aria-busy="!grid">
      <figure
        v-if="picked"
        class="flex flex-1 basis-28 flex-wrap items-center gap-1.5"
        data-testid="tile-cut"
      >
        <div
          class="relative w-28 flex-none overflow-hidden rounded-5 bg-surface-gray-2 text-ink-gray-7"
          :style="{ aspectRatio: shape }"
        >
          <PreviewMedia
            :key="keyOf(picked)"
            :row="picked"
            @ratio="ratios[keyOf(picked)] = $event"
          />
          <div
            v-for="(box, i) in shades"
            :key="i"
            class="absolute bg-black/70"
            :style="box"
          />
        </div>
        <figcaption class="min-w-24 flex-1 text-[0.75rem] text-ink-gray-7">
          {{ cutWords }}
        </figcaption>
      </figure>

      <div class="grow-[999] basis-52">
        <ul class="grid grid-cols-3 gap-0.5" data-testid="profile-grid">
          <li v-for="tile in shown" :key="keyOf(tile)">
            <button
              type="button"
              class="relative block aspect-[3/4] w-full overflow-hidden bg-surface-gray-2 text-ink-gray-7"
              :class="
                keyOf(tile) === keyOf(picked) &&
                'outline outline-2 -outline-offset-2 outline-[var(--muelle-accent)]'
              "
              :aria-pressed="keyOf(tile) === keyOf(picked)"
              :aria-label="tileName(tile)"
              @click="pickedKey = keyOf(tile)"
            >
              <PreviewMedia :row="tile" />
              <span
                v-if="tile.channel === 'IG Reel'"
                class="lucide-play absolute right-1 top-1 size-3.5 text-white drop-shadow"
                aria-hidden="true"
              />
              <span
                v-else-if="tile.pictures > 1"
                class="lucide-copy absolute right-1 top-1 size-3.5 text-white drop-shadow"
                aria-hidden="true"
              />
              <span
                v-if="!tile.out"
                class="absolute bottom-1 left-1 rounded-4 px-1.5 py-0.5 text-[0.6875rem] font-semibold leading-tight"
                :class="
                  tile.current
                    ? 'bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
                    : 'bg-black/70 text-white'
                "
                >{{ tile.current ? __('Esta') : shortDay(tile) }}</span
              >
            </button>
          </li>
          <template v-if="!grid">
            <li
              v-for="n in 6"
              :key="n"
              class="aspect-[3/4] animate-pulse bg-surface-gray-2 motion-reduce:animate-none"
            />
          </template>
        </ul>
        <p
          v-for="line in gaps"
          :key="line"
          class="mt-2 text-[0.75rem] text-ink-gray-7"
          data-testid="grid-gap"
        >
          {{ line }}
        </p>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { tenantLocale } from '@/utils/tenantFormat'
import PreviewMedia from './PreviewMedia.vue'
import { FULL_SCREEN, feedRatio } from './networks'
import { profileTiles, rowsAround, tileCut } from './profile'

const props = defineProps({
  form: { type: Object, required: true },
})

const grid = ref(null)
const failed = ref('')
async function load() {
  const shop = props.form.shop
  grid.value = null
  failed.value = ''
  try {
    const answer = await call(
      'doco_marketing.api.social_preview.get_profile_grid',
      { shop: shop || undefined },
    )
    if (shop === props.form.shop) grid.value = answer
  } catch (error) {
    if (shop === props.form.shop)
      failed.value = errorText(error, __('No se pudo leer el perfil'))
  }
}
watch(() => props.form.shop, load, { immediate: true })

const keyOf = (tile) =>
  tile && `${tile.current ? 'current' : tile.name}:${tile.channel}`
const shown = computed(() =>
  grid.value ? rowsAround(profileTiles(grid.value, props.form)) : [],
)
const pickedKey = ref('')
const picked = computed(
  () =>
    shown.value.find((t) => keyOf(t) === pickedKey.value) ||
    shown.value.find((t) => t.current) ||
    shown.value[0],
)

// The picked publication as it goes out: a reel fills the phone, a post keeps its frame.
const ratios = reactive({})
const shape = computed(() =>
  picked.value.channel === 'IG Reel'
    ? FULL_SCREEN
    : feedRatio(ratios[keyOf(picked.value)]),
)
const measured = computed(
  () => picked.value.channel === 'IG Reel' || ratios[keyOf(picked.value)],
)
const cut = computed(() => tileCut(measured.value ? shape.value : 0))
const shades = computed(() => {
  const { x, y } = cut.value
  if (x)
    return ['left', 'right'].map((edge) => ({
      [edge]: 0,
      top: 0,
      bottom: 0,
      width: `${x * 100}%`,
    }))
  if (y)
    return ['top', 'bottom'].map((edge) => ({
      [edge]: 0,
      left: 0,
      right: 0,
      height: `${y * 100}%`,
    }))
  return []
})
const cutWords = computed(() => {
  if (!picked.value.media_file || !measured.value) return ''
  const { x, y } = cut.value
  const share = Math.round((x || y) * 100)
  if (!share) return __('El perfil la muestra completa')
  return x
    ? __('El perfil corta {0} % de cada lado', [share])
    : __('El perfil corta {0} % arriba y abajo', [share])
})

const gaps = computed(() =>
  [
    grid.value?.outside &&
      __('Faltan las publicaciones hechas fuera de Muelle.'),
    grid.value?.others &&
      __('Faltan las de otras sucursales que usan esta cuenta.'),
  ].filter(Boolean),
)

function shortDay(tile) {
  const [y, m, d] = String(tile.scheduled_time)
    .slice(0, 10)
    .split('-')
    .map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(tenantLocale(), {
    day: 'numeric',
    month: 'short',
  })
}
const tileName = (tile) =>
  [tile.current ? __('Esta publicación') : tile.title, shortDay(tile)]
    .filter(Boolean)
    .join(', ')
</script>
