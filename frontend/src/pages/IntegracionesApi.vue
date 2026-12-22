<template>
  <div
    class="flex h-full min-w-0 flex-1 flex-col overflow-y-auto"
    data-integraciones-api
  >
    <AppBar
      v-if="isPhone"
      back="/negocio"
      back-label="Ajustes del negocio"
      title="Integraciones"
      :loading="loading"
    />
    <div class="mx-auto w-full max-w-3xl space-y-6 px-4 pb-24 pt-4">
      <header v-if="!isPhone" class="flex items-center gap-3">
        <RouterLink
          to="/negocio"
          class="inline-flex min-h-11 items-center rounded-6 px-2 text-base text-ink-gray-7 hover:bg-surface-gray-2"
        >
          Ajustes del negocio
        </RouterLink>
        <h1 class="flex-1 text-xl font-semibold text-ink-gray-9">
          Integraciones
        </h1>
      </header>

      <EmptyState
        v-if="loading && !loaded"
        state="loading"
        title="Cargando integraciones…"
      />
      <EmptyState
        v-else-if="denied"
        title="Solo el dueño gestiona integraciones"
        :message="error"
      />
      <EmptyState
        v-else-if="error && !loaded"
        state="error"
        title="No se pudieron cargar las integraciones"
        :message="error"
        action="Reintentar"
        @action="load"
      />

      <template v-else>
        <section
          class="space-y-3 rounded-8 border border-outline-gray-1 bg-surface-base p-4"
          aria-labelledby="sec-mcp-title"
          data-seccion-mcp
        >
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div class="space-y-1">
              <h2
                id="sec-mcp-title"
                class="text-lg font-semibold text-ink-gray-9"
              >
                Conexión para asistentes externos (MCP)
              </h2>
              <p class="text-sm text-ink-gray-6">
                Conecta tus asistentes favoritos usando los permisos exactos de
                tu cuenta, sin costo adicional por plan.
              </p>
            </div>
            <StatusChip
              label="Incluido en todos los planes"
              tone="green"
              data-plan-incluido
            />
          </div>

          <div class="rounded-6 bg-surface-gray-1 p-3">
            <p class="text-xs font-medium text-ink-gray-7">
              Dirección de conexión de tu negocio
            </p>
            <div class="mt-1.5 flex flex-wrap items-center gap-2">
              <code
                class="min-w-0 flex-1 break-all rounded-5 bg-surface-base px-2.5 py-2 font-mono text-xs text-ink-gray-9"
                data-mcp-url
              >
                {{ mcp.endpoint_url }}
              </code>
              <button
                type="button"
                :class="BTN.tonal"
                data-copiar-mcp
                @click="copiarTexto(mcp.endpoint_url, 'Dirección copiada.')"
              >
                Copiar dirección
              </button>
            </div>
          </div>

          <div
            class="rounded-6 border border-outline-gray-2 bg-surface-amber-1/40 p-3 text-sm text-ink-gray-8"
            data-aviso-borradores
          >
            <p class="font-medium text-ink-gray-9">
              Confirmación obligatoria del dueño
            </p>
            <p class="mt-0.5 text-ink-gray-7">
              Un asistente externo solo puede consultar datos permitidos y
              preparar borradores. Ninguna venta, compra o factura se confirma
              ni se timbra sin tu autorización.
            </p>
          </div>

          <div class="space-y-2">
            <h3 class="text-base font-medium text-ink-gray-7">
              Capacidades disponibles
            </h3>
            <ul
              class="divide-y divide-outline-gray-1 rounded-6 border border-outline-gray-1"
              data-mcp-capacidades
            >
              <li
                v-for="tool in mcp.tools"
                :key="tool.name"
                class="flex items-start justify-between gap-3 px-3 py-2.5"
                :data-capacidad="tool.name"
              >
                <div class="min-w-0">
                  <p class="text-sm font-medium text-ink-gray-9">
                    {{ tool.label }}
                  </p>
                  <p class="text-xs text-ink-gray-7">{{ tool.summary }}</p>
                </div>
                <StatusChip
                  :label="
                    tool.mode === 'draft' ? 'Solo borrador' : 'Solo lectura'
                  "
                  :tone="tool.mode === 'draft' ? 'amber' : 'gray'"
                />
              </li>
            </ul>
          </div>
        </section>
      </template>

      <!-- Its own door: it opens also while the connection above cannot load. -->
      <RouterLink
        v-if="!denied && (loaded || !loading)"
        to="/automatizaciones/webhooks"
        class="press flex min-h-14 items-center gap-3 rounded-8 border border-outline-gray-1 bg-surface-base px-4 py-3"
        data-integraciones-webhooks
      >
        <span
          class="lucide-webhook size-5 flex-none text-ink-gray-7"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-base font-medium text-ink-gray-9"
            >Webhooks</span
          >
          <span class="block text-sm text-ink-gray-6"
            >Avisa a otro sistema cuando algo pasa en tu negocio</span
          >
        </span>
        <span
          class="lucide-chevron-right size-4 flex-none text-ink-gray-5"
          aria-hidden="true"
        />
      </RouterLink>
    </div>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { call, toast } from 'frappe-ui'
import { AppBar, EmptyState, StatusChip } from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { BTN } from '@/documentos/tools'

const API = 'doco.workspaces.tenant_mcp'

const loading = ref(false)
const loaded = ref(false)
const denied = ref(false)
const error = ref('')

const mcp = reactive({
  endpoint_url: '',
  protocol_version: '',
  included_in_all_plans: true,
  draft_only_writes: true,
  tools: [],
})

function messageFromError(failure) {
  if (!failure) return 'Ocurrió un error inesperado.'
  const messages = failure.messages
  if (Array.isArray(messages) && messages.length) {
    return String(messages[0]).replace(/<[^>]+>/g, '')
  }
  return String(failure.message || failure).replace(/<[^>]+>/g, '')
}

async function copiarTexto(texto, aviso) {
  if (!texto) return
  try {
    await navigator.clipboard.writeText(texto)
    toast.success(aviso)
  } catch {
    toast.error('No se pudo copiar al portapapeles.')
  }
}

async function load() {
  loading.value = true
  error.value = ''
  denied.value = false
  try {
    const data = await call(`${API}.listar_integraciones`)
    Object.assign(mcp, data?.mcp || {})
    loaded.value = true
  } catch (failure) {
    const text = messageFromError(failure)
    error.value = text
    if (
      failure?.httpStatus === 403 ||
      /permiso|dueño|administrador/i.test(text)
    ) {
      denied.value = true
    }
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>
