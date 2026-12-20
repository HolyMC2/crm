<template>
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col bg-surface-base"
    data-terminales-pago
  >
    <AppBar
      v-if="isPhone"
      back
      back-label="Ajustes del negocio"
      title="Terminales de pago"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-4xl space-y-6 px-4 pb-28 pt-3 lg:px-6">
        <div
          class="flex flex-wrap items-start justify-between gap-3"
          data-terminales-encabezado
        >
          <div v-if="!isPhone" class="space-y-1">
            <h1 class="text-2xl font-semibold text-ink-gray-9">
              Terminales de pago
            </h1>
            <p class="text-sm text-ink-gray-7">
              Empareja tus lectores de tarjeta en un toque y prueba su conexión
              antes de cobrar en caja.
            </p>
          </div>
          <Button
            label="Emparejar terminal"
            variant="solid"
            class="min-h-11"
            data-terminales-abrir-emparejar
            @click="openPairSheet()"
          />
        </div>

        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-terminales-error
        >
          {{ problem }}
          <Button
            v-if="!page"
            class="ml-2 min-h-11"
            label="Reintentar"
            data-terminales-retry
            @click="load"
          />
        </p>

        <div v-if="!page && !problem" role="status" class="space-y-3">
          <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-20 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <template v-else-if="page">
          <section
            aria-labelledby="terminales-proveedores-titulo"
            class="space-y-3"
            data-terminales-proveedores
          >
            <h2
              id="terminales-proveedores-titulo"
              class="text-base font-medium text-ink-gray-8"
            >
              Proveedores compatibles
            </h2>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <article
                v-for="prov in providers"
                :key="prov.key"
                class="flex flex-col justify-between gap-3 rounded-7 border border-outline-gray-1 bg-surface-gray-1 p-4"
                :data-proveedor-card="prov.key"
              >
                <div class="space-y-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-base font-medium text-ink-gray-9">
                      {{ prov.label }}
                    </span>
                    <StatusChip
                      :label="providerBadgeLabel(prov)"
                      :tone="providerBadgeTone(prov)"
                      :data-proveedor-estado="prov.key"
                    />
                  </div>
                  <p class="text-sm text-ink-gray-7">
                    {{ prov.description }}
                  </p>
                </div>

                <div class="flex items-center justify-between gap-2 pt-1">
                  <span class="text-sm text-ink-gray-7">
                    {{ pairedCountLabel(prov.paired_count) }}
                  </span>
                  <Button
                    label="Emparejar"
                    variant="subtle"
                    class="min-h-10"
                    :data-proveedor-emparejar="prov.key"
                    @click="openPairSheet(prov.key)"
                  />
                </div>
              </article>
            </div>
          </section>

          <section
            aria-labelledby="terminales-emparejadas-titulo"
            class="space-y-3"
            data-terminales-emparejadas
          >
            <h2
              id="terminales-emparejadas-titulo"
              class="text-base font-medium text-ink-gray-8"
            >
              Terminales emparejadas ({{ terminals.length }})
            </h2>

            <EmptyState
              v-if="!terminals.length"
              state="empty"
              title="Todavía no tienes terminales emparejadas."
              message="Elige un proveedor arriba para registrar tu primer lector en caja."
              data-terminales-vacio
            />

            <ListGroup
              v-else
              tag="ul"
              aria-label="Terminales emparejadas"
              data-terminales-lista
            >
              <li
                v-for="term in terminals"
                :key="term.name"
                class="space-y-3 px-4 py-3.5"
                :data-terminal-row="term.name"
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="text-base font-medium text-ink-gray-9">
                        {{ term.label }}
                      </span>
                      <StatusChip
                        :label="term.status_label"
                        :tone="term.status_tone"
                        :data-terminal-estado="term.name"
                      />
                    </div>
                    <p class="text-sm text-ink-gray-7">
                      {{ term.provider_label }} · Serie:
                      {{ term.device_serial }}
                    </p>
                    <p
                      v-if="
                        term.pos_profile || term.branch || term.mode_of_payment
                      "
                      class="text-sm text-ink-gray-7"
                    >
                      <span v-if="term.pos_profile">
                        Caja: {{ term.pos_profile }}
                      </span>
                      <span v-if="term.pos_profile && term.branch"> · </span>
                      <span v-if="term.branch">
                        Sucursal: {{ term.branch }}
                      </span>
                      <span
                        v-if="
                          (term.pos_profile || term.branch) &&
                          term.mode_of_payment
                        "
                      >
                        ·
                      </span>
                      <span v-if="term.mode_of_payment">
                        Método: {{ term.mode_of_payment }}
                      </span>
                    </p>
                  </div>

                  <div class="flex flex-wrap items-center gap-2">
                    <Button
                      :label="
                        testing.has(term.name) ? 'Probando…' : 'Probar conexión'
                      "
                      variant="subtle"
                      class="min-h-10"
                      :disabled="testing.has(term.name)"
                      :data-terminal-probar="term.name"
                      @click="testTerminal(term)"
                    />
                    <Button
                      label="Editar"
                      variant="ghost"
                      class="min-h-10"
                      :data-terminal-editar="term.name"
                      @click="openEditSheet(term)"
                    />
                  </div>
                </div>

                <p
                  v-if="diagnostics[term.name]"
                  role="status"
                  class="rounded-6 px-3 py-2 text-sm"
                  :class="
                    diagnostics[term.name].ok
                      ? 'bg-surface-green-1 text-ink-green-7'
                      : 'bg-surface-amber-1 text-ink-amber-7'
                  "
                  :data-terminal-guia="term.name"
                >
                  {{ diagnostics[term.name].guidance }}
                </p>
              </li>
            </ListGroup>
          </section>
        </template>
      </div>
    </div>

    <BottomSheet
      :open="sheetOpen"
      title="Emparejar terminal"
      subtitle="Captura el número de serie impreso en el lector y vincúlalo a tu caja."
      data-terminales-hoja
      @update:open="onSheetOpenChange"
    >
      <form class="space-y-4" @submit.prevent="submitPairing">
        <Field
          v-model="form.provider"
          label="Proveedor"
          type="select"
          :options="providerOptions"
          required
          data-form-provider
        />
        <Field
          v-model="form.label"
          label="Nombre en caja"
          placeholder="Ej. Caja 1 Mostrador"
          required
          data-form-label
        />
        <Field
          v-model="form.device_serial"
          label="Número de serie"
          :placeholder="selectedProviderMeta?.serial_hint || 'Ej. N500W405044'"
          required
          data-form-serial
        />
        <Field
          v-if="posProfileOptions.length"
          v-model="form.pos_profile"
          label="Caja vinculada (opcional)"
          type="select"
          :options="posProfileOptions"
          data-form-pos-profile
        />
        <Field
          v-else
          v-model="form.pos_profile"
          label="Caja vinculada (opcional)"
          placeholder="Ej. Caja Principal"
          data-form-pos-profile
        />
        <Field
          v-if="modeOptions.length"
          v-model="form.mode_of_payment"
          label="Método de pago (opcional)"
          type="select"
          :options="modeOptions"
          data-form-mode-of-payment
        />
        <Field
          v-else
          v-model="form.mode_of_payment"
          label="Método de pago (opcional)"
          :placeholder="
            selectedProviderMeta?.default_mode_of_payment || 'Ej. Tarjeta'
          "
          data-form-mode-of-payment
        />

        <p
          v-if="formError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-form-error
        >
          {{ formError }}
        </p>
      </form>

      <template #actions>
        <Button
          :label="saving ? 'Guardando…' : 'Emparejar terminal'"
          variant="solid"
          class="min-h-11 w-full"
          :disabled="saving"
          data-form-submit
          @click="submitPairing"
        />
        <Button
          label="Cancelar"
          variant="subtle"
          class="min-h-11 w-full"
          :disabled="saving"
          data-form-cancel
          @click="closeSheet"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Field,
  ListGroup,
  StatusChip,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'

const API = 'payment_terminals.api.pairing.'

const page = ref(null)
const problem = ref('')
const sheetOpen = ref(false)
const saving = ref(false)
const formError = ref('')
const testing = reactive(new Set())
const diagnostics = reactive({})

const form = reactive({
  provider: 'mercadopago',
  label: '',
  device_serial: '',
  pos_profile: '',
  mode_of_payment: '',
})

const providers = computed(() => page.value?.providers || [])
const terminals = computed(() => page.value?.terminals || [])

const providerOptions = computed(() =>
  providers.value.map((item) => ({ value: item.key, label: item.label })),
)

const posProfileOptions = computed(() => {
  const list = page.value?.pos_profiles || []
  if (!list.length) return []
  return [
    { value: '', label: 'Sin vincular todavía' },
    ...list.map((name) => ({ value: name, label: name })),
  ]
})

const modeOptions = computed(() => {
  const list = page.value?.modes_of_payment || []
  if (!list.length) return []
  return [
    { value: '', label: 'Usar predeterminado' },
    ...list.map((name) => ({ value: name, label: name })),
  ]
})

const selectedProviderMeta = computed(() =>
  providers.value.find((item) => item.key === form.provider),
)

function providerBadgeLabel(prov) {
  if (prov.support_level === 'L1') return 'Independiente'
  if (prov.enabled) return 'Activa'
  if (prov.configured) return 'Por activar'
  return 'Disponible'
}

function providerBadgeTone(prov) {
  if (prov.support_level === 'L1') return 'info'
  if (prov.enabled) return 'success'
  if (prov.configured) return 'warning'
  return 'neutral'
}

function pairedCountLabel(count) {
  const total = Number(count || 0)
  if (total === 0) return 'Sin terminales'
  if (total === 1) return '1 terminal'
  return `${total} terminales`
}

function openPairSheet(providerKey) {
  formError.value = ''
  form.provider = providerKey || providers.value[0]?.key || 'mercadopago'
  form.label = ''
  form.device_serial = ''
  form.pos_profile = ''
  form.mode_of_payment = ''
  sheetOpen.value = true
}

function openEditSheet(term) {
  formError.value = ''
  form.provider = term.provider || 'mercadopago'
  form.label = term.label || ''
  form.device_serial = term.device_serial || ''
  form.pos_profile = term.pos_profile || ''
  form.mode_of_payment = term.mode_of_payment || ''
  sheetOpen.value = true
}

function closeSheet() {
  sheetOpen.value = false
  formError.value = ''
}

function onSheetOpenChange(next) {
  sheetOpen.value = Boolean(next)
  if (!next) formError.value = ''
}

async function load() {
  problem.value = ''
  try {
    page.value = await call(`${API}listar_terminales_configuradas`)
  } catch (error) {
    problem.value = errorText(
      error,
      'No se pudieron cargar las terminales de pago. Intenta otra vez.',
    )
  }
}

async function submitPairing() {
  formError.value = ''
  if (!form.label.trim()) {
    formError.value =
      'Escribe un nombre para identificar esta terminal en caja.'
    return
  }
  if (!form.device_serial.trim()) {
    formError.value = 'Captura el número de serie de la terminal.'
    return
  }
  saving.value = true
  try {
    const res = await call(`${API}emparejar_terminal`, {
      provider: form.provider,
      device_serial: form.device_serial.trim(),
      label: form.label.trim(),
      pos_profile: form.pos_profile.trim(),
      mode_of_payment: form.mode_of_payment.trim(),
    })
    toast.success(res?.message || 'Terminal emparejada correctamente.')
    closeSheet()
    await load()
  } catch (error) {
    formError.value = errorText(
      error,
      'No se pudo emparejar la terminal. Revisa los datos e intenta otra vez.',
    )
  } finally {
    saving.value = false
  }
}

async function testTerminal(term) {
  testing.add(term.name)
  try {
    const res = await call(`${API}probar_terminal`, {
      terminal_name: term.name,
    })
    diagnostics[term.name] = {
      ok: Boolean(res?.ok),
      guidance:
        res?.guidance ||
        'Prueba completada. Verifica el estado de la terminal en caja.',
    }
    if (res?.terminal && page.value?.terminals) {
      const idx = page.value.terminals.findIndex(
        (item) => item.name === term.name,
      )
      if (idx >= 0) page.value.terminals[idx] = res.terminal
    }
    if (res?.ok) {
      toast.success(diagnostics[term.name].guidance)
    } else {
      toast.error(diagnostics[term.name].guidance)
    }
  } catch (error) {
    const message = errorText(
      error,
      'No se pudo probar la conexión de la terminal. Intenta de nuevo.',
    )
    diagnostics[term.name] = { ok: false, guidance: message }
    toast.error(message)
  } finally {
    testing.delete(term.name)
  }
}

onMounted(load)
</script>
