<template>
  <!-- One chosen card in «Decidir N»: its option, its note, and «Después»
       or «Pasar a» for it alone. Nothing is decided here; «Revisar N» does. -->
  <BottomSheet
    :open="Boolean(view)"
    :title="view?.title || ''"
    @update:open="(v) => !v && $emit('close')"
  >
    <div v-if="view" class="space-y-4" data-lote-tarjeta>
      <ChipGroup
        :model-value="opcion"
        :label="__('Option')"
        :options="view.options.map((o) => ({ value: o.key, label: o.label }))"
        @update:model-value="(v) => (opcion = v)"
      />
      <Field
        v-model="nota"
        type="textarea"
        :rows="2"
        :label="__('Note')"
        maxlength="1000"
      />
      <div class="-mx-4">
        <ListRow
          :title="__('Later')"
          :subtitle="later"
          icon="lucide-calendar-clock"
          @click="$emit('later')"
        />
        <ListRow
          v-if="passable"
          :title="__('Pass to')"
          :subtitle="tile?.pasar?.label || ''"
          icon="lucide-user-round"
          @click="$emit('pass')"
        />
      </div>
    </div>
    <template #actions>
      <Button :label="__('Leave it out')" @click="$emit('drop')" />
      <Button
        variant="solid"
        :label="__('Save')"
        data-dialog-submit
        @click="$emit('save', { opcion, nota: nota.trim() })"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, ChipGroup, Field, ListRow } from '@/components/ui'
import { tileLabel } from '@/utils/lote'

const props = defineProps({
  view: { type: Object, default: null },
  tile: { type: Object, default: null },
  passable: { type: Boolean, default: false },
})
defineEmits(['close', 'save', 'later', 'pass', 'drop'])

const opcion = ref('')
const nota = ref('')
watch(
  () => [props.view?.id, props.tile],
  () => {
    opcion.value = props.tile?.opcion || props.view?.primary?.key || ''
    nota.value = props.tile?.nota || ''
  },
  { immediate: true },
)
const later = computed(() =>
  props.tile?.despues || props.tile?.programar
    ? tileLabel(props.view, props.tile)
    : '',
)
</script>
