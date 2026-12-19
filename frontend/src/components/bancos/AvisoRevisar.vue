<template>
  <!-- One notice that waits for the owner, with the decision it needs right
       there: which account it is, what it said (a notice that was not read),
       or whether it is a new movement. The page answers the tap and saves it. -->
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

    <div
      v-if="problem"
      role="alert"
      class="flex flex-wrap items-center gap-x-2 text-sm text-ink-red-7"
      :class="problem.retry ? 'min-h-11' : ''"
      data-aviso-problema
    >
      <p>{{ problem.text }}</p>
      <Button
        v-if="problem.retry && unchanged"
        class="min-h-11"
        variant="subtle"
        label="Reintentar"
        data-aviso-reintentar
        @click="emit('retry')"
      />
    </div>
    <div class="flex flex-wrap gap-2">
      <Button
        v-if="aviso.estado === 'Sin leer'"
        variant="solid"
        class="min-h-11"
        label="Registrar"
        :disabled="!tipo || !Number(importe) || !cuenta"
        @click="decide('registrar', { tipo, importe, bank_account: cuenta })"
      />
      <Button
        v-else-if="aviso.estado === 'Por asignar'"
        variant="solid"
        class="min-h-11"
        label="Asignar"
        :disabled="!cuenta"
        @click="decide('asignar', { bank_account: cuenta })"
      />
      <Button
        v-else-if="aviso.estado === 'Posible duplicado'"
        variant="solid"
        class="min-h-11"
        label="Es un movimiento nuevo"
        @click="decide('nuevo')"
      />
      <Button
        class="min-h-11"
        :label="
          aviso.estado === 'Posible duplicado'
            ? 'Ya está en Bancos'
            : 'No es un movimiento'
        "
        @click="decide('descartar')"
      />
    </div>
  </li>
</template>
<script setup>
import { computed, ref } from 'vue'
import { Button } from 'frappe-ui'
import { Field, Segmented, StatusChip } from '@/components/ui'
import { avisoLine, avisoOrigen, estadoWord } from './avisos'
import { tenantCurrency } from '@/utils/tenantFormat'

const props = defineProps({
  aviso: { type: Object, required: true },
  /** [{ value: bank_account, label }] of the accounts that receive notices. */
  cuentas: { type: Array, default: () => [] },
  currency: { type: String, default: tenantCurrency },
  /** What the books said to the last decision: { text, retry } (retry: its answer never came). */
  problem: { type: Object, default: null },
  /** The values a refused decision was sent with, so the row comes back as typed. */
  draft: { type: Object, default: null },
})
// decide(accion, values, typed): registrar, asignar, nuevo or descartar, with
// what the row holds typed; retry: the decision whose answer never came
const emit = defineEmits(['decide', 'retry'])
const TIPOS = [
  { value: 'Cargo', label: 'Salió dinero' },
  { value: 'Abono', label: 'Entró dinero' },
]
const tipo = ref(props.draft?.tipo ?? (props.aviso.tipo || ''))
const importe = ref(
  props.draft?.importe ??
    (Number(props.aviso.importe) ? String(props.aviso.importe) : ''),
)
const cuenta = ref(
  props.draft?.bank_account ??
    (props.cuentas.length === 1 ? props.cuentas[0].value : ''),
)
// «Reintentar» sends what was sent: once the row holds something else, its own button sends that.
const unchanged = computed(
  () =>
    !props.draft ||
    (tipo.value === props.draft.tipo &&
      importe.value === props.draft.importe &&
      cuenta.value === props.draft.bank_account),
)
const word = computed(() => estadoWord(props.aviso.estado))
const line = computed(() => avisoLine(props.aviso, props.currency))
const origen = computed(() => avisoOrigen(props.aviso))

function decide(accion, values = {}) {
  emit('decide', accion, values, {
    tipo: tipo.value,
    importe: importe.value,
    bank_account: cuenta.value,
  })
}
</script>
