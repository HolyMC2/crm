<template>
  <!-- Desk: the record the card is about, and the last decisions of its kind. -->
  <aside
    class="min-w-0 flex-1 space-y-4 overflow-y-auto max-w-3xl pb-6 pl-4 pr-6 pt-4"
    :aria-label="di('Record')"
    data-decidir-registro
  >
    <RouterLink
      v-if="door?.to"
      :to="door.to"
      class="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-8"
    >
      {{ di('Open it') }}
      <span class="lucide-arrow-up-right size-4" aria-hidden="true" />
    </RouterLink>
    <a
      v-else-if="door?.href"
      :href="door.href"
      class="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-8"
    >
      {{ di('Open it') }}
      <span class="lucide-arrow-up-right size-4" aria-hidden="true" />
    </a>
    <ul
      v-if="before.length"
      class="max-w-xl space-y-1 px-4 text-sm text-ink-gray-8"
      :aria-label="di('Before')"
      data-decidir-antes
    >
      <li v-for="row in before" :key="row.name" class="flex gap-2">
        <span class="min-w-0 flex-1 truncate">{{ row.resumen }}</span>
        <span class="flex-none text-ink-gray-6">{{ row.decidido_por }}</span>
      </li>
    </ul>
    <RecordActivity
      v-if="record"
      :key="card.id"
      :doctype="record.doctype"
      :name="record.name"
      :title="card.view.title || card.person?.name || ''"
      :currency="card.view.currency || undefined"
      :files="false"
    />
  </aside>
</template>
<script setup>
import { di } from '@/utils/alDia'
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { readBefore } from '@/composables/alDiaFuentes'

const RecordActivity = defineAsyncComponent(
  () => import('@/components/documentos/RecordActivity.vue'),
)
const props = defineProps({
  card: { type: Object, required: true },
  door: { type: Object, default: null },
})
const record = computed(() => props.card.own || props.card.record)
const before = ref([])
watch(
  () => props.card.id,
  async (id) => {
    before.value = []
    if (props.card.tipo !== 'decidir') return
    try {
      const found = await readBefore(id)
      if (props.card.id === id) before.value = found?.rows || []
    } catch {
      before.value = []
    }
  },
  { immediate: true },
)
</script>
