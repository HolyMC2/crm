<template>
  <section
    v-if="visibleFields.length"
    class="mt-4 border-t border-outline-gray-1 pt-4"
    :aria-label="headingText"
    data-custom-fields-section
    :data-custom-fields-doctype="doctype"
  >
    <header class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2">
        <h2 class="text-base font-semibold text-ink-gray-9">
          {{ headingText }}
        </h2>
        <span
          v-if="savingField"
          role="status"
          class="text-xs text-[var(--muelle-on-surface-variant)]"
          data-cf-saving
        >
          {{ __('Saving…', null, 'Campos propios') }}
        </span>
      </div>
      <RouterLink
        v-if="canManage"
        :to="{ path: '/negocio/campos', query: { registro: doctype } }"
        class="press inline-flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-medium text-[var(--muelle-on-surface-variant)] hover:bg-surface-gray-2 sm:min-h-9"
        data-cf-manage-link
      >
        <span class="lucide-sliders-horizontal size-4" aria-hidden="true" />
        {{ __('Manage', null, 'Campos propios') }}
      </RouterLink>
    </header>

    <div class="space-y-3">
      <div
        v-for="field in visibleFields"
        :key="field.fieldname"
        :data-cf-field="field.fieldname"
      >
        <!-- Sí / No -->
        <Switch
          v-if="field.fieldtype === 'Check'"
          :model-value="Boolean(localValues[field.fieldname])"
          :label="field.label"
          :disabled="!effectiveCanEdit"
          padded
          :data-cf-input="field.fieldname"
          @update:model-value="(val) => commitValue(field, val ? 1 : 0)"
        />

        <!-- Foto (Attach Image) -->
        <div
          v-else-if="field.fieldtype === 'Attach Image'"
          class="rounded-6 bg-[var(--muelle-surface-container-low)] p-3"
          :data-cf-photo="field.fieldname"
        >
          <span
            class="mb-2 block text-xs font-medium text-[var(--muelle-on-surface-variant)]"
          >
            {{ field.label }}
          </span>
          <div class="flex flex-wrap items-center gap-3">
            <button
              v-if="localValues[field.fieldname]"
              type="button"
              class="press relative block size-20 flex-none overflow-hidden rounded-6 border border-outline-gray-2 bg-surface-gray-1"
              :aria-label="
                __('View photo: {0}', [field.label], 'Campos propios')
              "
              :data-cf-photo-open="field.fieldname"
              @click="openViewer(field)"
            >
              <img
                :src="localValues[field.fieldname]"
                :alt="field.label"
                class="size-full object-cover"
              />
            </button>

            <div
              v-if="effectiveCanEdit"
              class="flex min-w-0 flex-1 flex-wrap gap-2"
            >
              <input
                :ref="(el) => setCameraInput(field.fieldname, el)"
                type="file"
                accept="image/*"
                capture="environment"
                class="hidden"
                :data-cf-camera-input="field.fieldname"
                @change="(event) => onPhotoPicked(field, event)"
              />
              <input
                :ref="(el) => setGalleryInput(field.fieldname, el)"
                type="file"
                accept="image/*"
                class="hidden"
                :data-cf-gallery-input="field.fieldname"
                @change="(event) => onPhotoPicked(field, event)"
              />
              <button
                type="button"
                class="press inline-flex min-h-11 items-center gap-2 rounded-full bg-[var(--muelle-secondary-container)] px-3.5 text-sm font-medium text-[var(--muelle-on-secondary-container)] disabled:opacity-50"
                :disabled="uploadingField === field.fieldname"
                :data-cf-camera-btn="field.fieldname"
                @click="triggerCamera(field.fieldname)"
              >
                <span class="lucide-camera size-4" aria-hidden="true" />
                {{
                  uploadingField === field.fieldname
                    ? __('Uploading…', null, 'Campos propios')
                    : localValues[field.fieldname]
                      ? __('Take another', null, 'Campos propios')
                      : __('Take photo', null, 'Campos propios')
                }}
              </button>
              <button
                type="button"
                class="press inline-flex min-h-11 items-center gap-2 rounded-full border border-outline-gray-2 bg-surface-base px-3.5 text-sm font-medium text-ink-gray-8 disabled:opacity-50"
                :disabled="uploadingField === field.fieldname"
                :data-cf-gallery-btn="field.fieldname"
                @click="triggerGallery(field.fieldname)"
              >
                <span class="lucide-image size-4" aria-hidden="true" />
                {{ __('Choose photo', null, 'Campos propios') }}
              </button>
            </div>
            <p
              v-else-if="!localValues[field.fieldname]"
              class="text-sm text-[var(--muelle-on-surface-variant)]"
            >
              {{ __('No photo', null, 'Campos propios') }}
            </p>
          </div>
        </div>

        <!-- Lista de opciones (Select) -->
        <Field
          v-else-if="field.fieldtype === 'Select'"
          :model-value="localValues[field.fieldname] ?? ''"
          type="select"
          :label="field.label"
          :placeholder="__('Choose an option', null, 'Campos propios')"
          :options="selectOptions(field)"
          :disabled="!effectiveCanEdit"
          :data-cf-input="field.fieldname"
          @update:model-value="(val) => commitValue(field, val)"
        />

        <!-- Fecha (Date) -->
        <Field
          v-else-if="field.fieldtype === 'Date'"
          :model-value="localValues[field.fieldname] ?? ''"
          type="date"
          :label="field.label"
          :disabled="!effectiveCanEdit"
          :data-cf-input="field.fieldname"
          @update:model-value="(val) => commitValue(field, val)"
        />

        <!-- Número entero / decimal -->
        <Field
          v-else-if="field.fieldtype === 'Int' || field.fieldtype === 'Float'"
          :model-value="localValues[field.fieldname] ?? ''"
          type="number"
          :step="field.fieldtype === 'Int' ? '1' : 'any'"
          :label="field.label"
          :disabled="!effectiveCanEdit"
          :data-cf-input="field.fieldname"
          @update:model-value="(val) => (localValues[field.fieldname] = val)"
          @blur="commitDraft(field)"
          @keydown.enter.prevent="commitDraft(field)"
        />

        <!-- Texto (Data) -->
        <Field
          v-else
          :model-value="localValues[field.fieldname] ?? ''"
          type="text"
          :label="field.label"
          :disabled="!effectiveCanEdit"
          :data-cf-input="field.fieldname"
          @update:model-value="(val) => (localValues[field.fieldname] = val)"
          @blur="commitDraft(field)"
          @keydown.enter.prevent="commitDraft(field)"
        />
      </div>
    </div>

    <!-- In-app MediaViewer for photo custom fields (never opens a raw browser tab) -->
    <MediaViewer
      v-if="viewerMounted"
      :open="viewerOpen"
      :items="viewerItems"
      :index="0"
      :title="viewerField?.label || ''"
      @update:open="(val) => (viewerOpen = val)"
    >
      <template v-if="effectiveCanEdit && viewerField" #actions>
        <button
          type="button"
          class="ui-viewer-action"
          data-cf-viewer-replace
          @click="replaceFromViewer"
        >
          <span class="lucide-camera size-5" aria-hidden="true" />
          <span>{{ __('Replace', null, 'Campos propios') }}</span>
        </button>
        <button
          type="button"
          class="ui-viewer-action is-danger"
          data-cf-viewer-remove
          @click="removePhotoFromViewer"
        >
          <span class="lucide-trash-2 size-5" aria-hidden="true" />
          <span>{{ __('Remove', null, 'Campos propios') }}</span>
        </button>
      </template>
    </MediaViewer>
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { Field, Switch } from '@/components/ui'
import {
  fetchRecordCustomFields,
  prepareAndUploadCustomPhoto,
  saveRecordCustomFields,
} from '@/composables/useCamposPropios'
import { errorText } from '@/utils/errorText'

const MediaViewer = defineAsyncComponent(
  () => import('@/components/ui/MediaViewer.vue'),
)

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
  canEdit: { type: Boolean, default: undefined },
  title: { type: String, default: '' },
  initialData: { type: Object, default: null },
  preparePhoto: { type: Function, default: undefined },
  uploadPhoto: { type: Function, default: undefined },
})

const emit = defineEmits(['saved'])

const fields = ref([])
const serverCanEdit = ref(false)
const canManage = ref(false)
const localValues = reactive({})
const committedValues = reactive({})
const savingField = ref('')
const uploadingField = ref('')
const viewerMounted = ref(false)
const viewerOpen = ref(false)
const viewerField = ref(null)

const cameraInputs = new Map()
const galleryInputs = new Map()

const headingText = computed(
  () => props.title || __('Custom fields', null, 'Campos propios'),
)
const visibleFields = computed(() =>
  fields.value.filter((f) => !f.archived && f.en_ficha !== false),
)
const effectiveCanEdit = computed(() =>
  props.canEdit === undefined
    ? serverCanEdit.value
    : Boolean(props.canEdit && serverCanEdit.value),
)
const viewerItems = computed(() => {
  const field = viewerField.value
  const url = field ? localValues[field.fieldname] : ''
  if (!url) return []
  return [
    { url, kind: 'image', key: `${field.fieldname}:${url}`, name: field.label },
  ]
})

function setCameraInput(fieldname, el) {
  if (el) cameraInputs.set(fieldname, el)
  else cameraInputs.delete(fieldname)
}

function setGalleryInput(fieldname, el) {
  if (el) galleryInputs.set(fieldname, el)
  else galleryInputs.delete(fieldname)
}

function triggerCamera(fieldname) {
  cameraInputs.get(fieldname)?.click()
}

function triggerGallery(fieldname) {
  galleryInputs.get(fieldname)?.click()
}

function selectOptions(field) {
  return (field.options || []).map((opt) => ({ value: opt, label: opt }))
}

function applyPayload(data) {
  if (!data || !Array.isArray(data.fields)) {
    fields.value = []
    return
  }
  fields.value = data.fields
  serverCanEdit.value = Boolean(data.can_edit)
  canManage.value = Boolean(data.can_manage)
  const incoming = data.values || {}
  for (const field of data.fields) {
    const val =
      incoming[field.fieldname] ?? (field.fieldtype === 'Check' ? 0 : '')
    localValues[field.fieldname] = val
    committedValues[field.fieldname] = val
  }
}

async function load() {
  if (!props.doctype || !props.name) {
    fields.value = []
    return
  }
  if (props.initialData) {
    applyPayload(props.initialData)
    return
  }
  try {
    const data = await fetchRecordCustomFields(props.doctype, props.name)
    applyPayload(data)
  } catch {
    // Graceful no-op when doco is absent or the user lacks access.
    fields.value = []
  }
}

watch(
  () => [props.doctype, props.name, props.initialData],
  () => {
    void load()
  },
  { immediate: true },
)

async function commitValue(field, nextValue) {
  if (!effectiveCanEdit.value) return
  const key = field.fieldname
  const previous = committedValues[key]
  if (nextValue === previous) return

  // Optimistic paint (<50 ms) with rollback on server refusal.
  localValues[key] = nextValue
  savingField.value = key
  try {
    const result = await saveRecordCustomFields(props.doctype, props.name, {
      [key]: nextValue,
    })
    const persisted =
      result?.values && Object.hasOwn(result.values, key)
        ? result.values[key]
        : nextValue
    localValues[key] = persisted ?? (field.fieldtype === 'Check' ? 0 : '')
    committedValues[key] = localValues[key]
    emit('saved', { fieldname: key, value: committedValues[key] })
  } catch (error) {
    localValues[key] = previous
    toast.error(
      errorText(
        error,
        __('Could not save «{0}».', [field.label], 'Campos propios'),
      ),
    )
  } finally {
    if (savingField.value === key) savingField.value = ''
  }
}

function commitDraft(field) {
  const key = field.fieldname
  return commitValue(field, localValues[key])
}

async function onPhotoPicked(field, event) {
  const file = event?.target?.files?.[0]
  if (event?.target) event.target.value = ''
  if (!file || !effectiveCanEdit.value) return

  const key = field.fieldname
  const previous = committedValues[key]
  const previewUrl =
    typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(file)
      : ''

  if (previewUrl) localValues[key] = previewUrl
  uploadingField.value = key

  try {
    const { url } = await prepareAndUploadCustomPhoto({
      doctype: props.doctype,
      name: props.name,
      file,
      ...(props.preparePhoto ? { prepare: props.preparePhoto } : {}),
      ...(props.uploadPhoto ? { upload: props.uploadPhoto } : {}),
    })
    const result = await saveRecordCustomFields(props.doctype, props.name, {
      [key]: url,
    })
    const persisted = result?.values?.[key] || url
    localValues[key] = persisted
    committedValues[key] = persisted
    toast.success(__('Photo saved', null, 'Campos propios'))
    emit('saved', { fieldname: key, value: persisted })
  } catch (error) {
    localValues[key] = previous
    toast.error(
      errorText(
        error,
        __('Could not upload the photo. Try again.', null, 'Campos propios'),
      ),
    )
  } finally {
    if (
      previewUrl &&
      typeof URL !== 'undefined' &&
      typeof URL.revokeObjectURL === 'function'
    ) {
      URL.revokeObjectURL(previewUrl)
    }
    if (uploadingField.value === key) uploadingField.value = ''
  }
}

function openViewer(field) {
  if (!localValues[field.fieldname]) return
  viewerField.value = field
  viewerMounted.value = true
  viewerOpen.value = true
}

function replaceFromViewer() {
  const field = viewerField.value
  viewerOpen.value = false
  if (field) triggerGallery(field.fieldname)
}

async function removePhotoFromViewer() {
  const field = viewerField.value
  viewerOpen.value = false
  if (field) await commitValue(field, '')
}
</script>
