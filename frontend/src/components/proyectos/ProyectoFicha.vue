<template>
  <!-- What the project's record holds besides its pendientes: its data, files,
       connected documents and activity, with every tool under «⋯». -->
  <div
    class="mt-8 grid gap-x-8 gap-y-6 border-t border-outline-gray-1 pt-6 lg:grid-cols-2 [&_.px-4]:px-0"
    data-proyecto-ficha
  >
    <DatosList
      v-if="kit.record.value"
      :fields="kit.record.value.fields || []"
      :hide="['project_name', 'status', 'percent_complete']"
      :boot="shellBoot"
    >
      <template #action>
        <button
          type="button"
          class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('More actions', null, 'Proyectos')"
          :title="__('More actions', null, 'Proyectos')"
          data-proyecto-tools
          @click="kit.openTools()"
        >
          <span class="lucide-ellipsis-vertical size-5" aria-hidden="true" />
        </button>
      </template>
    </DatosList>
    <RecordKit :kit="kit" :title="title" :cadena="false" files />
  </div>
</template>
<script setup>
import DatosList from '@/components/documentos/DatosList.vue'
import RecordKit from '@/components/documentos/compras/RecordKit.vue'
import { useRecordKit } from '@/components/documentos/compras/recordKit'
import { shellBoot } from '@/composables/muelleShell'

const props = defineProps({
  name: { type: String, required: true },
  title: { type: String, default: '' },
})
const emit = defineEmits(['changed'])
const kit = useRecordKit('Project', {
  name: () => props.name,
  title: () => props.title,
  changed: () => emit('changed'),
})
</script>
