<!--
  ShareResultsSheet — the board as a file: a PDF to read or a sheet to work with.
  Amounts stay out unless whoever sees them asks for them here; the server checks
  again.
-->
<template>
  <BottomSheet
    :open="open"
    :title="__('Compartir resultados')"
    @update:open="(on) => $emit('update:open', on)"
  >
    <Switch
      v-if="money"
      v-model="amounts"
      :label="__('Incluir importes')"
      data-testid="share-amounts"
    />
    <ul class="-mx-5">
      <li v-for="file in files" :key="file.kind">
        <ListRow
          :icon="file.icon"
          :title="file.label"
          :aria-busy="busy === file.kind || undefined"
          :data-testid="`share-${file.kind}`"
          @click="send(file.kind)"
        >
          <template v-if="busy === file.kind" #trailing>
            <span
              class="lucide-loader-circle size-5 animate-spin text-ink-gray-6"
              role="status"
              :aria-label="__('Preparando…')"
            />
          </template>
        </ListRow>
      </li>
    </ul>
    <p v-if="problem" class="pt-2 text-sm text-ink-red-7" role="alert">
      {{ problem }}
    </p>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet, ListRow, Switch } from '@/components/ui'
import { handOver, resultsFile } from '@/composables/socialResults'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  query: { type: Object, required: true },
  money: { type: Boolean, default: false },
  branches: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open'])

const amounts = ref(false)
const busy = ref('')
const problem = ref('')
watch(
  () => props.open,
  (on) => {
    if (!on) return
    amounts.value = false
    problem.value = ''
  },
)

const files = computed(() => [
  { kind: 'pdf', icon: 'lucide-file-text', label: __('PDF para leer') },
  {
    kind: 'posts',
    icon: 'lucide-file-spreadsheet',
    label: __('Hoja de cálculo por publicación'),
  },
  ...(props.branches
    ? [
        {
          kind: 'branches',
          icon: 'lucide-file-spreadsheet',
          label: __('Hoja de cálculo por sucursal'),
        },
      ]
    : []),
])

async function send(kind) {
  if (busy.value) return
  busy.value = kind
  problem.value = ''
  try {
    const file = await resultsFile(
      props.query,
      kind,
      props.money && amounts.value,
    )
    if ((await handOver(file)) !== 'closed') emit('update:open', false)
  } catch (error) {
    problem.value = errorText(
      error,
      __('No se pudo preparar el archivo. Inténtalo de nuevo.'),
    )
  } finally {
    busy.value = ''
  }
}
</script>
