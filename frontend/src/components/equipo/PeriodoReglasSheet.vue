<template>
  <!-- Any dates for the hours, and the records that rule them. -->
  <BottomSheet
    v-model:open="open"
    :title="__('Period and rules', null, 'Asistencia')"
  >
    <div class="space-y-4" data-testid="prenomina-fechas">
      <div>
        <p class="mb-1 text-sm text-ink-gray-7">
          {{ __('From the day', null, 'Asistencia') }}
        </p>
        <DateField
          v-model="draft.start"
          :label="__('From the day', null, 'Asistencia')"
          required
          data-testid="prenomina-desde"
        />
      </div>
      <div>
        <p class="mb-1 text-sm text-ink-gray-7">
          {{ __('Until the day', null, 'Asistencia') }}
        </p>
        <DateField
          v-model="draft.end"
          :label="__('Until the day', null, 'Asistencia')"
          required
          data-testid="prenomina-hasta"
        />
      </div>
      <ListGroup>
        <ListRow
          v-for="name in policies"
          :key="name"
          :title="__('Hours and extra hours', null, 'Equipo')"
          :subtitle="name"
          :to="record('Jornada Policy', name)"
          data-regla="jornada"
        >
          <template #trailing>
            <span
              class="lucide-chevron-right size-5 text-ink-gray-5"
              aria-hidden="true"
            />
          </template>
        </ListRow>
        <ListRow
          :title="__('Shifts and their tolerance', null, 'Equipo')"
          :to="record('Shift Type')"
          data-regla="turnos"
        >
          <template #trailing>
            <span
              class="lucide-chevron-right size-5 text-ink-gray-5"
              aria-hidden="true"
            />
          </template>
        </ListRow>
      </ListGroup>
    </div>
    <template #actions>
      <div class="flex w-full gap-2">
        <Button
          class="min-h-11 flex-none"
          :label="__('Cancel', null, 'Equipo')"
          @click="open = false"
        />
        <Button
          variant="solid"
          class="min-h-11 flex-1"
          :label="__('See these days', null, 'Equipo')"
          :disabled="!draft.start || !draft.end || draft.end < draft.start"
          data-testid="prenomina-ver-fechas"
          @click="see"
        />
      </div>
    </template>
  </BottomSheet>
</template>
<script setup>
import { reactive, watch } from 'vue'
import {
  BottomSheet,
  Button,
  DateField,
  ListGroup,
  ListRow,
} from '@/components/ui'

const props = defineProps({
  period: { type: Object, required: true },
  policies: { type: Array, default: () => [] },
})
const emit = defineEmits(['range'])
const open = defineModel('open', { type: Boolean, default: false })
const draft = reactive({ start: '', end: '' })
watch(
  open,
  (now) => {
    if (now)
      Object.assign(draft, { start: props.period.start, end: props.period.end })
  },
  { immediate: true },
)
function record(doctype, name) {
  const path = `/documentos/tipo/${encodeURIComponent(doctype)}`
  return { path: name ? `${path}/${encodeURIComponent(name)}` : path }
}
function see() {
  emit('range', draft.start, draft.end)
  open.value = false
}
</script>
