<template>
  <div class="flex h-full min-w-0 flex-1 flex-col overflow-y-auto">
    <!-- Disparadores › Aprobaciones (Frappe Workflow): each flow with its
         states and its switch; the designer builds one from pickers. -->
    <AppBar
      v-if="isPhone"
      back="/disparadores"
      back-label="Disparadores"
      title="Aprobaciones"
      :loading="loading"
    />
    <div class="mx-auto w-full max-w-3xl space-y-3 px-4 pb-24 pt-3">
      <header v-if="!isPhone" class="flex items-center gap-3">
        <RouterLink
          to="/disparadores"
          class="inline-flex min-h-11 items-center rounded-6 px-2 text-base text-ink-gray-7 hover:bg-surface-gray-2"
          >Disparadores</RouterLink
        >
        <h1 class="flex-1 text-xl font-semibold text-ink-gray-9">
          Aprobaciones
        </h1>
        <button
          v-if="manager"
          type="button"
          :class="BTN.filled"
          @click="editing = ''"
        >
          Nuevo flujo
        </button>
      </header>
      <EmptyState
        v-if="loading && !rows.length"
        state="loading"
        title="Cargando flujos…"
      />
      <EmptyState
        v-else-if="error && !rows.length"
        state="error"
        title="No se pudieron cargar los flujos"
        :message="error"
        action="Reintentar"
        @action="load"
      />
      <EmptyState
        v-else-if="manager === false"
        title="Solo el dueño ve los flujos de aprobación"
        :message="motivo"
      />
      <EmptyState
        v-else-if="manager && !rows.length"
        title="Nada pide aprobación"
        message="Un flujo hace que una compra, un gasto o un descuento espere a que alguien lo apruebe."
        action="Nuevo flujo"
        @action="editing = ''"
      />
      <ListGroup v-if="rows.length" tag="ul">
        <li
          v-for="row in rows"
          :key="row.name"
          class="flex items-center gap-2 pr-3"
          :data-flujo="row.name"
        >
          <ListRow
            class="min-w-0 flex-1"
            icon="lucide-git-pull-request-arrow"
            :title="row.documento"
            :subtitle="row.estados.join(' → ')"
            @click="row.editable ? (editing = row.doctype) : null"
          />
          <Interruptor
            :on="row.activo"
            :label="row.name"
            :disabled="busy === row.name"
            @toggle="(value) => toggle(row, value)"
          />
        </li>
      </ListGroup>
    </div>
    <Fab
      v-if="isPhone && manager && rows.length"
      label="Nuevo flujo"
      @click="editing = ''"
    />
    <AprobacionSheet
      v-if="editing !== null"
      :open="editing !== null"
      :doctype="editing"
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

const AprobacionSheet = defineAsyncComponent(
  () => import('@/components/automatizaciones/AprobacionSheet.vue'),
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
    const data = await autoApi('aprobaciones')
    manager.value = Boolean(data?.manager)
    motivo.value = data?.motivo || ''
    rows.value = data?.flujos || []
  } catch (failure) {
    error.value = errorText(failure)
  } finally {
    loading.value = false
  }
}

async function toggle(row, value) {
  const before = row.activo
  row.activo = value
  busy.value = row.name
  try {
    const out = await autoApi('activar_aprobacion', {
      name: row.name,
      activo: value ? 1 : 0,
    })
    row.activo = out.activo
    toast.success(value ? 'Flujo encendido.' : 'Flujo apagado.')
  } catch (failure) {
    row.activo = before
    toast.error(errorText(failure))
  } finally {
    busy.value = ''
  }
}

onMounted(load)
</script>
