<!--
  CommentsPanel — «Comentarios» of Redes: what people wrote to the shop, the newest first,
  each one answered in its card (CommentCard). Not everything reaches it: what Meta sends
  depends on the page's permissions, so a conversation that is missing is written down by
  hand as an inquiry, from the empty list or from the bolt.
-->
<template>
  <div class="pb-6 pt-1" data-testid="comments">
    <FilterChips
      :model-value="status"
      :chips="chips"
      :label="__('Comentarios')"
      data-testid="comments-filter"
      @update:model-value="(value) => (status = value)"
    />
    <EmptyState
      v-if="problem"
      state="error"
      :title="problem"
      :action="__('Volver a intentar')"
      @action="load"
    />
    <EmptyState v-else-if="!data" state="loading" />
    <EmptyState
      v-else-if="!data.rows.length"
      :title="
        status === 'Nuevo' ? __('Nada sin contestar') : __('Sin comentarios')
      "
      :message="
        __(
          'Aquí llega lo que Meta avisa. Las menciones en grupos de Facebook no están garantizadas: si viste una que falta, anótala.',
        )
      "
    >
      <RouterLink
        to="/inquiries?capture=1"
        class="press inline-flex min-h-11 items-center rounded-full bg-[var(--muelle-secondary-container)] px-5 text-base font-medium text-[var(--muelle-on-secondary-container)]"
        >{{ __('Anotar una consulta') }}</RouterLink
      >
    </EmptyState>
    <ul
      v-else
      class="flex max-w-3xl flex-col gap-2 px-4 transition-opacity"
      :class="loading ? 'opacity-60' : ''"
    >
      <li
        v-for="row in data.rows"
        :key="row.name"
        class="rounded-7 bg-surface-gray-1 p-4"
      >
        <CommentCard
          :row="row"
          :can="data.can"
          :branch="shopLabel ? shopLabel(row.shop) : ''"
          show-status
          @done="onDone"
          @open-post="(name) => emit('open-post', name)"
        />
      </li>
    </ul>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { EmptyState, FilterChips } from '@/components/ui'
import CommentCard from '@/components/doco/social/CommentCard.vue'
import { TODAY } from '@/composables/socialToday'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  /** The branch of the page's own picker; '' is every one the person sees. */
  shop: { type: String, default: '' },
  shopLabel: { type: Function, default: null },
})
const emit = defineEmits(['changed', 'open-post'])

const status = ref('Nuevo')
const data = ref(null)
const loading = ref(false)
const problem = ref('')
let asked = 0

async function load() {
  const mine = ++asked
  loading.value = true
  problem.value = ''
  try {
    const answer = await call(`${TODAY}get_comments`, {
      shop: props.shop || undefined,
      status: status.value || undefined,
    })
    if (mine === asked) data.value = answer
  } catch (error) {
    if (mine === asked)
      problem.value = errorText(
        error,
        __('No se pudieron leer los comentarios.'),
      )
  } finally {
    if (mine === asked) loading.value = false
  }
}
watch([() => props.shop, status], load, { immediate: true })

const chips = computed(() => [
  { value: '', label: __('Todas') },
  { value: 'Nuevo', label: __('Nuevas'), count: data.value?.new || null },
  { value: 'Atendido', label: __('Atendidas') },
  { value: 'Descartado', label: __('Descartadas') },
])

function onDone(row) {
  load()
  emit('changed', row)
}
</script>
