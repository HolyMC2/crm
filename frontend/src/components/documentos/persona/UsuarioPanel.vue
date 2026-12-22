<template>
  <!-- The person behind an account: their page in Equipo, where their week,
       pay and access are. Nothing where the account has no employee record. -->
  <div v-if="to" class="px-4" data-testid="usuario-persona">
    <ListRow
      class="rounded-7 bg-surface-gray-1"
      :avatar="who"
      :title="who"
      subtitle="Abrir su página"
      :to="to"
    />
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import { ListRow } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { handoffRoute } from '@/documentos/registry'

const props = defineProps({
  record: { type: Object, required: true },
  doctype: { type: String, default: '' },
  name: { type: String, required: true },
})
const employee = ref('')
const who = computed(() => props.record.doc?.full_name || props.name)
const to = computed(() =>
  handoffRoute('Employee', employee.value, shellBoot.value),
)
let asked = 0
watch(
  () => props.name,
  async (user) => {
    const ticket = ++asked
    employee.value = ''
    try {
      const found = await call('frappe.client.get_value', {
        doctype: 'Employee',
        filters: { user_id: user },
        fieldname: 'name',
      })
      if (ticket === asked) employee.value = found?.name || ''
    } catch {
      // Who may not read employees sees the account alone.
    }
  },
  { immediate: true },
)
</script>
