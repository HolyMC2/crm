<!--
  PlaceSheet — the place a branch shows on its posts: a Facebook page with an address. It
  offers the ones Facebook gives for the shop's page and its stores, and any other by name
  when Meta lets the connection search. What is chosen is the branch's, for every post.
  Server: doco_marketing api/social_options.py find_places / set_place.
-->
<template>
  <BottomSheet
    :open="open"
    :title="__('Ubicación de la sucursal')"
    @update:open="$emit('update:open', $event)"
  >
    <Field
      v-model="query"
      type="search"
      class="mb-2"
      :label="__('Buscar otro lugar')"
      data-testid="place-search"
    />
    <ul
      v-if="places.length"
      role="radiogroup"
      :aria-label="__('Lugares')"
      class="overflow-hidden rounded-7 bg-surface-gray-1"
      :class="reading && 'opacity-60'"
    >
      <li v-for="p in places" :key="p.id">
        <ListRow
          :title="p.name"
          :subtitle="p.address"
          :subtitle-lines="2"
          :selected="picked === p.id"
          role="radio"
          :aria-checked="String(picked === p.id)"
          data-testid="place"
          @click="picked = p.id"
        />
      </li>
    </ul>
    <p
      v-else-if="reading"
      role="status"
      class="px-1 py-3 text-base text-ink-gray-7"
    >
      {{ __('Buscando…') }}
    </p>
    <p
      v-if="said"
      role="alert"
      class="px-1 py-2 text-base text-ink-gray-8"
      data-testid="place-said"
    >
      {{ said }}
    </p>
    <template #actions>
      <Button
        v-if="current"
        variant="ghost"
        size="lg"
        class="min-h-12"
        :label="__('Sin ubicación')"
        :disabled="saving"
        data-testid="no-place"
        @click="save('')"
      />
      <Button
        variant="solid"
        size="lg"
        class="min-h-12"
        :label="__('Usar en la sucursal')"
        :loading="saving"
        :disabled="!picked"
        data-testid="save-place"
        @click="save(picked)"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { useDebounceFn } from '@vueuse/core'
import { BottomSheet, Button, Field, ListRow } from '@/components/ui'
import { errorText } from '@/utils/errorText'

const API = 'doco_marketing.api.social_options.'
const props = defineProps({
  open: { type: Boolean, default: false },
  shop: { type: String, required: true },
  /** The name of the place it has now. */
  current: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'chosen'])

const query = ref('')
const places = ref([])
const picked = ref('')
const said = ref('')
const reading = ref(false)
const saving = ref(false)

let asked = 0
let shown = '' // the words the places on screen came from
async function read() {
  const mine = ++asked
  const words = query.value.trim()
  reading.value = true
  said.value = ''
  try {
    const got = await call(API + 'find_places', {
      shop: props.shop,
      query: words,
    })
    if (mine !== asked) return
    places.value = got.places
    said.value = got.why
    shown = words
  } catch (error) {
    if (mine !== asked) return
    places.value = []
    said.value = errorText(error, __('No se pudieron leer los lugares.'))
  } finally {
    if (mine === asked) reading.value = false
  }
  if (!places.value.some((p) => p.id === picked.value)) picked.value = ''
}

watch(
  () => props.open,
  (on) => {
    if (!on) return
    query.value = ''
    picked.value = ''
    read()
  },
  { immediate: true },
)
watch(
  query,
  useDebounceFn(() => props.open && read(), 400),
)

async function save(page) {
  saving.value = true
  said.value = ''
  try {
    const next = await call(API + 'set_place', {
      shop: props.shop,
      page,
      query: shown,
    })
    emit('chosen', next)
    emit('update:open', false)
  } catch (error) {
    said.value = errorText(error, __('No se pudo guardar.'))
  } finally {
    saving.value = false
  }
}
</script>
