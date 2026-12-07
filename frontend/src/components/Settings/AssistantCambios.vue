<!--
  Ajustes › Asistente › «Cambios del sistema» (doco cambios/ajustes): whether
  the assistant proposes system changes on a card, its caps per day and per
  hour (the plan sets the most), avisos to customers, and the automations'
  code steps with their own changes per day. Switching off and lowering save at
  once; switching on, raising a cap or turning on avisos to customers or code
  steps is signed by the owner with their password and a reason
  (doco.docoutils.cambios.api.guardar_ajustes). The owner bot sets the same
  fields with cambiar_configuracion, only towards off or lower.
-->
<template>
  <div class="flex flex-col" data-cambios-ajustes>
    <div class="flex items-center justify-between gap-4 py-3 px-2">
      <div class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('The assistant changes the system') }}
      </div>
      <Select
        v-model="draft.cambios_asistente"
        :options="modes"
        class="!w-56"
      />
    </div>
    <div class="flex items-center justify-between gap-4 py-3 px-2">
      <div class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Changes per day') }}
      </div>
      <Field
        v-model="draft.cambios_por_dia"
        type="number"
        :min="1"
        :max="now.tope_plan || undefined"
        class="w-56"
        :aria-label="__('Changes per day')"
      />
    </div>
    <div class="flex items-center justify-between gap-4 py-3 px-2">
      <div class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Changes per hour') }}
      </div>
      <Field
        v-model="draft.cambios_por_hora"
        type="number"
        :min="1"
        class="w-56"
        :aria-label="__('Changes per hour')"
      />
    </div>
    <div class="flex items-center justify-between gap-4 py-3 px-2">
      <div class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Notices to customers') }}
      </div>
      <Switch v-model="avisos" />
    </div>
    <div class="flex items-center justify-between gap-4 py-3 px-2">
      <div class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Code steps in automations') }}
      </div>
      <Switch v-model="codigo" data-codigo-pasos />
    </div>
    <div
      v-if="codigo"
      class="flex items-center justify-between gap-4 py-3 px-2"
    >
      <div class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Code changes per day') }}
      </div>
      <Field
        v-model="draft.codigo_por_dia"
        type="number"
        :min="1"
        :max="Number(draft.cambios_por_dia) || undefined"
        class="w-56"
        :aria-label="__('Code changes per day')"
      />
    </div>
    <div class="flex items-center justify-end gap-2 px-2 py-2">
      <RouterLink
        to="/ajustes/cambios"
        class="inline-flex min-h-11 items-center rounded-full px-3 text-base text-ink-gray-8 hover:bg-surface-gray-2"
      >
        {{ __('See changes') }}
      </RouterLink>
      <Button
        v-if="dirty"
        variant="solid"
        :label="loosens.length ? __('Sign and save') : __('Save')"
        :loading="saving"
        @click="save"
      />
    </div>
    <p v-if="error" class="px-2 text-sm text-ink-red-6">{{ error }}</p>

    <BottomSheet
      v-model:open="signing"
      :title="__('Sign the change')"
      :dismissible="!saving"
    >
      <div class="space-y-3">
        <Field
          v-model="motivo"
          type="textarea"
          :label="__('Why')"
          :rows="2"
          data-autofocus
        />
        <Field
          v-model="password"
          type="password"
          autocomplete="current-password"
          :label="__('Your password')"
          :error="signError"
        />
      </div>
      <template #actions>
        <button
          type="button"
          :class="BTN.filled"
          :disabled="saving || motivo.trim().length < 5 || !password"
          data-firmar
          @click="submit"
        >
          {{ __('Sign and save') }}
        </button>
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, Select, Switch, toast } from 'frappe-ui'
import { BottomSheet, Field } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import {
  aflojaAjustes,
  cambiosApi,
  errorText,
} from '@/components/cambios/cambios'

const OFF = 'Apagado'
const ON = 'Proponer y confirmar'

const now = ref({})
const draft = reactive({
  cambios_asistente: OFF,
  cambios_por_dia: 20,
  cambios_por_hora: 5,
  avisos_a_clientes: 0,
  codigo_pasos: 0,
  codigo_por_dia: 5,
})
const saving = ref(false)
const signing = ref(false)
const motivo = ref('')
const password = ref('')
const error = ref('')
const signError = ref('')

const modes = computed(() => [
  { label: __('Off'), value: OFF },
  { label: __('Propose on a card'), value: ON },
])
const avisos = computed({
  get: () => Boolean(Number(draft.avisos_a_clientes)),
  set: (on) => (draft.avisos_a_clientes = on ? 1 : 0),
})
const codigo = computed({
  get: () => Boolean(Number(draft.codigo_pasos)),
  set: (on) => (draft.codigo_pasos = on ? 1 : 0),
})

function fromServer(data) {
  now.value = data || {}
  Object.assign(draft, {
    cambios_asistente: data?.modo || OFF,
    cambios_por_dia: data?.por_dia || 20,
    cambios_por_hora: data?.por_hora || 5,
    avisos_a_clientes: data?.avisos_a_clientes ? 1 : 0,
    codigo_pasos: data?.codigo ? 1 : 0,
    codigo_por_dia: data?.codigo_por_dia || 5,
  })
}

const changed = computed(() => {
  const out = {}
  const n = now.value
  if (draft.cambios_asistente !== (n.modo || OFF))
    out.cambios_asistente = draft.cambios_asistente
  if (Number(draft.cambios_por_dia) !== Number(n.por_dia))
    out.cambios_por_dia = Number(draft.cambios_por_dia)
  if (Number(draft.cambios_por_hora) !== Number(n.por_hora))
    out.cambios_por_hora = Number(draft.cambios_por_hora)
  if (Number(draft.avisos_a_clientes) !== (n.avisos_a_clientes ? 1 : 0))
    out.avisos_a_clientes = Number(draft.avisos_a_clientes)
  if (Number(draft.codigo_pasos) !== (n.codigo ? 1 : 0))
    out.codigo_pasos = Number(draft.codigo_pasos)
  if (Number(draft.codigo_por_dia) !== Number(n.codigo_por_dia))
    out.codigo_por_dia = Number(draft.codigo_por_dia)
  return out
})
const dirty = computed(() => Object.keys(changed.value).length > 0)
const loosens = computed(() => aflojaAjustes(now.value, changed.value))

async function load() {
  try {
    fromServer(await cambiosApi('leer_ajustes'))
  } catch (failure) {
    error.value = errorText(failure)
  }
}

function save() {
  error.value = ''
  if (loosens.value.length) {
    signing.value = true
    return
  }
  submit()
}

async function submit() {
  saving.value = true
  signError.value = ''
  try {
    const out = await cambiosApi('guardar_ajustes', {
      valores: changed.value,
      password: loosens.value.length ? password.value : undefined,
      motivo: loosens.value.length ? motivo.value : undefined,
    })
    fromServer(out.ajustes)
    signing.value = false
    password.value = ''
    motivo.value = ''
    toast.success(out.firmado ? __('Signed and saved') : __('Saved'))
  } catch (failure) {
    const text = errorText(failure)
    if (signing.value) signError.value = text
    else error.value = text
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>
