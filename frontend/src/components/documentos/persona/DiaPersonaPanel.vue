<template>
  <!-- An attendance, a mark, a shift or a leave is a day in someone's week: the
       week of that person (Equipo › persona), opened on that day, and the door
       to their page. Who may not read the week sees the record as it was. -->
  <div v-if="week" class="flex flex-col gap-3" data-testid="dia-persona">
    <SemanaPersona :week="week" :day="day" :busy="busy" @move="load" />
    <div v-if="door" class="px-4">
      <ListRow
        class="rounded-7 bg-surface-gray-1"
        :avatar="who"
        :title="who"
        subtitle="Abrir su página"
        :to="door"
      />
    </div>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import SemanaPersona from '@/components/equipo/SemanaPersona.vue'
import { WEEK } from '@/components/equipo/semana'
import { ListRow } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { equipoApi } from '@/composables/useEquipo'
import { handoffRoute } from '@/documentos/registry'

const DAY = {
  Attendance: 'attendance_date',
  'Employee Checkin': 'time',
  'Shift Assignment': 'start_date',
  'Leave Application': 'from_date',
}
const props = defineProps({
  record: { type: Object, required: true },
  doctype: { type: String, required: true },
  name: { type: String, default: '' },
})
const week = ref(null)
const busy = ref(false)
const employee = computed(() => props.record.doc?.employee || '')
const day = computed(() =>
  String(props.record.doc?.[DAY[props.doctype]] || '').slice(0, 10),
)
const who = computed(
  () => props.record.doc?.employee_name || props.record.header?.title || '',
)
const door = computed(() =>
  handoffRoute('Employee', employee.value, shellBoot.value),
)

let asked = 0
async function load(start) {
  const ticket = ++asked
  if (!employee.value || !start) return
  busy.value = true
  try {
    const answer = await equipoApi(WEEK, { employee: employee.value, start })
    if (ticket === asked && answer?.days?.length) week.value = answer
  } catch {
    // Not the owner nor an encargado, or a site without the week.
  } finally {
    if (ticket === asked) busy.value = false
  }
}
watch(
  () => [props.doctype, props.name, day.value].join('|'),
  () => {
    week.value = null
    load(day.value)
  },
  { immediate: true },
)
</script>
