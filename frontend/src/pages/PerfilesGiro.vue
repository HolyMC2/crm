<template>
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-perfiles-giro>
    <AppBar
      v-if="isPhone"
      back
      back-label="Ajustes del negocio"
      title="Módulos por giro"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-4xl space-y-5 px-4 pb-28 pt-3 lg:px-6">
        <div v-if="!isPhone" class="space-y-1">
          <h1 class="text-2xl font-semibold text-ink-gray-9">
            Módulos por giro
          </h1>
          <p class="text-sm text-ink-gray-6">
            Activa solo los módulos que tu negocio necesita para abrir sus
            documentos sin salir de Muelle.
          </p>
        </div>

        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-perfiles-error
        >
          {{ problem }}
          <Button
            v-if="!page"
            class="ml-2 min-h-11"
            label="Reintentar"
            data-perfiles-retry
            @click="load"
          />
        </p>

        <div v-if="!page && !problem" role="status" class="space-y-3">
          <div class="h-20 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-20 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-20 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <EmptyState
          v-else-if="page && !page.perfiles.length"
          state="empty"
          title="No hay perfiles de giro configurados."
        />

        <template v-else-if="page">
          <p
            v-if="!page.puede_cambiar"
            class="text-sm text-ink-gray-7"
            data-perfiles-solo-lectura
          >
            Solo el dueño o administrador puede activar o desactivar módulos por
            giro.
          </p>

          <ListGroup
            tag="ul"
            aria-label="Perfiles por giro"
            data-perfiles-lista
          >
            <li
              v-for="perfil in page.perfiles"
              :key="perfil.key"
              class="px-4 py-3"
              :data-perfil-card="perfil.key"
            >
              <div class="flex items-start gap-3">
                <span
                  :class="[
                    perfil.icon || 'lucide-layers',
                    'mt-1 size-5 shrink-0 text-ink-gray-7',
                  ]"
                  aria-hidden="true"
                />
                <div class="min-w-0 flex-1 space-y-2">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-base font-medium text-ink-gray-9">
                      {{ perfil.label }}
                    </span>
                    <StatusChip
                      v-if="perfil.activo"
                      label="Activo"
                      tone="green"
                      :data-perfil-estado="perfil.key"
                    />
                    <StatusChip
                      v-else-if="!perfil.disponible"
                      label="Requiere aplicación"
                      tone="gray"
                      :data-perfil-estado="perfil.key"
                    />
                  </div>
                  <p class="text-sm text-ink-gray-6">
                    {{ perfil.description }}
                  </p>
                  <div
                    v-if="perfil.highlights?.length"
                    class="flex flex-wrap gap-1.5"
                  >
                    <span
                      v-for="item in perfil.highlights"
                      :key="item"
                      class="rounded-full bg-surface-gray-2 px-2.5 py-0.5 text-xs text-ink-gray-7"
                    >
                      {{ item }}
                    </span>
                  </div>
                  <p
                    v-if="!perfil.disponible && perfil.apps_faltantes?.length"
                    class="text-xs text-ink-gray-7"
                    :data-perfil-faltante="perfil.key"
                  >
                    Disponible al instalar:
                    {{ perfil.apps_faltantes.join(', ') }}.
                  </p>
                </div>
                <div class="shrink-0 pt-0.5">
                  <Switch
                    :model-value="Boolean(perfil.activo)"
                    :aria-label="`Activar ${perfil.label}`"
                    :disabled="
                      !page.puede_cambiar ||
                      !perfil.disponible ||
                      busy.has(perfil.key)
                    "
                    :data-perfil-switch="perfil.key"
                    @update:model-value="(value) => toggle(perfil, value)"
                  />
                </div>
              </div>
            </li>
          </ListGroup>

          <section
            aria-labelledby="modulos-activos-titulo"
            class="space-y-2"
            data-doctypes-activos
          >
            <div class="flex items-center justify-between px-1">
              <h2
                id="modulos-activos-titulo"
                class="text-base font-medium text-ink-gray-7"
              >
                Accesos activos ({{ activeDoctypes.length }})
              </h2>
            </div>

            <EmptyState
              v-if="!activeDoctypes.length"
              state="empty"
              title="Activa un giro para ver sus documentos aquí."
            />

            <ListGroup v-else tag="ul" aria-label="Documentos habilitados">
              <li
                v-for="doc in activeDoctypes"
                :key="doc.doctype"
                class="flex items-center gap-2 pr-3"
                :data-doctype-row="doc.doctype"
              >
                <div class="min-w-0 flex-1">
                  <ListRow
                    :icon="doc.icon"
                    :title="doc.label"
                    :subtitle="doc.description"
                    :to="toAppRoute(doc.route, doc.doctype)"
                    :data-doctype-link="doc.doctype"
                  />
                </div>
                <RouterLink
                  v-if="doc.quick_create?.route"
                  :to="toQuickCreateRoute(doc)"
                  class="press inline-flex min-h-9 shrink-0 items-center gap-1 rounded-6 border border-outline-gray-2 px-2.5 text-xs font-medium text-ink-gray-8 hover:bg-surface-gray-2"
                  :data-doctype-nuevo="doc.doctype"
                >
                  <span class="lucide-plus size-3.5" aria-hidden="true" />
                  {{ doc.quick_create.label || 'Nuevo' }}
                </RouterLink>
              </li>
            </ListGroup>
          </section>
        </template>
      </div>
    </div>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  EmptyState,
  ListGroup,
  ListRow,
  StatusChip,
  Switch,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'

const API = 'doco.workspaces.perfiles_giro.'
const page = ref(null)
const problem = ref('')
const busy = reactive(new Set())

const activeDoctypes = computed(() => page.value?.doctypes_activos || [])

function normalizeSpaRoute(raw, fallback) {
  if (typeof raw === 'string' && raw.trim()) {
    const clean = raw.trim()
    if (clean.startsWith('/crm/')) return clean.slice(4)
    if (clean === '/crm') return '/'
    return clean
  }
  return fallback
}

function toAppRoute(route, doctype) {
  const fallback = `/documentos/tipo/${encodeURIComponent(doctype || '')}`
  return { path: normalizeSpaRoute(route, fallback) }
}

function toQuickCreateRoute(doc) {
  const base = toAppRoute(doc.route, doc.doctype).path
  const fallback = `${base}/nuevo`
  return { path: normalizeSpaRoute(doc.quick_create?.route, fallback) }
}

async function load() {
  problem.value = ''
  try {
    page.value = await call(`${API}listar_perfiles_giro`)
  } catch (error) {
    problem.value = errorText(
      error,
      'No se pudieron cargar los módulos por giro. Intenta otra vez.',
    )
  }
}

onMounted(load)

let writeTail = Promise.resolve()
function enqueueWrite(task) {
  const run = writeTail.then(task, task)
  writeTail = run.catch(() => {})
  return run
}

function toggle(perfil, value) {
  if (!page.value?.puede_cambiar || !perfil.disponible) return
  const key = perfil.key
  busy.add(key)
  return enqueueWrite(async () => {
    const before = JSON.parse(JSON.stringify(page.value))
    const nextValue = Boolean(value)
    const target = page.value.perfiles.find((item) => item.key === key)
    if (target) target.activo = nextValue
    try {
      page.value = await call(`${API}activar_perfil_giro`, {
        perfil: key,
        activo: nextValue ? 1 : 0,
      })
      toast.success(
        nextValue
          ? `Se activó ${perfil.label}.`
          : `Se desactivó ${perfil.label}.`,
      )
    } catch (error) {
      page.value = before
      toast.error(
        errorText(error, 'No se pudo guardar el cambio. Intenta otra vez.'),
      )
    } finally {
      busy.delete(key)
    }
  })
}
</script>
