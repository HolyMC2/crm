<template>
  <!-- The owner's deposits settings: whether every unexplained deposit asks
       whose it is, when a sale charged by transfer with no proof is a finding,
       and the capped rules that apply a bank-proven payment without a tap
       (all off until the owner turns one on with its cap). -->
  <BottomSheet
    :open="open"
    title="Reglas para aplicar pagos"
    layer="depositos-reglas"
    :dismissible="!dirty"
    @update:open="emit('update:open', $event)"
  >
    <div v-if="form" class="space-y-5 pb-2" data-depositos-reglas>
      <p
        v-if="!ajustes.puede_cambiar"
        class="text-sm text-ink-gray-7"
        data-depositos-reglas-solo-dueno
      >
        Solo el dueño cambia estas reglas.
      </p>
      <Switch
        v-model="form.preguntar"
        label="Preguntar de quién es cada depósito"
        :disabled="!ajustes.puede_cambiar"
        data-depositos-preguntar
      />
      <div class="space-y-2">
        <Switch
          v-model="form.avisar_sin_comprobar"
          label="Avisar ventas por transferencia sin comprobar"
          :disabled="!ajustes.puede_cambiar"
          data-depositos-avisar
        />
        <Field
          v-if="form.avisar_sin_comprobar"
          v-model="form.horas_sin_comprobar"
          type="number"
          label="Después de cuántas horas"
          :disabled="!ajustes.puede_cambiar"
          data-depositos-horas
        />
      </div>

      <section
        v-for="r in form.reglas"
        :key="r.tipo"
        class="space-y-2 rounded-7 bg-surface-gray-1 p-4"
        :data-depositos-regla="r.tipo"
      >
        <Switch
          v-model="r.activa"
          :label="reglaLabel(r.tipo)"
          :disabled="!ajustes.puede_cambiar"
          :data-depositos-regla-activa="r.tipo"
        />
        <Field
          v-model="r.tope"
          type="money"
          label="Hasta"
          :currency="ajustes.moneda || undefined"
          :disabled="!ajustes.puede_cambiar"
          :error="
            r.activa && !(Number(r.tope) > 0) ? 'Pon hasta qué monto.' : ''
          "
          :data-depositos-regla-tope="r.tipo"
        />
        <button
          v-if="propuesta(r.tipo) && !r.activa"
          type="button"
          :class="chipClass(false)"
          :data-depositos-regla-propuesta="r.tipo"
          @click="usar(r)"
        >
          {{ propuestaTexto(propuesta(r.tipo)) }}
        </button>
      </section>
      <p v-if="problema" role="alert" class="text-sm text-ink-red-7">
        {{ problema }}
      </p>
    </div>
    <template #actions>
      <Button label="Cancelar" @click="emit('update:open', false)" />
      <Button
        variant="solid"
        label="Guardar reglas"
        :disabled="!ajustes?.puede_cambiar || !dirty || !valido"
        :loading="busy"
        data-depositos-reglas-guardar
        @click="guardar"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, Field, Switch, chipClass } from '@/components/ui'
import { formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { depositosApi, reglaLabel } from './depositos'

const props = defineProps({
  open: { type: Boolean, default: false },
  company: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'guardado'])

const ajustes = ref(null)
const form = ref(null)
const busy = ref(false)
const problema = ref('')

function desde(a) {
  return {
    preguntar: Boolean(a.preguntar),
    avisar_sin_comprobar: Boolean(a.avisar_sin_comprobar),
    horas_sin_comprobar: a.horas_sin_comprobar,
    reglas: (a.reglas || []).map((r) => ({
      tipo: r.tipo,
      activa: Boolean(r.activa),
      tope: r.tope || '',
    })),
  }
}

async function load() {
  problema.value = ''
  try {
    ajustes.value = await depositosApi('ajustes_depositos', {
      company: props.company || undefined,
    })
    form.value = desde(ajustes.value)
  } catch (e) {
    problema.value = errorText(e, 'No se pudieron leer las reglas.')
  }
}

watch(
  () => props.open,
  (open) => {
    if (open) load()
  },
  { immediate: true },
)

const dirty = computed(
  () =>
    Boolean(form.value && ajustes.value) &&
    JSON.stringify(form.value) !== JSON.stringify(desde(ajustes.value)),
)
const valido = computed(
  () =>
    Boolean(form.value) &&
    form.value.reglas.every((r) => !r.activa || Number(r.tope) > 0) &&
    (!form.value.avisar_sin_comprobar ||
      Number(form.value.horas_sin_comprobar) >= 1),
)

function propuesta(tipo) {
  return (ajustes.value?.propuestas || []).find((p) => p.tipo === tipo)
}

function propuestaTexto(p) {
  return `${p.veces} iguales desde el ${p.desde}: hasta ${formatMoney(p.tope, ajustes.value?.moneda || undefined)}`
}

function usar(r) {
  const p = propuesta(r.tipo)
  r.activa = true
  r.tope = p.tope
}

async function guardar() {
  busy.value = true
  problema.value = ''
  try {
    ajustes.value = await depositosApi('guardar_ajustes', {
      company: props.company || ajustes.value?.company || undefined,
      cambios: {
        ...form.value,
        horas_sin_comprobar: Number(form.value.horas_sin_comprobar) || 24,
        reglas: form.value.reglas.map((r) => ({
          tipo: r.tipo,
          activa: r.activa,
          tope: Number(r.tope) || 0,
        })),
      },
    })
    form.value = desde(ajustes.value)
    emit('guardado', ajustes.value)
    emit('update:open', false)
  } catch (e) {
    problema.value = errorText(e, 'No se pudieron guardar las reglas.')
  } finally {
    busy.value = false
  }
}
</script>
