<template>
  <!-- /documentos/:slug/nuevo (Shell SPEC §6 DD2, D1.2): a new draft, blank
       or prefilled by ERPNext's mapper (?origen=…&desde=…&con=…), a copy
       (?duplicar=) or an amendment (?modificar=). «Guardar borrador» opens
       the record at the tap with what was typed while the draft saves behind
       it (documentos/enCamino.js); «Confirmar» is its next step there. A
       refusal comes back here as typed, with the reason. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      :back="backTo"
      :back-label="back ? __('Back to {0}', [back.label]) : 'Volver'"
      :context="context"
      :title="title"
      :bell="false"
      @back="onBack"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-2xl px-4 pb-28 pt-4">
        <EmptyState
          v-if="loadError"
          :state="denied ? 'denied' : 'error'"
          :title="
            denied ? 'No puedes crear este documento' : 'No se pudo preparar'
          "
          :message="loadError"
          :action="denied ? '' : 'Reintentar'"
          @action="load"
        />
        <EmptyState v-else-if="!form" state="loading" title="Preparando…" />
        <template v-else>
          <p v-if="party" class="pb-4 text-base text-ink-gray-7">
            {{ party }}
          </p>
          <EditForm
            v-model:changes="changes"
            v-model:rows="rows"
            :fields="form.fields"
            :items="form.items"
            :doc="startDoc"
            :more="moreFields"
            :open-more="openMore"
          />
        </template>
      </div>
    </div>
    <div
      v-if="form"
      class="flex-none border-t border-outline-gray-1 bg-surface-base documento-nuevo-bar px-4 pt-3"
    >
      <div class="mx-auto flex w-full max-w-2xl flex-col gap-2">
        <p v-if="error" role="alert" class="text-base text-ink-red-7">
          {{ error }}
        </p>
        <button
          type="button"
          :class="BTN.filled"
          :disabled="saving"
          data-testid="documentos-create"
          @click="save"
        >
          {{ saving ? 'Guardando…' : 'Guardar borrador' }}
        </button>
      </div>
    </div>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import { AppBar, EmptyState } from '@/components/ui'
import EditForm from '@/components/documentos/EditForm.vue'
import { docApi, errorText } from '@/documentos/api'
import {
  keepRefusal,
  openDocumentOnTheWay,
  opensOnTheWay,
  seedRecord,
  takeRefusal,
} from '@/documentos/enCamino'
import { sendKept } from '@/documentos/escrituras'
import { newRequestId } from '@/composables/useTapWrites'
import { shellBoot } from '@/composables/muelleShell'
import { whenIdle } from '@/utils/idleWarm'
import {
  itemFromQuery,
  missingRequired,
  prefillFromQuery,
  relabel,
  rowsAsTyped,
  rowsChanged,
  rowsForSave,
  sourceFromQuery,
  wantedFields,
} from '@/documentos/form'
import { loadProfile } from '@/documentos/profiles'
import {
  documentRoute,
  floorRoute,
  listRoute,
  profileBySlug,
} from '@/documentos/registry'
import { BTN } from '@/documentos/tools'
import { completeTo, goTo, ownerReturn } from '@/composables/useAprobaciones'
import { feminineNoun, kindLabel } from '@/utils/display'

const route = useRoute()
const router = useRouter()

const base = computed(() =>
  route.path.startsWith('/inventario') ? '/inventario' : '/documentos',
)
const entry = computed(() =>
  route.params.slug ? profileBySlug(route.params.slug, base.value) : null,
)
const doctype = computed(
  () => entry.value?.doctype || String(route.params.doctype || ''),
)
const source = computed(() => sourceFromQuery(route.query, doctype.value))

const form = ref(null)
const draft = ref(null)
const changes = ref({})
const rows = ref([])
const startRows = ref([])
const loadError = ref('')
const denied = ref(false)
const error = ref('')
const saving = ref(false)
const profile = ref(null)
const openMore = ref(false)
// A profile's fixed values for a blank document (a cobro is «Recibir» from a
// «Cliente»): sent on save, never shown; a mapper's own values win.
const defaults = computed(() =>
  source.value ? {} : { ...(profile.value?.defaults || {}) },
)
// The profile's defaults win over ERPNext's blank draft (party_type null,
// payment_type «Receive»): the form reads party_type to search the right
// party (Proveedor on a pago, Cliente on a cobro). Empty with a source.
const startDoc = computed(() => ({
  ...(draft.value?.doc || {}),
  ...defaults.value,
}))
const moreFields = computed(() => profile.value?.moreFields || [])

// A profile may name its kind when one doctype has several lists (Payment Entry: «Cobro»).
const kind = computed(
  () => profile.value?.kind || kindLabel(doctype.value) || 'documento',
)
// «Nueva factura», «Nuevo cobro»: gender from the noun's first word.
const title = computed(() => {
  const word = kind.value.toLowerCase()
  const fem = feminineNoun(word)
  if (source.value?.amend) return `Modificar ${word}`
  return `${fem ? 'Nueva' : 'Nuevo'} ${word}`
})
const context = computed(() =>
  entry.value ? entry.value.label : kindLabel(doctype.value),
)
// Only a mapped draft names who it is for: a blank one's title is ERPNext's
// default (a new Stock Entry reads «Salida» before its type is picked).
const party = computed(() =>
  source.value &&
  draft.value?.title &&
  draft.value.title !== draft.value.doc?.name
    ? `Para ${draft.value.title}`
    : '',
)
// Opened from a queue with the shell's return protocol (Gastos «Nueva
// factura»): the arrow and the saved draft both go back to that queue.
const back = computed(() => ownerReturn(route.query))
const backTo = computed(() =>
  back.value || (typeof window !== 'undefined' && window.history.state?.back)
    ? true
    : entry.value
      ? listRoute(entry.value)
      : floorRoute(doctype.value),
)
function onBack(event) {
  if (!back.value) return
  event.preventDefault()
  goTo(router, back.value.to)
}

// The request id of the draft being saved: a save sent again after a lost
// answer keeps it while the form is the same, so the server answers the draft
// it already made.
let rid = ''
let sentKey = ''

// This form, however its address is spelled («%20» or «+»).
const formKey = (at) => JSON.stringify([at.path, at.query])

let seq = 0
async function load() {
  if (!doctype.value) return
  const mine = ++seq
  loadError.value = ''
  denied.value = false
  // A save refused after the record opened: the form as it was typed.
  const kept = takeRefusal(formKey(route))
  if (kept) {
    profile.value = kept.profile
    draft.value = kept.draft
    startRows.value = kept.startRows
    rows.value = kept.rows
    changes.value = kept.changes
    openMore.value = kept.openMore
    error.value = kept.error
    rid = kept.rid
    sentKey = kept.sentKey
    form.value = kept.form
    return
  }
  form.value = null
  try {
    const own = await loadProfile({
      doctype: doctype.value,
      entry: entry.value,
    })
    profile.value = own
    const [loadedShape, made] = await Promise.all([
      docApi('form', {
        doctype: doctype.value,
        fields: wantedFields(own),
      }),
      docApi('draft', {
        doctype: doctype.value,
        source: source.value || undefined,
      }),
    ])
    if (mine !== seq) return
    const shape = relabel(loadedShape, own.fieldLabels)
    draft.value = made
    startRows.value = (made.items?.rows || []).map((r) => ({ ...r }))
    rows.value = startRows.value.map((r) => ({ ...r }))
    changes.value = prefillFromQuery(route.query, shape.fields)
    // ?articulo=<code>[&cantidad=n] (from Producto): the first item of a blank draft.
    const wantedItem = itemFromQuery(route.query)
    if (wantedItem && shape.items && !rows.value.length)
      rows.value = [{ ...wantedItem, ...(await itemDetails(wantedItem)) }]
    form.value = shape
    // «Guardar borrador» opens the record at the tap: its page is ready by then.
    whenIdle(() => import('@/pages/DocumentosSplit.vue'))
  } catch (e) {
    if (mine !== seq) return
    denied.value = e?.exc_type === 'PermissionError'
    loadError.value = denied.value
      ? 'Pide al dueño o al encargado que revise tu usuario.'
      : errorText(e)
  }
}

function save() {
  const missing = missingRequired(
    form.value.fields,
    changes.value,
    draft.value?.doc,
  )
  if (missing.length) {
    error.value = `Falta: ${missing.join(', ')}.`
    openMore.value = form.value.fields.some(
      (f) =>
        missing.includes(f.label) && moreFields.value.includes(f.fieldname),
    )
    return
  }
  if (saving.value) return
  error.value = ''
  const values = { ...defaults.value, ...changes.value }
  if (
    form.value.items &&
    (rowsChanged(startRows.value, rows.value) || !startRows.value.length)
  )
    values[form.value.items.fieldname] = rowsForSave(rows.value)
  const key = JSON.stringify([values, source.value || null])
  if (!rid || key !== sentKey) rid = newRequestId()
  sentKey = key
  const args = {
    doctype: doctype.value,
    values,
    source: source.value || undefined,
    request_id: rid,
  }
  const routeFor = (name, saved) =>
    documentRoute(saved?.doctype || doctype.value, name, {
      hint: saved?.slug_hint || values,
    }) || floorRoute(saved?.doctype || doctype.value, name)
  // Back to the queue that opened it (Gastos «Nueva factura»), or a record
  // page that paints no stand-in: the draft's name is needed, so this waits.
  // ?abrir=1 (Hoy's «Nueva venta») opens the record like any other.
  if (
    (back.value && route.query.abrir !== '1') ||
    !opensOnTheWay(router, routeFor)
  )
    return saveAndGo(args, routeFor)
  const formPath = route.fullPath
  const formAt = formKey(route)
  const kept = {
    form: form.value,
    profile: profile.value,
    draft: draft.value,
    startRows: startRows.value,
    rows: rows.value.map((r) => ({ ...r })),
    changes: { ...changes.value },
    openMore: openMore.value,
    rid,
    sentKey,
  }
  // What the server fills from what was typed (a profile's `seed`: a stock
  // entry's purpose from its type) so the record reads right while it saves.
  const typedDoc = { ...startDoc.value, ...values }
  const doc = profile.value?.seed ? profile.value.seed(typedDoc) : typedDoc
  openDocumentOnTheWay(router, {
    seed: seedRecord({
      doctype: doctype.value,
      label: kind.value,
      title: party.value ? draft.value.title : '',
      doc,
      // a line whose quantity or price changed waits for its amount
      rows: form.value.items ? rowsAsTyped(rows.value, startRows.value) : [],
      submittable: draft.value?.submittable,
      who: shellBoot.value?.user?.full_name || '',
    }),
    routeFor,
    save: () => sendKept('save', args),
    refused: (e, stayed) => {
      keepRefusal(formAt, { ...kept, error: errorText(e) })
      if (stayed) return router.replace(formPath)
      toast.error(`${title.value}: ${errorText(e)}`, {
        action: { label: 'Abrir', onClick: () => router.push(formPath) },
      })
    },
  })
}

async function saveAndGo(args, routeFor) {
  saving.value = true
  try {
    const saved = await sendKept('save', args)
    if (back.value && route.query.abrir !== '1')
      return goTo(
        router,
        completeTo(back.value.to, saved.doctype, saved.name),
        { replace: true },
      )
    router.replace(routeFor(saved.name, saved))
  } catch (e) {
    error.value = errorText(e)
  } finally {
    saving.value = false
  }
}

// The item's name and unit for its card (Producto passes only the code).
async function itemDetails({ item_code }) {
  try {
    const found = await call('frappe.client.get_value', {
      doctype: 'Item',
      filters: item_code,
      fieldname: ['item_name', 'stock_uom'],
    })
    return found
      ? { item_name: found.item_name || '', uom: found.stock_uom || undefined }
      : {}
  } catch {
    return {}
  }
}

watch(
  () => [doctype.value, route.fullPath],
  () => load(),
  { immediate: true },
)
</script>
<style scoped>
.documento-nuevo-bar {
  padding-bottom: max(0.75rem, env(safe-area-inset-bottom));
}
</style>
