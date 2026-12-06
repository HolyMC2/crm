<template>
  <!-- What the owner decides about received CFDI: the nightly SAT download,
       the capped automatic expense (raising it asks for the password and a
       reason) and the passwords of the suppliers' ZIPs that wait. -->
  <BottomSheet
    :open="open"
    title="Ajustes de CFDI"
    :dismissible="!busy"
    layer="archivos-ajustes-cfdi"
    @update:open="(v) => emit('update:open', v)"
  >
    <div v-if="!saved" class="space-y-3" role="status" aria-label="Cargando…">
      <div
        v-for="n in 3"
        :key="n"
        class="h-14 animate-pulse rounded-6 bg-surface-gray-2"
      />
    </div>
    <div v-else class="space-y-4" data-ajustes-cfdi>
      <Switch
        v-model="form.descarga"
        label="Traer los CFDI del SAT cada noche"
        data-ajustes-descarga
      />
      <Field
        v-model="form.tope"
        type="money"
        :currency="saved.moneda"
        label="Gasto automático hasta (0 lo apaga)"
        inputmode="decimal"
        data-ajustes-tope
      />
      <template v-if="sube">
        <Field
          v-model="form.motivo"
          type="textarea"
          label="Por qué lo subes"
          :rows="2"
          :error="errors.motivo"
          data-ajustes-motivo
        />
        <Field
          v-model="form.password"
          type="password"
          autocomplete="current-password"
          label="Tu contraseña de Muelle"
          :error="errors.password"
          data-ajustes-password
        />
      </template>
      <p
        v-else-if="saved.gasto_automatico_tope && saved.gasto_automatico_motivo"
        class="text-sm text-ink-gray-7"
      >
        {{ saved.gasto_automatico_motivo }}
      </p>

      <ListGroup
        v-if="zips.length"
        tag="ul"
        aria-label="ZIP que esperan su contraseña"
        data-ajustes-zips
      >
        <li v-for="z in zips" :key="z.name" class="space-y-2 px-4 py-3">
          <p class="text-base text-ink-gray-9">
            {{ z.proveedor || z.remitente }}
          </p>
          <p class="truncate text-sm text-ink-gray-6">{{ z.nombre_archivo }}</p>
          <div class="flex items-start gap-2">
            <Field
              v-model="zipPasswords[z.name]"
              class="min-w-0 flex-1"
              type="password"
              autocomplete="off"
              label="Contraseña de sus ZIP"
            />
            <Button
              class="mt-1 min-h-12 flex-none"
              label="Abrir"
              :loading="busy === z.name"
              :disabled="!!busy || !zipPasswords[z.name]"
              @click="abrir(z)"
            />
          </div>
        </li>
      </ListGroup>
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        {{ problem }}
      </p>
      <p v-if="note" role="status" class="text-sm text-ink-gray-7">
        {{ note }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        variant="solid"
        label="Guardar"
        :loading="busy === 'guardar'"
        :disabled="!!busy || !saved"
        data-ajustes-guardar
        @click="guardar"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, Field, ListGroup, Switch } from '@/components/ui'
import { archivosApi, problem as guardOf } from '@/composables/useArchivos'
import { errorText } from '@/utils/errorText'
import { capChange } from './cfdiCola'

const AJUSTES = 'erpnext_mexico_compliance.fiscal.ajustes_cfdi'
const ZIPS = 'erpnext_mexico_compliance.fiscal.captacion_correo'

const props = defineProps({ open: { type: Boolean, default: false } })
const emit = defineEmits(['update:open', 'saved'])
const saved = ref(null)
const zips = ref([])
const busy = ref('')
const problem = ref('')
const note = ref('')
const errors = reactive({ motivo: '', password: '' })
const zipPasswords = reactive({})
const form = reactive({ descarga: true, tope: 0, motivo: '', password: '' })

const sube = computed(
  () => capChange(saved.value?.gasto_automatico_tope, form.tope) === 'sube',
)

function say(error) {
  const known = guardOf(error)
  // A guard or an ended session says its own sentence; else what the server said.
  return ['error', 'permission'].includes(known.code)
    ? errorText(error, known.message)
    : known.message
}

async function load() {
  problem.value = ''
  note.value = ''
  try {
    const [ajustes, retenidos] = await Promise.all([
      archivosApi(`${AJUSTES}.ver`),
      archivosApi(`${ZIPS}.zips_retenidos`).catch(() => ({ retenidos: [] })),
    ])
    saved.value = ajustes
    zips.value = retenidos?.retenidos || []
    form.descarga = !!ajustes.descarga_sat_activa
    form.tope = Number(ajustes.gasto_automatico_tope) || 0
    form.motivo = ''
    form.password = ''
  } catch (error) {
    problem.value = say(error)
  }
}
watch(
  () => props.open,
  (open) => open && load(),
  { immediate: true },
)

async function guardar() {
  errors.motivo =
    sube.value && form.motivo.trim().length < 8 ? 'Escribe el motivo' : ''
  errors.password = sube.value && !form.password ? 'Escribe tu contraseña' : ''
  if (errors.motivo || errors.password) return
  busy.value = 'guardar'
  problem.value = ''
  try {
    const result = await archivosApi(`${AJUSTES}.guardar`, {
      values: JSON.stringify({
        descarga_sat_activa: form.descarga ? 1 : 0,
        gasto_automatico_tope: Number(form.tope) || 0,
      }),
      motivo: form.motivo,
      ...(sube.value ? { password: form.password } : {}),
    })
    if (result?.ok === false) {
      if (result.clave === 'motivo') errors.motivo = result.mensaje
      else errors.password = result.mensaje
      return
    }
    saved.value = result
    emit('saved', result)
    emit('update:open', false)
  } catch (error) {
    problem.value = say(error)
  } finally {
    form.password = ''
    busy.value = ''
  }
}

async function abrir(z) {
  busy.value = z.name
  problem.value = ''
  note.value = ''
  try {
    const result = z.proveedor
      ? await archivosApi(`${ZIPS}.contrasena_proveedor`, {
          proveedor: z.proveedor,
          password: zipPasswords[z.name],
        })
      : await archivosApi(`${ZIPS}.abrir_zip`, {
          documento: z.name,
          password: zipPasswords[z.name],
        })
    if (result?.ok === false) problem.value = result.mensaje
    else {
      note.value = result?.mensaje || 'Se abrió.'
      await load()
    }
  } catch (error) {
    problem.value = say(error)
  } finally {
    zipPasswords[z.name] = ''
    busy.value = ''
  }
}
</script>
