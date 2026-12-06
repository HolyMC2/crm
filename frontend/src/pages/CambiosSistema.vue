<template>
  <div class="flex h-full min-w-0 flex-1 flex-col overflow-y-auto">
    <!-- Ajustes › Cambios del sistema (doco cambios): every change to the
         configuration with its diff and test, «Deshacer» and «Probar otra
         vez»; the avisos to customers waiting for review; the webhook
         destinations the owner approved. -->
    <AppBar
      v-if="isPhone"
      back
      back-label="Ajustes"
      title="Cambios del sistema"
      :loading="loading"
    />
    <div class="mx-auto w-full max-w-3xl space-y-3 px-4 pb-24 pt-3">
      <header v-if="!isPhone" class="flex items-center gap-3">
        <h1 class="flex-1 text-xl font-semibold text-ink-gray-9">
          Cambios del sistema
        </h1>
      </header>
      <Segmented
        v-model="vista"
        :options="SECCIONES"
        label="Vista"
        fit="content"
      />

      <!-- Cambios -->
      <template v-if="vista === 'cambios'">
        <FilterChips v-model="estado" :chips="VISTAS" label="Estado" />
        <EmptyState
          v-if="loading && !rows.length"
          state="loading"
          title="Cargando cambios…"
        />
        <EmptyState
          v-else-if="error && !rows.length"
          state="error"
          title="No se pudieron cargar los cambios"
          :message="error"
          action="Reintentar"
          @action="load"
        />
        <EmptyState
          v-else-if="!rows.length"
          title="Sin cambios todavía"
          message="Lo que cambies en Scripts, Impresión o Automatizaciones, o le pidas al asistente, queda aquí con su «Deshacer»."
        />
        <ListGroup v-if="rows.length" tag="ul">
          <li v-for="row in rows" :key="row.name">
            <ListRow
              :title="row.titulo"
              :subtitle="`${quienYPorDonde(row)} · ${formatDate(row.aplicado_en || row.creado)}`"
              :data-cambio="row.name"
              @click="abrir(row.name)"
            >
              <template #trailing>
                <StatusChip
                  :label="estadoDe(row.estado).label"
                  :tone="TONO[estadoDe(row.estado).tone]"
                />
              </template>
            </ListRow>
          </li>
        </ListGroup>
        <button
          v-if="hayMas"
          type="button"
          :class="BTN.text"
          @click="load(true)"
        >
          Ver más
        </button>
      </template>

      <!-- Por revisar -->
      <template v-else-if="vista === 'revisar'">
        <EmptyState
          v-if="!revisar.length && !loading"
          title="Nada por revisar"
          :message="
            revisarMotivo ||
            'Los avisos a clientes esperan aquí antes de salir.'
          "
        />
        <ListGroup v-else tag="ul">
          <li
            v-for="row in revisar"
            :key="row.name"
            class="flex items-center gap-2 pr-3"
            :data-revisar="row.name"
          >
            <ListRow
              class="min-w-0 flex-1"
              :title="row.asunto"
              :subtitle="primerDestinatario(row)"
            />
            <button
              type="button"
              class="press inline-flex min-h-11 items-center rounded-full px-3 text-base text-ink-gray-8"
              :disabled="busy === row.name"
              @click="descartar(row)"
            >
              Descartar
            </button>
            <button
              type="button"
              class="press inline-flex min-h-11 items-center rounded-full bg-surface-gray-2 px-4 text-base-medium text-ink-gray-9"
              :disabled="busy === row.name"
              @click="enviar(row)"
            >
              Mandar
            </button>
          </li>
        </ListGroup>
      </template>

      <!-- Destinos -->
      <template v-else>
        <EmptyState
          v-if="!destinos.length && !loading"
          title="Sin destinos aprobados"
          message="Cada dominio al que un webhook manda datos se aprueba en su tarjeta y queda aquí."
        />
        <ListGroup v-else tag="ul">
          <li
            v-for="row in destinos"
            :key="row.host"
            class="flex items-center gap-2 pr-3"
            :data-destino="row.host"
          >
            <ListRow
              class="min-w-0 flex-1"
              icon="lucide-globe"
              :title="row.host"
              :subtitle="destinoLinea(row)"
            />
            <button
              v-if="row.activo"
              type="button"
              class="press inline-flex min-h-11 items-center rounded-full px-3 text-base"
              :class="
                quitando === row.host
                  ? 'bg-surface-red-7 text-white'
                  : 'text-ink-gray-8'
              "
              :aria-label="`Quitar ${row.host}`"
              @click="quitar(row)"
            >
              {{ quitando === row.host ? 'Quitar' : 'Quitar…' }}
            </button>
          </li>
        </ListGroup>
      </template>
    </div>

    <BottomSheet
      :open="Boolean(abierto)"
      :title="abierto?.titulo || 'Cambio'"
      :subtitle="abierto ? estadoDe(abierto.estado).label : ''"
      @update:open="(value) => !value && cerrar()"
    >
      <div v-if="abierto" class="space-y-3" data-cambio-detalle>
        <p class="text-base text-ink-gray-7">
          {{ quienYPorDonde(abierto) }},
          {{ formatDate(abierto.aplicado_en || abierto.creado) }}
          <template v-if="abierto.motivo">: «{{ abierto.motivo }}»</template>
        </p>
        <p
          v-if="abierto.prueba"
          class="rounded-6 bg-surface-gray-1 p-3 text-base text-ink-gray-8"
          data-prueba
        >
          {{ abierto.prueba }}
        </p>
        <div
          v-if="abierto.prueba_otra_vez"
          class="space-y-1 rounded-6 bg-surface-gray-1 p-3"
          data-prueba-otra-vez
        >
          <p class="text-sm text-ink-gray-6">
            Probado otra vez, {{ formatDate(abierto.prueba_otra_vez_en) }}
          </p>
          <p class="text-base text-ink-gray-8">{{ abierto.prueba_otra_vez }}</p>
        </div>
        <ul class="space-y-3">
          <li
            v-for="line in abierto.lineas"
            :key="line.n"
            class="space-y-1"
            :data-linea="line.n"
          >
            <div class="flex items-start gap-2">
              <p class="min-w-0 flex-1 text-base-medium text-ink-gray-9">
                {{ line.etiqueta }}
              </p>
              <StatusChip
                :label="LINEA[line.estado] || line.estado"
                :tone="line.estado === 'Fallida' ? 'danger' : 'neutral'"
              />
            </div>
            <p
              v-if="line.cambio_despues"
              class="text-sm text-[var(--muelle-status-orange-ink)]"
            >
              Alguien lo cambió después: no se regresa solo.
            </p>
            <p v-if="line.error" class="text-sm text-ink-red-6">
              {{ line.error }}
            </p>
            <pre
              v-if="line.diff"
              class="overflow-x-auto whitespace-pre-wrap break-words rounded-4 bg-surface-gray-1 p-2 font-mono text-sm"
            ><span
                v-for="(part, i) in lineasDiff(line.diff)"
                :key="i"
                :class="DIFF[part.kind]"
              >{{ part.text }}
</span></pre>
          </li>
        </ul>
        <p v-if="error" class="text-sm text-ink-red-6">{{ error }}</p>
      </div>
      <template #actions>
        <button
          type="button"
          :class="BTN.tonal"
          :disabled="busy === 'probar'"
          data-probar
          @click="probar"
        >
          Probar otra vez
        </button>
        <button
          v-if="abierto?.deshacible"
          type="button"
          :class="BTN.filled"
          :disabled="busy === 'deshacer'"
          data-deshacer
          @click="deshacer"
        >
          Deshacer
        </button>
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  FilterChips,
  ListGroup,
  ListRow,
  Segmented,
  StatusChip,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { BTN } from '@/documentos/tools'
import { formatDate } from '@/utils/display'
import {
  VISTAS,
  cambiosApi,
  errorText,
  estadoDe,
  lineasDiff,
  quienYPorDonde,
} from '@/components/cambios/cambios'

const SECCIONES = [
  { value: 'cambios', label: 'Cambios' },
  { value: 'revisar', label: 'Por revisar' },
  { value: 'destinos', label: 'Destinos' },
]
const TONO = { gray: 'neutral', blue: 'info', green: 'success', red: 'danger' }
const LINEA = {
  Aplicada: 'Aplicada',
  Revertida: 'Deshecha',
  Fallida: 'Falló',
  Pendiente: 'Pendiente',
}
const DIFF = {
  add: 'block text-[var(--muelle-status-green-ink)]',
  del: 'block text-[var(--muelle-status-red-ink)]',
  head: 'block font-medium text-ink-gray-9',
  plain: 'block text-ink-gray-7',
}

const route = useRoute()
const router = useRouter()
const vista = ref(
  ['revisar', 'destinos'].includes(route.query.vista)
    ? route.query.vista
    : 'cambios',
)
const estado = ref('')
const rows = ref([])
const hayMas = ref(false)
const revisar = ref([])
const revisarMotivo = ref('')
const destinos = ref([])
const loading = ref(false)
const error = ref('')
const busy = ref('')
const abierto = ref(null)
const quitando = ref('')

async function load(more = false) {
  loading.value = true
  error.value = ''
  try {
    if (vista.value === 'cambios') {
      const data = await cambiosApi('lista', {
        estado: estado.value,
        inicio: more ? rows.value.length : 0,
      })
      rows.value = more ? [...rows.value, ...data.filas] : data.filas
      hayMas.value = Boolean(data.hay_mas)
    } else if (vista.value === 'revisar') {
      try {
        revisar.value = (await cambiosApi('por_revisar')) || []
        revisarMotivo.value = ''
      } catch (failure) {
        revisar.value = []
        revisarMotivo.value = errorText(failure)
      }
    } else {
      destinos.value = (await cambiosApi('destinos_lista')) || []
    }
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    loading.value = false
  }
}

async function abrir(name) {
  error.value = ''
  try {
    abierto.value = await cambiosApi('ver', { name })
    if (route.query.cambio !== name)
      router.replace({ query: { ...route.query, cambio: name } })
  } catch (failure) {
    toast.error(errorText(failure))
  }
}

function cerrar() {
  abierto.value = null
  const { cambio, ...rest } = route.query
  if (cambio) router.replace({ query: rest })
}

async function deshacer() {
  busy.value = 'deshacer'
  error.value = ''
  try {
    const out = await cambiosApi('deshacer', { name: abierto.value.name })
    abierto.value = out.cambio
    toast.success('Deshecho.')
    load()
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = ''
  }
}

async function probar() {
  busy.value = 'probar'
  error.value = ''
  try {
    const out = await cambiosApi('probar', { name: abierto.value.name })
    abierto.value = out.cambio
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    busy.value = ''
  }
}

function primerDestinatario(row) {
  const all = String(row.destinatarios || '')
    .split('\n')
    .filter(Boolean)
  if (!all.length) return ''
  return all.length > 1 ? `${all[0]} y ${all.length - 1} más` : all[0]
}

async function enviar(row) {
  busy.value = row.name
  try {
    await cambiosApi('enviar_revision', { name: row.name })
    revisar.value = revisar.value.filter((r) => r.name !== row.name)
    toast.success('Mandado.')
  } catch (failure) {
    toast.error(errorText(failure))
  } finally {
    busy.value = ''
  }
}

async function descartar(row) {
  busy.value = row.name
  try {
    await cambiosApi('descartar_revision', { name: row.name })
    revisar.value = revisar.value.filter((r) => r.name !== row.name)
    toast.success('Descartado.')
  } catch (failure) {
    toast.error(errorText(failure))
  } finally {
    busy.value = ''
  }
}

function destinoLinea(row) {
  const n = (row.webhooks || []).length
  const uso = n ? `${n} webhook${n === 1 ? '' : 's'}` : 'sin webhooks'
  return row.activo ? uso : `Quitado · ${uso}`
}

async function quitar(row) {
  if (quitando.value !== row.host) {
    quitando.value = row.host
    return
  }
  quitando.value = ''
  try {
    await cambiosApi('quitar_destino', { host: row.host })
    toast.success(`${row.host} ya no recibe datos.`)
    load()
  } catch (failure) {
    toast.error(errorText(failure))
  }
}

watch([vista, estado], () => load())
onMounted(() => {
  load()
  if (route.query.cambio) abrir(String(route.query.cambio))
})
</script>
