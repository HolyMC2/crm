<template>
  <div class="flex h-full min-w-0 flex-1 flex-col overflow-y-auto">
    <!-- Disparadores › Webhooks (Frappe Webhook): each one as where it sends
         and when, with its switch; a new one from pickers. Saves go through
         the change pipeline (Cambios del sistema) where it is installed. -->
    <AppBar
      v-if="isPhone"
      back="/disparadores"
      back-label="Disparadores"
      title="Webhooks"
      :loading="loading"
    />
    <div class="mx-auto w-full max-w-3xl space-y-3 px-4 pb-24 pt-3">
      <header v-if="!isPhone" class="flex items-center gap-3">
        <RouterLink
          to="/disparadores"
          class="inline-flex min-h-11 items-center rounded-6 px-2 text-base text-ink-gray-7 hover:bg-surface-gray-2"
          >Disparadores</RouterLink
        >
        <h1 class="flex-1 text-xl font-semibold text-ink-gray-9">Webhooks</h1>
        <button
          v-if="manager"
          type="button"
          :class="BTN.filled"
          @click="abrir('')"
        >
          Nuevo webhook
        </button>
      </header>
      <EmptyState
        v-if="loading && !rows.length"
        state="loading"
        title="Cargando webhooks…"
      />
      <EmptyState
        v-else-if="error && !rows.length"
        state="error"
        title="No se pudieron cargar los webhooks"
        :message="error"
        action="Reintentar"
        @action="load"
      />
      <EmptyState
        v-else-if="manager === false"
        title="Solo el dueño ve los webhooks"
        :message="motivo"
      />
      <EmptyState
        v-else-if="manager && !rows.length"
        title="Sin webhooks"
        message="Un webhook le avisa a otro sistema (tu página, tu contabilidad) cuando algo pasa en un documento."
        action="Nuevo webhook"
        @action="abrir('')"
      />
      <ListGroup v-if="rows.length" tag="ul">
        <li
          v-for="row in rows"
          :key="row.name"
          class="flex items-center gap-2 pr-3"
          :data-webhook="row.name"
        >
          <ListRow
            class="min-w-0 flex-1"
            icon="lucide-webhook"
            :title="row.destino"
            :subtitle="`${row.cuando} · ${row.documento}`"
            @click="abrir(row.name)"
          />
          <Interruptor
            :on="row.activo"
            :label="row.destino"
            :disabled="busy === row.name"
            @toggle="(value) => toggle(row, value)"
          />
        </li>
      </ListGroup>
    </div>
    <Fab
      v-if="isPhone && manager && rows.length"
      label="Nuevo webhook"
      @click="abrir('')"
    />
    <WebhookSheet
      v-if="editing !== null"
      :open="editing !== null"
      :webhook="editing"
      @update:open="(value) => !value && (editing = null)"
      @saved="load"
    />
  </div>
</template>
<script setup>
import { defineAsyncComponent, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { toast } from 'frappe-ui'
import { AppBar, EmptyState, Fab, ListGroup, ListRow } from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { BTN } from '@/documentos/tools'
import Interruptor from '@/components/automatizaciones/Interruptor.vue'
import {
  autoApi,
  errorText,
} from '@/components/automatizaciones/automatizaciones'

const WebhookSheet = defineAsyncComponent(
  () => import('@/components/automatizaciones/WebhookSheet.vue'),
)

const rows = ref([])
const manager = ref(null)
const motivo = ref('')
const loading = ref(false)
const error = ref('')
const busy = ref('')
const editing = ref(null)

async function load() {
  loading.value = true
  error.value = ''
  try {
    const data = await autoApi('webhooks')
    manager.value = Boolean(data?.manager)
    motivo.value = data?.motivo || ''
    rows.value = data?.webhooks || []
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    loading.value = false
  }
}

function abrir(name) {
  editing.value = name
}

async function toggle(row, value) {
  const index = rows.value.findIndex((r) => r.name === row.name)
  const before = rows.value[index]
  rows.value[index] = { ...before, activo: value }
  busy.value = row.name
  try {
    rows.value[index] = await autoApi('activar_webhook', {
      name: row.name,
      activo: value ? 1 : 0,
    })
    toast.success(value ? 'Webhook encendido.' : 'Webhook apagado.')
  } catch (failure) {
    rows.value[index] = before
    toast.error(errorText(failure))
  } finally {
    busy.value = ''
  }
}

onMounted(load)
</script>
