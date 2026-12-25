<template>
  <!-- What the supplier has said of itself, with who said it and when, and who
       is who there. Accounts are the owner's only. -->
  <BottomSheet
    :open="open"
    :title="data.nombre"
    flush
    @update:open="emit('update:open', $event)"
  >
    <ListGroup v-if="sheet.datos.length">
      <ListRow
        v-for="fact in sheet.datos"
        :key="fact.name"
        :icon="ICONS[fact.tipo] || 'lucide-info'"
        :title="fact.texto"
        :subtitle="
          [fact.dicho_por, day(fact.dicho_en)].filter(Boolean).join(', ')
        "
      />
    </ListGroup>
    <ListGroup v-if="sheet.cuentas.length" class="mt-3">
      <div v-for="a in sheet.cuentas" :key="a.name" class="flex items-center">
        <ListRow
          class="min-w-0 flex-1"
          icon="lucide-landmark"
          :title="a.texto"
          :subtitle="
            a.confirmado_en
              ? __('Confirmed on {0}', [day(a.confirmado_en)])
              : __('Not confirmed, sent on {0}', [day(a.dicho_en)])
          "
        />
        <button
          v-if="!a.confirmado_en"
          type="button"
          :class="[BTN.text, 'flex-none']"
          @click="confirm(a)"
        >
          {{
            confirming === a.name
              ? __('I called: it is theirs')
              : __('Confirm', null, 'Proveedores')
          }}
        </button>
      </div>
    </ListGroup>
    <ListGroup class="mt-3">
      <div v-for="p in sheet.personas" :key="p.name" class="px-4 py-2">
        <p class="text-md font-medium text-ink-gray-9">
          {{ p.persona || p.direccion }}
        </p>
        <FilterChips
          v-if="data.puede_escribir"
          class="mt-1"
          :label="__('What they do')"
          :model-value="p.papel || ''"
          :chips="ROLES"
          @update:model-value="role(p, $event)"
        />
      </div>
    </ListGroup>
    <div v-if="data.no_escribir && data.dueno" class="px-4 py-3">
      <button type="button" :class="BTN.tonal" @click="writeAgain">
        {{ __('Muelle may write to them again') }}
      </button>
    </div>
  </BottomSheet>
</template>
<script setup>
import { computed, ref } from 'vue'
import { toast } from 'frappe-ui'
import { BottomSheet, FilterChips, ListGroup, ListRow } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { problemOf } from '@/composables/useCompras'
import { day, proveedoresApi } from '@/composables/useProveedores'

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, required: true },
})
const emit = defineEmits(['update:open', 'done'])
const ICONS = {
  Impuesto: 'lucide-receipt',
  Envío: 'lucide-truck',
  Crédito: 'lucide-calendar-clock',
  'Nota liberada': 'lucide-circle-check',
  Acuerdo: 'lucide-handshake',
  Garantía: 'lucide-shield-check',
  Persona: 'lucide-user',
}
const ROLES = [
  { value: '', label: __('Everything', null, 'Proveedores') },
  { value: 'Ventas', label: __('Sales', null, 'Proveedores') },
  { value: 'Cobranza', label: __('Billing', null, 'Proveedores') },
  { value: 'Garantías', label: __('Guarantees', null, 'Proveedores') },
  { value: 'Bot', label: __('It is a bot') },
  { value: 'Ya no trabaja', label: __('Left the job') },
]
const sheet = computed(() => props.data.ficha)
const confirming = ref('')

async function run(method, args) {
  try {
    await proveedoresApi(method, args)
    emit('done')
  } catch (e) {
    toast.error(problemOf(e).detail)
  }
}
const role = (p, papel) => run('papel', { canal: p.name, papel })
const writeAgain = () => run('volver_a_escribir', { name: props.data.name })
// Two taps in place: an account is where fraud comes in.
function confirm(account) {
  if (confirming.value !== account.name) {
    confirming.value = account.name
    return
  }
  confirming.value = ''
  run('confirmar_cuenta', { dato: account.name })
}
</script>
