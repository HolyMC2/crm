<template>
  <section class="space-y-5" data-testid="botones-section">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 flex-1 space-y-1">
        <p class="text-base text-ink-gray-7">
          {{
            __(
              'Pin up to 3 quick buttons per record type so your team can run multi-step recipes in one tap.',
              null,
              CTX,
            )
          }}
        </p>
        <p v-if="!canManage && !loading" class="text-sm text-ink-gray-6">
          {{
            __(
              'Only an owner or administrator can create, reorder, or pause custom buttons.',
              null,
              CTX,
            )
          }}
        </p>
      </div>
      <button
        v-if="canManage"
        type="button"
        class="press inline-flex min-h-11 flex-none items-center gap-2 rounded-full bg-[var(--muelle-accent)] px-4 text-sm font-semibold text-[var(--muelle-accent-ink)]"
        data-testid="botones-new-btn"
        @click="openNew()"
      >
        <span class="lucide-plus size-4" aria-hidden="true" />
        {{ __('New button', null, CTX) }}
      </button>
    </div>

    <EmptyState
      v-if="loading && !botones.length"
      state="loading"
      :title="__('Loading custom buttons…', null, CTX)"
    />
    <EmptyState
      v-else-if="error && !botones.length"
      state="error"
      :title="__('Could not load custom buttons', null, CTX)"
      :message="error"
      :action="__('Retry', null, CTX)"
      @action="load"
    />

    <template v-else>
      <!-- Starter ideas for 1-tap creation -->
      <section
        v-if="canManage && templates.length"
        class="space-y-2"
        data-testid="botones-templates"
      >
        <h2 class="text-base font-semibold text-ink-gray-9">
          {{ __('Start from an idea', null, CTX) }}
        </h2>
        <div class="grid gap-2.5 sm:grid-cols-2">
          <button
            v-for="tpl in templates"
            :key="tpl.key"
            type="button"
            class="press flex min-h-14 flex-col items-start gap-1 rounded-6 border border-outline-gray-1 bg-[var(--muelle-surface-container)] p-3.5 text-left transition-colors hover:bg-[var(--muelle-surface-container-high)]"
            :data-testid="`boton-template-${tpl.key}`"
            @click="openTemplate(tpl)"
          >
            <span
              class="flex items-center gap-2 text-sm font-semibold text-ink-gray-9"
            >
              <span
                :class="[iconClass(tpl.icono), 'size-4 text-ink-gray-7']"
                aria-hidden="true"
              />
              <span>{{ tpl.title }}</span>
            </span>
            <span class="break-words text-xs text-ink-gray-6">
              {{ tpl.summary }}
            </span>
          </button>
        </div>
      </section>

      <!-- Configured buttons grouped by record type -->
      <EmptyState
        v-if="!grouped.length"
        :title="__('No custom buttons yet', null, CTX)"
        :message="
          __(
            'Create your first button or tap an idea above to pin it onto a record.',
            null,
            CTX,
          )
        "
      />

      <div v-else class="space-y-4">
        <section
          v-for="group in grouped"
          :key="group.doctype"
          class="space-y-2"
          :data-testid="`botones-group-${group.doctype}`"
        >
          <header class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ group.label }}
            </h2>
            <span
              class="num inline-flex min-h-7 items-center rounded-full bg-[var(--muelle-surface-container-high)] px-2.5 text-xs font-medium text-ink-gray-7"
            >
              {{ __('{0} / {1} active', [group.activeCount, maxActive], CTX) }}
            </span>
          </header>

          <ul class="space-y-2.5">
            <li
              v-for="(btn, idx) in group.items"
              :key="btn.name"
              class="rounded-6 border border-outline-gray-1 bg-surface-base p-3.5"
              :data-testid="`boton-card-${btn.name}`"
            >
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div class="min-w-0 flex-1 space-y-1.5">
                  <div class="flex flex-wrap items-center gap-2">
                    <span
                      class="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-outline-gray-1 bg-[var(--muelle-surface-container)] px-3 text-sm font-medium text-ink-gray-9"
                    >
                      <span
                        :class="[iconClass(btn.icono), 'size-4']"
                        aria-hidden="true"
                      />
                      <span class="break-words">{{ btn.label }}</span>
                    </span>
                    <span
                      v-if="btn.has_money_or_outbound"
                      class="inline-flex min-h-7 items-center gap-1 rounded-full bg-[var(--muelle-status-orange-bg)] px-2.5 text-xs font-medium text-[var(--muelle-status-orange-ink)]"
                    >
                      <span
                        class="lucide-shield-check size-3.5"
                        aria-hidden="true"
                      />
                      {{ __('Approval card', null, CTX) }}
                    </span>
                  </div>
                  <p class="break-words text-sm text-ink-gray-6">
                    {{
                      __(
                        '{0} step(s) · {1} condition(s)',
                        [
                          btn.acciones?.length || 0,
                          btn.condiciones?.length || 0,
                        ],
                        CTX,
                      )
                    }}
                  </p>
                </div>

                <div v-if="canManage" class="flex items-center gap-1">
                  <button
                    type="button"
                    class="press flex size-11 items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2 disabled:opacity-40"
                    :disabled="idx === 0 || busy === btn.name"
                    :aria-label="__('Move up', null, CTX)"
                    :data-testid="`boton-up-${btn.name}`"
                    @click="move(group, idx, -1)"
                  >
                    <span class="lucide-arrow-up size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="press flex size-11 items-center justify-center rounded-full text-ink-gray-6 hover:bg-surface-gray-2 disabled:opacity-40"
                    :disabled="
                      idx === group.items.length - 1 || busy === btn.name
                    "
                    :aria-label="__('Move down', null, CTX)"
                    :data-testid="`boton-down-${btn.name}`"
                    @click="move(group, idx, 1)"
                  >
                    <span class="lucide-arrow-down size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
                    :aria-label="__('Edit', null, CTX)"
                    :data-testid="`boton-edit-${btn.name}`"
                    @click="openEdit(btn)"
                  >
                    <span class="lucide-pencil size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    role="switch"
                    :aria-checked="btn.enabled ? 'true' : 'false'"
                    :aria-label="
                      btn.enabled
                        ? __('Pause button', null, CTX)
                        : __('Activate button', null, CTX)
                    "
                    :disabled="busy === btn.name"
                    class="flex size-11 items-center justify-center disabled:opacity-50"
                    :data-testid="`boton-toggle-${btn.name}`"
                    @click="onToggle(btn)"
                  >
                    <span
                      class="relative h-6 w-11 rounded-full transition-colors"
                      :class="
                        btn.enabled ? 'bg-surface-gray-7' : 'bg-surface-gray-4'
                      "
                      aria-hidden="true"
                    >
                      <span
                        class="absolute top-0.5 size-5 rounded-full bg-surface-base transition-all"
                        :class="btn.enabled ? 'left-[22px]' : 'left-0.5'"
                      />
                    </span>
                  </button>
                </div>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </template>

    <BotonBuilderSheet
      v-if="sheetOpen && catalog"
      v-model:open="sheetOpen"
      :editing="editing"
      :catalog="catalog"
      :saving="saving"
      @save="onSave"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref } from 'vue'
import { toast } from 'frappe-ui'
import { EmptyState } from '@/components/ui'
import { errorText } from '@/utils/errorText'
import {
  MAX_RECORD_BUTTONS,
  clearRecordButtonsCache,
  fetchBotonCatalog,
  fetchBotones,
  reorderBotones,
  saveBoton,
  toggleBoton,
} from '@/composables/useRecordButtons'

const BotonBuilderSheet = defineAsyncComponent(
  () => import('./BotonBuilderSheet.vue'),
)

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

const props = defineProps({
  /** Optional injected API overrides for unit testing. */
  api: { type: Object, default: null },
})

const loading = ref(false)
const error = ref('')
const canManage = ref(false)
const maxActive = ref(MAX_RECORD_BUTTONS)
const catalog = ref(null)
const botones = ref([])
const busy = ref('')
const saving = ref(false)
const sheetOpen = ref(false)
const editing = ref(null)

const apiClient = computed(() => ({
  catalog: props.api?.catalog || fetchBotonCatalog,
  list: props.api?.list || fetchBotones,
  save: props.api?.save || saveBoton,
  reorder: props.api?.reorder || reorderBotones,
  toggle: props.api?.toggle || toggleBoton,
}))

const templates = computed(() => catalog.value?.templates || [])

const grouped = computed(() => {
  const byDt = new Map()
  for (const row of botones.value) {
    const dt = row.reference_doctype || ''
    if (!byDt.has(dt)) {
      byDt.set(dt, {
        doctype: dt,
        label: row.doctype_label || dt,
        items: [],
        activeCount: 0,
      })
    }
    const group = byDt.get(dt)
    group.items.push(row)
    if (row.enabled) group.activeCount += 1
  }
  return [...byDt.values()]
})

function iconClass(key) {
  return ICON_CLASSES[String(key || '').toLowerCase()] || 'lucide-zap'
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [catRes, listRes] = await Promise.all([
      apiClient.value.catalog(),
      apiClient.value.list(),
    ])
    catalog.value = catRes || null
    canManage.value = Boolean(listRes?.can_manage ?? catRes?.can_manage)
    maxActive.value = Number(
      listRes?.max_active_per_doctype || MAX_RECORD_BUTTONS,
    )
    botones.value = Array.isArray(listRes?.botones) ? listRes.botones : []
  } catch (failure) {
    error.value = errorText(
      failure,
      window.__('Check your connection and try again.', null, CTX),
    )
  } finally {
    loading.value = false
  }
}

function openNew() {
  editing.value = null
  sheetOpen.value = true
}

function openTemplate(tpl) {
  editing.value = {
    label: tpl.label,
    recipe: tpl.key,
    reference_doctype: tpl.reference_doctype,
    icono: tpl.icono,
    condiciones: tpl.condiciones || [],
    acciones: tpl.acciones || [],
    enabled: true,
  }
  sheetOpen.value = true
}

function openEdit(btn) {
  editing.value = { ...btn }
  sheetOpen.value = true
}

async function onSave(spec) {
  if (!canManage.value || saving.value) return
  saving.value = true
  try {
    const saved = await apiClient.value.save(spec)
    clearRecordButtonsCache()
    const idx = botones.value.findIndex((b) => b.name === saved.name)
    if (idx >= 0) {
      botones.value = [
        ...botones.value.slice(0, idx),
        saved,
        ...botones.value.slice(idx + 1),
      ]
    } else {
      botones.value = [...botones.value, saved]
    }
    sheetOpen.value = false
    editing.value = null
    if (toast?.success) {
      toast.success(window.__('Button saved.', null, CTX))
    }
  } catch (failure) {
    if (toast?.error) {
      toast.error(
        errorText(failure, window.__('Could not save the button.', null, CTX)),
      )
    }
  } finally {
    saving.value = false
  }
}

async function onToggle(btn) {
  if (!canManage.value || busy.value) return
  busy.value = btn.name
  try {
    const updated = await apiClient.value.toggle(btn.name, !btn.enabled)
    clearRecordButtonsCache()
    botones.value = botones.value.map((row) =>
      row.name === updated.name ? updated : row,
    )
  } catch (failure) {
    if (toast?.error) {
      toast.error(
        errorText(
          failure,
          window.__('Could not update the button.', null, CTX),
        ),
      )
    }
  } finally {
    busy.value = ''
  }
}

async function move(group, idx, delta) {
  if (!canManage.value || busy.value) return
  const target = idx + delta
  if (target < 0 || target >= group.items.length) return
  const names = group.items.map((item) => item.name)
  ;[names[idx], names[target]] = [names[target], names[idx]]
  busy.value = group.items[idx].name
  try {
    const res = await apiClient.value.reorder(group.doctype, names)
    clearRecordButtonsCache()
    const updatedByName = new Map(
      (res?.botones || []).map((row) => [row.name, row]),
    )
    const others = botones.value.filter(
      (row) => row.reference_doctype !== group.doctype,
    )
    const orderedGroup = names
      .map((name) => updatedByName.get(name))
      .filter(Boolean)
    botones.value = [...others, ...orderedGroup]
  } catch (failure) {
    if (toast?.error) {
      toast.error(
        errorText(failure, window.__('Could not reorder buttons.', null, CTX)),
      )
    }
  } finally {
    busy.value = ''
  }
}

onMounted(load)
</script>
