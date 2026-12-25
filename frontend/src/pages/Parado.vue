<template>
  <!-- «Mover lo parado»: how much money is stopped, what came back this month,
       and one play at a time to get the rest moving (doco.parados). -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    data-parado
  >
    <AppBar
      title="Mover lo parado"
      context="Productos"
      :back="{ name: 'Productos' }"
      back-label="Volver a Productos"
      :loading="mesa.cargando.value && !!t"
    >
      <template #actions>
        <button
          v-if="t?.puede"
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          aria-label="Qué cuenta como parado"
          title="Qué cuenta como parado"
          data-parado-ajustes
          @click="abreAjustes"
        >
          <span class="lucide-settings-2 size-5" aria-hidden="true" />
        </button>
      </template>
    </AppBar>

    <EmptyState
      v-if="mesa.problema.value && !t"
      state="error"
      :title="mesa.problema.value.title"
      :message="mesa.problema.value.detail"
      action="Reintentar"
      @action="mesa.cargar()"
    />
    <div
      v-else-if="!t"
      class="mx-auto grid w-full max-w-xl gap-3 px-4 py-3"
      role="status"
      aria-label="Viendo qué está parado…"
    >
      <div class="h-10 animate-pulse rounded-6 bg-surface-gray-2" />
      <div class="h-[60dvh] animate-pulse rounded-8 bg-surface-gray-2" />
    </div>

    <template v-else>
      <div
        class="mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col lg:max-w-5xl lg:px-6"
      >
        <header v-if="t.puede" class="flex-none px-4 pt-1 sm:px-0">
          <div class="flex items-end justify-between gap-4">
            <p class="num leading-tight">
              <span
                class="block text-2xl font-bold text-ink-gray-9"
                data-parado-total
                >{{ pesos(parado, moneda) }}</span
              >
              <span class="text-sm text-ink-gray-6">parados</span>
            </p>
            <p class="num text-right leading-tight" role="status">
              <span
                class="block text-2xl font-bold"
                :class="
                  t.regreso?.dinero > 0 ? 'text-ink-green-7' : 'text-ink-gray-6'
                "
                data-parado-regreso
                >{{ pesos(t.regreso?.dinero, moneda) }}</span
              >
              <span class="text-sm text-ink-gray-6">regresó este mes</span>
            </p>
          </div>
          <div
            class="mt-2 flex h-3 gap-0.5 overflow-hidden rounded-full"
            aria-hidden="true"
          >
            <span
              v-for="(f, i) in tira"
              :key="f.clave"
              class="transition-[flex-grow] duration-300 motion-reduce:transition-none"
              :class="
                f.clave === 'juego'
                  ? 'bg-surface-green-6'
                  : TONOS[i % TONOS.length]
              "
              :style="{ flexGrow: f.parte, flexBasis: 0 }"
            />
          </div>
          <p
            class="num mt-1 flex justify-between gap-3 text-sm text-ink-gray-6"
          >
            <span>{{ masPesado }}</span>
            <span v-if="t.en_juego" class="text-ink-green-7" data-parado-juego
              >{{ pesos(t.en_juego, moneda) }} en juego</span
            >
          </p>
        </header>
        <p
          v-else
          class="mx-4 rounded-6 bg-surface-gray-1 px-4 py-3 text-base text-ink-gray-7 sm:mx-0"
          data-parado-solo-ve
        >
          {{ t.porque }}
        </p>

        <FilterChips
          v-if="t.puede && mesa.chips.value.length > 1"
          v-model="mesa.filtro.value"
          class="flex-none sm:-ml-4"
          :chips="mesa.chips.value"
          label="Qué ver"
        />

        <p
          v-if="dijo && !['marcha', 'costos'].includes(mesa.filtro.value)"
          role="status"
          class="mx-4 mb-2 flex-none rounded-6 bg-surface-gray-2 px-4 py-2.5 text-base text-ink-gray-8 sm:mx-0"
          data-parado-dijo
        >
          {{ dijo }}
        </p>

        <div class="flex min-h-0 flex-1 gap-8">
          <div class="flex min-h-0 min-w-0 flex-1 flex-col lg:max-w-md">
            <ParadoMarcha
              v-if="!t.puede || mesa.filtro.value === 'marcha'"
              :filas="t.en_marcha"
              :terminadas="t.terminadas"
              :moneda="moneda"
              :puede="t.puede"
              @abrir="abre"
              @cambiar="cambia"
            />
            <ParadoCostos
              v-else-if="mesa.filtro.value === 'costos'"
              :raros="t.raros"
              :moneda="moneda"
              @aclara="mesa.aclararCosto"
            />
            <template v-else>
              <ParadoMazo
                :mesa="mesa"
                :moneda="moneda"
                :fin="t.fin"
                @decidida="decidida"
              />
              <form
                class="mx-4 mb-3 flex flex-none items-center gap-1 rounded-6 bg-surface-gray-2 pl-4 pr-1 sm:mx-0"
                data-parado-pide
                @submit.prevent="pide"
              >
                <span
                  class="lucide-sparkles size-4 flex-none text-ink-gray-6"
                  aria-hidden="true"
                />
                <input
                  v-model="texto"
                  class="min-h-12 min-w-0 flex-1 border-0 bg-transparent px-2 text-base text-ink-gray-9 placeholder:text-ink-gray-6 focus:outline-none focus:ring-0"
                  aria-label="Dile qué quieres mover"
                  :placeholder="ejemplo"
                  autocomplete="off"
                  enterkeyhint="send"
                />
                <button
                  type="submit"
                  class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-4 disabled:opacity-40"
                  :disabled="!texto.trim() || pidiendo"
                  aria-label="Proponer"
                  title="Proponer"
                >
                  <span
                    :class="
                      pidiendo
                        ? 'lucide-loader-circle animate-spin motion-reduce:animate-none'
                        : 'lucide-arrow-up'
                    "
                    class="size-5"
                    aria-hidden="true"
                  />
                </button>
              </form>
            </template>
          </div>
          <aside
            v-if="t.puede && !['marcha', 'costos'].includes(mesa.filtro.value)"
            class="hidden min-h-0 min-w-0 flex-1 flex-col lg:flex"
            aria-label="En marcha"
          >
            <ParadoMarcha
              :filas="t.en_marcha"
              :terminadas="t.terminadas"
              :moneda="moneda"
              :puede="t.puede"
              @abrir="abre"
              @cambiar="cambia"
            />
          </aside>
        </div>
      </div>
    </template>

    <ParadoJugada
      v-if="hojaLista"
      v-model:open="hoja"
      :j="elegida"
      :abrir="mesa.abrir"
      :moneda="moneda"
      :puede="t?.puede"
      :publica="t?.publica"
      :ocupado="ocupado"
      @deshacer="(d) => hace('deshacer', d)"
      @extender="(d) => hace('extender', d)"
      @detener="(d) => hace('detener', d)"
      @publicar="(d) => hace('publicar', d)"
    />
    <ParadoAjustes
      v-if="ajustesListos"
      v-model:open="ajustes"
      :ajustes="t?.ajustes"
      :guardar="mesa.guardarAjustes"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { AppBar, EmptyState, FilterChips } from '@/components/ui'
import ParadoMazo from '@/components/parado/ParadoMazo.vue'
import ParadoMarcha from '@/components/parado/ParadoMarcha.vue'
import { problemOf } from '@/composables/useProductos'
import { useParado } from '@/composables/useParado'
import { franja, pesos } from '@/utils/parado'

const ParadoCostos = defineAsyncComponent(
  () => import('@/components/parado/ParadoCostos.vue'),
)
const ParadoJugada = defineAsyncComponent(
  () => import('@/components/parado/ParadoJugada.vue'),
)
const ParadoAjustes = defineAsyncComponent(
  () => import('@/components/parado/ParadoAjustes.vue'),
)

const TONOS = [
  'bg-surface-gray-6',
  'bg-surface-gray-5',
  'bg-surface-gray-4',
  'bg-surface-gray-3',
]

const route = useRoute()
const router = useRouter()
const mesa = useParado({
  avisa: (texto, tipo) =>
    tipo === 'error' ? toast.error(texto) : toast.success(texto),
})
const t = computed(() => mesa.tablero.value)
const moneda = computed(() => t.value?.moneda || '')
const parado = computed(() =>
  Math.max(0, (t.value?.dinero?.parado || 0) - (t.value?.en_juego || 0)),
)
const tira = computed(() =>
  t.value?.dinero
    ? franja(
        { ...t.value.dinero, parado: t.value.dinero.parado },
        t.value.en_juego,
      )
    : [],
)
const masPesado = computed(() => {
  const g = t.value?.dinero?.grupos?.[0]
  return g ? `Lo más: ${g.grupo}, ${pesos(g.parado, moneda.value)}` : ''
})
const ejemplo = computed(() => {
  const g = t.value?.dinero?.grupos?.[0]?.grupo
  return g ? `${g} al costo por 15 días` : 'Qué quieres mover'
})

function decidida({ j, hecha }) {
  hecha.espera?.then((dicho) => {
    if (!dicho) return
    toast.success(`En marcha: ${j.dice}`, {
      action: { label: 'Ver', onClick: () => abre(dicho) },
    })
  })
}

const texto = ref('')
const dijo = ref('')
const pidiendo = ref(false)
async function pide() {
  if (pidiendo.value || !texto.value.trim()) return
  pidiendo.value = true
  try {
    const dicho = await mesa.pedir(texto.value.trim())
    // a play says its own why on its card
    dijo.value = dicho.jugada ? '' : dicho.dice
    if (dicho.jugada) texto.value = ''
  } catch (error) {
    dijo.value = problemOf(error).detail || problemOf(error).title
  } finally {
    pidiendo.value = false
  }
}

const hoja = ref(false)
const hojaLista = ref(false)
const elegida = ref(null)
const ocupado = ref('')
function abre(j) {
  elegida.value = j
  hojaLista.value = true
  hoja.value = true
}
async function hace(que, d) {
  ocupado.value = que
  try {
    if (que === 'publicar') {
      const { post } = await mesa.publicar(d.name)
      hoja.value = false
      router.push(`/social?post=${encodeURIComponent(post)}`)
      return
    }
    if (que === 'extender') {
      const nueva = await mesa.extender(d, 15)
      elegida.value = { ...elegida.value, hasta: nueva.hasta }
      toast.success('15 días más')
      return
    }
    if (que === 'deshacer') await mesa.quitarla(d)
    else await mesa.detener(d)
    hoja.value = false
    toast.success(que === 'deshacer' ? 'Quedó como estaba' : 'Terminada')
  } catch (error) {
    toast.error(problemOf(error).detail || problemOf(error).title)
  } finally {
    ocupado.value = ''
  }
}
/** A play that goes badly ends here, and what comes next for it is proposed. */
async function cambia(j) {
  try {
    await mesa.detener(j)
    mesa.filtro.value = ''
    dijo.value = 'Terminada. Lo siguiente que le toca ya está en la fila.'
  } catch (error) {
    toast.error(problemOf(error).detail || problemOf(error).title)
  }
}

const ajustes = ref(false)
const ajustesListos = ref(false)
function abreAjustes() {
  ajustesListos.value = true
  ajustes.value = true
}

onMounted(async () => {
  await mesa.cargar()
  const ver = String(route.query.ver || '')
  if (['marcha', 'costos'].includes(ver)) mesa.filtro.value = ver
})
</script>
