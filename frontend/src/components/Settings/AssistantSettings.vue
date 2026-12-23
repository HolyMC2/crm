<!--
  Asistente: the brain every new conversation starts on, and the money path
  (doco Books Assistant Settings), the supplier names it learned and every memory it keeps. Marco 2026-11-16: mail reading runs on Haiku,
  anything about money always on Opus at high effort, and the money model sits
  next to the default one. Only these fields are shown: the doctype also holds
  tokens and keys, which stay in Desk. A save sends only the fields that changed.
-->
<template>
  <div class="flex h-full flex-col gap-6 py-8 px-6 text-ink-gray-8">
    <div class="flex justify-between px-2 text-ink-gray-8">
      <div class="flex flex-col gap-1">
        <h2 class="flex gap-2 text-2xl-semibold leading-none h-5">
          {{ __('Assistant') }}
        </h2>
        <p class="text-p-base text-ink-gray-6">
          {{
            __(
              'The model the assistant thinks with. Money questions and mail (invoices, payments, banks, taxes, cash) use their own model.',
            )
          }}
        </p>
      </div>
      <div class="flex item-center space-x-2 w-3/12 justify-end">
        <Button
          v-if="isDirty"
          :label="__('Update')"
          variant="solid"
          :loading="settings.setValue.loading"
          @click="update"
        />
      </div>
    </div>

    <div v-if="settings.doc" class="flex-1 flex flex-col overflow-y-auto">
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Default model') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Every new conversation and mail reading use it.') }}
          </div>
        </div>
        <Select
          v-model="defaultModel"
          :options="modelOptions(defaultModel, true)"
          class="!w-56"
        />
      </div>
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Default effort') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('How much it reasons before it answers.') }}
          </div>
        </div>
        <Select
          v-model="defaultEffort"
          :options="effortOptions(true)"
          class="!w-56"
        />
      </div>
      <div class="h-px border-t mx-2 border-outline-elevation-2" />
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Money path') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'Money questions and mail use the money model, even when the conversation picked another one.',
              )
            }}
          </div>
        </div>
        <Switch v-model="moneyOn" />
      </div>
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Money model') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Recommended: the strongest model.') }}
          </div>
        </div>
        <Select
          v-model="moneyModel"
          :options="modelOptions(moneyModel, false)"
          :disabled="!moneyOn"
          class="!w-56"
        />
      </div>
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Money effort') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Recommended: high.') }}
          </div>
        </div>
        <Select
          v-model="moneyEffort"
          :options="effortOptions(false)"
          :disabled="!moneyOn"
          class="!w-56"
        />
      </div>
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Hand off when it gets stuck') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'If the default model gets stuck on a question (two errors, an empty answer or «I cannot see it»), the money model finishes that answer.',
              )
            }}
          </div>
        </div>
        <Switch v-model="relevoOn" />
      </div>
      <div class="h-px border-t mx-2 border-outline-elevation-2" />
      <!-- «Importar y reportes» (doco datos_ajustes): what the assistant and
           Importar take from a sheet, rows per import (the plan's cap wins on
           the server) and reports in the chat. The owner bot changes them too,
           on its settings card (cambiar_configuracion). -->
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('The assistant imports') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'Any other kind of record also goes through a preview, a test of the first rows, a card and undo, as drafts.',
              )
            }}
          </div>
        </div>
        <Select v-model="importar" :options="importOptions" class="!w-56" />
      </div>
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Rows per import') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Your Muelle plan sets the most.') }}
          </div>
        </div>
        <FormControl
          v-model="maxRows"
          type="number"
          :min="1"
          class="!w-56"
          :aria-label="__('Rows per import')"
        />
      </div>
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Reports in the chat') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'The assistant runs the reports you and it may read and explains them; heavy ones arrive in the chat when ready.',
              )
            }}
          </div>
        </div>
        <Switch v-model="reportsOn" />
      </div>
      <div class="flex items-center justify-between gap-4 py-3 px-2">
        <div class="flex min-w-0 flex-col">
          <div class="text-p-base-medium text-ink-gray-7">
            {{ __("Muelle sees the assistant's numbers") }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'How much it is used, what it solves and how long it takes. Never conversations, names or amounts.',
              )
            }}
          </div>
        </div>
        <Switch v-model="numbersOn" data-testid="muelle-numbers" />
      </div>
      <template v-if="assistantVoice?.enabled && voiceLanguages.data">
        <div class="flex items-center justify-between gap-4 py-3 px-2">
          <div class="min-w-0 truncate text-p-base-medium text-ink-gray-7">
            {{ __('Voice language and accent') }}
          </div>
          <Select
            v-model="voiceLanguage"
            :options="voiceOptions"
            class="!w-56"
            data-testid="voice-language"
          />
        </div>
        <div class="flex items-center justify-between gap-4 py-3 px-2">
          <div class="min-w-0 text-p-base-medium text-ink-gray-7">
            {{ __('On this device, answer aloud when I talk to it') }}
          </div>
          <Switch
            :model-value="answersAloud"
            data-testid="voice-aloud"
            @update:model-value="setAnswersAloud"
          />
        </div>
      </template>
      <div class="h-px border-t mx-2 border-outline-elevation-2" />
      <AssistantCambios />
      <div class="h-px border-t mx-2 border-outline-elevation-2" />
      <AssistantSupplierPapers />
      <AssistantSupplierNames />
      <div class="h-px border-t mx-2 border-outline-elevation-2" />
      <AssistantMemories />
    </div>
  </div>
</template>

<script setup>
import AssistantCambios from '@/components/Settings/AssistantCambios.vue'
import AssistantMemories from '@/components/Settings/AssistantMemories.vue'
import AssistantSupplierNames from '@/components/Settings/AssistantSupplierNames.vue'
import AssistantSupplierPapers from '@/components/Settings/AssistantSupplierPapers.vue'
import { assistantVoice } from '@/components/assistant/assistantDoor'
import { answersAloud, setAnswersAloud } from '@/components/assistant/readAloud'
import {
  settingsDocumentResource,
  discardSettingsDocument,
  useSettingsDraft,
} from '@/composables/settingsSession'
import {
  Button,
  FormControl,
  Select,
  Switch,
  createResource,
  toast,
} from 'frappe-ui'
import { computed } from 'vue'

const DOCTYPE = 'Books Assistant Settings'
const FIELDS = [
  'assistant_default_model',
  'assistant_default_effort',
  'assistant_money_path',
  'assistant_money_model',
  'assistant_money_effort',
  'assistant_relevo_off',
  'importar_asistente',
  'importar_max_filas',
  'reportes_en_chat',
  'medidas_a_muelle',
  'voice_language',
]
// The stored choices of importar_asistente (doco datos_ajustes): the values stay
// as the server keeps them; only their labels are translated.
const IMPORT_BASIC = 'Solo productos, clientes y proveedores'
const IMPORT_ANY = 'Cualquier tipo permitido'
const MAX_ROWS = 10000
const MONEY_MODEL = 'claude-opus-5-5'
const MODELS = [
  { label: 'Claude Haiku 5.5', value: 'claude-haiku-5-5' },
  { label: 'Claude Sonnet 5.5', value: 'claude-sonnet-5-5' },
  { label: 'Claude Opus 5.5', value: 'claude-opus-5-5' },
  { label: 'Claude Fable 5.2', value: 'claude-fable-5-2' },
]

const settings = settingsDocumentResource({ doctype: DOCTYPE, name: DOCTYPE })

// A new Check field reads as unset on a site that never saved the single: the
// documented default (on) applies, as on the server (money_path.enabled).
const moneyOn = computed({
  get: () => {
    const value = settings.doc?.assistant_money_path
    return value === undefined || value === null ? true : Boolean(Number(value))
  },
  set: (on) => {
    settings.doc.assistant_money_path = on ? 1 : 0
  },
})

// Stored as its inverse (assistant/relevo.py): a Check never saved reads 0, which means on.
const relevoOn = computed({
  get: () => !Number(settings.doc?.assistant_relevo_off || 0),
  set: (on) => {
    settings.doc.assistant_relevo_off = on ? 0 : 1
  },
})

// Off until the owner says yes (doco assistant/calidad).
const numbersOn = computed({
  get: () => Boolean(Number(settings.doc?.medidas_a_muelle || 0)),
  set: (value) => (settings.doc.medidas_a_muelle = value ? 1 : 0),
})
// Never saved reads as on (datos_ajustes.reportes_en_chat), as on the server.
const reportsOn = computed({
  get: () => {
    const value = settings.doc?.reportes_en_chat
    return value === undefined || value === null || value === ''
      ? true
      : Boolean(Number(value))
  },
  set: (on) => {
    settings.doc.reportes_en_chat = on ? 1 : 0
  },
})
const importOptions = computed(() => [
  { label: __('Only products, customers and suppliers'), value: IMPORT_BASIC },
  { label: __('Any kind of record you may import'), value: IMPORT_ANY },
])
const maxRows = computed({
  get: () => Number(settings.doc?.importar_max_filas) || MAX_ROWS,
  set: (value) => {
    const rows = Math.max(1, Math.floor(Number(value) || 0))
    settings.doc.importar_max_filas = rows || MAX_ROWS
  },
})

// Blank fields read as the server's defaults (model_choice, money_path), so the
// Select always shows what actually runs.
function withDefault(field, fallback) {
  return computed({
    get: () => settings.doc?.[field] || fallback,
    set: (value) => {
      settings.doc[field] = value
    },
  })
}
// frappe-ui's Select reads null as «nothing chosen» and '' as the blank option
const defaultModel = withDefault('assistant_default_model', '')
const defaultEffort = withDefault('assistant_default_effort', 'medium')
const moneyModel = withDefault('assistant_money_model', MONEY_MODEL)
const moneyEffort = withDefault('assistant_money_effort', 'high')
const importar = withDefault('importar_asistente', IMPORT_BASIC)

const voiceLanguage = withDefault('voice_language', '')
// the languages this site has that the assistant can hear (doco voice_api)
const voiceLanguages = createResource({
  url: 'doco.docoutils.assistant.voice_api.languages',
  auto: true,
})
const voiceOptions = computed(() => [
  { label: __("The country's own"), value: '' },
  ...(voiceLanguages.data || []),
])

function modelOptions(current, allowBlank) {
  const options = allowBlank
    ? [{ label: __('Same as the assistant'), value: '' }]
    : []
  options.push(...MODELS)
  if (current && !MODELS.some((m) => m.value === current)) {
    options.push({ label: current, value: current })
  }
  return options
}

function effortOptions(withOff) {
  const options = [
    { label: __('Low'), value: 'low' },
    { label: __('Medium'), value: 'medium' },
    { label: __('High'), value: 'high' },
    { label: __('Very high'), value: 'xhigh' },
    { label: __('Maximum'), value: 'max' },
  ]
  return withOff
    ? [{ label: __('No reasoning'), value: 'off' }, ...options]
    : options
}

function norm(value) {
  return value === undefined || value === null ? '' : String(value)
}

const changed = computed(() => {
  const doc = settings.doc || {}
  const original = settings.originalDoc || {}
  const out = {}
  for (const field of FIELDS) {
    if (norm(doc[field]) !== norm(original[field])) out[field] = doc[field]
  }
  return out
})

const isDirty = computed(() => Object.keys(changed.value).length > 0)

function update() {
  settings.setValue.submit(changed.value, {
    onSuccess: () => toast.success(__('Settings updated successfully')),
    onError(error) {
      toast.error(error?.messages?.[0] || __('Failed to save settings'))
    },
  })
}

useSettingsDraft({
  dirty: isDirty,
  pending: () => settings.setValue.loading,
  discard: () => discardSettingsDocument(settings),
})
</script>
