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
          Integraciones y conexiones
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

        <section
          class="space-y-3"
          aria-labelledby="sec-destinos-title"
          data-seccion-destinos
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="sec-destinos-title"
                class="text-lg font-semibold text-ink-gray-9"
              >
                Notificaciones automáticas a otros sistemas
              </h2>
              <p class="text-sm text-ink-gray-6">
                Envía avisos firmados a tus otros sistemas cada vez que ocurra
                un movimiento importante.
              </p>
            </div>
            <button
              v-if="!isPhone"
              type="button"
              :class="BTN.filled"
              data-abrir-agregar
              @click="abrirAgregar"
            >
              Agregar destino
            </button>
          </div>

          <div
            v-if="revealedSecret"
            role="status"
            class="space-y-2 rounded-7 border border-outline-amber-3 bg-surface-amber-1 p-4"
            data-clave-una-vez
          >
            <p class="text-sm font-semibold text-ink-gray-9">
              Guarda esta clave de firma ahora
            </p>
            <p class="text-xs text-ink-gray-7">
              Por seguridad solo se muestra una vez al crear el destino «{{
                revealedSecret.name
              }}». Úsala en tu sistema receptor para validar que cada aviso
              proviene de tu negocio.
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <code
                class="min-w-0 flex-1 break-all rounded-5 bg-surface-base px-2.5 py-2 font-mono text-xs text-ink-gray-9"
                data-clave-texto
              >
                {{ revealedSecret.secret }}
              </code>
              <button
                type="button"
                :class="BTN.tonal"
                data-copiar-clave
                @click="
                  copiarTexto(revealedSecret.secret, 'Clave de firma copiada.')
                "
              >
                Copiar clave
              </button>
              <button
                type="button"
                :class="BTN.text"
                data-cerrar-clave
                @click="revealedSecret = null"
              >
                Ya la guardé
              </button>
            </div>
          </div>

          <EmptyState
            v-if="!webhooks.length"
            title="Sin destinos configurados"
            message="Agrega una dirección segura para avisar automáticamente a tu tienda, contabilidad o automatizaciones."
            action="Agregar destino"
            @action="abrirAgregar"
          />

          <ListGroup v-else tag="ul" data-lista-destinos>
            <li
              v-for="item in webhooks"
              :key="item.id"
              class="space-y-2 px-3 py-3"
              :data-destino="item.id"
            >
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0 flex-1 space-y-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <p class="text-base font-medium text-ink-gray-9">
                      {{ item.name }}
                    </p>
                    <StatusChip
                      :label="item.enabled ? 'Activo' : 'Pausado'"
                      :tone="item.enabled ? 'green' : 'gray'"
                    />
                  </div>
                  <p class="break-all text-xs text-ink-gray-7">
                    {{ item.url }}
                  </p>
                  <p class="text-xs text-ink-gray-7">
                    {{ etiquetasEventos(item.events) }} · Clave
                    <span class="font-mono">{{ item.secret_masked }}</span>
                  </p>
                </div>

                <Switch
                  :model-value="item.enabled"
                  :aria-label="`Activar o pausar ${item.name}`"
                  :disabled="busyId === item.id"
                  :data-toggle-destino="item.id"
                  @update:model-value="(val) => alternar(item, val)"
                />
              </div>

              <div class="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  :class="BTN.text"
                  :disabled="busyId === item.id"
                  :data-probar-firma="item.id"
                  @click="probarFirma(item)"
                >
                  Probar firma
                </button>
                <template v-if="confirmDeleteId === item.id">
                  <button
                    type="button"
                    :class="BTN.filled"
                    :disabled="busyId === item.id"
                    :data-confirmar-eliminar="item.id"
                    @click="eliminar(item)"
                  >
                    Confirmar eliminación
                  </button>
                  <button
                    type="button"
                    :class="BTN.text"
                    :disabled="busyId === item.id"
                    @click="confirmDeleteId = ''"
                  >
                    Cancelar
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  :class="BTN.text"
                  :disabled="busyId === item.id"
                  :data-eliminar-destino="item.id"
                  @click="confirmDeleteId = item.id"
                >
                  Eliminar
                </button>
              </div>

              <p
                v-if="lastTest[item.id]"
                class="rounded-5 bg-surface-gray-1 px-2.5 py-1.5 text-xs text-ink-gray-7"
                :data-resultado-firma="item.id"
              >
                Firma verificada para «{{ lastTest[item.id].eventLabel }}»
                (clave {{ lastTest[item.id].secretMasked }}).
              </p>
            </li>
          </ListGroup>
        </section>
      </template>
    </div>

    <Fab
      v-if="isPhone && loaded && !denied"
      label="Agregar destino"
      @click="abrirAgregar"
    />

    <BottomSheet
      v-model:open="sheetOpen"
      title="Agregar destino"
      :dismissible="!saving"
    >
      <div class="space-y-4" data-hoja-destino>
        <Field
          v-model="form.name"
          label="Nombre del destino"
          placeholder="Ej. Automatización o tienda en línea"
        />
        <Field
          v-model="form.url"
          label="Dirección segura (https://…)"
          type="url"
          inputmode="url"
          autocomplete="off"
          placeholder="https://mi-sistema.ejemplo.com/avisos"
        />
        <div class="space-y-2">
          <p class="text-sm font-medium text-ink-gray-8">Eventos a enviar</p>
          <div class="flex flex-wrap gap-2" data-selector-eventos>
            <button
              v-for="ev in events"
              :key="ev.id"
              type="button"
              :aria-pressed="form.events.includes(ev.id) ? 'true' : 'false'"
              :class="chipClass(form.events.includes(ev.id))"
              class="press"
              :data-evento-opcion="ev.id"
              @click="toggleEvento(ev.id)"
            >
              {{ ev.label }}
            </button>
          </div>
        </div>
        <p
          v-if="formError"
          role="alert"
          class="text-sm text-ink-red-6"
          data-error-formulario
        >
          {{ formError }}
        </p>
      </div>
      <template #actions>
        <button
          type="button"
          :class="BTN.text"
          :disabled="saving"
          @click="sheetOpen = false"
        >
          Cancelar
        </button>
        <button
          type="button"
          :class="BTN.filled"
          :disabled="!puedeGuardar || saving"
          data-guardar-destino
          @click="guardarDestino"
        >
          Guardar destino
        </button>
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Fab,
  Field,
  ListGroup,
  StatusChip,
  Switch,
  chipClass,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { BTN } from '@/documentos/tools'

const API = 'doco.workspaces.tenant_mcp'

const DEFAULT_EVENTS = [
  { id: 'sale.created', label: 'Nueva venta' },
  { id: 'invoice.stamped', label: 'Factura timbrada' },
  { id: 'payment.received', label: 'Pago recibido' },
  { id: 'inventory.low', label: 'Inventario bajo' },
]

const loading = ref(false)
const loaded = ref(false)
const denied = ref(false)
const error = ref('')
const busyId = ref('')
const confirmDeleteId = ref('')
const sheetOpen = ref(false)
const saving = ref(false)
const formError = ref('')
const revealedSecret = ref(null)
const lastTest = reactive({})

const mcp = reactive({
  endpoint_url: '',
  protocol_version: '',
  included_in_all_plans: true,
  draft_only_writes: true,
  tools: [],
})
const events = ref([...DEFAULT_EVENTS])
const webhooks = ref([])

const form = reactive({
  name: '',
  url: '',
  events: ['sale.created'],
})

const eventLabelById = computed(() =>
  Object.fromEntries(events.value.map((item) => [item.id, item.label])),
)

const puedeGuardar = computed(
  () => /^https:\/\/[^\s/?#@]+/.test(form.url.trim()) && form.events.length > 0,
)

function messageFromError(failure) {
  if (!failure) return 'Ocurrió un error inesperado.'
  const messages = failure.messages
  if (Array.isArray(messages) && messages.length) {
    return String(messages[0]).replace(/<[^>]+>/g, '')
  }
  return String(failure.message || failure).replace(/<[^>]+>/g, '')
}

function etiquetasEventos(ids) {
  return (ids || []).map((id) => eventLabelById.value[id] || id).join(' · ')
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
    events.value =
      Array.isArray(data?.events) && data.events.length
        ? data.events
        : [...DEFAULT_EVENTS]
    webhooks.value = Array.isArray(data?.webhooks) ? data.webhooks : []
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

function abrirAgregar() {
  form.name = ''
  form.url = ''
  form.events = ['sale.created']
  formError.value = ''
  sheetOpen.value = true
}

function toggleEvento(id) {
  if (form.events.includes(id)) {
    form.events = form.events.filter((item) => item !== id)
  } else {
    form.events = [...form.events, id]
  }
}

async function guardarDestino() {
  saving.value = true
  formError.value = ''
  try {
    const response = await call(`${API}.crear_webhook`, {
      name: form.name.trim(),
      url: form.url.trim(),
      events: [...form.events],
    })
    if (response?.webhook) {
      webhooks.value = [...webhooks.value, response.webhook]
    }
    if (response?.signing_secret) {
      revealedSecret.value = {
        name: response.webhook?.name || form.url.trim(),
        secret: response.signing_secret,
      }
    }
    sheetOpen.value = false
    toast.success('Destino agregado.')
  } catch (failure) {
    formError.value = messageFromError(failure)
  } finally {
    saving.value = false
  }
}

async function alternar(item, nextValue) {
  const idx = webhooks.value.findIndex((row) => row.id === item.id)
  if (idx < 0) return
  const previous = webhooks.value[idx]
  webhooks.value[idx] = { ...previous, enabled: Boolean(nextValue) }
  busyId.value = item.id
  try {
    const res = await call(`${API}.alternar_webhook`, {
      webhook_id: item.id,
      enabled: nextValue ? 1 : 0,
    })
    if (res?.webhook) {
      webhooks.value[idx] = res.webhook
    }
    toast.success(nextValue ? 'Destino activado.' : 'Destino pausado.')
  } catch (failure) {
    webhooks.value[idx] = previous
    toast.error(messageFromError(failure))
  } finally {
    busyId.value = ''
  }
}

async function probarFirma(item) {
  busyId.value = item.id
  try {
    const res = await call(`${API}.probar_webhook_firma`, {
      webhook_id: item.id,
    })
    lastTest[item.id] = {
      eventLabel: eventLabelById.value[res?.event] || res?.event || '',
      secretMasked: res?.secret_masked || item.secret_masked,
      verified: Boolean(res?.verified),
    }
    toast.success('Firma verificada correctamente.')
  } catch (failure) {
    toast.error(messageFromError(failure))
  } finally {
    busyId.value = ''
  }
}

async function eliminar(item) {
  busyId.value = item.id
  try {
    await call(`${API}.eliminar_webhook`, { webhook_id: item.id })
    webhooks.value = webhooks.value.filter((row) => row.id !== item.id)
    confirmDeleteId.value = ''
    delete lastTest[item.id]
    toast.success('Destino eliminado.')
  } catch (failure) {
    toast.error(messageFromError(failure))
  } finally {
    busyId.value = ''
  }
}

onMounted(load)
</script>
