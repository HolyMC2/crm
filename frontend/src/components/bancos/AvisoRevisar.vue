<template>
  <!-- One notice that waits for the owner, with the decision it needs right
       there: which account it is, what it said (a notice that was not read),
       or whether it is a new movement. -->
  <li class="space-y-2 px-4 py-3" :data-aviso="aviso.name">
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0">
        <p class="text-base text-ink-gray-9">{{ line }}</p>
        <p class="text-sm text-ink-gray-6">{{ origen }}</p>
      </div>
      <StatusChip :label="word.label" :tone="word.tone" />
    </div>
    <p
      v-if="aviso.texto && aviso.tipo"
      class="line-clamp-2 text-sm text-ink-gray-7"
    >
      {{ aviso.texto }}
    </p>

    <template v-if="aviso.estado === 'Sin leer'">
      <Segmented v-model="tipo" :options="TIPOS" label="Qué pasó" />
      <div class="grid grid-cols-2 gap-2">
        <Field
          v-model="importe"
          type="money"
          label="Importe"
          :currency="currency"
          inputmode="decimal"
        />
        <Field
          v-model="cuenta"
          type="select"
          label="Cuenta"
          :options="cuentas"
          placeholder="Elige"
        />
      </div>
    </template>
    <Field
      v-else-if="aviso.estado === 'Por asignar'"
      v-model="cuenta"
      type="select"
      label="¿De qué cuenta es?"
      :options="cuentas"
      placeholder="Elige la cuenta"
    />

    <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
      {{ problem }}
    </p>
    <div class="flex flex-wrap gap-2">
      <Button
        v-if="aviso.estado === 'Sin leer'"
        variant="solid"
        class="min-h-11"
        label="Registrar"
        :loading="busy === 'registrar'"
        :disabled="!!busy || !tipo || !Number(importe) || !cuenta"
        @click="
          run('registrar', 'corregir_aviso', {
            tipo,
            importe,
            bank_account: cuenta,
          })
        "
      />
      <Button
        v-else-if="aviso.estado === 'Por asignar'"
        variant="solid"
        class="min-h-11"
        label="Asignar"
        :loading="busy === 'asignar'"
        :disabled="!!busy || !cuenta"
        @click="run('asignar', 'asignar_aviso', { bank_account: cuenta })"
      />
      <Button
        v-else-if="aviso.estado === 'Posible duplicado'"
        variant="solid"
        class="min-h-11"
        label="Es un movimiento nuevo"
        :loading="busy === 'nuevo'"
        :disabled="!!busy"
        @click="run('nuevo', 'registrar_aviso')"
      />
      <Button
        class="min-h-11"
        :label="
          aviso.estado === 'Posible duplicado'
            ? 'Ya está en Bancos'
            : 'No es un movimiento'
        "
        :loading="busy === 'descartar'"
        :disabled="!!busy"
        @click="run('descartar', 'descartar_aviso')"
      />
    </div>
  </li>
</template>
<script setup>
import { computed, ref } from 'vue'
import { Button } from 'frappe-ui'
import { Field, Segmented, StatusChip } from '@/components/ui'
import { errorText } from './bancos'
import { avisoLine, avisoOrigen, avisosApi, estadoWord } from './avisos'
import { tenantCurrency } from '@/utils/tenantFormat'

const props = defineProps({
  aviso: { type: Object, required: true },
  company: { type: String, required: true },
  /** [{ value: bank_account, label }] of the accounts that receive notices. */
  cuentas: { type: Array, default: () => [] },
  currency: { type: String, default: tenantCurrency },
})
const emit = defineEmits(['done'])
const TIPOS = [
  { value: 'Cargo', label: 'Salió dinero' },
  { value: 'Abono', label: 'Entró dinero' },
]
const tipo = ref(props.aviso.tipo || '')
const importe = ref(
  Number(props.aviso.importe) ? String(props.aviso.importe) : '',
)
const cuenta = ref(props.cuentas.length === 1 ? props.cuentas[0].value : '')
const busy = ref('')
const problem = ref('')
const word = computed(() => estadoWord(props.aviso.estado))
const line = computed(() => avisoLine(props.aviso, props.currency))
const origen = computed(() => avisoOrigen(props.aviso))

async function run(kind, method, args = {}) {
  busy.value = kind
  problem.value = ''
  try {
    await avisosApi(method, {
      company: props.company,
      aviso: props.aviso.name,
      ...args,
    })
    emit('done')
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}
</script>
