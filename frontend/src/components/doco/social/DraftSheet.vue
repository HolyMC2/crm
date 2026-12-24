<!--
  DraftSheet — a post written by the site's AI from what the person asks for: its kind,
  the season, what it has to say, a post to take after and where its pictures come from;
  or a catalogue of photos (SocialCatalogGenerator). What it writes is a draft that waits
  for approval, and it opens at once. Server: doco_marketing api.social.compose_draft.
-->
<template>
  <BottomSheet
    :open="open"
    :title="__('Escribirla con IA')"
    :subtitle="options?.brand_kit?.brand_tagline || ''"
    :dismissible="!busy"
    @update:open="(on) => emit('update:open', on)"
  >
    <template #header>
      <Segmented
        v-model="mode"
        :options="[
          { value: 'post', label: __('Una publicación') },
          { value: 'catalog', label: __('Fotos del catálogo') },
        ]"
        :label="__('Qué se escribe')"
      />
    </template>

    <p v-if="problem" role="alert" class="pb-3 text-base text-ink-red-7">
      {{ problem }}
    </p>
    <SocialCatalogGenerator
      v-if="mode === 'catalog'"
      :shop="shop"
      :options="options"
      @created="(made) => emit('created', made)"
    />
    <div v-else class="space-y-4">
      <ChipGroup
        v-model="form.post_kind"
        :options="kinds"
        :allow-empty="false"
        :label="__('De qué trata')"
        testid="draft-kind"
      />
      <Field
        v-model="form.brief"
        type="textarea"
        :label="__('Qué debe decir')"
        :placeholder="example"
        :required="needsBrief"
        data-testid="draft-brief"
      />
      <Field
        v-if="form.post_kind === 'Producto' && options?.collections?.length"
        v-model="form.collection"
        type="select"
        :label="__('Productos')"
        :options="[
          { value: '', label: __('Los que elija del catálogo') },
          ...options.collections.map((c) => ({
            value: c.name,
            label: c.title || c.name,
          })),
        ]"
      />
      <div v-if="seasons.length">
        <ChipGroup
          v-if="suggested"
          v-model="form.season"
          :options="[
            { value: '', label: __('Sin temporada') },
            { value: suggested.name, label: suggestedWords },
          ]"
          :allow-empty="false"
          :label="__('Temporada')"
          testid="draft-season"
        />
        <Field
          v-model="form.season"
          type="select"
          :label="suggested ? __('Otra temporada') : __('Temporada')"
          :options="[{ value: '', label: __('Sin temporada') }, ...seasons]"
        />
      </div>
      <section v-if="recent.length" :aria-label="__('Parecida a')">
        <p class="mb-1.5 text-xs font-medium text-ink-gray-7">
          {{ __('Parecida a') }}
        </p>
        <div class="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
          <button
            v-for="p in recent"
            :key="p.name"
            type="button"
            class="press w-28 flex-none overflow-hidden rounded-5 text-left"
            :class="
              form.reference_post === p.name
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'bg-surface-gray-3 text-ink-gray-8'
            "
            :aria-pressed="String(form.reference_post === p.name)"
            data-testid="draft-like"
            @click="like(p)"
          >
            <img
              v-if="p.thumb"
              :src="p.thumb"
              alt=""
              class="h-20 w-full object-cover"
              loading="lazy"
            />
            <span v-else class="flex h-20 items-center justify-center">
              <span
                class="lucide-file-text size-6 text-ink-gray-7"
                aria-hidden="true"
              />
            </span>
            <span class="line-clamp-2 min-h-10 px-2 py-1 text-xs leading-4">{{
              p.title || p.caption_head || __('Sin título')
            }}</span>
          </button>
        </div>
      </section>
      <ChipGroup
        v-model="form.media_mode"
        :options="pictures"
        :allow-empty="false"
        :label="__('Fotos')"
        testid="draft-media"
      />
      <Switch
        v-model="form.evergreen"
        :label="__('Guardarla en la biblioteca')"
      />
      <div v-if="colours.length" class="flex items-center gap-1.5">
        <span class="text-sm text-ink-gray-7">{{
          __('Colores de la tienda')
        }}</span>
        <span
          v-for="c in colours"
          :key="c"
          class="size-4 rounded-full border border-outline-gray-2"
          :style="{ background: c }"
        />
      </div>
    </div>

    <template v-if="mode === 'post'" #actions>
      <p v-if="refusal" role="alert" class="text-sm text-ink-red-7">
        {{ refusal }}
      </p>
      <Button
        variant="solid"
        size="lg"
        class="min-h-12"
        :label="__('Escribir borrador')"
        :loading="busy"
        :loading-text="__('Escribiendo…')"
        :disabled="needsBrief && !form.brief.trim()"
        data-testid="draft-write"
        @click="write"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  ChipGroup,
  Field,
  Segmented,
  Switch,
} from '@/components/ui'
import SocialCatalogGenerator from '@/components/doco/social/SocialCatalogGenerator.vue'
import { seasonName } from '@/composables/socialCalendar'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  shop: { type: String, default: '' },
  /** 'post' or 'catalog': what the person came for. */
  start: { type: String, default: 'post' },
})
const emit = defineEmits(['update:open', 'created'])

const mode = ref(props.start)
const options = ref(null)
const problem = ref('')
const refusal = ref('')
const busy = ref(false)
const form = reactive({
  post_kind: 'Producto',
  season: '',
  brief: '',
  collection: '',
  reference_post: '',
  media_mode: 'products',
  evergreen: false,
})

// What there is to choose from belongs to the branch: read on each opening.
watch(
  () => props.open,
  async (open) => {
    if (!open) return
    mode.value = props.start
    problem.value = refusal.value = ''
    try {
      options.value = await call(
        'doco_marketing.api.social.get_compose_options',
        { shop: props.shop || undefined },
      )
    } catch (error) {
      problem.value = errorText(error, __('No se pudieron cargar las opciones'))
    }
  },
  { immediate: true },
)

const kinds = computed(() =>
  (options.value?.kinds || []).map((kind) => ({ value: kind, label: kind })),
)
const recent = computed(() => options.value?.recent_posts || [])
const seasons = computed(() =>
  (options.value?.seasons || []).map((s) => ({ value: s.name, label: s.name })),
)
const suggested = computed(
  () => options.value?.current_season || options.value?.upcoming_season || null,
)
const suggestedWords = computed(() =>
  options.value?.current_season
    ? __('{0}, ahora', [seasonName(suggested.value.name)])
    : __('{0}, se acerca', [seasonName(suggested.value.name)]),
)
const colours = computed(() => {
  const kit = options.value?.brand_kit || {}
  return ['primary', 'secondary', 'accent']
    .map((which) => kit[`brand_${which}_color`])
    .filter(Boolean)
})

// A news or a testimony is a fact only the shop knows.
const needsBrief = computed(() =>
  ['Noticia', 'Testimonio'].includes(form.post_kind),
)
const example = computed(
  () =>
    ({
      Producto: __('Baterías para iPhone, pregunta por tu modelo'),
      Servicio: __('La garantía por escrito en cada reparación'),
      Temporada: __('Accesorios en promoción por la temporada'),
      Noticia: __('Nuevo horario, servicio o sucursal'),
      Testimonio: __('Lo que contó el cliente, con sus palabras'),
      Aviso: __('Cerramos el lunes 3 por inventario'),
    })[form.post_kind] || '',
)

function like(post) {
  form.reference_post = form.reference_post === post.name ? '' : post.name
  if (!form.reference_post && form.media_mode === 'reference')
    form.media_mode = 'products'
}
const pictures = computed(() => [
  { value: 'products', label: __('De los productos') },
  {
    value: 'reference',
    label: __('Las de la parecida'),
    disabled: !form.reference_post,
  },
  { value: 'none', label: __('Las pongo después') },
])

async function write() {
  if (busy.value) return
  busy.value = true
  refusal.value = ''
  try {
    const made = await call('doco_marketing.api.social.compose_draft', {
      payload: JSON.stringify({
        shop: props.shop || undefined,
        post_kind: form.post_kind,
        season: form.season || undefined,
        brief: form.brief,
        collection:
          (form.post_kind === 'Producto' && form.collection) || undefined,
        reference_post: form.reference_post || undefined,
        media_mode: form.media_mode,
        evergreen: form.evergreen ? 1 : 0,
        channels: ['FB Feed'],
      }),
    })
    emit('created', { name: made.name })
  } catch (error) {
    refusal.value = errorText(error, __('No se pudo escribir el borrador'))
  } finally {
    busy.value = false
  }
}
</script>
