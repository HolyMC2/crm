<template>
  <div
    class="mx-auto w-full max-w-3xl flex-none space-y-4 px-4 pb-24 pt-3 lg:pb-10"
    data-reglas-banco-panel
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <FilterChips
        class="flex-1 py-1"
        :model-value="directionFilter"
        :chips="DIRECTION_CHIPS"
        :deselectable="false"
        label="Dirección de las reglas"
        @update:model-value="onDirectionFilter"
      />
      <div class="flex flex-none items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          icon-left="lucide-play"
          label="Simular reglas"
          :loading="previewLoading"
          data-reglas-run-preview
          @click="loadPreview"
        />
        <Button
          v-if="data?.can_manage"
          variant="solid"
          size="sm"
          icon-left="lucide-plus"
          label="Nueva regla"
          data-reglas-new
          @click="openEditor(null)"
        />
      </div>
    </div>

    <p
      v-if="loadError"
      role="alert"
      class="rounded-6 bg-surface-red-1 p-4 text-sm text-ink-red-7"
      data-reglas-error
    >
      {{ loadError }}
    </p>

    <div
      v-else-if="!data"
      role="status"
      aria-label="Cargando reglas bancarias…"
      class="space-y-3"
    >
      <div
        v-for="n in 3"
        :key="n"
        class="h-16 animate-pulse rounded-7 bg-surface-gray-2"
      />
    </div>

    <template v-else>
      <section aria-label="Reglas configuradas">
        <div class="mb-2 flex items-center justify-between gap-2">
          <h2 class="text-base font-semibold text-ink-gray-9">
            Reglas activas y pausadas ({{ filteredRules.length }})
          </h2>
          <p class="text-xs text-ink-gray-7">
            Se evalúan de menor a mayor prioridad.
          </p>
        </div>

        <EmptyState
          v-if="!filteredRules.length"
          class="rounded-7 border border-outline-gray-2 bg-surface-base py-8"
          state="empty"
          title="Sin reglas bancarias"
          message="Crea una regla para sugerir cuentas contables en tus movimientos bancarios sin conciliar."
        />

        <ul
          v-else
          class="divide-y divide-outline-gray-1 overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
          data-reglas-list
        >
          <li
            v-for="rule in filteredRules"
            :key="rule.id"
            class="flex flex-wrap items-start justify-between gap-3 px-4 py-3"
            :data-regla-row="rule.id"
          >
            <div class="min-w-0 flex-1 space-y-1">
              <div class="flex flex-wrap items-center gap-2">
                <span
                  class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-xs font-semibold tabular-nums text-ink-gray-8"
                >
                  #{{ rule.priority }}
                </span>
                <span class="font-semibold text-ink-gray-9">
                  {{ rule.name }}
                </span>
                <StatusChip
                  :label="rule.active ? 'Activa' : 'Pausada'"
                  :tone="rule.active ? 'success' : 'neutral'"
                />
                <StatusChip
                  :label="directionLabel(rule.direction)"
                  tone="neutral"
                />
              </div>

              <p class="text-sm text-ink-gray-8">
                Cuenta destino:
                <span class="font-medium text-ink-gray-9">{{
                  rule.target_account
                }}</span>
              </p>

              <p class="text-xs text-ink-gray-7">
                {{ ruleSummary(rule) }}
              </p>
            </div>

            <div
              v-if="data.can_manage"
              class="flex flex-none items-center gap-1.5"
            >
              <Button
                variant="outline"
                size="xs"
                icon-left="lucide-pencil"
                label="Editar"
                :data-regla-edit="rule.id"
                @click="openEditor(rule)"
              />
              <Button
                variant="ghost"
                theme="red"
                size="xs"
                icon-left="lucide-trash-2"
                label="Eliminar"
                :data-regla-delete="rule.id"
                @click="openDeleteSheet(rule)"
              />
            </div>
          </li>
        </ul>
      </section>

      <section
        class="space-y-3 rounded-7 border border-outline-gray-2 bg-surface-base p-4"
        aria-label="Vista previa de coincidencias"
        data-reglas-preview
      >
        <div class="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 class="text-base font-semibold text-ink-gray-9">
              Simulación sobre movimientos sin conciliar
            </h2>
            <p class="mt-0.5 text-xs text-ink-gray-7">
              Revisa qué movimientos coinciden antes de generar pólizas en
              borrador.
            </p>
          </div>
          <div class="flex flex-wrap items-end gap-2">
            <Field
              v-if="bankAccountOptions.length > 1"
              :model-value="selectedBankAccount"
              class="min-w-[12rem]"
              type="select"
              label="Cuenta bancaria"
              :options="bankAccountOptions"
              data-reglas-bank-filter
              @update:model-value="onBankAccountChange"
            />
            <Button
              variant="subtle"
              size="md"
              icon-left="lucide-refresh-cw"
              label="Actualizar"
              :loading="previewLoading"
              @click="loadPreview"
            />
          </div>
        </div>

        <p
          class="rounded-6 bg-surface-amber-1 px-3 py-2 text-xs font-medium text-ink-amber-8"
          data-reglas-nunca-solo
        >
          Solo borrador bajo tu aprobación: ninguna póliza se contabiliza sola.
          Selecciona las filas que quieras enviar a Pólizas en borrador.
        </p>

        <p
          v-if="previewError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-reglas-preview-error
        >
          {{ previewError }}
        </p>

        <div
          v-else-if="previewLoading && !preview"
          role="status"
          aria-label="Evaluando movimientos bancarios…"
          class="space-y-2"
        >
          <div
            v-for="n in 3"
            :key="n"
            class="h-12 animate-pulse rounded-6 bg-surface-gray-2"
          />
        </div>

        <template v-else-if="preview">
          <div
            class="grid grid-cols-3 gap-px overflow-hidden rounded-6 border border-outline-gray-2 bg-surface-gray-2"
            data-reglas-preview-summary
          >
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Coincidencias</p>
              <p
                class="text-base font-semibold tabular-nums text-ink-green-8"
                data-preview-matched-count
              >
                {{ preview.matched_count }}
              </p>
            </div>
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Sin regla</p>
              <p
                class="text-base font-semibold tabular-nums text-ink-gray-9"
                data-preview-unmatched-count
              >
                {{ preview.unmatched_count }}
              </p>
            </div>
            <div class="bg-surface-base p-2.5">
              <p class="text-xs text-ink-gray-7">Seleccionados</p>
              <p
                class="text-base font-semibold tabular-nums text-ink-gray-9"
                data-preview-selected-count
              >
                {{ selectedTxNames.length }}
              </p>
            </div>
          </div>

          <EmptyState
            v-if="!preview.suggestions.length"
            class="py-6"
            state="empty"
            title="Sin coincidencias por ahora"
            message="Ningún movimiento sin conciliar coincide con tus reglas activas."
          />

          <div v-else class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label
                class="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink-gray-8"
              >
                <input
                  type="checkbox"
                  class="size-4 rounded border-outline-gray-3"
                  :checked="allSelectableChecked"
                  :disabled="!selectableSuggestions.length"
                  data-reglas-select-all
                  @change="toggleSelectAll"
                />
                <span>
                  Seleccionar pendientes ({{ selectableSuggestions.length }})
                </span>
              </label>

              <Button
                v-if="preview.can_create_draft"
                variant="solid"
                theme="green"
                size="sm"
                icon-left="lucide-file-plus-2"
                :disabled="!selectedTxNames.length || generatingDrafts"
                :loading="generatingDrafts"
                :label="`Crear borradores (${selectedTxNames.length})`"
                data-reglas-create-drafts
                @click="createSelectedDrafts"
              />
            </div>

            <ul
              class="divide-y divide-outline-gray-1 overflow-hidden rounded-6 border border-outline-gray-2"
              data-preview-list
            >
              <li
                v-for="item in preview.suggestions"
                :key="item.transaction_name"
                class="flex items-start gap-3 bg-surface-base px-3 py-2.5"
                :data-preview-row="item.transaction_name"
              >
                <input
                  type="checkbox"
                  class="mt-1 size-4 flex-none rounded border-outline-gray-3"
                  :checked="selectedSet.has(item.transaction_name)"
                  :disabled="Boolean(item.existing_draft)"
                  :aria-label="`Seleccionar ${item.transaction_name}`"
                  :data-preview-check="item.transaction_name"
                  @change="toggleRow(item.transaction_name)"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex flex-wrap items-center gap-2">
                    <span class="text-sm font-medium text-ink-gray-9">
                      {{
                        item.description ||
                        item.counterparty ||
                        item.transaction_name
                      }}
                    </span>
                    <StatusChip :label="item.rule_name" tone="neutral" />
                    <StatusChip
                      v-if="item.existing_draft"
                      :label="`Borrador ${item.existing_draft}`"
                      tone="success"
                    />
                  </div>
                  <p class="mt-0.5 text-xs text-ink-gray-7">
                    {{ formatDate(item.date) || item.date }} ·
                    {{ item.bank_account || 'Banco' }}
                    <template v-if="item.counterparty">
                      · {{ item.counterparty }}
                    </template>
                  </p>
                  <p class="mt-0.5 text-xs text-ink-gray-8">
                    Sugerencia: {{ item.target_account }}
                  </p>
                </div>
                <div class="flex-none text-right">
                  <span
                    class="whitespace-nowrap text-sm font-semibold tabular-nums"
                    :class="
                      item.direction === 'deposit'
                        ? 'text-ink-green-8'
                        : 'text-ink-gray-9'
                    "
                  >
                    {{ item.direction === 'deposit' ? '+' : '−'
                    }}{{ money(item.amount, currency) }}
                  </span>
                  <p class="text-xs text-ink-gray-7">
                    {{ item.direction === 'deposit' ? 'Depósito' : 'Retiro' }}
                  </p>
                </div>
              </li>
            </ul>
          </div>
        </template>
      </section>
    </template>

    <BottomSheet
      v-model:open="editorOpen"
      :title="editor.id ? 'Editar regla bancaria' : 'Nueva regla bancaria'"
      subtitle="Define qué movimientos reconocer y a qué cuenta contable proponerlos."
      :dismissible="!editorSaving"
    >
      <div class="space-y-3" data-regla-editor>
        <p
          v-if="editorError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-regla-editor-error
        >
          {{ editorError }}
        </p>

        <Field
          v-model="editor.name"
          label="Nombre de la regla"
          placeholder="Ej. Comisiones bancarias, Renta local…"
          required
          data-regla-name
        />

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            v-model="editor.direction"
            type="select"
            label="Tipo de movimiento"
            :options="DIRECTION_OPTIONS"
            data-regla-direction
          />
          <Field
            v-model="editor.priority"
            type="number"
            label="Prioridad (menor va primero)"
            placeholder="100"
            data-regla-priority
          />
        </div>

        <Field
          v-model="editor.counterparty_contains"
          label="Contraparte o beneficiario contiene (opcional)"
          placeholder="Ej. CFE, Inmobiliaria Norte…"
          data-regla-counterparty
        />

        <Field
          v-model="editor.description_pattern"
          :label="
            editor.is_regex
              ? 'Patrón avanzado en descripción'
              : 'Texto en descripción (opcional)'
          "
          :placeholder="
            editor.is_regex
              ? 'Ej. COMISION\\s+MANEJO'
              : 'Ej. COMISION, SPEI RENTA…'
          "
          data-regla-pattern
        />

        <Switch
          v-model="editor.is_regex"
          label="Usar patrón avanzado (expresión regular)"
          description="Actívalo solo si necesitas buscar combinaciones exactas en el texto del banco."
          data-regla-is-regex
        />

        <div class="grid grid-cols-2 gap-3">
          <Field
            v-model="editor.min_amount"
            type="money"
            :currency="currency"
            label="Monto mínimo (opcional)"
            placeholder="0.00"
            data-regla-min
          />
          <Field
            v-model="editor.max_amount"
            type="money"
            :currency="currency"
            label="Monto máximo (opcional)"
            placeholder="0.00"
            data-regla-max
          />
        </div>

        <Field
          v-model="editor.target_account"
          type="select"
          label="Cuenta contable destino"
          placeholder="Selecciona una cuenta…"
          :options="accountOptions"
          required
          data-regla-account
        />

        <Field
          v-if="costCenterOptions.length > 1"
          v-model="editor.cost_center"
          type="select"
          label="Centro de costos (opcional)"
          :options="costCenterOptions"
          data-regla-cost-center
        />

        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            v-model="editor.party_type"
            type="select"
            label="Tipo de tercero (opcional)"
            :options="PARTY_TYPE_OPTIONS"
          />
          <Field
            v-if="editor.party_type"
            v-model="editor.party"
            label="Nombre del tercero"
            placeholder="Nombre exacto del cliente o proveedor"
          />
        </div>

        <Switch
          v-model="editor.active"
          label="Regla activa"
          description="Las reglas pausadas no participan en la simulación."
        />
      </div>

      <template #actions>
        <Button
          variant="solid"
          theme="green"
          size="lg"
          :disabled="!canSaveEditor || editorSaving"
          :loading="editorSaving"
          label="Guardar regla"
          data-regla-save
          @click="saveRule"
        />
      </template>
    </BottomSheet>

    <BottomSheet
      v-model:open="deleteOpen"
      title="Eliminar regla bancaria"
      :subtitle="
        deleteTarget
          ? `Se eliminará la regla «${deleteTarget.name}». Las pólizas ya creadas no cambian.`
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
          data-regla-delete-confirm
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

const DIRECTION_CHIPS = [
  { value: 'all', label: 'Todas' },
  { value: 'deposit', label: 'Depósitos' },
  { value: 'withdrawal', label: 'Retiros' },
]

const DIRECTION_OPTIONS = [
  { value: 'all', label: 'Todos los movimientos' },
  { value: 'deposit', label: 'Solo depósitos (entradas)' },
  { value: 'withdrawal', label: 'Solo retiros (salidas)' },
]

const PARTY_TYPE_OPTIONS = [
  { value: '', label: 'Sin tercero asignado' },
  { value: 'Customer', label: 'Cliente' },
  { value: 'Supplier', label: 'Proveedor' },
  { value: 'Employee', label: 'Empleado' },
]

function api(method, args = {}) {
  const params = {}
  for (const [key, value] of Object.entries(args)) {
    if (value === undefined || value === null || value === '') continue
    params[key] = value
  }
  return call(`${SERVICE}.${method}`, params)
}

const data = ref(null)
const loadError = ref('')
const directionFilter = ref('all')

const preview = ref(null)
const previewLoading = ref(false)
const previewError = ref('')
const selectedBankAccount = ref('')
const selectedTxNames = ref([])
const generatingDrafts = ref(false)

const currency = computed(() => data.value?.currency || tenantCurrency())

const filteredRules = computed(() => {
  const list = data.value?.rules || []
  if (directionFilter.value === 'all') return list
  return list.filter(
    (r) => r.direction === directionFilter.value || r.direction === 'all',
  )
})

const accountOptions = computed(() =>
  (data.value?.accounts || []).map((a) => ({
    value: a.name,
    label: a.account_number ? `${a.account_number} · ${a.label}` : a.label,
  })),
)

const bankAccountOptions = computed(() => [
  { value: '', label: 'Todas las cuentas bancarias' },
  ...(data.value?.bank_accounts || []).map((b) => ({
    value: b.name,
    label: b.bank ? `${b.label} (${b.bank})` : b.label,
  })),
])

const costCenterOptions = computed(() => [
  { value: '', label: 'Automático de la empresa' },
  ...(data.value?.cost_centers || []).map((cc) => ({
    value: cc.name,
    label: cc.label,
  })),
])

const selectedSet = computed(() => new Set(selectedTxNames.value))
const selectableSuggestions = computed(() =>
  (preview.value?.suggestions || []).filter((s) => !s.existing_draft),
)
const allSelectableChecked = computed(
  () =>
    selectableSuggestions.value.length > 0 &&
    selectableSuggestions.value.every((s) =>
      selectedSet.value.has(s.transaction_name),
    ),
)

function directionLabel(dir) {
  if (dir === 'deposit') return 'Depósito'
  if (dir === 'withdrawal') return 'Retiro'
  return 'Todos'
}

function ruleSummary(rule) {
  const parts = []
  if (rule.counterparty_contains) {
    parts.push(`Contraparte contiene «${rule.counterparty_contains}»`)
  }
  if (rule.description_pattern) {
    parts.push(
      rule.is_regex
        ? `Patrón avanzado: ${rule.description_pattern}`
        : `Descripción contiene «${rule.description_pattern}»`,
    )
  }
  if (rule.min_amount !== null && rule.min_amount !== undefined) {
    parts.push(`Desde ${money(rule.min_amount, currency.value)}`)
  }
  if (rule.max_amount !== null && rule.max_amount !== undefined) {
    parts.push(`Hasta ${money(rule.max_amount, currency.value)}`)
  }
  if (rule.cost_center) parts.push(`Centro: ${rule.cost_center}`)
  if (rule.party) parts.push(`Tercero: ${rule.party}`)
  return parts.length
    ? parts.join(' · ')
    : 'Aplica según dirección del movimiento'
}

function onDirectionFilter(next) {
  if (next) directionFilter.value = next
}

let loadSeq = 0
async function loadRules() {
  const mine = ++loadSeq
  emit('loading', true)
  loadError.value = ''
  try {
    const res = await api('listar_reglas_banco', { company: props.company })
    if (mine === loadSeq) {
      data.value = res
      await loadPreview()
    }
  } catch (err) {
    if (mine === loadSeq) loadError.value = errorText(err)
  } finally {
    if (mine === loadSeq) emit('loading', false)
  }
}

let previewSeq = 0
async function loadPreview() {
  const mine = ++previewSeq
  previewLoading.value = true
  previewError.value = ''
  try {
    const res = await api('previsualizar_reglas_banco', {
      company: props.company || data.value?.company || '',
      bank_account: selectedBankAccount.value,
      limit: 100,
    })
    if (mine === previewSeq) {
      preview.value = res
      const validNames = new Set(
        (res.suggestions || [])
          .filter((s) => !s.existing_draft)
          .map((s) => s.transaction_name),
      )
      selectedTxNames.value = selectedTxNames.value.filter((n) =>
        validNames.has(n),
      )
    }
  } catch (err) {
    if (mine === previewSeq) previewError.value = errorText(err)
  } finally {
    if (mine === previewSeq) previewLoading.value = false
  }
}

function onBankAccountChange(val) {
  selectedBankAccount.value = val || ''
  loadPreview()
}

function toggleRow(txName) {
  const next = new Set(selectedTxNames.value)
  if (next.has(txName)) next.delete(txName)
  else next.add(txName)
  selectedTxNames.value = [...next]
}

function toggleSelectAll(event) {
  if (event.target.checked) {
    selectedTxNames.value = selectableSuggestions.value.map(
      (s) => s.transaction_name,
    )
  } else {
    selectedTxNames.value = []
  }
}

async function createSelectedDrafts() {
  if (!selectedTxNames.value.length || generatingDrafts.value) return
  generatingDrafts.value = true
  previewError.value = ''
  try {
    const res = await api('generar_borradores_reglas_banco', {
      company: props.company || data.value?.company || '',
      transaction_names: JSON.stringify(selectedTxNames.value),
    })
    selectedTxNames.value = []
    if (res.created_count > 0) {
      emit(
        'banner',
        res.created_count === 1
          ? 'Se creó 1 póliza en borrador lista para tu revisión.'
          : `Se crearon ${res.created_count} pólizas en borrador listas para tu revisión.`,
      )
    } else {
      emit('banner', 'Los movimientos seleccionados ya contaban con borrador.')
    }
    await loadPreview()
  } catch (err) {
    previewError.value = errorText(err)
  } finally {
    generatingDrafts.value = false
  }
}

const editorOpen = ref(false)
const editorSaving = ref(false)
const editorError = ref('')
const editor = reactive({
  id: '',
  name: '',
  priority: '100',
  direction: 'all',
  counterparty_contains: '',
  description_pattern: '',
  is_regex: false,
  min_amount: '',
  max_amount: '',
  target_account: '',
  cost_center: '',
  party_type: '',
  party: '',
  active: true,
})

function openEditor(rule) {
  editorError.value = ''
  editor.id = rule?.id || ''
  editor.name = rule?.name || ''
  editor.priority = String(rule?.priority ?? 100)
  editor.direction = rule?.direction || 'all'
  editor.counterparty_contains = rule?.counterparty_contains || ''
  editor.description_pattern = rule?.description_pattern || ''
  editor.is_regex = Boolean(rule?.is_regex)
  editor.min_amount =
    rule?.min_amount !== null && rule?.min_amount !== undefined
      ? String(rule.min_amount)
      : ''
  editor.max_amount =
    rule?.max_amount !== null && rule?.max_amount !== undefined
      ? String(rule.max_amount)
      : ''
  editor.target_account = rule?.target_account || ''
  editor.cost_center = rule?.cost_center || ''
  editor.party_type = rule?.party_type || ''
  editor.party = rule?.party || ''
  editor.active = rule ? Boolean(rule.active) : true
  editorOpen.value = true
}

const canSaveEditor = computed(
  () => Boolean(editor.name.trim()) && Boolean(editor.target_account),
)

async function saveRule() {
  if (!canSaveEditor.value || editorSaving.value) return
  editorSaving.value = true
  editorError.value = ''
  try {
    const payload = {
      ...(editor.id ? { id: editor.id } : {}),
      name: editor.name.trim(),
      priority: Number(editor.priority) || 100,
      direction: editor.direction,
      counterparty_contains: editor.counterparty_contains.trim(),
      description_pattern: editor.description_pattern.trim(),
      is_regex: editor.is_regex,
      min_amount: editor.min_amount === '' ? null : editor.min_amount,
      max_amount: editor.max_amount === '' ? null : editor.max_amount,
      target_account: editor.target_account,
      cost_center: editor.cost_center,
      party_type: editor.party_type,
      party: editor.party_type ? editor.party.trim() : '',
      active: editor.active,
    }
    const res = await api('guardar_regla_banco', {
      company: props.company || data.value?.company || '',
      regla: JSON.stringify(payload),
    })
    if (data.value) {
      data.value = { ...data.value, rules: res.rules, total: res.total }
    }
    editorOpen.value = false
    emit(
      'banner',
      res.created
        ? `Regla «${res.rule.name}» creada.`
        : `Regla «${res.rule.name}» actualizada.`,
    )
    await loadPreview()
  } catch (err) {
    editorError.value = errorText(err)
  } finally {
    editorSaving.value = false
  }
}

const deleteOpen = ref(false)
const deleteSaving = ref(false)
const deleteError = ref('')
const deleteTarget = ref(null)

function openDeleteSheet(rule) {
  deleteTarget.value = rule
  deleteError.value = ''
  deleteOpen.value = true
}

async function confirmDelete() {
  if (!deleteTarget.value || deleteSaving.value) return
  deleteSaving.value = true
  deleteError.value = ''
  try {
    const res = await api('eliminar_regla_banco', {
      company: props.company || data.value?.company || '',
      rule_id: deleteTarget.value.id,
    })
    if (data.value) {
      data.value = { ...data.value, rules: res.rules, total: res.total }
    }
    const deletedName = deleteTarget.value.name
    deleteOpen.value = false
    emit('banner', `Regla «${deletedName}» eliminada.`)
    await loadPreview()
  } catch (err) {
    deleteError.value = errorText(err)
  } finally {
    deleteSaving.value = false
  }
}

watch(
  () => props.company,
  () => {
    loadRules()
  },
  { immediate: true },
)
</script>
