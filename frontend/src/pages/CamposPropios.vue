<template>
  <!-- Ajustes del negocio › Datos propios (/crm/negocio/campos): owner-controlled
       custom fields on core Muelle records, in plain Spanish. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-surface-base"
    data-campos-propios
  >
    <AppBar
      :back="{ name: 'AjustesNegocio' }"
      :back-label="__('Business settings')"
      :context="__('Business settings')"
      :title="__('Custom fields', null, 'Campos propios')"
      :bell="isPhone"
    >
      <template v-if="!isPhone && canManage && activeDoctype" #actions>
        <button
          type="button"
          class="press inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--muelle-accent)] px-4 text-sm font-semibold text-[var(--muelle-accent-ink)] disabled:opacity-45"
          :disabled="atLimit"
          data-campos-agregar-desktop
          @click="openCreate"
        >
          <span class="lucide-plus size-4" aria-hidden="true" />
          {{ __('Add field', null, 'Campos propios') }}
        </button>
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 lg:pb-12">
      <div class="mx-auto w-full max-w-3xl px-4 pt-2 sm:px-6">
        <EmptyState
          v-if="problem && !state"
          state="error"
          :title="__('Custom fields could not load', null, 'Campos propios')"
          :detail="problem"
          :action-label="__('Retry')"
          data-campos-error
          @action="load"
        />

        <div
          v-else-if="loading && !state"
          role="status"
          class="space-y-3 py-4"
          :aria-label="__('Loading custom fields…', null, 'Campos propios')"
        >
          <div class="h-11 animate-pulse rounded-full bg-surface-gray-2" />
          <div class="h-16 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-16 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>

        <template v-else-if="state">
          <p
            class="pb-3 text-sm text-[var(--muelle-on-surface-variant)]"
            data-campos-intro
          >
            {{
              __(
                'Add the extra data your business needs on each record, without technical setup.',
                null,
                'Campos propios',
              )
            }}
          </p>

          <p
            v-if="!canManage"
            class="mb-4 flex items-center gap-2 rounded-6 bg-[var(--muelle-surface-container-low)] px-3 py-2.5 text-sm text-[var(--muelle-on-surface-variant)]"
            data-campos-solo-lectura
          >
            <span class="lucide-lock size-4 flex-none" aria-hidden="true" />
            {{
              __(
                'Only the owner or an administrator can add or change custom fields.',
                null,
                'Campos propios',
              )
            }}
          </p>

          <!-- Record-type selector pills -->
          <div
            role="tablist"
            :aria-label="__('Record type', null, 'Campos propios')"
            class="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0"
            data-campos-registros
          >
            <button
              v-for="item in availableDoctypes"
              :key="item.doctype"
              type="button"
              role="tab"
              :aria-selected="String(selectedDoctype === item.doctype)"
              :data-registro="item.doctype"
              class="press inline-flex min-h-11 flex-none items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors"
              :class="
                selectedDoctype === item.doctype
                  ? 'border-[var(--muelle-accent)] bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : 'border-outline-gray-2 bg-surface-base text-ink-gray-8'
              "
              @click="selectDoctype(item.doctype)"
            >
              <span>{{ item.label }}</span>
              <span
                class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-xs tabular-nums text-ink-gray-7"
              >
                {{ item.active_count }}
              </span>
            </button>
          </div>

          <div
            v-if="activeDoctype"
            class="mb-3 flex flex-wrap items-center justify-between gap-2"
          >
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ activeDoctype.label }}
            </h2>
            <span
              class="text-xs font-medium tabular-nums text-[var(--muelle-on-surface-variant)]"
              data-campos-contador
            >
              {{
                __(
                  '{0} of {1} active',
                  [activeFields.length, maxPerDoctype],
                  'Campos propios',
                )
              }}
            </span>
          </div>

          <!-- Active fields list -->
          <div
            v-if="activeFields.length"
            class="divide-y divide-outline-gray-1 rounded-7 border border-outline-gray-1 bg-[var(--muelle-surface-container-low)]"
            data-campos-lista
          >
            <div
              v-for="(field, index) in activeFields"
              :key="field.fieldname"
              class="flex min-h-16 items-center gap-2 px-3 py-2.5"
              :data-campo-row="field.fieldname"
            >
              <button
                type="button"
                class="press flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-5 px-1 text-left"
                :disabled="!canManage"
                :data-campo-editar="field.fieldname"
                @click="canManage && openEdit(field)"
              >
                <span
                  class="flex size-10 flex-none items-center justify-center rounded-6 bg-[var(--muelle-surface-container-highest)] text-ink-gray-7"
                  aria-hidden="true"
                >
                  <span :class="[iconOf(field.fieldtype), 'size-5']" />
                </span>
                <span class="min-w-0 flex-1">
                  <span
                    class="block break-words text-base font-medium text-ink-gray-9"
                  >
                    {{ field.label }}
                  </span>
                  <span
                    class="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[var(--muelle-on-surface-variant)]"
                  >
                    <span class="font-medium">{{ field.fieldtype_label }}</span>
                    <span
                      v-for="badge in placementBadges(field)"
                      :key="badge"
                      class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-ink-gray-7"
                    >
                      {{ badge }}
                    </span>
                  </span>
                </span>
              </button>

              <div v-if="canManage" class="flex flex-none items-center gap-0.5">
                <button
                  type="button"
                  class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 disabled:opacity-30"
                  :disabled="index === 0 || busyOrder"
                  :aria-label="__('Move up', null, 'Campos propios')"
                  :title="__('Move up', null, 'Campos propios')"
                  :data-campo-subir="field.fieldname"
                  @click="move(index, -1)"
                >
                  <span class="lucide-chevron-up size-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7 disabled:opacity-30"
                  :disabled="index === activeFields.length - 1 || busyOrder"
                  :aria-label="__('Move down', null, 'Campos propios')"
                  :title="__('Move down', null, 'Campos propios')"
                  :data-campo-bajar="field.fieldname"
                  @click="move(index, 1)"
                >
                  <span class="lucide-chevron-down size-5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <!-- Empty state for this record type -->
          <div
            v-else
            class="rounded-7 border border-dashed border-outline-gray-2 bg-[var(--muelle-surface-container-low)] px-5 py-8 text-center"
            data-campos-vacio
          >
            <p class="text-base font-medium text-ink-gray-9">
              {{
                __(
                  'No custom fields for this record yet',
                  null,
                  'Campos propios',
                )
              }}
            </p>
            <p class="mt-1 text-sm text-[var(--muelle-on-surface-variant)]">
              {{
                __(
                  'Add text, numbers, dates, lists, yes/no switches or photos in a few taps.',
                  null,
                  'Campos propios',
                )
              }}
            </p>
            <button
              v-if="canManage"
              type="button"
              class="press mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-semibold text-[var(--muelle-on-secondary-container)]"
              data-campos-agregar-vacio
              @click="openCreate"
            >
              <span class="lucide-plus size-4" aria-hidden="true" />
              {{ __('Add first field', null, 'Campos propios') }}
            </button>
          </div>

          <!-- Archived fields fold -->
          <section
            v-if="archivedFields.length && canManage"
            class="mt-6 rounded-7 border border-outline-gray-1 px-3 py-1"
            data-campos-archivados
          >
            <button
              type="button"
              class="press flex min-h-11 w-full items-center justify-between gap-2 text-left text-sm font-medium text-[var(--muelle-on-surface-variant)]"
              :aria-expanded="String(showArchived)"
              data-campos-archivados-toggle
              @click="showArchived = !showArchived"
            >
              <span>
                {{
                  __(
                    'Archived ({0})',
                    [archivedFields.length],
                    'Campos propios',
                  )
                }}
              </span>
              <span
                class="lucide-chevron-down size-4 transition-transform"
                :class="showArchived ? 'rotate-180' : ''"
                aria-hidden="true"
              />
            </button>
            <ul v-if="showArchived" class="divide-y divide-outline-gray-1 pb-2">
              <li
                v-for="field in archivedFields"
                :key="field.fieldname"
                class="flex min-h-14 items-center gap-3 py-2"
                :data-campo-archivado="field.fieldname"
              >
                <span class="min-w-0 flex-1">
                  <span class="block text-base text-ink-gray-7">{{
                    field.label
                  }}</span>
                  <span
                    class="block text-xs text-[var(--muelle-on-surface-variant)]"
                    >{{ field.fieldtype_label }}</span
                  >
                </span>
                <button
                  type="button"
                  class="press inline-flex min-h-11 flex-none items-center gap-1.5 rounded-full bg-[var(--muelle-secondary-container)] px-3.5 text-sm font-medium text-[var(--muelle-on-secondary-container)] disabled:opacity-45"
                  :disabled="saving || atLimit"
                  :data-campo-reactivar="field.fieldname"
                  @click="toggleArchive(field, false)"
                >
                  <span class="lucide-rotate-ccw size-4" aria-hidden="true" />
                  {{ __('Reactivate', null, 'Campos propios') }}
                </button>
              </li>
            </ul>
          </section>
        </template>
      </div>
    </div>

    <Fab
      v-if="isPhone && canManage && activeDoctype && !atLimit"
      dock="extended"
      icon="lucide-plus"
      :label="__('Add field', null, 'Campos propios')"
      data-campos-agregar-phone
      @click="openCreate"
    />

    <CampoPropioSheet
      v-if="sheetMounted"
      :open="sheetOpen"
      :doctype="selectedDoctype"
      :doctype-label="activeDoctype?.label || ''"
      :fieldtypes="state?.fieldtypes || []"
      :field="editingField"
      :saving="saving"
      :problem="sheetProblem"
      @close="closeSheet"
      @save="onSave"
      @archive="(item) => toggleArchive(item, true)"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { toast } from 'frappe-ui'
import { AppBar, EmptyState, Fab } from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import {
  FIELDTYPE_ICONS,
  archiveCustomField,
  listCustomFields,
  reorderCustomFields,
  saveCustomField,
} from '@/composables/useCamposPropios'
import { errorText } from '@/utils/errorText'

const CampoPropioSheet = defineAsyncComponent(
  () => import('@/components/campos/CampoPropioSheet.vue'),
)

const route = useRoute()
const state = ref(null)
const loading = ref(false)
const problem = ref('')
const selectedDoctype = ref('')
const showArchived = ref(false)
const sheetMounted = ref(false)
const sheetOpen = ref(false)
const editingField = ref(null)
const saving = ref(false)
const sheetProblem = ref('')
const busyOrder = ref(false)

const canManage = computed(() => Boolean(state.value?.can_manage))
const maxPerDoctype = computed(() => state.value?.max_per_doctype || 25)
const availableDoctypes = computed(() =>
  (state.value?.doctypes || []).filter(
    (item) => item.installed && item.readable,
  ),
)
const activeDoctype = computed(
  () =>
    availableDoctypes.value.find(
      (item) => item.doctype === selectedDoctype.value,
    ) ||
    availableDoctypes.value[0] ||
    null,
)
const fieldsForSelected = computed(() =>
  (state.value?.fields || []).filter(
    (field) => field.doctype === activeDoctype.value?.doctype,
  ),
)
const activeFields = computed(() =>
  fieldsForSelected.value.filter((field) => !field.archived),
)
const archivedFields = computed(() =>
  fieldsForSelected.value.filter((field) => field.archived),
)
const atLimit = computed(() => activeFields.value.length >= maxPerDoctype.value)

function iconOf(type) {
  return FIELDTYPE_ICONS[type] || 'lucide-type'
}

function placementBadges(field) {
  const out = []
  if (field.en_ficha) out.push(__('Record', null, 'Campos propios'))
  if (field.en_lista) out.push(__('List', null, 'Campos propios'))
  if (field.en_ticket && field.fieldtype !== 'Attach Image')
    out.push(__('Ticket', null, 'Campos propios'))
  if (field.en_mensajes) out.push(__('Messages', null, 'Campos propios'))
  return out
}

function selectDoctype(dt) {
  selectedDoctype.value = dt
  showArchived.value = false
}

function requestedDoctypeOf(query) {
  const raw = Array.isArray(query?.registro)
    ? query.registro[0]
    : query?.registro
  return typeof raw === 'string' ? raw.trim() : ''
}

watch(
  () => requestedDoctypeOf(route?.query),
  (requested) => {
    if (!requested) return
    if (availableDoctypes.value.some((item) => item.doctype === requested)) {
      selectDoctype(requested)
    }
  },
)

function syncDoctypeCounts(dt, refreshedFields) {
  if (!state.value) return
  const others = (state.value.fields || []).filter((f) => f.doctype !== dt)
  state.value = {
    ...state.value,
    fields: [...others, ...refreshedFields],
    doctypes: (state.value.doctypes || []).map((item) =>
      item.doctype === dt
        ? {
            ...item,
            active_count: refreshedFields.filter((f) => !f.archived).length,
          }
        : item,
    ),
  }
}

async function load() {
  loading.value = true
  problem.value = ''
  try {
    const data = await listCustomFields(null, { includeArchived: true })
    state.value = data
    const requested = requestedDoctypeOf(route?.query)
    const valid = (data?.doctypes || []).filter(
      (d) => d.installed && d.readable,
    )
    if (requested && valid.some((d) => d.doctype === requested)) {
      selectedDoctype.value = requested
    } else if (!valid.some((d) => d.doctype === selectedDoctype.value)) {
      selectedDoctype.value = valid[0]?.doctype || ''
    }
  } catch (error) {
    problem.value = errorText(
      error,
      __('Custom fields could not load. Try again.', null, 'Campos propios'),
    )
  } finally {
    loading.value = false
  }
}

function openCreate() {
  editingField.value = null
  sheetProblem.value = ''
  sheetMounted.value = true
  sheetOpen.value = true
}

function openEdit(field) {
  editingField.value = { ...field }
  sheetProblem.value = ''
  sheetMounted.value = true
  sheetOpen.value = true
}

function closeSheet() {
  if (saving.value) return
  sheetOpen.value = false
  sheetProblem.value = ''
}

async function onSave(spec) {
  saving.value = true
  sheetProblem.value = ''
  try {
    const result = await saveCustomField(spec)
    if (Array.isArray(result?.fields)) {
      syncDoctypeCounts(spec.doctype, result.fields)
    } else {
      await load()
    }
    sheetOpen.value = false
    toast.success(
      spec.fieldname
        ? __('Field updated', null, 'Campos propios')
        : __('Field added', null, 'Campos propios'),
    )
  } catch (error) {
    sheetProblem.value = errorText(
      error,
      __('Could not save this field.', null, 'Campos propios'),
    )
  } finally {
    saving.value = false
  }
}

async function toggleArchive(field, wantArchive) {
  if (!field?.name) return
  saving.value = true
  sheetProblem.value = ''
  try {
    const result = await archiveCustomField(
      field.name,
      wantArchive,
      field.doctype,
    )
    if (Array.isArray(result?.fields)) {
      syncDoctypeCounts(field.doctype, result.fields)
    } else {
      await load()
    }
    sheetOpen.value = false
    toast.success(
      wantArchive
        ? __('Field archived without losing data', null, 'Campos propios')
        : __('Field reactivated', null, 'Campos propios'),
    )
  } catch (error) {
    const msg = errorText(
      error,
      __('Could not update this field.', null, 'Campos propios'),
    )
    sheetProblem.value = msg
    toast.error(msg)
  } finally {
    saving.value = false
  }
}

async function move(index, delta) {
  const dt = activeDoctype.value?.doctype
  if (!dt || busyOrder.value) return
  const list = [...activeFields.value]
  const target = index + delta
  if (target < 0 || target >= list.length) return
  const previousFields = [...(state.value?.fields || [])]

  const [moved] = list.splice(index, 1)
  list.splice(target, 0, moved)
  const reordered = list.map((item, i) => ({ ...item, orden: i + 1 }))
  syncDoctypeCounts(dt, [...reordered, ...archivedFields.value])

  busyOrder.value = true
  try {
    const result = await reorderCustomFields(
      dt,
      reordered.map((item) => item.fieldname),
    )
    if (Array.isArray(result?.fields)) syncDoctypeCounts(dt, result.fields)
  } catch (error) {
    state.value = { ...state.value, fields: previousFields }
    toast.error(
      errorText(
        error,
        __('Could not save the new order.', null, 'Campos propios'),
      ),
    )
  } finally {
    busyOrder.value = false
  }
}

onMounted(load)
</script>
