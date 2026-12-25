<template>
  <!-- The owner's: who else sees suppliers, what Muelle may send without a
       tap, and its limits. -->
  <BottomSheet
    :open="open"
    :title="__('Suppliers', null, 'Proveedores')"
    @update:open="emit('update:open', $event)"
  >
    <Segmented
      v-model="view"
      :label="__('Settings')"
      :options="[
        { value: 'quien', label: __('Who sees them') },
        { value: 'solo', label: __('What Muelle sends') },
        { value: 'limites', label: __('Limits', null, 'Proveedores') },
      ]"
      fit="content"
    />
    <div v-if="view === 'quien'" class="mt-3 space-y-3" data-accesos>
      <ListGroup>
        <ListRow
          v-for="name in who.duenos"
          :key="name"
          :avatar="name"
          :title="name"
          :subtitle="__('Owner: sees everything')"
        />
        <div
          v-for="row in who.filas"
          :key="row.name"
          class="flex items-center pr-1"
        >
          <ListRow
            class="min-w-0 flex-1"
            :avatar="row.persona"
            :title="row.persona"
            :subtitle="
              row.nivel === 'Tratar'
                ? __('Writes to: {0}', [row.donde])
                : __('Sees: {0}', [row.donde])
            "
          />
          <button
            v-if="row.alcance !== 'Encargo'"
            type="button"
            class="press flex min-h-12 min-w-12 flex-none items-center justify-center rounded-full px-3 text-sm font-medium text-ink-gray-7"
            :aria-label="__('Remove {0}', [row.persona])"
            @click="remove(row)"
          >
            <span
              v-if="removing !== row.name"
              class="lucide-trash-2 size-5"
              aria-hidden="true"
            />
            <template v-else>{{ __('Remove') }}</template>
          </button>
        </div>
      </ListGroup>
      <div class="space-y-2 rounded-6 bg-surface-gray-2 p-3">
        <Field
          v-model="person"
          type="select"
          :label="__('Person', null, 'Proveedores')"
          :options="people"
        />
        <template v-if="person">
          <Segmented
            v-model="level"
            :label="__('What they may do')"
            :options="[
              { value: 'Ver', label: __('See', null, 'Proveedores') },
              { value: 'Tratar', label: __('Also write to them') },
            ]"
          />
          <Field
            v-model="supplier"
            type="select"
            :label="__('Which suppliers')"
            :options="[
              { value: '', label: __('All', null, 'Proveedores') },
              ...suppliers,
            ]"
          />
          <button
            type="button"
            :class="[BTN.filled, 'w-full']"
            :disabled="busy"
            data-dar
            @click="grant"
          >
            {{ __('Give access') }}
          </button>
        </template>
      </div>
    </div>
    <div v-else-if="view === 'solo'" class="mt-3 space-y-2" data-niveles>
      <Field
        v-for="step in state.permisos"
        :key="step.paso"
        type="select"
        :label="step.label"
        :model-value="String(step.nivel)"
        :options="LEVELS"
        @update:model-value="setLevel(step, $event)"
      />
    </div>
    <form v-else class="mt-3 space-y-3" @submit.prevent="save">
      <div class="grid grid-cols-2 gap-2 large-text:grid-cols-1">
        <Field
          v-model="limits.silencio_desde"
          type="time"
          :label="__('Quiet from')"
        />
        <Field
          v-model="limits.silencio_hasta"
          type="time"
          :label="__('Quiet until')"
        />
        <Field
          v-model="limits.tope_dia"
          type="number"
          :label="__('A day, per supplier')"
        />
        <Field
          v-model="limits.max_seguimientos"
          type="number"
          :label="__('Times it follows up')"
        />
      </div>
      <Field
        v-model="limits.puede_decir"
        type="textarea"
        :label="__('Sentences it may say')"
      />
      <div class="flex items-center justify-between gap-2">
        <button type="button" :class="BTN.text" @click="off">
          {{ turningOff ? __('Yes, turn it off') : __('Turn off') }}
        </button>
        <button type="submit" :class="BTN.filled" :disabled="busy">
          {{ __('Save') }}
        </button>
      </div>
    </form>
  </BottomSheet>
</template>
<script setup>
import { reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import {
  BottomSheet,
  Field,
  ListGroup,
  ListRow,
  Segmented,
} from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { problemOf } from '@/composables/useCompras'
import { proveedoresApi } from '@/composables/useProveedores'

const props = defineProps({
  open: { type: Boolean, default: false },
  state: { type: Object, required: true },
})
const emit = defineEmits(['update:open', 'changed'])
const router = useRouter()

const view = ref('quien')
const who = ref({ filas: [], duenos: [] })
const people = ref([])
const suppliers = ref([])
const person = ref('')
const level = ref('Ver')
const supplier = ref('')
const removing = ref('')
const turningOff = ref(false)
const busy = ref(false)
const time = (value) => String(value || '').slice(0, 5)
const limits = reactive({})
watch(
  () => props.state.ajustes,
  (v) =>
    Object.assign(limits, v, {
      silencio_desde: time(v?.silencio_desde),
      silencio_hasta: time(v?.silencio_hasta),
    }),
  { immediate: true },
)

async function attempt(work) {
  busy.value = true
  try {
    await work()
  } catch (e) {
    toast.error(problemOf(e).detail)
  } finally {
    busy.value = false
  }
}
watch(
  () => props.open,
  (on) =>
    on &&
    attempt(async () => {
      const [access, team, list] = await Promise.all([
        proveedoresApi('accesos'),
        proveedoresApi('personas'),
        proveedoresApi('elegir_proveedores'),
      ])
      who.value = access
      people.value = team.map((p) => ({ value: p.user, label: p.nombre }))
      suppliers.value = list.map((s) => ({
        value: s.supplier,
        label: s.nombre,
      }))
    }),
  { immediate: true },
)

const grant = () =>
  attempt(async () => {
    who.value = await proveedoresApi('dar_acceso', {
      usuario: person.value,
      nivel: level.value,
      alcance: supplier.value ? 'Proveedor' : 'Todos',
      supplier: supplier.value,
    })
    person.value = ''
    supplier.value = ''
  })
function remove(row) {
  if (removing.value !== row.name) {
    removing.value = row.name
    return
  }
  removing.value = ''
  attempt(async () => {
    who.value = await proveedoresApi('quitar_acceso', { name: row.name })
  })
}
// Less goes at once; a level that sends alone is signed where every other one is.
const LEVELS = [
  { value: '1', label: __('Ask me', null, 'Proveedores') },
  { value: '0', label: __('Rehearse: tell me what you would send') },
  { value: '3', label: __('Send it and tell me') },
  { value: '4', label: __('Send it alone') },
]
const setLevel = (step, nivel) =>
  attempt(async () => {
    const got = await proveedoresApi('nivel_de_paso', {
      paso: step.paso,
      nivel,
    })
    if (got.token) {
      emit('update:open', false)
      router.push({ name: 'Autonomia', query: { firmar: got.token } })
    } else emit('changed')
  })
const save = () =>
  attempt(async () => {
    const { silencio_desde, silencio_hasta, tope_dia, max_seguimientos } =
      limits
    await proveedoresApi('guardar_ajustes', {
      cambios: {
        silencio_desde,
        silencio_hasta,
        tope_dia,
        max_seguimientos,
        puede_decir: limits.puede_decir,
      },
    })
    toast.success(__('Saved'))
    emit('changed')
  })
function off() {
  if (!turningOff.value) {
    turningOff.value = true
    return
  }
  attempt(async () => {
    await proveedoresApi('apagar')
    turningOff.value = false
    emit('update:open', false)
    emit('changed')
  })
}
</script>
