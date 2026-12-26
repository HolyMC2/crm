<template>
  <BottomSheet
    v-model:open="open"
    :title="
      editing?.name
        ? __('Edit custom button', null, CTX)
        : __('New custom button', null, CTX)
    "
    :subtitle="__('Up to 3 active buttons per record type', null, CTX)"
    :dismissible="!saving"
  >
    <div class="space-y-4 pb-2" data-testid="boton-builder-sheet">
      <!-- Live tonal pill preview -->
      <div
        class="flex flex-wrap items-center justify-between gap-2 rounded-6 border border-outline-gray-1 bg-[var(--muelle-surface-container)] px-3.5 py-2.5"
      >
        <span class="text-xs font-medium text-ink-gray-6">
          {{ __('Preview on record', null, CTX) }}
        </span>
        <span
          class="inline-flex min-h-10 items-center gap-2 rounded-full border border-outline-gray-1 bg-surface-base px-3.5 text-sm font-medium text-ink-gray-9"
          data-testid="boton-preview-pill"
        >
          <span :class="[iconClass(form.icono), 'size-4']" aria-hidden="true" />
          <span>{{
            form.label.trim() || __('My quick button', null, CTX)
          }}</span>
        </span>
      </div>

      <!-- Step 1: Record type -->
      <Field
        id="boton-doctype"
        v-model="form.reference_doctype"
        type="select"
        :label="__('Record type', null, CTX)"
        :options="doctypeOptions"
        required
        data-testid="boton-field-doctype"
      />

      <!-- Step 2: Label & icon -->
      <Field
        id="boton-label"
        v-model="form.label"
        type="text"
        maxlength="48"
        :label="__('Button label', null, CTX)"
        :placeholder="__('e.g. Mark ready and follow up', null, CTX)"
        required
        data-testid="boton-field-label"
      />

      <div class="space-y-1.5">
        <span class="block text-sm font-medium text-ink-gray-8">
          {{ __('Icon', null, CTX) }}
        </span>
        <div class="flex flex-wrap gap-1.5">
          <button
            v-for="icon in icons"
            :key="icon"
            type="button"
            class="press flex size-11 items-center justify-center rounded-full border transition-colors"
            :class="
              form.icono === icon
                ? 'border-[var(--muelle-on-secondary-container)]/30 bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'border-outline-gray-1 bg-[var(--muelle-surface-container)] text-ink-gray-7'
            "
            :aria-pressed="form.icono === icon ? 'true' : 'false'"
            :aria-label="icon"
            @click="form.icono = icon"
          >
            <span :class="[iconClass(icon), 'size-4']" aria-hidden="true" />
          </button>
        </div>
      </div>

      <!-- Step 3: Action recipe -->
      <section class="space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-base font-semibold text-ink-gray-9">
            {{ __('What it does on tap', null, CTX) }}
          </h3>
          <button
            v-if="form.acciones.length < 4"
            type="button"
            class="press inline-flex min-h-11 items-center gap-1 rounded-full bg-[var(--muelle-surface-container)] px-3 text-sm font-medium text-ink-gray-8"
            data-testid="boton-add-action"
            @click="addAction"
          >
            <span class="lucide-plus size-4" aria-hidden="true" />
            {{ __('Add step', null, CTX) }}
          </button>
        </div>

        <div
          v-for="(action, idx) in form.acciones"
          :key="idx"
          class="space-y-2 rounded-6 border border-outline-gray-1 bg-[var(--muelle-surface-container)] p-3"
        >
          <div class="flex items-center gap-2">
            <select
              v-model="action.tool"
              class="min-h-11 min-w-0 flex-1 rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
              :aria-label="__('Step action', null, CTX)"
              :data-testid="`boton-action-tool-${idx}`"
              @change="resetActionParams(idx)"
            >
              <option v-for="opt in actions" :key="opt.tool" :value="opt.tool">
                {{ opt.label }}
              </option>
            </select>
            <button
              v-if="form.acciones.length > 1"
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2"
              :aria-label="__('Remove step', null, CTX)"
              @click="form.acciones.splice(idx, 1)"
            >
              <span class="lucide-trash-2 size-4" aria-hidden="true" />
            </button>
          </div>

          <div
            v-for="param in actionParams(action.tool)"
            :key="param.key"
            class="space-y-1"
          >
            <label class="block text-xs font-medium text-ink-gray-7">
              {{ param.label }}
            </label>
            <select
              v-if="param.type === 'select'"
              v-model="action.params[param.key]"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
            >
              <option
                v-for="choice in param.options || []"
                :key="choice"
                :value="choice"
              >
                {{ choice }}
              </option>
            </select>
            <textarea
              v-else-if="param.type === 'textarea'"
              v-model="action.params[param.key]"
              rows="2"
              class="w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 py-2 text-sm text-ink-gray-9"
              :placeholder="paramPlaceholder"
              :data-testid="`boton-action-param-${idx}-${param.key}`"
            />
            <input
              v-else
              v-model="action.params[param.key]"
              type="text"
              class="min-h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
              :placeholder="paramPlaceholder"
              :data-testid="`boton-action-param-${idx}-${param.key}`"
            />
          </div>
        </div>
      </section>

      <!-- Optional visibility condition -->
      <section class="space-y-2">
        <div class="flex items-center justify-between gap-2">
          <h3 class="text-base font-semibold text-ink-gray-9">
            {{ __('Show only when (optional)', null, CTX) }}
          </h3>
          <button
            v-if="form.condiciones.length < 3 && activeFields.length"
            type="button"
            class="press inline-flex min-h-11 items-center gap-1 rounded-full bg-[var(--muelle-surface-container)] px-3 text-sm font-medium text-ink-gray-8"
            data-testid="boton-add-condition"
            @click="addCondition"
          >
            <span class="lucide-plus size-4" aria-hidden="true" />
            {{ __('Add condition', null, CTX) }}
          </button>
        </div>

        <div
          v-for="(cond, idx) in form.condiciones"
          :key="idx"
          class="flex flex-wrap items-center gap-2 rounded-6 border border-outline-gray-1 bg-[var(--muelle-surface-container)] p-2.5"
        >
          <select
            v-model="cond.field"
            class="min-h-11 min-w-0 flex-[1_1_8rem] rounded-6 border border-outline-gray-2 bg-surface-base px-2 text-sm text-ink-gray-9"
            :aria-label="__('Condition field', null, CTX)"
          >
            <option v-for="f in activeFields" :key="f.key" :value="f.key">
              {{ f.label }}
            </option>
          </select>
          <select
            v-model="cond.op"
            class="min-h-11 min-w-0 flex-[1_1_7rem] rounded-6 border border-outline-gray-2 bg-surface-base px-2 text-sm text-ink-gray-9"
            :aria-label="__('Condition operator', null, CTX)"
          >
            <option v-for="op in operators" :key="op.value" :value="op.value">
              {{ op.label }}
            </option>
          </select>
          <input
            v-if="cond.op !== 'empty' && cond.op !== 'not_empty'"
            v-model="cond.value"
            type="text"
            class="min-h-11 min-w-0 flex-[1_1_7rem] rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 text-sm text-ink-gray-9"
            :aria-label="__('Condition value', null, CTX)"
            :placeholder="__('Value', null, CTX)"
          />
          <button
            type="button"
            class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2"
            :aria-label="__('Remove condition', null, CTX)"
            @click="form.condiciones.splice(idx, 1)"
          >
            <span class="lucide-x size-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      <!-- Money / outbound safety notice -->
      <div
        v-if="hasMoneyOrOutbound"
        class="flex items-start gap-2.5 rounded-6 bg-[var(--muelle-status-orange-bg)] px-3 py-2.5 text-sm text-[var(--muelle-status-orange-ink)]"
        data-testid="boton-money-safety-note"
      >
        <span
          class="lucide-shield-check mt-0.5 size-4 flex-none"
          aria-hidden="true"
        />
        <p class="min-w-0 break-words">
          {{
            __(
              'For safety, money or customer message steps create an approval card in Por revisar before applying.',
              null,
              CTX,
            )
          }}
        </p>
      </div>

      <p
        v-if="validationError"
        role="alert"
        class="rounded-6 bg-surface-red-1 px-3 py-2 text-sm text-ink-red-7"
        data-testid="boton-form-error"
      >
        {{ validationError }}
      </p>
    </div>

    <template #actions>
      <button
        type="button"
        class="press flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--muelle-accent)] px-5 text-base font-semibold text-[var(--muelle-accent-ink)] disabled:opacity-60"
        :disabled="saving"
        data-testid="boton-save-btn"
        @click="submit"
      >
        {{ saving ? __('Saving…', null, CTX) : __('Save button', null, CTX) }}
      </button>
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { BottomSheet, Field } from '@/components/ui'

const CTX = 'Botones'

const ICON_CLASSES = Object.freeze({
  zap: 'lucide-zap',
  'check-circle-2': 'lucide-check-circle-2',
  bell: 'lucide-bell',
  'clipboard-check': 'lucide-clipboard-check',
  'message-circle': 'lucide-message-circle',
  send: 'lucide-send',
  receipt: 'lucide-receipt',
  'sticky-note': 'lucide-sticky-note',
  'user-check': 'lucide-user-check',
  'shopping-bag': 'lucide-shopping-bag',
})

const open = defineModel('open', { type: Boolean, default: false })

const props = defineProps({
  editing: { type: Object, default: null },
  catalog: { type: Object, required: true },
  saving: { type: Boolean, default: false },
})

const emit = defineEmits(['save'])

const validationError = ref('')
const paramPlaceholder = 'Ej.: {{party}} · {{name}}'

const form = reactive({
  name: null,
  label: '',
  recipe: 'boton_personalizado',
  reference_doctype: 'Sales Invoice',
  icono: 'zap',
  condiciones: [],
  acciones: [],
  enabled: true,
})

const doctypes = computed(() => props.catalog?.doctypes || [])
const doctypeOptions = computed(() =>
  doctypes.value.map((dt) => ({ value: dt.doctype, label: dt.label })),
)
const operators = computed(() => props.catalog?.operators || [])
const actions = computed(() => props.catalog?.actions || [])
const icons = computed(
  () => props.catalog?.icons || ['zap', 'check-circle-2', 'bell'],
)

const activeFields = computed(() => {
  const found = doctypes.value.find(
    (dt) => dt.doctype === form.reference_doctype,
  )
  return found?.fields || []
})

const hasMoneyOrOutbound = computed(() =>
  form.acciones.some((a) => {
    const meta = actions.value.find((opt) => opt.tool === a.tool)
    return meta ? Boolean(meta.money_or_outbound) : false
  }),
)

function iconClass(key) {
  return ICON_CLASSES[String(key || '').toLowerCase()] || 'lucide-zap'
}

function actionParams(tool) {
  return actions.value.find((opt) => opt.tool === tool)?.params || []
}

function defaultParamsFor(tool) {
  const params = {}
  for (const p of actionParams(tool)) {
    params[p.key] = p.type === 'select' ? p.options?.[0] || '' : ''
  }
  return params
}

function addAction() {
  const firstTool = actions.value[0]?.tool || 'comentar'
  form.acciones.push({ tool: firstTool, params: defaultParamsFor(firstTool) })
}

function resetActionParams(idx) {
  const current = form.acciones[idx]
  if (!current) return
  current.params = defaultParamsFor(current.tool)
}

function addCondition() {
  const firstField = activeFields.value[0]?.key || 'status'
  form.condiciones.push({ field: firstField, op: '=', value: '' })
}

function hydrate() {
  validationError.value = ''
  const src = props.editing || null
  form.name = src?.name || null
  form.label = src?.label || ''
  form.recipe = src?.recipe || src?.key || 'boton_personalizado'
  form.reference_doctype =
    src?.reference_doctype || doctypes.value[0]?.doctype || 'Sales Invoice'
  form.icono = src?.icono || 'zap'
  form.enabled = src?.enabled !== undefined ? Boolean(src.enabled) : true
  form.condiciones = Array.isArray(src?.condiciones)
    ? src.condiciones.map((c) => ({ ...c }))
    : []
  form.acciones =
    Array.isArray(src?.acciones) && src.acciones.length
      ? src.acciones.map((a) => ({
          tool: a.tool,
          params: { ...defaultParamsFor(a.tool), ...(a.params || {}) },
        }))
      : [
          {
            tool: actions.value[0]?.tool || 'comentar',
            params: defaultParamsFor(actions.value[0]?.tool || 'comentar'),
          },
        ]
}

watch(
  () => [open.value, props.editing],
  ([isOpen]) => {
    if (isOpen) hydrate()
  },
  { immediate: true },
)

function submit() {
  validationError.value = ''
  if (!form.label.trim()) {
    validationError.value = window.__(
      'Write a short label for this button.',
      null,
      CTX,
    )
    return
  }
  if (!form.acciones.length) {
    validationError.value = window.__(
      'Add at least one action step.',
      null,
      CTX,
    )
    return
  }
  emit('save', {
    name: form.name,
    label: form.label.trim(),
    recipe: form.recipe,
    reference_doctype: form.reference_doctype,
    icono: form.icono,
    condiciones: form.condiciones.filter((c) => c.field && c.op),
    acciones: form.acciones.map((a) => ({
      tool: a.tool,
      params: { ...(a.params || {}) },
    })),
    modo_ejecucion: hasMoneyOrOutbound.value
      ? 'Proponer tarjeta'
      : 'Ejecutar automático',
    enabled: form.enabled,
  })
}
</script>
