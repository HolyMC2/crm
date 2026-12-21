<template>
  <div
    class="mx-auto w-full max-w-3xl flex-none space-y-4 px-4 pb-24 pt-3 lg:pb-10"
    data-polizas-recurrentes-panel
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <FilterChips
        class="flex-1 py-1"
        :model-value="kindFilter"
        :chips="KIND_CHIPS"
        :deselectable="false"
        label="Tipo de plantilla"
        @update:model-value="onKindFilter"
      />
      <Button
        v-if="data?.can_manage"
        variant="solid"
        size="sm"
        icon-left="lucide-plus"
        label="Nueva plantilla"
        data-plantillas-new
        @click="openEditor(null)"
      />
    </div>

    <p
      v-if="loadError"
      role="alert"
      class="rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-plantillas-error
    >
      {{ loadError }}
    </p>

    <div
      v-else-if="!data"
      role="status"
      aria-label="Cargando plantillas recurrentes y diferidos…"
      class="space-y-3"
    >
      <div
        v-for="n in 3"
        :key="n"
        class="h-20 animate-pulse rounded-7 bg-surface-gray-2"
      />
    </div>

    <template v-else>
      <section
        class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
        aria-label="Generador de borradores"
        data-recurrentes-batch
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold text-ink-gray-9">
              Generar borradores del período
            </h2>
            <p class="mt-0.5 text-xs text-ink-gray-7">
              Crea en un toque las pólizas recurrentes y amortizaciones vencidas
              hasta la fecha elegida.
            </p>
          </div>
          <StatusChip
            :label="
              data.due_count
                ? `${data.due_count} por generar`
                : 'Todo al corriente'
            "
            :tone="data.due_count ? 'warning' : 'success'"
            data-recurrentes-due-chip
          />
        </div>

        <p
          class="rounded-6 bg-surface-amber-1 px-3 py-2 text-xs font-medium text-ink-amber-8"
          data-recurrentes-nunca-solo
        >
          Siempre en borrador: nunca contabiliza sola ni duplica períodos ya
          generados. Revisa y aprueba cada borrador en la pestaña Pólizas.
        </p>

        <p
          v-if="batchError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-recurrentes-batch-error
        >
          {{ batchError }}
        </p>

        <div class="flex flex-wrap items-end gap-3">
          <DateField
            v-model="asOfDate"
            class="min-w-[11rem] flex-1"
            label="Generar hasta el día"
            mode="date"
            data-recurrentes-as-of
          />
          <Button
            v-if="data.can_create_draft"
            variant="solid"
            theme="green"
            size="md"
            icon-left="lucide-layers"
            :disabled="!activeTemplatesCount || batchSaving"
            :loading="batchSaving"
            label="Crear borradores pendientes"
            data-recurrentes-generate
            @click="generateBatch(null)"
          />
        </div>
      </section>

      <section aria-label="Plantillas configuradas">
        <div class="mb-2 flex items-center justify-between gap-2">
          <h2 class="text-base font-semibold text-ink-gray-9">
            Plantillas y calendarios ({{ filteredTemplates.length }})
          </h2>
        </div>

        <EmptyState
          v-if="!filteredTemplates.length"
          class="rounded-7 border border-outline-gray-2 bg-surface-base py-8"
          state="empty"
          title="Sin plantillas todavía"
          message="Crea una plantilla para rentas mensuales, provisiones o gastos e ingresos diferidos."
        />

        <ul
          v-else
          class="divide-y divide-outline-gray-1 overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
          data-plantillas-list
        >
          <li
            v-for="tpl in filteredTemplates"
            :key="tpl.id"
            class="space-y-2 px-4 py-3"
            :data-plantilla-row="tpl.id"
          >
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-semibold text-ink-gray-9">
                    {{ tpl.name }}
                  </span>
                  <StatusChip :label="kindLabel(tpl.kind)" tone="neutral" />
                  <StatusChip
                    :label="templateStatusLabel(tpl)"
                    :tone="templateStatusTone(tpl)"
                  />
                </div>

                <p class="text-xs text-ink-gray-7">
                  {{ frequencyLabel(tpl.frequency) }} · Inicio
                  {{ formatDate(tpl.start_date) || tpl.start_date }}
                  <template v-if="tpl.total_periods > 0">
                    · {{ tpl.generated_count }}/{{ tpl.total_periods }} períodos
                    generados ({{ tpl.remaining_periods }} pendientes)
                  </template>
                  <template v-else>
                    · {{ tpl.generated_count }} períodos generados
                  </template>
                </p>

                <p class="text-xs text-ink-gray-8">
                  <template v-if="tpl.next_run_date">
                    Próximo borrador:
                    <span class="font-medium text-ink-gray-9">
                      {{ formatDate(tpl.next_run_date) || tpl.next_run_date }}
                    </span>
                    ({{ money(tpl.next_period_amount, currency) }})
                  </template>
                  <template v-else>
                    Amortización concluida en su totalidad.
                  </template>
                </p>

                <p
                  v-if="tpl.source_account && tpl.target_account"
                  class="text-xs text-ink-gray-7"
                >
                  {{ accountsFlowLabel(tpl) }}
                </p>
              </div>

              <div class="flex flex-none flex-col items-end gap-1.5">
                <span
                  class="whitespace-nowrap text-sm font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ money(tpl.total_amount, currency) }}
                </span>
                <p class="text-xs text-ink-gray-7">
                  {{
                    tpl.kind === 'recurrente' ? 'Por período' : 'Importe total'
                  }}
                </p>
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-end gap-1.5 pt-1">
              <Button
                v-if="tpl.total_periods > 0"
                variant="outline"
                size="xs"
                icon-left="lucide-calendar-range"
                label="Ver calendario"
                :data-plantilla-schedule="tpl.id"
                @click="openScheduleSheet(tpl)"
              />
              <Button
                v-if="data.can_create_draft && tpl.active && !tpl.completed"
                variant="subtle"
                size="xs"
                icon-left="lucide-file-plus-2"
                label="Crear borrador"
                :disabled="batchSaving"
                :data-plantilla-generate="tpl.id"
                @click="generateBatch([tpl.id])"
              />
              <Button
                v-if="data.can_manage"
                variant="outline"
                size="xs"
                icon-left="lucide-pencil"
                label="Editar"
                :data-plantilla-edit="tpl.id"
                @click="openEditor(tpl)"
              />
              <Button
                v-if="data.can_manage"
                variant="ghost"
                theme="red"
                size="xs"
                icon-left="lucide-trash-2"
                label="Eliminar"
                :data-plantilla-delete="tpl.id"
                @click="openDeleteSheet(tpl)"
              />
            </div>
          </li>
        </ul>
      </section>
    </template>

    <BottomSheet
      v-model:open="editorOpen"
      :title="
        editor.id ? 'Editar plantilla de póliza' : 'Nueva plantilla de póliza'
      "
      subtitle="Configura pólizas recurrentes o amortizaciones de gastos e ingresos diferidos."
      :dismissible="!editorSaving"
    >
      <div class="space-y-3" data-plantilla-editor>
        <p
          v-if="editorError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-plantilla-editor-error
        >
          {{ editorError }}
        </p>

        <Field
          v-model="editor.kind"
          type="select"
          label="Tipo de plantilla"
          :options="KIND_OPTIONS"
          data-plantilla-kind
        />

        <Field
          v-model="editor.name"
          label="Nombre de la plantilla"
          placeholder="Ej. Renta mensual, Seguro anual, Suscripción anual…"
          required
          data-plantilla-name
        />

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            v-model="editor.frequency"
            type="select"
            label="Frecuencia"
            :options="FREQUENCY_OPTIONS"
            data-plantilla-frequency
          />
          <DateField
            v-model="editor.start_date"
            label="Fecha de inicio"
            mode="date"
            required
            data-plantilla-start
          />
        </div>

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            v-model="editor.total_periods"
            type="number"
            :label="
              isAmortizedKind
                ? 'Número de períodos'
                : 'Número de períodos (opcional)'
            "
            :placeholder="isAmortizedKind ? 'Ej. 12' : 'Vacío = continuo'"
            :required="isAmortizedKind"
            data-plantilla-periods
          />
          <Field
            v-model="editor.total_amount"
            type="money"
            :currency="currency"
            :label="
              isAmortizedKind
                ? 'Importe total a amortizar'
                : 'Importe por período'
            "
            placeholder="0.00"
            required
            data-plantilla-amount
          />
        </div>

        <Field
          v-model="editor.source_account"
          type="select"
          :label="sourceAccountLabel"
          placeholder="Selecciona una cuenta…"
          :options="accountOptions"
          required
          data-plantilla-source
        />

        <Field
          v-model="editor.target_account"
          type="select"
          :label="targetAccountLabel"
          placeholder="Selecciona una cuenta…"
          :options="accountOptions"
          required
          data-plantilla-target
        />

        <Field
          v-if="costCenterOptions.length > 1"
          v-model="editor.cost_center"
          type="select"
          label="Centro de costos (opcional)"
          :options="costCenterOptions"
        />

        <Field
          v-model="editor.user_remark"
          label="Concepto para los borradores (opcional)"
          placeholder="Texto que aparecerá en cada póliza generada"
        />

        <div
          v-if="isAmortizedKind && canPreviewInlineSchedule"
          class="space-y-2 rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3"
          data-editor-amort-box
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-semibold text-ink-gray-8">
              Vista previa de amortización
            </span>
            <Button
              variant="subtle"
              size="xs"
              icon-left="lucide-calculator"
              label="Calcular calendario"
              :loading="inlineScheduleLoading"
              data-editor-calc-schedule
              @click="previewInlineSchedule"
            />
          </div>
          <p v-if="inlineScheduleError" class="text-xs text-ink-red-7">
            {{ inlineScheduleError }}
          </p>
          <div
            v-else-if="inlineSchedule"
            class="text-xs text-ink-gray-8"
            data-editor-schedule-summary
          >
            {{ inlineSchedule.total_periods }} períodos · Base
            <span class="font-semibold tabular-nums">{{
              money(inlineSchedule.base_period_amount, currency)
            }}</span>
            · Último período
            <span class="font-semibold tabular-nums">{{
              money(inlineSchedule.final_period_amount, currency)
            }}</span>
            · Suma exacta:
            <span class="font-semibold tabular-nums text-ink-green-8">{{
              money(inlineSchedule.schedule_sum, currency)
            }}</span>
          </div>
        </div>

        <Switch
          v-model="editor.active"
          label="Plantilla activa"
          description="Las plantillas pausadas no generan borradores."
        />
      </div>

      <template #actions>
        <Button
          variant="solid"
          theme="green"
          size="lg"
          :disabled="!canSaveEditor || editorSaving"
          :loading="editorSaving"
          label="Guardar plantilla"
          data-plantilla-save
          @click="saveTemplate"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      v-model:open="scheduleOpen"
      :title="
        scheduleTitle
          ? `Calendario: ${scheduleTitle}`
          : 'Calendario de amortización'
      "
      subtitle="El último período ajusta los centavos de redondeo para cuadrar el total exacto."
      :dismissible="true"
    >
      <div class="space-y-3" data-amortizacion-sheet>
        <p
          v-if="scheduleError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          {{ scheduleError }}
        </p>

        <div
          v-else-if="scheduleLoading"
          role="status"
          aria-label="Calculando calendario…"
          class="space-y-2"
        >
          <div
            v-for="n in 4"
            :key="n"
            class="h-10 animate-pulse rounded-6 bg-surface-gray-2"
          />
        </div>

        <template v-else-if="scheduleData">
          <div
            class="grid grid-cols-3 gap-px overflow-hidden rounded-6 border border-outline-gray-2 bg-surface-gray-2"
          >
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Total exacto</p>
              <p
                class="text-sm font-semibold tabular-nums text-ink-gray-9"
                data-schedule-total
              >
                {{ money(scheduleData.total_amount, currency) }}
              </p>
            </div>
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Suma calendario</p>
              <p
                class="text-sm font-semibold tabular-nums text-ink-green-8"
                data-schedule-sum
              >
                {{ money(scheduleData.schedule_sum, currency) }}
              </p>
            </div>
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Períodos</p>
              <p class="text-sm font-semibold tabular-nums text-ink-gray-9">
                {{ scheduleData.total_periods }}
              </p>
            </div>
          </div>

          <div
            class="overflow-x-auto rounded-6 border border-outline-gray-2"
            data-amortizacion-table
          >
            <table class="w-full text-left text-xs">
              <thead class="bg-surface-gray-1 text-ink-gray-7">
                <tr>
                  <th class="px-3 py-2 font-medium">#</th>
                  <th class="px-3 py-2 font-medium">Fecha</th>
                  <th class="px-3 py-2 text-right font-medium">Importe</th>
                  <th class="px-3 py-2 text-right font-medium">Acumulado</th>
                  <th class="px-3 py-2 text-right font-medium">Restante</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-outline-gray-1 bg-surface-base">
                <tr
                  v-for="row in scheduleData.schedule"
                  :key="row.period"
                  :data-schedule-row="row.period"
                >
                  <td class="px-3 py-2 tabular-nums text-ink-gray-7">
                    {{ row.period }}
                  </td>
                  <td class="px-3 py-2 tabular-nums text-ink-gray-9">
                    {{ row.posting_date }}
                  </td>
                  <td
                    class="px-3 py-2 text-right font-semibold tabular-nums text-ink-gray-9"
                  >
                    {{ money(row.amount, currency) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums text-ink-gray-7">
                    {{ money(row.cumulative_amount, currency) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums text-ink-gray-7">
                    {{ money(row.remaining_amount, currency) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </div>
    </BottomSheet>

    <BottomSheet
      v-model:open="deleteOpen"
      title="Eliminar plantilla"
      :subtitle="
        deleteTarget
          ? `Se eliminará la plantilla «${deleteTarget.name}». Los borradores ya creados permanecen en Pólizas.`
          : ''
      "
      :dismissible="!deleteSaving"
    >
      <p
        v-if="deleteError"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        {{ deleteError }}
      </p>

      <template #actions>
        <Button
          variant="solid"
          theme="red"
          size="lg"
          :loading="deleteSaving"
          label="Confirmar eliminación"
          data-plantilla-delete-confirm
          @click="confirmDelete"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  DateField,
  EmptyState,
  Field,
  FilterChips,
  StatusChip,
  Switch,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import { formatDate } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

const SERVICE = 'doco.workspaces.reglas_banco_recurrentes'

const props = defineProps({
  company: { type: String, default: '' },
})
const emit = defineEmits(['banner', 'loading'])

const KIND_CHIPS = [
  { value: 'all', label: 'Todas' },
  { value: 'recurrente', label: 'Recurrentes' },
  { value: 'gasto_diferido', label: 'Gastos diferidos' },
  { value: 'ingreso_diferido', label: 'Ingresos diferidos' },
]

const KIND_OPTIONS = [
  { value: 'recurrente', label: 'Póliza recurrente (renta, provisión)' },
  {
    value: 'gasto_diferido',
    label: 'Gasto pagado por anticipado (amortización)',
  },
  {
    value: 'ingreso_diferido',
    label: 'Ingreso cobrado por anticipado (diferido)',
  },
]

const FREQUENCY_OPTIONS = [
  { value: 'mensual', label: 'Mensual' },
  { value: 'bimestral', label: 'Bimestral (cada 2 meses)' },
  { value: 'trimestral', label: 'Trimestral (cada 3 meses)' },
]

function api(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${SERVICE}.${method}`, params)
}

function todayIso() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const data = ref(null)
const loadError = ref('')
const kindFilter = ref('all')

const asOfDate = ref(todayIso())
const batchSaving = ref(false)
const batchError = ref('')

const currency = computed(() => data.value?.currency || tenantCurrency())

const filteredTemplates = computed(() => {
  const list = data.value?.templates || []
  if (kindFilter.value === 'all') return list
  return list.filter((t) => t.kind === kindFilter.value)
})

const activeTemplatesCount = computed(
  () =>
    (data.value?.templates || []).filter((t) => t.active && !t.completed)
      .length,
)

const accountOptions = computed(() =>
  (data.value?.accounts || []).map((a) => ({
    value: a.name,
    label: a.account_number ? `${a.account_number} · ${a.label}` : a.label,
  })),
)

const costCenterOptions = computed(() => [
  { value: '', label: 'Automático de la empresa' },
  ...(data.value?.cost_centers || []).map((cc) => ({
    value: cc.name,
    label: cc.label,
  })),
])

function kindLabel(kind) {
  if (kind === 'gasto_diferido') return 'Gasto diferido'
  if (kind === 'ingreso_diferido') return 'Ingreso diferido'
  return 'Recurrente'
}

function frequencyLabel(freq) {
  if (freq === 'bimestral') return 'Bimestral'
  if (freq === 'trimestral') return 'Trimestral'
  return 'Mensual'
}

function templateStatusLabel(tpl) {
  if (!tpl.active) return 'Pausada'
  if (tpl.completed) return 'Completada'
  if (tpl.is_due) return 'Pendiente'
  return 'Al corriente'
}

function templateStatusTone(tpl) {
  if (!tpl.active || tpl.completed) return 'neutral'
  if (tpl.is_due) return 'warning'
  return 'success'
}

function accountsFlowLabel(tpl) {
  if (tpl.kind === 'ingreso_diferido') {
    return `Cargo: ${tpl.source_account} · Abono: ${tpl.target_account}`
  }
  return `Cargo: ${tpl.target_account} · Abono: ${tpl.source_account}`
}

function onKindFilter(next) {
  if (next) kindFilter.value = next
}

let loadSeq = 0
async function loadTemplates() {
  const mine = ++loadSeq
  emit('loading', true)
  loadError.value = ''
  try {
    const res = await api('listar_plantillas_poliza', {
      company: props.company,
    })
    if (mine === loadSeq) {
      data.value = res
      if (res.as_of_date) asOfDate.value = res.as_of_date
    }
  } catch (err) {
    if (mine === loadSeq) loadError.value = errorText(err)
  } finally {
    if (mine === loadSeq) emit('loading', false)
  }
}

async function generateBatch(templateIds) {
  if (batchSaving.value) return
  batchSaving.value = true
  batchError.value = ''
  try {
    const res = await api('generar_borradores_recurrentes', {
      company: props.company || data.value?.company || '',
      as_of_date: asOfDate.value || todayIso(),
      ...(templateIds?.length
        ? { template_ids: JSON.stringify(templateIds) }
        : {}),
    })
    if (data.value && res.templates) {
      data.value = {
        ...data.value,
        templates: res.templates,
        due_count: res.templates.filter((t) => t.is_due).length,
      }
    }
    if (res.created_count > 0) {
      emit(
        'banner',
        res.created_count === 1
          ? 'Se creó 1 póliza en borrador lista para revisión.'
          : `Se crearon ${res.created_count} pólizas en borrador listas para revisión.`,
      )
    } else {
      emit(
        'banner',
        'No hubo períodos pendientes por generar hasta la fecha seleccionada.',
      )
    }
  } catch (err) {
    batchError.value = errorText(err)
  } finally {
    batchSaving.value = false
  }
}

const editorOpen = ref(false)
const editorSaving = ref(false)
const editorError = ref('')
const inlineSchedule = ref(null)
const inlineScheduleLoading = ref(false)
const inlineScheduleError = ref('')

const editor = reactive({
  id: '',
  kind: 'recurrente',
  name: '',
  frequency: 'mensual',
  start_date: todayIso(),
  total_periods: '',
  total_amount: '',
  source_account: '',
  target_account: '',
  cost_center: '',
  user_remark: '',
  active: true,
})

const isAmortizedKind = computed(
  () => editor.kind === 'gasto_diferido' || editor.kind === 'ingreso_diferido',
)

const sourceAccountLabel = computed(() => {
  if (editor.kind === 'gasto_diferido') {
    return 'Cuenta de activo prepagado (abono)'
  }
  if (editor.kind === 'ingreso_diferido') {
    return 'Cuenta de ingreso diferido / pasivo (cargo)'
  }
  return 'Cuenta origen (abono)'
})

const targetAccountLabel = computed(() => {
  if (editor.kind === 'gasto_diferido') {
    return 'Cuenta de gasto a reconocer (cargo)'
  }
  if (editor.kind === 'ingreso_diferido') {
    return 'Cuenta de ingreso a reconocer (abono)'
  }
  return 'Cuenta destino (cargo)'
})

const canPreviewInlineSchedule = computed(
  () =>
    Number(editor.total_amount) > 0 &&
    Number(editor.total_periods) >= 1 &&
    Boolean(editor.start_date),
)

const canSaveEditor = computed(
  () =>
    Boolean(editor.name.trim()) &&
    Boolean(editor.start_date) &&
    Number(editor.total_amount) > 0 &&
    Boolean(editor.source_account) &&
    Boolean(editor.target_account) &&
    editor.source_account !== editor.target_account &&
    (!isAmortizedKind.value || Number(editor.total_periods) >= 1),
)

function openEditor(tpl) {
  editorError.value = ''
  inlineSchedule.value = null
  inlineScheduleError.value = ''
  editor.id = tpl?.id || ''
  editor.kind = tpl?.kind || 'recurrente'
  editor.name = tpl?.name || ''
  editor.frequency = tpl?.frequency || 'mensual'
  editor.start_date = tpl?.start_date || todayIso()
  editor.total_periods = tpl?.total_periods ? String(tpl.total_periods) : ''
  editor.total_amount = tpl?.total_amount ? String(tpl.total_amount) : ''
  editor.source_account = tpl?.source_account || ''
  editor.target_account = tpl?.target_account || ''
  editor.cost_center = tpl?.cost_center || ''
  editor.user_remark = tpl?.user_remark || ''
  editor.active = tpl ? Boolean(tpl.active) : true
  editorOpen.value = true
}

async function previewInlineSchedule() {
  if (!canPreviewInlineSchedule.value || inlineScheduleLoading.value) return
  inlineScheduleLoading.value = true
  inlineScheduleError.value = ''
  try {
    inlineSchedule.value = await api('previsualizar_amortizacion', {
      total_amount: editor.total_amount,
      total_periods: Number(editor.total_periods),
      start_date: editor.start_date,
      frequency: editor.frequency,
    })
  } catch (err) {
    inlineScheduleError.value = errorText(err)
  } finally {
    inlineScheduleLoading.value = false
  }
}

async function saveTemplate() {
  if (!canSaveEditor.value || editorSaving.value) return
  editorSaving.value = true
  editorError.value = ''
  try {
    const payload = {
      ...(editor.id ? { id: editor.id } : {}),
      kind: editor.kind,
      name: editor.name.trim(),
      frequency: editor.frequency,
      start_date: editor.start_date,
      total_periods: editor.total_periods ? Number(editor.total_periods) : 0,
      total_amount: editor.total_amount,
      source_account: editor.source_account,
      target_account: editor.target_account,
      cost_center: editor.cost_center,
      user_remark: editor.user_remark.trim(),
      active: editor.active,
    }
    const res = await api('guardar_plantilla_poliza', {
      company: props.company || data.value?.company || '',
      plantilla: JSON.stringify(payload),
    })
    if (data.value) {
      data.value = {
        ...data.value,
        templates: res.templates,
        due_count: res.templates.filter((t) => t.is_due).length,
        total: res.total,
      }
    }
    editorOpen.value = false
    emit(
      'banner',
      res.created
        ? `Plantilla «${res.template.name}» creada.`
        : `Plantilla «${res.template.name}» actualizada.`,
    )
  } catch (err) {
    editorError.value = errorText(err)
  } finally {
    editorSaving.value = false
  }
}

const scheduleOpen = ref(false)
const scheduleLoading = ref(false)
const scheduleError = ref('')
const scheduleTitle = ref('')
const scheduleData = ref(null)

async function openScheduleSheet(tpl) {
  scheduleTitle.value = tpl.name
  scheduleData.value = null
  scheduleError.value = ''
  scheduleOpen.value = true
  scheduleLoading.value = true
  try {
    scheduleData.value = await api('previsualizar_amortizacion', {
      total_amount: tpl.total_amount,
      total_periods: tpl.total_periods,
      start_date: tpl.start_date,
      frequency: tpl.frequency,
    })
  } catch (err) {
    scheduleError.value = errorText(err)
  } finally {
    scheduleLoading.value = false
  }
}

const deleteOpen = ref(false)
const deleteSaving = ref(false)
const deleteError = ref('')
const deleteTarget = ref(null)

function openDeleteSheet(tpl) {
  deleteTarget.value = tpl
  deleteError.value = ''
  deleteOpen.value = true
}

async function confirmDelete() {
  if (!deleteTarget.value || deleteSaving.value) return
  deleteSaving.value = true
  deleteError.value = ''
  try {
    const res = await api('eliminar_plantilla_poliza', {
      company: props.company || data.value?.company || '',
      template_id: deleteTarget.value.id,
    })
    if (data.value) {
      data.value = {
        ...data.value,
        templates: res.templates,
        due_count: res.templates.filter((t) => t.is_due).length,
        total: res.total,
      }
    }
    const deletedName = deleteTarget.value.name
    deleteOpen.value = false
    emit('banner', `Plantilla «${deletedName}» eliminada.`)
  } catch (err) {
    deleteError.value = errorText(err)
  } finally {
    deleteSaving.value = false
  }
}

watch(
  () => props.company,
  () => {
    loadTemplates()
  },
  { immediate: true },
)
</script>
