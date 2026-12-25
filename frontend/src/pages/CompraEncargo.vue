<template>
  <!-- A task with suppliers: what Muelle understands, what is about to leave,
       the live comparison, each supplier in a line, and one field to change
       its course, at the thumb. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      :back="{ name: 'ComprasProveedores' }"
      :back-label="__('Suppliers', null, 'Proveedores')"
      :context="task ? statusLine : ''"
      :title="task?.titulo || ''"
      :loading="loading && !!task"
      :stack="false"
      :bell="wide"
      island
    >
      <template v-if="task && steers" #actions>
        <button
          type="button"
          :class="ICON"
          :aria-label="paused ? __('Go on') : __('Pause', null, 'Proveedores')"
          :title="paused ? __('Go on') : __('Pause', null, 'Proveedores')"
          data-pausar
          @click="run(paused ? 'seguir' : 'pausar')"
        >
          <span
            :class="[paused ? 'lucide-play' : 'lucide-pause', 'size-5']"
            aria-hidden="true"
          />
        </button>
        <Dropdown v-if="task.dueno" :options="menu" align="end">
          <button
            type="button"
            :class="ICON"
            :aria-label="__('More', null, 'Proveedores')"
            data-mas
          >
            <span class="lucide-ellipsis size-5" aria-hidden="true" />
          </button>
        </Dropdown>
      </template>
    </AppBar>
    <PaneState
      v-if="problem"
      state="denied"
      :title="problem.title"
      :message="problem.detail"
    />
    <EmptyState v-else-if="!task" state="loading" role="status" />
    <template v-else>
      <div class="min-h-0 flex-1 overflow-y-auto pb-6" data-encargo-pagina>
        <div class="mx-auto w-full max-w-4xl space-y-6 px-4 pt-1 sm:px-6">
          <p
            class="text-lg leading-snug text-ink-gray-9"
            aria-live="polite"
            data-entiende
          >
            {{ task.entiende }}
          </p>

          <section
            v-if="task.por_salir.length"
            :aria-label="__('About to leave')"
            class="grid gap-3 lg:grid-cols-2"
            data-por-salir-lista
          >
            <MensajePorSalir
              v-for="(m, i) in task.por_salir"
              :key="m.name"
              :message="m"
              :can-write="steers && !paused"
              :lead="i === 0"
              @done="load"
            />
          </section>

          <ComparacionViva
            v-if="task.comparacion"
            :data="task.comparacion"
            :currency="task.moneda"
          />

          <ListGroup data-invitados>
            <div
              v-for="s in task.proveedores"
              :key="s.supplier"
              class="flex items-center pr-1"
            >
              <ListRow
                class="min-w-0 flex-1"
                :avatar="s.nombre"
                :title="s.nombre"
                :subtitle-lines="2"
                :to="hiloRoute(s.hilo)"
              >
                <template #subtitle>
                  <span :class="['font-medium', inviteState(s.estado).ink]">{{
                    inviteState(s.estado).label
                  }}</span
                  ><template v-if="supplierLine(s)"
                    >. {{ supplierLine(s) }}</template
                  >
                </template>
              </ListRow>
              <button
                v-if="steers"
                type="button"
                :class="ICON"
                :aria-label="
                  s.estado === 'Fuera'
                    ? __('Bring {0} back', [s.nombre])
                    : __('Leave {0} out', [s.nombre])
                "
                @click="invite(s)"
              >
                <span
                  :class="[
                    s.estado === 'Fuera' ? 'lucide-undo-2' : 'lucide-x',
                    'size-5',
                  ]"
                  aria-hidden="true"
                />
              </button>
            </div>
          </ListGroup>

          <details v-if="task.historia.length" class="text-sm text-ink-gray-7">
            <summary class="min-h-11 cursor-pointer py-2 font-medium">
              {{ __('History', null, 'Proveedores') }}
            </summary>
            <ul class="space-y-1.5 pb-2">
              <li v-for="(e, i) in task.historia" :key="i">
                {{ e.texto }}
                <span class="text-ink-gray-6"
                  >{{ e.quien }}, {{ formatDateTime(e.momento) }}</span
                >
              </li>
            </ul>
          </details>
        </div>
      </div>

      <form
        v-if="steers"
        class="flex flex-none items-end gap-2 bg-surface-gray-1 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 sm:px-6"
        data-rumbo
        @submit.prevent="steer"
      >
        <textarea
          v-model="words"
          rows="1"
          class="min-h-12 min-w-0 flex-1 resize-none rounded-6 border-0 bg-surface-gray-4 px-4 py-3 text-lg text-ink-gray-9 placeholder:text-ink-gray-7 focus:ring-2 focus:ring-[var(--muelle-accent)]"
          :placeholder="__('Change the course…')"
          :aria-label="__('Change the course…')"
          @keydown.enter.exact.prevent="steer"
        />
        <button
          type="submit"
          class="press flex size-12 flex-none items-center justify-center rounded-full bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)] disabled:text-ink-gray-5"
          :disabled="busy || !words.trim()"
          :aria-label="__('Tell Muelle')"
        >
          <span
            :class="[
              busy
                ? 'lucide-loader-circle animate-spin'
                : 'lucide-corner-down-left',
              'size-5',
            ]"
            aria-hidden="true"
          />
        </button>
      </form>
    </template>

    <BottomSheet
      v-model:open="assigning"
      :title="__('Who has it')"
      data-asignar
    >
      <ListGroup>
        <ListRow
          title="Muelle"
          icon="lucide-sparkles"
          :selected="!task?.asignado_a"
          role="button"
          tabindex="0"
          class="cursor-pointer"
          @click="assign('')"
          @keydown.enter="assign('')"
        />
        <ListRow
          v-for="p in people"
          :key="p.user"
          :avatar="p.nombre"
          :title="p.nombre"
          :selected="task?.asignado_a === p.user"
          role="button"
          tabindex="0"
          class="cursor-pointer"
          @click="assign(p.user)"
          @keydown.enter="assign(p.user)"
        />
      </ListGroup>
    </BottomSheet>
    <BottomSheet v-model:open="closing" :title="__('Close with')">
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="s in inside"
          :key="s.supplier"
          type="button"
          :class="chipClass(winners.has(s.supplier))"
          :aria-pressed="winners.has(s.supplier)"
          @click="winners.delete(s.supplier) || winners.add(s.supplier)"
        >
          {{ s.nombre }}
        </button>
      </div>
      <template #actions>
        <button type="button" :class="BTN.text" @click="closing = false">
          {{ __('Cancel') }}
        </button>
        <button
          type="button"
          :class="BTN.filled"
          :disabled="busy"
          @click="close"
        >
          {{ __('Close the task') }}
        </button>
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Dropdown, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  ListGroup,
  ListRow,
  PaneState,
  chipClass,
} from '@/components/ui'
import ComparacionViva from '@/components/compras/proveedores/ComparacionViva.vue'
import MensajePorSalir from '@/components/compras/proveedores/MensajePorSalir.vue'
import { isWide as wide } from '@/composables/breakpoint'
import { problemOf } from '@/composables/useCompras'
import {
  day,
  hiloRoute,
  inviteState,
  proveedoresApi,
  useProveedoresLive,
} from '@/composables/useProveedores'
import { BTN } from '@/documentos/tools'
import { formatDateTime } from '@/utils/display'

const route = useRoute()
const router = useRouter()
const name = computed(() => String(route.params.name || ''))
const ICON =
  'press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-8 sm:size-10'

const task = ref(null)
const problem = ref(null)
const loading = ref(false)
const busy = ref(false)
const words = ref('')
const assigning = ref(false)
const closing = ref(false)
const people = ref([])
const winners = reactive(new Set())

const paused = computed(() => task.value?.status === 'Pausado')
const alive = computed(() => ['Activo', 'Pausado'].includes(task.value?.status))
const steers = computed(() => alive.value && task.value.nivel === 'Tratar')
const inside = computed(() =>
  (task.value?.proveedores || []).filter((s) => s.estado !== 'Fuera'),
)
const STATUS = {
  Pausado: () => __('Paused', null, 'Proveedores'),
  Cerrado: () => __('Closed', null, 'Proveedores'),
  Cancelado: () => __('Cancelled', null, 'Proveedores'),
}
const statusLine = computed(() =>
  [
    STATUS[task.value.status]?.() || '',
    __('{0} has it', [task.value.lleva]),
    task.value.para_cuando ? __('for {0}', [day(task.value.para_cuando)]) : '',
  ]
    .filter(Boolean)
    .join(', '),
)
function supplierLine(s) {
  if (s.no_escribir) return __('They asked not to be written to')
  if (s.control === 'Persona')
    return s.lo_lleva ? __('{0} has it', [s.lo_lleva]) : __('A person has it')
  if (['Contestó', 'Completo'].includes(s.estado) && s.faltan.length)
    return __('Missing: {0}', [s.faltan.join(', ')])
  return s.ultimo
}

const menu = computed(() =>
  [
    alive.value && {
      label: __('Give it to someone'),
      icon: 'lucide-user-plus',
      onClick: openAssign,
    },
    alive.value && {
      label: __('Close with a winner'),
      icon: 'lucide-trophy',
      onClick: openClose,
    },
    alive.value && {
      label: __('Buy from them'),
      icon: 'lucide-shopping-cart',
      onClick: () => router.push({ name: 'CompraNueva' }),
    },
    alive.value && {
      label: __('Cancel the task'),
      icon: 'lucide-ban',
      theme: 'red',
      onClick: () => run('cerrar', { cancelar: 1 }),
    },
  ].filter(Boolean),
)

async function load() {
  loading.value = true
  try {
    task.value = await proveedoresApi('ver_encargo', { name: name.value })
    problem.value = null
  } catch (e) {
    problem.value = problemOf(e)
    task.value = null
  } finally {
    loading.value = false
  }
}
async function run(method, args = {}) {
  busy.value = true
  try {
    task.value = await proveedoresApi(method, { name: name.value, ...args })
    return true
  } catch (e) {
    toast.error(problemOf(e).detail)
    return false
  } finally {
    busy.value = false
  }
}
async function steer() {
  const texto = words.value.trim()
  if (!texto || busy.value) return
  busy.value = true
  try {
    const got = await proveedoresApi('rumbo', { name: name.value, texto })
    if (got.cambio) words.value = ''
    else toast.info(__('I did not get what changes. Say it another way.'))
    await load()
  } catch (e) {
    toast.error(problemOf(e).detail)
  } finally {
    busy.value = false
  }
}
const invite = (s) =>
  run('cambiar_encargo', {
    cambios: { [s.estado === 'Fuera' ? 'agregar' : 'quitar']: [s.supplier] },
  })
async function openAssign() {
  assigning.value = true
  try {
    people.value = await proveedoresApi('personas')
  } catch (e) {
    toast.error(problemOf(e).detail)
  }
}
async function assign(usuario) {
  if (await run('asignar', { usuario })) assigning.value = false
}
function openClose() {
  winners.clear()
  for (const s of task.value.comparacion?.proveedores || []) winners.add(s)
  closing.value = true
}
async function close() {
  if (await run('cerrar', { ganadores: [...winners] })) closing.value = false
}
load()
useProveedoresLive((event) => event.encargo === name.value, load)
</script>
