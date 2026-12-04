<template>
  <!-- One account's notices: from its bank's app on a paired phone, from the
       bank's alert mails, or both. The bank's app, sender and last digits
       come prefilled from the account; one button turns it on. -->
  <BottomSheet
    :open="open"
    :title="cuenta?.nombre || 'Cuenta'"
    :subtitle="active ? 'Recibe avisos' : 'Activar avisos'"
    :dismissible="!busy"
    layer="bancos-avisos-cuenta"
    @update:open="(v) => emit('update:open', v)"
  >
    <div v-if="cuenta" class="space-y-4" data-bancos-avisos-cuenta>
      <p
        v-if="replaces"
        class="rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-7"
      >
        {{ replaces }}
      </p>
      <Switch
        v-model="usaApp"
        label="App del banco en el teléfono"
        :description="
          telefonos.length ? '' : 'Vincula un teléfono Android para usarla.'
        "
      />
      <template v-if="usaApp">
        <Field
          v-model="app"
          type="select"
          label="App"
          :options="apps"
          placeholder="Elige la app del banco"
          :error="errors.app"
        />
        <Field
          v-model="terminacion"
          label="Últimos 4 dígitos que muestra el aviso"
          inputmode="numeric"
          maxlength="5"
        />
      </template>
      <Switch v-model="usaCorreo" label="Correos de alerta del banco" />
      <template v-if="usaCorreo">
        <Field
          v-model="buzon"
          type="select"
          label="Buzón donde llegan"
          :options="buzonOptions"
          :placeholder="
            buzonOptions.length
              ? 'Elige el buzón'
              : 'Conecta un correo en Ajustes'
          "
          :error="errors.buzon"
        />
        <Field
          v-model="remitente"
          label="Remitente del banco"
          placeholder="@banco.com.mx"
          :error="errors.remitente"
        />
      </template>
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <div class="flex w-full flex-col gap-2">
        <Button
          class="min-h-11 w-full"
          variant="solid"
          :label="active ? 'Guardar' : 'Activar avisos'"
          :loading="busy === 'save'"
          :disabled="!!busy || (!usaApp && !usaCorreo)"
          data-bancos-avisos-activar
          @click="save"
        />
        <Button
          v-if="active"
          class="min-h-11 w-full"
          label="Pausar avisos"
          :loading="busy === 'pause'"
          :disabled="!!busy"
          @click="pause"
        />
      </div>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, Field, Switch } from '@/components/ui'
import { errorText } from './bancos'
import { appOptions, avisosApi } from './avisos'

const props = defineProps({
  open: { type: Boolean, default: false },
  company: { type: String, required: true },
  cuenta: { type: Object, default: null },
  telefonos: { type: Array, default: () => [] },
  buzones: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:open', 'saved'])
const usaApp = ref(false)
const usaCorreo = ref(false)
const app = ref('')
const terminacion = ref('')
const buzon = ref('')
const remitente = ref('')
const busy = ref('')
const problem = ref('')
const errors = reactive({ app: '', buzon: '', remitente: '' })

const conexion = computed(() => props.cuenta?.conexion || null)
const active = computed(
  () => !!(props.cuenta?.avisos && conexion.value?.enabled),
)
const apps = computed(() => appOptions(props.cuenta, props.telefonos))
const buzonOptions = computed(() =>
  props.buzones.map((b) => ({ value: b.name, label: b.email_id || b.name })),
)
const replaces = computed(() => {
  const source = conexion.value?.source
  if (
    !conexion.value?.enabled ||
    !source ||
    source === 'Avisos' ||
    source === 'Archivo'
  )
    return ''
  return source === 'Syncfy'
    ? 'Hoy esta cuenta llega por Syncfy. Con los avisos deja de usarlo; los estados de cuenta se siguen subiendo igual.'
    : `Hoy esta cuenta llega por ${source}. Con los avisos deja de usarse esa fuente.`
})

watch(
  () => [props.open, props.cuenta],
  ([open]) => {
    if (!open || !props.cuenta) return
    const x = conexion.value
    const mine = props.cuenta.avisos && x
    usaApp.value = mine
      ? !!x.aviso_app
      : props.telefonos.length > 0 || !props.buzones.length
    usaCorreo.value = mine ? !!x.sender_filter : false
    app.value = (mine && x.aviso_app) || apps.value[0]?.value || ''
    terminacion.value =
      (mine && x.aviso_terminacion) || props.cuenta.terminacion_sugerida || ''
    buzon.value = (mine && x.email_account) || props.buzones[0]?.name || ''
    remitente.value =
      (mine && x.sender_filter) || props.cuenta.remitentes_sugeridos?.[0] || ''
    problem.value = ''
    Object.assign(errors, { app: '', buzon: '', remitente: '' })
  },
  { immediate: true },
)

async function save() {
  Object.assign(errors, {
    app: usaApp.value && !app.value ? 'Elige la app.' : '',
    buzon: usaCorreo.value && !buzon.value ? 'Elige el buzón.' : '',
    remitente:
      usaCorreo.value && !/@/.test(remitente.value)
        ? 'Escribe el remitente, como @banco.com.mx'
        : '',
  })
  if (errors.app || errors.buzon || errors.remitente) return
  busy.value = 'save'
  problem.value = ''
  try {
    await avisosApi('activar_cuenta', {
      company: props.company,
      bank_account: props.cuenta.bank_account,
      app: usaApp.value ? app.value : '',
      terminacion: usaApp.value ? terminacion.value : '',
      email_account: usaCorreo.value ? buzon.value : '',
      remitente: usaCorreo.value ? remitente.value.trim() : '',
    })
    emit('saved')
    emit('update:open', false)
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}
async function pause() {
  busy.value = 'pause'
  problem.value = ''
  try {
    await avisosApi('pausar_cuenta', {
      company: props.company,
      bank_account: props.cuenta.bank_account,
    })
    emit('saved')
    emit('update:open', false)
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}
</script>
