<template>
  <!-- What was done, newest first, each batch with its «Deshacer» any day; and
       how this shop puts its prices, for whoever may choose it. -->
  <BottomSheet
    :open="open"
    title="Tandas hechas"
    :subtitle="record ? `Tu mejor día: ${cuantos(record, 'precio')}` : ''"
    @update:open="(value) => $emit('update:open', value)"
  >
    <div class="space-y-5 pb-2">
      <PaneState
        v-if="problema"
        state="error"
        :message="problema"
        action="Volver a intentar"
        @action="leer"
      />
      <div v-else-if="!tandas" class="space-y-2" aria-hidden="true">
        <div v-for="n in 3" :key="n" class="skel h-14 rounded-6" />
      </div>
      <p
        v-else-if="!tandas.length"
        class="py-4 text-base text-[var(--muelle-on-surface-variant)]"
      >
        Todavía no hay ninguna.
      </p>
      <ListGroup v-else>
        <li
          v-for="tanda in tandas"
          :key="tanda.name"
          class="flex min-h-14 items-center gap-3 px-4 py-2"
          :data-tanda-hecha="tanda.name"
        >
          <div class="min-w-0 flex-1">
            <p class="text-base text-ink-gray-9">{{ tanda.titulo }}</p>
            <p class="text-sm text-[var(--muelle-on-surface-variant)]">
              {{ cuando(tanda) }}
              <template v-if="tanda.dice">
                <span class="block text-ink-red-7" role="alert">{{
                  tanda.dice
                }}</span>
              </template>
            </p>
          </div>
          <span
            v-if="tanda.estado === 'Deshecha'"
            class="flex-none text-sm text-[var(--muelle-on-surface-variant)]"
            >Deshecha</span
          >
          <Button
            v-else
            variant="subtle"
            :loading="tanda.ocupada"
            :label="tanda.otra || 'Deshacer'"
            @click="deshacer(tanda)"
          />
        </li>
      </ListGroup>

      <section v-if="reglas" class="space-y-1" data-tandas-ajustes>
        <p
          id="tandas-final"
          class="text-sm font-medium text-[var(--muelle-on-surface-variant)]"
        >
          Los precios terminan en
        </p>
        <div
          class="flex flex-wrap gap-x-2"
          role="group"
          aria-labelledby="tandas-final"
        >
          <button
            v-for="opcion in finales"
            :key="opcion.clave"
            type="button"
            :class="chipClass(reglas.terminacion === opcion.clave)"
            :aria-pressed="
              reglas.terminacion === opcion.clave ? 'true' : 'false'
            "
            :disabled="!reglas.puede"
            :data-final="opcion.clave"
            @click="poner({ terminacion: opcion.clave })"
          >
            {{ opcion.dice }}
          </button>
        </div>
        <div class="grid grid-cols-2 gap-2 pt-2 large-text:grid-cols-1">
          <Field
            :model-value="String(reglas.salto)"
            type="select"
            label="Avisa si cambia más de"
            :disabled="!reglas.puede || reglas.salto_de_mercado"
            :options="SALTOS(reglas.salto)"
            data-tandas-salto
            @update:model-value="(salto) => poner({ salto })"
          />
          <Field
            :model-value="String(reglas.dias)"
            type="select"
            label="Un precio es viejo a los"
            :disabled="!reglas.puede"
            :options="PLAZOS(reglas.dias)"
            data-tandas-dias
            @update:model-value="(dias) => poner({ dias })"
          />
        </div>
        <!-- alone: it asks until the owner signs, on the page where every rule is signed -->
        <template v-if="solos?.puede">
          <p
            class="pt-4 text-sm font-medium text-[var(--muelle-on-surface-variant)]"
          >
            Que Muelle lo haga solo
          </p>
          <ListGroup>
            <li
              v-for="uno in solos.cuales"
              :key="uno.cual"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
              :data-solo="uno.cual"
            >
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">
                {{ uno.titulo }}
                <span
                  class="block text-sm text-[var(--muelle-on-surface-variant)]"
                  >{{ uno.pausada ? 'En pausa' : uno.nivel }}</span
                >
              </span>
              <Button
                variant="subtle"
                :label="uno.regla ? 'Ver regla' : 'Elegir'"
                @click="elegirSolo(uno)"
              />
            </li>
          </ListGroup>
        </template>
        <p
          v-if="!reglas.puede"
          class="pt-1 text-sm text-[var(--muelle-on-surface-variant)]"
        >
          Esto lo cambia el dueño.
        </p>
      </section>
    </div>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import {
  BottomSheet,
  Field,
  ListGroup,
  PaneState,
  chipClass,
} from '@/components/ui'
import { noSeDeshizo } from '@/composables/useTandas'
import { problemOf } from '@/composables/useProductos'
import { preciosTandasApi, requestId } from '@/composables/usePrecios'
import { formatDate, formatTime } from '@/utils/display'
import { cuantos, pesos } from '@/utils/tandas'

const props = defineProps({
  open: { type: Boolean, default: false },
  lista: { type: String, default: '' },
  hoy: { type: String, default: '' },
  record: { type: Number, default: 0 },
})
const emit = defineEmits(['update:open', 'cambio'])

const tandas = ref(null)
const reglas = ref(null)
const solos = ref(null)
const problema = ref('')
const router = useRouter()

const conOtra = (opciones, valor, dice) =>
  opciones.some((o) => o.value === String(valor))
    ? opciones
    : [{ value: String(valor), label: dice(valor) }, ...opciones]
const SALTOS = (valor) =>
  conOtra(
    [10, 20, 30, 50, 100].map((n) => ({ value: String(n), label: `${n} %` })),
    valor,
    (n) => `${n} %`,
  )
const PLAZOS = (valor) =>
  conOtra(
    [90, 180, 365].map((n) => ({
      value: String(n),
      label: n === 365 ? '1 año' : `${n / 30} meses`,
    })),
    valor,
    (n) => `${n} días`,
  )
const finales = computed(() => [
  { clave: 'auto', dice: 'Como hasta hoy' },
  ...(reglas.value?.finales || []).map((final) => ({
    ...final,
    dice: final.dice.replace(/^Termina en /, '…'),
  })),
])

async function leer() {
  problema.value = ''
  const args = { price_list: props.lista }
  try {
    const [hechas, ajustes, solo] = await Promise.all([
      preciosTandasApi('hechas', args),
      preciosTandasApi('ajustes', args),
      preciosTandasApi('solo'),
    ])
    tandas.value = hechas.tandas
    reglas.value = ajustes
    solos.value = solo
  } catch (error) {
    problema.value = problemOf(error).detail
  }
}
watch(
  () => props.open,
  (open) => open && leer(),
  { immediate: true },
)

function cuando(tanda) {
  const n = tanda.precios + tanda.iguales
  const partes = [
    tanda.creation.slice(0, 10) === props.hoy
      ? `Hoy, ${formatTime(tanda.creation)}`
      : formatDate(tanda.creation),
    cuantos(n, 'precio'),
  ]
  if (tanda.mas) partes.push(`${pesos(tanda.mas, tanda.moneda)} más al mes`)
  if (tanda.regla) partes.push('lo hizo Muelle solo')
  return partes.join(', ')
}
async function deshacer(tanda) {
  if (tanda.ocupada) return
  tanda.ocupada = true
  tanda.dice = ''
  try {
    const respuesta = await preciosTandasApi('deshacer', {
      request_id: requestId(),
      tanda: tanda.name,
      los_demas: tanda.otra ? 1 : 0,
    })
    if (respuesta.deshecha) {
      tanda.estado = 'Deshecha'
      emit('cambio')
    } else {
      tanda.dice = noSeDeshizo(respuesta)
      if (respuesta.quedan) tanda.otra = 'Deshacer los demás'
    }
  } catch (error) {
    tanda.dice = problemOf(error).detail
  } finally {
    tanda.ocupada = false
  }
}
/** The rule, ready to sign on «Lo que Muelle hace solo». */
async function elegirSolo(uno) {
  try {
    const { to } = uno.regla
      ? { to: '/crm/negocio/autonomia' }
      : await preciosTandasApi('proponer_solo', { cual: uno.cual })
    // the sheet closes itself when the address changes
    router.push(to.replace(/^\/crm/, ''))
  } catch (error) {
    problema.value = problemOf(error).detail
  }
}
// The choice shows at the tap; a refusal puts it back and says why.
async function poner(cambio) {
  const antes = reglas.value
  reglas.value = { ...antes, ...cambio }
  try {
    reglas.value = await preciosTandasApi('guardar_ajustes', cambio)
    emit('cambio')
  } catch (error) {
    reglas.value = antes
    problema.value = problemOf(error).detail
  }
}
</script>
