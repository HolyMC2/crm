<template>
  <!-- «Cómo llega» for one account: its notices (set on the Avisos page),
       its statement by mail (the mailbox, the bank's exact sender, the
       usual day, when to warn, the PDF's password) and what waits. -->
  <BottomSheet
    :open="open"
    title="Cómo llega"
    :subtitle="label"
    :dismissible="!busy"
    layer="bancos-estado-canal"
    @update:open="(v) => emit('update:open', v)"
  >
    <div v-if="!vista" class="space-y-3" role="status" aria-label="Cargando…">
      <div
        v-for="n in 3"
        :key="n"
        class="h-14 animate-pulse rounded-6 bg-surface-gray-2"
      />
    </div>
    <div v-else class="space-y-4" data-bancos-estado-canal>
      <ListGroup tag="ul" aria-label="Cómo llega">
        <li>
          <ListRow
            title="Avisos del banco"
            :subtitle="avisosLine(vista)"
            icon="lucide-bell-ring"
            :to="{ name: 'BancoAvisos', query: companyQuery }"
          >
            <template #trailing>
              <span
                class="lucide-chevron-right size-5 text-ink-gray-5"
                aria-hidden="true"
              />
            </template>
          </ListRow>
        </li>
        <li>
          <ListRow
            title="Último estado"
            :subtitle="ultimoEstadoLine(vista, currency)"
            icon="lucide-file-text"
          />
        </li>
      </ListGroup>

      <ul
        v-if="senales.length"
        class="space-y-2"
        aria-label="Por revisar"
        data-bancos-estado-senales
      >
        <li
          v-for="(s, i) in senales"
          :key="i"
          class="rounded-6 bg-surface-amber-2 px-3 py-2 text-sm text-ink-amber-8"
        >
          {{ s.texto }}
        </li>
      </ul>

      <Switch
        v-model="form.activo"
        label="Estado de cuenta por correo"
        data-bancos-estado-correo
      />
      <template v-if="form.activo">
        <Field
          v-model="form.buzonKey"
          type="select"
          label="Buzón donde llega"
          :options="buzonOptions"
          :placeholder="buzonOptions.length ? 'Elige el buzón' : 'Sin buzones'"
          :error="errors.buzon"
        />
        <div class="flex items-start gap-2">
          <Field
            v-model="form.remitente"
            class="min-w-0 flex-1"
            label="Remitente exacto del banco"
            type="email"
            :error="errors.remitente"
          />
          <button
            type="button"
            class="press mt-1 flex size-12 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 disabled:opacity-50"
            aria-label="Buscar el remitente en el buzón"
            title="Buscar el remitente en el buzón"
            :aria-busy="busy === 'buscar'"
            :disabled="!!busy || !form.buzonKey"
            data-bancos-estado-buscar
            @click="buscar"
          >
            <span
              :class="
                busy === 'buscar'
                  ? 'lucide-loader-circle animate-spin'
                  : 'lucide-search'
              "
              class="size-5"
              aria-hidden="true"
            />
          </button>
        </div>
        <div
          v-if="encontrados.length"
          class="flex flex-wrap gap-2"
          role="group"
          aria-label="Remitentes del banco en el buzón"
        >
          <button
            v-for="r in encontrados"
            :key="r.remitente"
            type="button"
            class="press"
            :class="chipClass(form.remitente === r.remitente)"
            :aria-pressed="form.remitente === r.remitente"
            @click="pick(r)"
          >
            {{ r.remitente }} · {{ r.correos }}
          </button>
        </div>
        <Field
          v-if="pideServidor || form.autenticador"
          v-model="form.autenticador"
          label="Servidor que revisa la firma"
          autocapitalize="off"
          :error="errors.autenticador"
          data-bancos-estado-servidor
        />
        <Field v-model="form.asunto" label="El asunto contiene" />
        <div class="grid grid-cols-2 gap-2">
          <Field
            v-model="form.dia"
            type="number"
            label="Día que suele llegar"
            inputmode="numeric"
          />
          <Field
            v-model="form.avisoDias"
            type="number"
            label="Avisar días después"
            inputmode="numeric"
          />
        </div>
        <Field
          v-model="form.identidad"
          type="password"
          autocomplete="new-password"
          :label="
            vista.tiene_identidad
              ? 'Número completo de la cuenta (guardado)'
              : 'Número completo de la cuenta'
          "
          :error="errors.identidad"
        />
      </template>
      <Field
        v-model="form.contrasena"
        type="password"
        autocomplete="new-password"
        :label="
          vista.tiene_contrasena
            ? 'Contraseña del PDF (guardada)'
            : 'Contraseña del PDF, si tiene'
        "
        data-bancos-estado-contrasena
      />
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        variant="solid"
        label="Guardar"
        :loading="busy === 'guardar'"
        :disabled="!!busy || !vista"
        data-bancos-estado-guardar
        @click="guardar"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Button } from 'frappe-ui'
import {
  BottomSheet,
  Field,
  ListGroup,
  ListRow,
  Switch,
  chipClass,
} from '@/components/ui'
import { errorText } from './bancos'
import {
  avisosLine,
  buzonKey,
  canalValues,
  estadosApi,
  needsServer,
  splitBuzon,
  ultimoEstadoLine,
} from './estados'

const props = defineProps({
  open: { type: Boolean, default: false },
  company: { type: String, default: '' },
  cuenta: { type: String, required: true },
  label: { type: String, default: '' },
  currency: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'saved'])
const route = useRoute()
const vista = ref(null)
const busy = ref('')
const problem = ref('')
const encontrados = ref([])
const errors = reactive({
  buzon: '',
  remitente: '',
  identidad: '',
  autenticador: '',
})
const form = reactive({
  activo: false,
  buzonKey: '',
  remitente: '',
  asunto: '',
  autenticador: '',
  dia: 0,
  avisoDias: 5,
  identidad: '',
  contrasena: '',
})

const companyQuery = computed(() =>
  route.query.empresa ? { empresa: route.query.empresa } : {},
)
const buzonOptions = computed(() =>
  (vista.value?.buzones || []).map((b) => ({
    value: buzonKey(b),
    label: b.label,
  })),
)
const senales = computed(() => vista.value?.senales || [])
const pideServidor = computed(() =>
  needsServer(vista.value?.buzones, form.buzonKey),
)

function fill(v) {
  vista.value = v
  const canal = v?.canal || {}
  form.activo = !!canal.activo
  form.buzonKey = canal.buzon
    ? buzonKey({ tipo: canal.buzon_tipo, name: canal.buzon })
    : ''
  form.remitente = canal.remitente || ''
  form.asunto = canal.asunto || ''
  form.autenticador = canal.autenticador || ''
  form.dia = canal.dia_habitual || 0
  form.avisoDias = canal.aviso_dias || 5
  form.identidad = ''
  form.contrasena = ''
}

async function load() {
  problem.value = ''
  encontrados.value = []
  try {
    fill(
      await estadosApi('canal', {
        company: props.company,
        bank_account: props.cuenta,
      }),
    )
  } catch (error) {
    problem.value = errorText(error)
  }
}
watch(
  () => [props.open, props.cuenta],
  ([open]) => open && load(),
  { immediate: true },
)

async function buscar() {
  busy.value = 'buscar'
  problem.value = ''
  try {
    const { tipo, name } = splitBuzon(form.buzonKey)
    const result = await estadosApi('remitentes_del_buzon', {
      company: props.company,
      bank_account: props.cuenta,
      buzon: name,
      buzon_tipo: tipo,
    })
    encontrados.value = result.remitentes || []
    if (result.autenticador && !form.autenticador)
      form.autenticador = result.autenticador
    if (!encontrados.value.length) problem.value = result.nota || ''
    else if (!form.remitente) pick(encontrados.value[0])
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
  }
}
function pick(r) {
  form.remitente = r.remitente
  if (!form.asunto && r.asunto) form.asunto = r.asunto
}

function validate() {
  errors.buzon = form.activo && !form.buzonKey ? 'Elige el buzón' : ''
  errors.remitente =
    form.activo && !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(form.remitente)
      ? 'Escribe la dirección exacta, estados@banco.mx'
      : ''
  errors.identidad =
    form.activo && !vista.value?.tiene_identidad && !form.identidad
      ? 'Sin él un estado por correo no prueba que es de esta cuenta'
      : ''
  errors.autenticador =
    form.activo && pideServidor.value && !form.autenticador.trim()
      ? 'Sin él no sé si el banco firmó el correo'
      : ''
  return (
    !errors.buzon &&
    !errors.remitente &&
    !errors.identidad &&
    !errors.autenticador
  )
}

async function guardar() {
  if (!validate()) return
  busy.value = 'guardar'
  problem.value = ''
  try {
    const { tipo, name } = splitBuzon(form.buzonKey)
    const values = canalValues({ ...form, buzon: name, buzonTipo: tipo })
    const result = await estadosApi('guardar_canal', {
      company: props.company,
      bank_account: props.cuenta,
      values: JSON.stringify(values),
      statement_password: form.contrasena,
      account_identity: form.identidad,
    })
    fill(result)
    emit('saved', result)
    emit('update:open', false)
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    busy.value = ''
    form.contrasena = ''
    form.identidad = ''
  }
}
</script>
