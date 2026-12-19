<template>
  <!-- The owner's «Reglas de aplicación»: whether every unexplained deposit
       asks whose it is, when a sale charged by transfer with no proof is a
       finding, the capped rules that apply a bank-proven payment or an
       arriving CFDI or purchase without a tap (all off until the owner turns
       one on with its cap), who reviews each source in Pendientes, and what
       the rules applied by themselves, with its undo: the row says
       «Deshaciendo» at the tap and takes the books' answer. -->
  <BottomSheet
    :open="open"
    title="Reglas de aplicación"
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

      <!-- Who reviews each source in Pendientes (the app that owns it keeps it). -->
      <template v-for="f in fuentes" :key="f.fuente">
        <ChipGroup
          v-if="ajustes.puede_cambiar"
          v-model="form.revisores[f.fuente]"
          multiple
          :label="`Revisa: ${f.label}`"
          :options="rolOpciones(f)"
          :testid="`revisores-${f.fuente}`"
        />
        <p v-else class="text-sm text-ink-gray-7">
          {{
            `Revisa: ${f.label}: ${(f.roles || []).map((r) => f.etiquetas?.[r] || r).join(', ')}`
          }}
        </p>
      </template>

      <!-- What the review rules applied by themselves, 7 days to undo. -->
      <ul
        v-if="aplicadas.length"
        class="divide-y divide-outline-gray-1 rounded-7 bg-surface-gray-1 px-4"
        aria-label="Aplicado solo"
        data-revisiones-aplicadas
      >
        <li
          v-for="a in aplicadas"
          :key="a.name"
          class="flex items-start gap-3 py-3"
          :data-revision-aplicada="a.name"
        >
          <div class="min-w-0 flex-1">
            <p class="text-sm text-ink-gray-9">{{ a.detalle }}</p>
            <p class="mt-0.5 text-sm text-ink-gray-7" data-revision-estado>
              {{ aplicadaTexto(a) }}
            </p>
            <p
              v-if="fallos[a.name]"
              role="alert"
              class="mt-0.5 text-sm text-ink-red-7"
            >
              {{ fallos[a.name] }}
            </p>
          </div>
          <Button
            v-if="a.puede_deshacer && !a.deshaciendo"
            class="min-h-11 flex-none sm:min-h-8"
            :variant="confirmando === a.name ? 'solid' : 'subtle'"
            :label="confirmando === a.name ? 'Sí, deshacer' : 'Deshacer'"
            :data-revision-deshacer="a.name"
            @click="deshacer(a)"
          />
        </li>
      </ul>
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
import { computed, reactive, ref, watch } from 'vue'
import { Button, call } from 'frappe-ui'
import {
  BottomSheet,
  ChipGroup,
  Field,
  Switch,
  chipClass,
} from '@/components/ui'
import { useTapWrites } from '@/composables/useTapWrites'
import { formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import {
  aplicadaTexto,
  depositosApi,
  reglaLabel,
  revisoresCambiados,
} from './depositos'
import { booksSaidNo } from './porExplicar'

const REVISIONES = 'doco.docoutils.revisiones.api'

const props = defineProps({
  open: { type: Boolean, default: false },
  company: { type: String, default: '' },
  /** The page's write queue (useTapWrites), shared with the deposit cards. */
  writes: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'guardado'])

const writes = props.writes || useTapWrites()
const ajustes = ref(null)
const form = ref(null)
const busy = ref(false)
const problema = ref('')
const confirmando = ref('')
// name → why its undo did not happen, under its row
const fallos = reactive({})

const fuentes = computed(() => ajustes.value?.revisores || [])
const aplicadas = computed(() => ajustes.value?.aplicadas || [])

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
    revisores: Object.fromEntries(
      (a.revisores || []).map((f) => [f.fuente, [...(f.roles || [])]]),
    ),
  }
}

function rolOpciones(f) {
  return (f.opciones || []).map((role) => ({
    value: role,
    label: f.etiquetas?.[role] || role,
  }))
}

async function load() {
  problema.value = ''
  // the rows read again carry no old reasons
  for (const name of Object.keys(fallos)) delete fallos[name]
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
    const revisores = revisoresCambiados(
      ajustes.value?.revisores,
      form.value.revisores,
    )
    ajustes.value = await depositosApi('guardar_ajustes', {
      company: props.company || ajustes.value?.company || undefined,
      cambios: {
        preguntar: form.value.preguntar,
        avisar_sin_comprobar: form.value.avisar_sin_comprobar,
        horas_sin_comprobar: Number(form.value.horas_sin_comprobar) || 24,
        reglas: form.value.reglas.map((r) => ({
          tipo: r.tipo,
          activa: r.activa,
          tope: Number(r.tope) || 0,
        })),
        ...(Object.keys(revisores).length ? { revisores } : {}),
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

function fila(name, next) {
  const rows = ajustes.value?.aplicadas || []
  const at = rows.findIndex((r) => r.name === name)
  if (at >= 0) rows[at] = next
}

// «Deshacer» then «Sí, deshacer» in place: the rule's draft dropped or its
// entry cancelled, with the person's own rights. The row answers at the tap
// and takes the answer's row; a refusal or no answer reads the rows again
// first, since one already undone counts as done.
function deshacer(a) {
  if (confirmando.value !== a.name) {
    confirmando.value = a.name
    return
  }
  confirmando.value = ''
  delete fallos[a.name]
  fila(a.name, { ...a, deshaciendo: true })
  writes.run(
    async () => {
      try {
        fila(a.name, await call(`${REVISIONES}.deshacer`, { name: a.name }))
      } catch (e) {
        const leidas = await call(`${REVISIONES}.aplicadas`, {
          company: props.company || ajustes.value?.company || undefined,
        }).catch(() => null)
        const now = leidas?.filas?.find((r) => r.name === a.name)
        if (now?.estado === 'Deshecho') return fila(a.name, now)
        fila(a.name, now || a)
        fallos[a.name] = booksSaidNo(e)
          ? errorText(e, 'No se pudo deshacer.')
          : errorText(e, 'No hubo respuesta. Intenta otra vez.')
      }
    },
    { settle: false },
  )
}
</script>
