<template>
  <!-- One document (Shell SPEC §6 DD4): the bar names the party with the kind
       and number as small meta; the status and amount are the hero, then the
       one filled «siguiente paso» (and «Editar» on a draft); items as cards,
       totals, Datos, Conexiones, Actividad and Archivos. «⋯» holds every tool
       (DD5). In the desktop split (`pane`) the list stays on the left. -->
  <div
    ref="root"
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
  >
    <AppBar
      island
      :back="pane && !ret ? false : backTo"
      :back-label="backLabel"
      :context="
        view ? [view.kind, view.number].filter(Boolean).join(' · ') : ''
      "
      :title="view?.title || entry?.label || 'Documento'"
      :bell="phone"
      :loading="(loading || busy || !!stepping) && !!record"
    >
      <!-- WhatsApp-style: the name, and under it the state and the number. -->
      <template v-if="view" #title>
        <div class="flex min-h-12 min-w-0 flex-col justify-center px-3">
          <span
            class="title-face line-clamp-2 break-words text-xl font-semibold leading-tight [text-wrap:balance]"
            data-appbar-title
            >{{ view.title || entry?.label || 'Documento' }}</span
          >
          <span class="flex min-w-0 items-center gap-2 pt-0.5">
            <!-- A confirm, a cancel or a save on its way says so until the server answers. -->
            <StatusChip
              v-if="pendingWord"
              :label="pendingWord"
              tone="neutral"
              data-testid="documentos-pending"
            />
            <!-- Shell D12: under a Workflow the chip is its state («Aprobada»). -->
            <StatusChip
              v-else-if="record.workflow && record.workflow_state"
              :status="record.workflow_state.value"
              :label="record.workflow_state.label"
              data-testid="documentos-workflow-state"
            />
            <StatusChip
              v-else-if="view.status"
              :status="view.status"
              :label="view.statusLabel || ''"
              :tone="view.tone"
            />
            <span class="truncate text-sm leading-tight text-ink-gray-6">{{
              [view.kind, view.number].filter(Boolean).join(' ')
            }}</span>
          </span>
        </div>
      </template>
      <template #actions>
        <RecordIsland
          v-if="record"
          :inert="copy || !!stepping || null"
          :reach="record.header.reach || {}"
          :who="view?.title || ''"
          :mail="record.actions?.email || null"
          :composer="composerOn"
          :groups="boltGroups"
          :phone="phone"
          :subtitle="scopeTitle"
          @message="openWhatsapp"
          @mail="mail"
          @pick="onBolt"
          @tools="toolsOpen = true"
        />
        <!-- In the split the close sits last, where a window's close sits. -->
        <button
          v-if="pane"
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
          aria-label="Cerrar documento (Esc)"
          @click="close"
        >
          <span class="lucide-x size-6" aria-hidden="true" />
        </button>
      </template>
    </AppBar>
    <div
      ref="scroller"
      class="documento-scroll min-h-0 flex-1 overflow-y-auto pb-10"
    >
      <EmptyState
        v-if="error"
        :state="denied ? 'denied' : 'error'"
        :title="
          denied
            ? 'No puedes ver este documento'
            : 'No se pudo abrir el documento'
        "
        :message="error"
        :action="denied ? '' : 'Reintentar'"
        @action="load"
      />
      <EmptyState v-else-if="!record" state="loading" title="Abriendo…" />
      <div
        v-else
        :inert="copy || standing || null"
        class="documento-grid mx-auto grid w-full max-w-6xl gap-x-6"
        :class="{ 'documento-grid-pane': pane }"
      >
        <div class="flex min-w-0 flex-col gap-5 pt-4">
          <section
            class="flex flex-col gap-2 px-4"
            data-testid="documentos-hero"
          >
            <span v-if="record.header.is_return" class="text-sm text-ink-gray-7"
              >Devolución</span
            >
            <p
              v-if="view.amount"
              class="text-3xl font-semibold tabular-nums leading-tight text-ink-gray-9"
            >
              {{ view.amount }}
            </p>
            <!-- A new document, or lines, on their way: the amount's place (its
                 line box, so nothing moves) until the server says it. -->
            <p
              v-else-if="amountComing"
              class="text-3xl leading-tight"
              aria-hidden="true"
            >
              <span class="skel block w-40 rounded-4">&nbsp;</span>
            </p>
            <StageSteps v-if="stages" :stages="stages" class="py-2" />
            <p class="flex flex-wrap gap-x-3 text-base text-ink-gray-7">
              <span v-if="view.date">{{ view.date }}</span>
              <span v-if="view.due" :class="overdue ? 'text-ink-red-7' : ''">{{
                view.due
              }}</span>
            </p>
            <div
              v-if="step || altSteps.length || canEdit"
              class="flex flex-wrap gap-2 pt-2"
              data-testid="documentos-next"
            >
              <button
                v-if="step"
                type="button"
                :class="BTN.filled"
                :disabled="busy || !!stepping"
                data-testid="documentos-next-step"
                @click="runStep(step)"
              >
                <span
                  v-if="step.icon"
                  :class="[step.icon, 'size-5']"
                  aria-hidden="true"
                />
                {{ step.label }}
              </button>
              <button
                v-for="alt in altSteps"
                :key="alt.label"
                type="button"
                :class="BTN.tonal"
                :disabled="busy || !!stepping"
                data-testid="documentos-alt-step"
                @click="runStep(alt)"
              >
                <span
                  v-if="alt.icon"
                  :class="[alt.icon, 'size-5']"
                  aria-hidden="true"
                />
                {{ alt.label }}
              </button>
              <button
                v-if="canEdit"
                type="button"
                :class="BTN.tonal"
                :disabled="!!stepping"
                data-testid="documentos-edit"
                @click="editOpen = true"
              >
                <span class="lucide-pencil size-5" aria-hidden="true" />
                Editar
              </button>
            </div>
            <!-- Shell D12: a Workflow's next steps («Aprobar», «Rechazar»). -->
            <TransicionesBar
              v-if="record.workflow"
              :doctype="doctype"
              :name="name"
              :title="view?.title || ''"
              class="pt-2"
              @paso="onWorkflowStep"
              @done="onWorkflowDone"
              @refused="onWorkflowRefused"
            />
          </section>
          <component
            :is="panel.component"
            v-for="panel in heroPanels"
            :key="panel.key"
            :record="record"
            :doctype="doctype"
            :name="name"
          />
          <template v-for="key in mainSections" :key="key">
            <ItemsCards
              v-if="key === 'items'"
              :items="record.items"
              :currency="currency"
            />
            <DocTotals
              v-else-if="key === 'totals'"
              :totals="record.totals"
              :taxes="record.taxes"
              :currency="currency"
              :docstatus="record.header.docstatus"
              :owed-label="profile.owedLabel"
            />
            <TablasPanel
              v-else-if="key === 'tablas'"
              :tables="record.tables || []"
              :currency="currency"
            />
            <DatosList
              v-else-if="key === 'datos'"
              :fields="record.fields"
              :hide="profile.hideData || []"
              :title="view?.title || ''"
              :currency="currency"
              :boot="shellBoot"
            />
            <!-- Datos is a summary (no switches, tables or accounts); the whole
                 form is one click away where Desk fits. -->
            <a
              v-if="key === 'datos' && isWide"
              :href="deskUrl(doctype, name)"
              target="_blank"
              rel="noopener"
              class="mx-4 -mt-3 flex min-h-11 items-center gap-2 self-start text-base-medium text-ink-gray-8"
            >
              <span class="lucide-external-link size-5" aria-hidden="true" />
              Ver todos los campos en el escritorio
            </a>
          </template>
        </div>
        <aside class="flex min-w-0 flex-col gap-5 pt-5">
          <component
            :is="panel.component"
            v-for="panel in asidePanels"
            :key="panel.key"
            :record="record"
            :doctype="doctype"
            :name="name"
          />
          <Conexiones
            v-if="sections.includes('conexiones')"
            :connections="record.connections"
            :scope-label="scopeLabel"
          />
          <RecordActivity
            v-if="sections.includes('actividad')"
            ref="recordActivity"
            :doctype="doctype"
            :name="name"
            :activity="record.activity"
            :noun="noun"
            :currency="record.header.currency || tenantCurrency()"
            :title="view?.title || scopeTitle"
            :curate="profile.printFormats || null"
            :can-attach="!!record.actions?.attach?.allowed"
            @attach="pickFile"
            @changed="setActivity"
          />
          <component
            :is="recordPendientes"
            v-if="recordPendientes && view && !standing"
            :reference-type="doctype"
            :reference-name="name"
            :reference-label="scopeTitle"
            :return-label="view.kind"
            class="px-4"
          />
        </aside>
      </div>
    </div>
    <RecordCopy :copy="copy" money />
    <input
      ref="fileInput"
      type="file"
      class="hidden"
      aria-hidden="true"
      tabindex="-1"
      @change="onFile"
    />
    <template v-if="record">
      <ToolsSheet
        v-model:open="toolsOpen"
        :tools="sheetTools"
        :subtitle="scopeTitle"
        @tool="onTool"
      />
      <ConfirmSheet
        v-model:open="confirmOpen"
        :copy="confirmCopyFor"
        :busy="busy"
        :error="confirmError"
        @confirm="doConfirm"
      >
        <CashGuardFields v-model="cashValues" :plan="cashPlan" :busy="busy" />
      </ConfirmSheet>
      <CommentSheet
        v-model:open="commentOpen"
        :doctype="doctype"
        :name="name"
        :subtitle="scopeTitle"
        @done="setActivity"
      />
      <AssignSheet
        v-model:open="assignOpen"
        :doctype="doctype"
        :name="name"
        :subtitle="scopeTitle"
        :assigned="record.activity?.assigned || []"
        @done="setActivity"
      />
      <PrintSheet
        v-model:open="printOpen"
        :doctype="doctype"
        :name="name"
        :title="pdfTitle"
        :subtitle="scopeTitle"
        :url="link"
        :curate="profile.printFormats || null"
        @shared="onShared"
      />
      <CorreoSheet
        v-if="correoMounted"
        v-model:open="correoOpen"
        :doctype="doctype"
        :name="name"
        :title="view?.title || ''"
        :curate="profile.printFormats || null"
      />
      <EditSheet
        v-if="canEdit"
        v-model:open="editOpen"
        :record="record"
        :edit-fields="profile.editFields"
        :more-fields="profile.moreFields || null"
        :field-labels="profile.fieldLabels || null"
        :subtitle="scopeTitle"
        at-tap
        :restore="editRefusal"
        @save="editAtTap"
      />
      <component
        :is="avisameSheet"
        v-if="avisameSheet"
        v-model:open="avisameOpen"
        :doctype="doctype"
        :name="name"
        :title="view?.title || ''"
      />
      <ChannelComposer
        v-if="composerOpen"
        v-model="composerOpen"
        :doctype="doctype"
        :docname="name"
        :phone="record.header.reach?.phone || ''"
        :contact-name="view?.title || ''"
      />
      <DocumentSendSheet
        v-if="sendSheet"
        v-model="sendOpen"
        :doctype="doctype"
        :name="name"
        :title="`Enviar ${noun} por WhatsApp`"
        :subtitle="
          [record.header.number, view?.title].filter(Boolean).join(' · ')
        "
      />
      <RepetirSheet
        v-if="repetirOpen"
        v-model:open="repetirOpen"
        :doctype="doctype"
        :name="name"
        :title="view?.title || ''"
        @changed="saved()"
      />
    </template>
  </div>
</template>
<script setup>
import { errorText as sentenceOf } from '@/utils/errorText'
import { computed, defineAsyncComponent, ref, shallowRef, watch } from 'vue'
import {
  SOURCE_DOCTYPES as LABEL_SOURCES,
  etiquetasHref,
} from '@/composables/useEtiquetas'
import {
  SOURCE_DOCTYPES as PRICE_SOURCES,
  preciosHref,
  sourceName,
} from '@/composables/preciosLink'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { AppBar, EmptyState, StatusChip } from '@/components/ui'
import Conexiones from '@/components/documentos/Conexiones.vue'
import StageSteps from '@/components/documentos/StageSteps.vue'
import DatosList from '@/components/documentos/DatosList.vue'
import DocTotals from '@/components/documentos/DocTotals.vue'
import ItemsCards from '@/components/documentos/ItemsCards.vue'
import ToolsSheet from '@/components/documentos/ToolsSheet.vue'
import RecordIsland from '@/components/documentos/RecordIsland.vue'
import RecordCopy from '@/components/shell/RecordCopy.vue'
import { loadRecord, recordWritten } from '@/utils/recordPrefetch'
import { provideSalaRecord } from '@/salas/record'
import CashGuardFields from '@/components/documentos/CashGuardFields.vue'
import ConfirmSheet from '@/components/documentos/ConfirmSheet.vue'
import {
  assistantEnabled,
  openAssistant,
  useAssistantContext,
} from '@/components/assistant/useAssistant'
import { isMobile, isWide } from '@/composables/breakpoint'
import { useFormKeys } from '@/composables/pageKeys'
import { shellBoot } from '@/composables/muelleShell'
import {
  defaultReturnLabel,
  moduleEnabled,
  safeReturn,
  sanitizeReturnLabel,
} from '@/vendor/muelle-shell/contracts'
import { FOLLOW_UP, alDiaTool, recordActionsFor } from '@/documentos/acciones'
import { docApi, errorText } from '@/documentos/api'
import {
  documentOnTheWay,
  isStandIn,
  takeAnswered,
} from '@/documentos/enCamino'
import { answerLost, sendKept } from '@/documentos/escrituras'
import { useCashConfirm } from '@/documentos/useCashConfirm'
import { newRequestId, useTapWrites } from '@/composables/useTapWrites'
import { useRecordWhatsapp } from '@/documentos/recordWhatsapp'
import { makeTarget, rowsAsTyped } from '@/documentos/form'
import { loadProfile } from '@/documentos/profiles'
import {
  documentRoute,
  floorRoute,
  listRoute,
  profileBySlug,
  profileFor,
} from '@/documentos/registry'
import {
  BTN,
  confirmCopy,
  copyText,
  deskUrl,
  shareDocument,
  shellUrl,
  toolsFor,
  uploadAttachment,
} from '@/documentos/tools'
import { feminineNoun, formatDue, kindLabel } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'

const CommentSheet = defineAsyncComponent(
  () => import('@/components/documentos/CommentSheet.vue'),
)
const AssignSheet = defineAsyncComponent(
  () => import('@/components/documentos/AssignSheet.vue'),
)
const PrintSheet = defineAsyncComponent(
  () => import('@/components/documentos/PrintSheet.vue'),
)
// Only a type without a page of its own has tables to draw.
const TablasPanel = defineAsyncComponent(
  () => import('@/components/documentos/tablas/TablasPanel.vue'),
)
const EditSheet = defineAsyncComponent(
  () => import('@/components/documentos/EditSheet.vue'),
)
// Shell D12: «Enviar por correo» and the record's mail, «Repetir cada…», and a
// Workflow's steps.
const CorreoSheet = defineAsyncComponent(
  () => import('@/components/correo/CorreoSheet.vue'),
)
// Actividad y comentarios: chips, comment box, emails and the timeline.
const RecordActivity = defineAsyncComponent(
  () => import('@/components/documentos/RecordActivity.vue'),
)
const recordActivity = ref(null)
// WhatsApp (Ventas; without it the icon opens wa.me): the server's
// record_whatsapp decides. Manual mode: the composer with the shop's texts and a
// logged intent. Official account: this document's PDF through the send sheet
// (doco's «Enviar por WhatsApp»), else the customer's thread in the Bandeja.
const ChannelComposer = defineAsyncComponent(
  () => import('@/components/doco/channel/ChannelComposer.vue'),
)
const DocumentSendSheet = defineAsyncComponent(
  () => import('@/components/cobranza/CobranzaSendSheet.vue'),
)
const RepetirSheet = defineAsyncComponent(
  () => import('@/components/automatizaciones/RepetirSheet.vue'),
)
const TransicionesBar = defineAsyncComponent(
  () => import('@/components/automatizaciones/TransicionesBar.vue'),
)
// Packages that land on their own: D5's «Avísame…» and D6's «Todos los
// ajustes». A glob finds them when they are on this branch, else nothing.
const AVISAME = import.meta.glob('../components/documentos/avisame.js')
const AVISAME_SHEET = import.meta.glob(
  '../components/documentos/AvisameSheet.vue',
)
const AJUSTES = import.meta.glob('../components/ajustes/ajustes.js')
// D7's camera door (DD14): «Tomar foto» shows only once it is on this branch.
const CAMERA = import.meta.glob('../components/captura/cameraDoor.js')
// D8's pendientes of this record (DD15), once it is on this branch.
const PENDIENTES = import.meta.glob(
  '../components/pendientes/RecordPendientes.vue',
)
const [pendientesLoader] = Object.values(PENDIENTES)
const recordPendientes = pendientesLoader
  ? defineAsyncComponent(pendientesLoader)
  : null

const props = defineProps({
  // Inside the desktop split: no back arrow (the list is beside it), Esc closes.
  pane: { type: Boolean, default: false },
})

const route = useRoute()
const router = useRouter()
const phone = isMobile

const base = computed(() =>
  route.path.startsWith('/inventario') ? '/inventario' : '/documentos',
)
const entry = computed(() =>
  route.params.slug ? profileBySlug(route.params.slug, base.value) : null,
)
const doctype = computed(
  () => entry.value?.doctype || String(route.params.doctype || ''),
)
const name = computed(() => String(route.params.name || ''))
// The record island's room door (crm.salas) reads which record this is.
provideSalaRecord(doctype, name, () => view.value?.title)

const root = ref(null)
const profile = ref(null)
const record = ref(null)
// The saved copy is on screen while the fresh read runs: nothing acts on it.
const copy = ref(false)
const loading = ref(false)
const error = ref('')
const denied = ref(false)

const view = computed(() =>
  record.value && profile.value ? profile.value.header(record.value) : null,
)
const currency = computed(
  () => record.value?.header?.currency || tenantCurrency(),
)
const sections = computed(() => profile.value?.sections || [])
const mainSections = computed(() =>
  sections.value.filter((key) =>
    ['items', 'totals', 'tablas', 'datos'].includes(key),
  ),
)
const overdue = computed(() => {
  const h = record.value?.header
  return !!(h?.due && Number(h?.outstanding) > 0 && formatDue(h.due).overdue)
})
// «la factura de Ana López»: the scope line on a connection's list.
const noun = computed(() => {
  const kind = (kindLabel(doctype.value) || 'documento').toLowerCase()
  // Gender from the first word: factura, cotización, solicitud → la.
  return feminineNoun(kind) ? `la ${kind}` : `el ${kind}`
})
const scopeLabel = computed(() =>
  view.value ? `${noun.value} de ${view.value.title}` : '',
)
const scopeTitle = computed(() =>
  view.value ? `${view.value.kind} de ${view.value.title}` : '',
)
const pdfTitle = computed(() =>
  view.value
    ? [view.value.kind, view.value.number].filter(Boolean).join(' ')
    : name.value,
)
const link = computed(() => shellUrl(route.path))

// Back: to the page that opened this record with the shell's return protocol
// (`return_to`/`return_label`: a captured payment goes back to Gastos), shown
// in the desktop split too, where the list beside it is not where the worker
// came from. Else to where the worker came from (the list keeps its filters
// and scroll), else up to the list.
const listTo = computed(() =>
  entry.value ? listRoute(entry.value) : floorRoute(doctype.value),
)
const ret = computed(() => {
  const to = safeReturn(route.query.return_to, ['/crm/'])
  if (!to) return null
  const label =
    sanitizeReturnLabel(route.query.return_label) || defaultReturnLabel(to)
  return { to, label }
})
const backTo = computed(() => {
  if (ret.value) return ret.value.to.slice(4)
  return typeof window !== 'undefined' && window.history.state?.back
    ? true
    : listTo.value
})
const backLabel = computed(() => {
  if (ret.value) return `Volver a ${ret.value.label}`
  return entry.value ? `Volver a ${entry.value.label.toLowerCase()}` : 'Volver'
})

// ── next step and editing ──
const canEdit = computed(() => !!record.value?.actions?.edit?.allowed)
const stages = computed(() => {
  if (!record.value || !profile.value?.stages) return null
  // A confirm on its way: the next stage is where the document goes, not done yet.
  if (stepping.value?.act === 'submit')
    return nextStage(profile.value.stages(stepping.value.before) || null)
  return profile.value.stages(record.value) || null
})
function nextStage(list) {
  const at = list ? list.findIndex((stage) => stage.current) : -1
  if (at < 0 || at + 1 >= list.length) return list
  return list.map((stage, i) => ({
    ...stage,
    done: stage.done || i <= at,
    current: i === at + 1,
  }))
}
// A step is offered only when the record allows it (a draft the worker may submit).
function offered(s) {
  if (!s) return false
  if (s.submit && !record.value?.actions?.submit?.allowed) return false
  // A mapper step needs create on what it makes (server: actions.make_<key>).
  if (s.make && record.value?.actions?.[`make_${s.make}`]?.allowed === false)
    return false
  return true
}
const step = computed(() => {
  if (!record.value || !profile.value?.nextStep) return null
  const s = profile.value.nextStep(record.value)
  return offered(s) ? s : null
})
// Other steps of this state (Pedido: «Entregar» filled, «Facturar» tonal).
const altSteps = computed(() => {
  if (!record.value || !profile.value?.altSteps) return []
  return (profile.value.altSteps(record.value) || []).filter(offered)
})

// Profile panels (the «Creado desde» chain, Atribución): lazy components
// under the hero (`at: 'hero'`) or at the top of the side column (`aside`).
const panelCache = new Map()
function panelsAt(at) {
  return (
    (profile.value?.panels || [])
      .filter((p) => (p.at || 'aside') === at && p.load)
      // A stand-in has no record on the server yet: only a panel that reads the record itself.
      .filter((p) => p.local || !standing.value)
      .filter((p) => !p.when || (record.value && p.when(record.value)))
      .map((p) => {
        const key = p.key || p.at
        if (!panelCache.has(p.load))
          panelCache.set(p.load, defineAsyncComponent(p.load))
        return { key, component: panelCache.get(p.load) }
      })
  )
}
const heroPanels = computed(() => (record.value ? panelsAt('hero') : []))
const asidePanels = computed(() => (record.value ? panelsAt('aside') : []))

// ── tools (DD5) ──
const toolsOpen = ref(false)
const confirmOpen = ref(false)
const confirmKind = ref('')
const confirmError = ref('')
const commentOpen = ref(false)
const assignOpen = ref(false)
const printOpen = ref(false)
const editOpen = ref(false)
const avisameOpen = ref(false)
const correoOpen = ref(false)
const correoMounted = ref(false)
const repetirOpen = ref(false)
const avisameSheet = shallowRef(null)
const avisameDoctypes = ref(null)
const ajustes = shallowRef(null)
const busy = ref(false)

const extraTools = computed(() => {
  const out = []
  if (ajustes.value)
    out.push({
      key: 'ajustes',
      label: 'Ficha completa',
      icon: 'lucide-sliders-horizontal',
      allowed: true,
    })
  if (recordPendientes)
    out.push(alDiaTool(doctype.value, name.value), {
      key: 'pendiente',
      label: 'Nuevo pendiente',
      icon: 'lucide-circle-check',
      allowed: true,
    })
  if (assistantEnabled.value)
    out.push({
      key: 'preguntar',
      label: 'Pregúntale a Muelle sobre esta ficha',
      icon: 'lucide-sparkles',
      allowed: true,
    })
  // Labels for what this document brought in (Shell-S13): its lines, one
  // label per piece, serial or lote, in Productos › Etiquetas.
  const labelDocstatus =
    record.value?.header?.docstatus ?? record.value?.doc?.docstatus
  if (
    LABEL_SOURCES.includes(doctype.value) &&
    (labelDocstatus === 1 ||
      (doctype.value === 'Purchase Invoice' && labelDocstatus === 0))
  )
    out.push({
      key: 'etiquetas',
      label: 'Imprimir etiquetas',
      icon: 'lucide-tag',
      allowed: true,
    })
  // Prices of what this document moved (Precios): what it cost against what
  // it sells for, and the change in place for all of them at once.
  if (PRICE_SOURCES.includes(doctype.value) && labelDocstatus !== 2)
    out.push({
      key: 'precios',
      label: 'Revisar precios',
      icon: 'lucide-percent',
      allowed: true,
    })
  const actions = record.value?.actions || {}
  if (actions.email)
    out.push({
      key: 'correo',
      label: 'Enviar por correo',
      icon: 'lucide-mail',
      allowed: !!actions.email.allowed,
      reason: actions.email.reason || '',
    })
  // «Repetir cada…» shows when it can run, and on a confirmed document with
  // the reason (the owner can allow it); drafts do not list it.
  const repeat = actions.auto_repeat
  const docstatus =
    record.value?.header?.docstatus ?? record.value?.doc?.docstatus
  if (
    repeat &&
    (repeat.allowed || (record.value?.submittable && docstatus === 1))
  )
    out.push({
      key: 'repetir',
      label: 'Repetir cada…',
      icon: 'lucide-refresh-cw',
      allowed: true,
      hint: repeat.allowed ? '' : repeat.reason || '',
    })
  return out
})
const tools = computed(() =>
  toolsFor(record.value, {
    wide: isWide.value,
    avisame: !!avisameDoctypes.value?.includes(doctype.value),
    camera: Object.keys(CAMERA).length > 0,
    extra: extraTools.value,
  }),
)
// The bolt holds the steps and the follow-ups; «⋯» keeps the rest.
const boltGroups = computed(() =>
  record.value
    ? recordActionsFor({
        steps: [step.value, ...altSteps.value].filter(Boolean),
        canEdit: canEdit.value,
        tools: tools.value,
      })
    : [],
)
const sheetTools = computed(() =>
  tools.value.filter((t) => !FOLLOW_UP.includes(t.key)),
)
function onBolt({ key }) {
  if (copy.value || stepping.value) return
  if (key === 'editar') editOpen.value = true
  else if (key.startsWith('paso:')) {
    const s = [step.value, ...altSteps.value].filter(Boolean)[
      Number(key.slice(5))
    ]
    if (s) runStep(s)
  } else onTool(key)
}
const composerOn = computed(() => moduleEnabled(shellBoot.value, 'ventas'))
const {
  composerOpen,
  sendSheet,
  sendOpen,
  open: openWhatsapp,
} = useRecordWhatsapp({
  doctype: () => doctype.value,
  name: () => name.value,
  phone: () => record.value?.header?.reach?.phone || '',
  title: () => view.value?.title || '',
  returnTo: () => route.fullPath,
  router,
})
function mail() {
  const action = record.value?.actions?.email
  if (action?.allowed) onTool('correo')
  else toast.error(action?.reason || 'No se puede enviar por correo.')
}
const confirmCopyFor = computed(() => {
  const copy = confirmCopy(confirmKind.value, {
    noun: noun.value,
    title: view.value?.title || '',
    doctype: doctype.value,
  })
  return cashPlan.value && copy ? { ...copy, ...cashPlan.value } : copy
})

const {
  cashPlan,
  cashValues,
  ask: askCashConfirm,
  runConfirm,
  sendAct,
  reopen: reopenConfirm,
} = useCashConfirm({
  doctype: () => doctype.value,
  name: () => name.value,
  isOpen: confirmOpen,
  close: () => {
    confirmOpen.value = false
  },
  busy,
  confirmKind,
  confirmError,
})

function ask(kind) {
  return askCashConfirm(kind, () => {
    confirmOpen.value = true
  })
}

async function runStep(s) {
  if (copy.value || stepping.value) return
  if (s.submit) return ask('submit')
  if (s.make) {
    const target = makeTarget(doctype.value, s.make)
    const to = documentRoute(target.doctype, 'nuevo', { hint: target.hint })
    if (!to) return toast.error('No puedes crear ese documento aquí.')
    return router.push({
      path: to.path,
      query: { origen: doctype.value, desde: name.value, con: s.make },
    })
  }
  if (s.to) return router.push(s.to)
}

function doConfirm() {
  // A second tap on the leaving sheet: the first one is already on its way.
  if (stepping.value) return
  return runConfirm(
    async (kind) => {
      if (kind === 'delete') {
        toast.success('Borrador eliminado')
        return router.replace(
          props.pane
            ? { path: listTo.value.path, query: route.query }
            : listTo.value,
        )
      }
      await saved(kind === 'submit' ? 'Confirmado' : 'Cancelado')
    },
    { atTap: actAtTap },
  )
}

// ── writes that answer at the tap ──
// «Confirmar», «Cancelar» and «Editar › Guardar» show what was asked at once
// («Confirmando…», the next stage, the typed values) and go behind the screen
// in one queue with a request id; the answer carries the record, so nothing
// reads it again. A refusal puts the record back and opens its sheet with the
// server's sentence; away from the record it says so in a toast.
const writes = useTapWrites()
const standing = computed(() => isStandIn(name.value))
const PENDING_WORDS = {
  submit: 'Confirmando…',
  cancel: 'Cancelando…',
  edit: 'Guardando…',
  save: 'Guardando…',
}
const pendingWord = computed(() => PENDING_WORDS[stepping.value?.act] || '')
// The amount waits for the server: a new document, or an edit that moved the
// lines of a record that shows one.
const amountComing = computed(
  () => standing.value || !!stepping.value?.waitsAmount,
)
const DONE_WORDS = { submit: 'Confirmado', cancel: 'Cancelado' }
// An answer that never came: the same tap on the same record sends the same id.
let lostAct = null

function showing(target) {
  return doctype.value === target.doctype && name.value === target.name
}
function openTarget(target) {
  return {
    label: 'Abrir',
    onClick: () =>
      router.push(
        documentRoute(target.doctype, target.name) ||
          floorRoute(target.doctype, target.name),
      ),
  }
}
// The record memory (utils/recordPrefetch) keeps what a write answered, so a
// revisit paints it, not the copy from before the write; with no answer the
// page reads, and no read from before the write is handed back.
function remember(at, recordName, registro) {
  if (RECORD_ROUTES.includes(at.route))
    recordWritten(at.route, { slug: at.slug, name: recordName }, registro)
}
const tappedAt = () => ({ route: route.name, slug: route.params.slug })
async function readQuietly(target) {
  try {
    return await docApi('record', target)
  } catch {
    return null
  }
}

/** What a confirm (1) or cancel (2) leaves: that docstatus, no actions until the answer brings them. */
function asked(rec, action) {
  const docstatus = action === 'submit' ? 1 : 2
  return {
    ...rec,
    header: { ...rec.header, docstatus },
    doc: { ...rec.doc, docstatus },
    actions: {},
  }
}

function actAtTap(action) {
  const target = { doctype: doctype.value, name: name.value }
  const at = tappedAt()
  const key = `${target.doctype}\n${target.name}\n${action}`
  const rid = lostAct?.key === key ? lostAct.rid : newRequestId()
  lostAct = null
  const before = record.value
  const label = scopeTitle.value
  stepping.value = { act: action, before, rid }
  record.value = asked(before, action)
  const mine = () => stepping.value?.rid === rid
  let resent = false
  return writes.run(
    async () => {
      let answer
      try {
        answer = await sendAct(target, action, {
          requestId: rid,
          onLost: () => (resent = true),
        })
      } catch (error) {
        // No answer, or a resend refused: the record says whether it went through.
        const now =
          resent || answerLost(error) ? await readQuietly(target) : null
        const wanted = action === 'submit' ? 1 : 2
        if (Number(now?.header?.docstatus) === wanted)
          answer = { registro: now }
        else {
          if (answerLost(error)) lostAct = { key, rid }
          return actRefused({ target, action, before, label, mine, error })
        }
      }
      remember(at, target.name, answer?.registro || null)
      if (mine()) {
        stepping.value = null
        if (answer?.registro) record.value = answer.registro
        else await load()
      } else if (showing(target)) {
        if (answer?.registro) record.value = answer.registro
      } else toast.success(`${DONE_WORDS[action]}: ${label}`)
    },
    { settle: false },
  )
}

function actRefused({ target, action, before, label, mine, error }) {
  const reason = errorText(error)
  if (mine()) {
    stepping.value = null
    record.value = before
    return reopenConfirm(action, reason, () => {
      confirmOpen.value = true
    })
  }
  toast.error(`${label}: ${reason}`, {
    ...(!showing(target) && { action: openTarget(target) }),
  })
}

// «Editar › Guardar»: the sheet closes at the tap and the record shows what was
// typed; a line whose quantity or price changed waits for its amount.
const editRefusal = ref(null)
// The refusal reopened the sheet once; closing it again lets it go.
watch(editOpen, (open) => {
  if (!open) editRefusal.value = null
})
function typed(rec, changes, rows) {
  const out = { ...rec, doc: { ...rec.doc, ...changes } }
  if (!rows) return out
  return {
    ...out,
    // The total follows the lines: it waits for the server too.
    header: { ...rec.header, amount: undefined },
    totals: {},
    taxes: [],
    items: {
      ...rec.items,
      rows: rowsAsTyped(rows, rec.items?.rows).map((row, i) => ({
        name: `typed-${i}`,
        ...row,
      })),
    },
  }
}
function editAtTap({ values, changes, rows }) {
  // A second tap on the leaving sheet: the first save is already on its way.
  if (stepping.value) return
  const target = { doctype: doctype.value, name: name.value }
  const at = tappedAt()
  const before = record.value
  const rid = newRequestId()
  const label = scopeTitle.value
  editRefusal.value = null
  stepping.value = {
    act: 'edit',
    before,
    rid,
    waitsAmount: !!rows && !!view.value?.amount,
  }
  record.value = typed(before, changes, rows)
  const mine = () => stepping.value?.rid === rid
  let resent = false
  return writes.run(
    async () => {
      let answer
      try {
        answer = await sendKept(
          'save',
          { ...target, values, modified: before.modified, request_id: rid },
          { onLost: () => (resent = true) },
        )
      } catch (error) {
        // No answer: a record saved since the sheet opened is this save.
        const now =
          resent || answerLost(error) ? await readQuietly(target) : null
        if (now?.modified && now.modified !== before.modified)
          answer = { registro: now }
        else if (mine()) {
          stepping.value = null
          record.value = before
          editRefusal.value = { changes, rows, error: errorText(error) }
          editOpen.value = true
          return
        } else
          return toast.error(`${label}: ${errorText(error)}`, {
            ...(!showing(target) && { action: openTarget(target) }),
          })
      }
      remember(at, target.name, answer?.registro || null)
      if (mine()) {
        stepping.value = null
        if (answer?.registro) record.value = answer.registro
        else await load()
      } else if (showing(target) && answer?.registro)
        record.value = answer.registro
    },
    { settle: false },
  )
}

async function saved(message) {
  if (message) toast.success(message)
  await load()
}

// A Workflow step shows at the tap: the chip takes the next state and the
// record's own steps wait for the server, whose answer carries what the step
// changed (no read of the record after it). A refusal puts the chip back; a
// record that moved under the step is read again.
const stepping = ref(null)
function onWorkflowStep(next) {
  if (!record.value) return
  stepping.value = { before: record.value.workflow_state || null }
  if (next) record.value = { ...record.value, workflow_state: next }
}
function onWorkflowRefused({ moved } = {}) {
  const before = stepping.value?.before
  stepping.value = null
  if (moved) return saved()
  if (record.value) record.value = { ...record.value, workflow_state: before }
}
// Then back to «Por aprobar» when the worker came from it. A draft opened from
// its capture (`captura`) stays here: the page the capture started on does not
// list it.
async function onWorkflowDone(answer) {
  stepping.value = null
  const registro = answer?.registro
  if (registro && record.value) record.value = { ...record.value, ...registro }
  if (!route.query.captura) {
    const { completeTo, goTo } = await import('@/composables/useAprobaciones')
    const back = completeTo(route.query.return_to, doctype.value, name.value)
    if (back) return goTo(router, back)
  }
  if (!registro) await saved()
}

function setActivity(activity) {
  if (record.value && activity) record.value = { ...record.value, activity }
}

const fileInput = ref(null)
function pickFile() {
  fileInput.value?.click()
}
async function onFile(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  busy.value = true
  try {
    await uploadAttachment({ doctype: doctype.value, name: name.value, file })
    toast.success('Archivo adjuntado')
    await load()
  } catch (e) {
    toast.error(sentenceOf(e, 'No se pudo subir el archivo.'))
  } finally {
    busy.value = false
  }
}

async function takePhoto() {
  const [door] = Object.values(CAMERA)
  if (!door) return
  try {
    const { openCamera } = await door()
    const filed = await openCamera({
      record: { doctype: doctype.value, name: name.value },
      title: 'Tomar foto',
    })
    if (filed) await load()
  } catch (e) {
    toast.error(sentenceOf(e, 'No se pudo abrir la cámara.'))
  }
}

function onShared(result) {
  if (result === 'copied') toast.success('Enlace copiado')
  else if (result === 'failed') toast.error('No se pudo compartir.')
}

async function onTool(key) {
  if (copy.value || stepping.value) return
  const nuevo = (query) => {
    const to = documentRoute(doctype.value, 'nuevo', { hint: record.value.doc })
    router.push({
      path: to?.path || floorRoute(doctype.value, 'nuevo').path,
      query,
    })
  }
  switch (key) {
    case 'assign':
      // the activity block's sheet shows the person at the tap; the page's own
      // sheet serves a record without Actividad
      if (recordActivity.value) recordActivity.value.open('assign')
      else assignOpen.value = true
      break
    case 'comment':
      // the comment box under Actividad when the record shows it, else the sheet
      if (recordActivity.value) recordActivity.value.open('comment')
      else commentOpen.value = true
      break
    case 'tag':
    case 'team':
      recordActivity.value?.open(key === 'team' ? 'share' : 'tag')
      break
    case 'attach':
      pickFile()
      break
    case 'camera':
      await takePhoto()
      break
    case 'share':
      onShared(
        await shareDocument({
          doctype: doctype.value,
          name: name.value,
          title: pdfTitle.value,
          url: link.value,
        }),
      )
      break
    case 'print':
      printOpen.value = true
      break
    case 'avisame':
      avisameOpen.value = true
      break
    case 'correo':
      // RecordActivity sends and then lists the new email; the page's sheet
      // only serves a record without Actividad.
      if (recordActivity.value) recordActivity.value.open('correo')
      else {
        correoMounted.value = true
        correoOpen.value = true
      }
      break
    case 'repetir':
      repetirOpen.value = true
      break
    case 'duplicate':
      nuevo({ duplicar: name.value })
      break
    case 'amend':
      nuevo({ modificar: name.value })
      break
    case 'link':
      if (await copyText(link.value)) toast.success('Enlace copiado')
      else toast.error('No se pudo copiar el enlace')
      break
    case 'cancel':
    case 'delete':
      ask(key)
      break
    case 'ajustes':
      router.push(ajustes.value(doctype.value, name.value))
      break
    case 'pendiente':
      router.push({
        path: '/pendientes',
        query: {
          create: 1,
          reference_type: doctype.value,
          reference_name: name.value,
          reference_label: scopeTitle.value,
          return_to: `/crm${route.fullPath}`,
        },
      })
      break
    case 'preguntar':
      openAssistant({ text: '' })
      break
    case 'desk':
      window.open(deskUrl(doctype.value, name.value), '_blank', 'noopener')
      break
    case 'precios':
      router.push(
        preciosHref({
          desde: `${doctype.value}:${name.value}`,
          returnTo: `/crm${route.fullPath}`,
          returnLabel: sourceName(doctype.value),
        }),
      )
      break
    case 'etiquetas':
      router.push(
        etiquetasHref([], { desde: `${doctype.value}:${name.value}` }),
      )
      break
  }
}

async function loadExtras() {
  const [avisame] = Object.values(AVISAME)
  const [sheet] = Object.values(AVISAME_SHEET)
  if (avisame && sheet && !avisameDoctypes.value) {
    try {
      avisameDoctypes.value = (await avisame()).AVISAME_DOCTYPES || []
      avisameSheet.value = defineAsyncComponent(sheet)
    } catch {
      avisameDoctypes.value = []
    }
  }
  const [aj] = Object.values(AJUSTES)
  if (aj && !ajustes.value) {
    try {
      ajustes.value = (await aj()).ajustesRoute || null
    } catch {
      ajustes.value = null
    }
  }
}

// ── keys: e edits a draft, Esc closes (the split's record, or back) ──
function close() {
  if (props.pane)
    return router.push({ path: listTo.value.path, query: route.query })
  if (window.history.state?.back) return router.back()
  router.push(listTo.value)
}
useFormKeys({
  page: 'documento',
  root,
  edit: () => {
    editOpen.value = true
  },
  close,
  // Esc over a sheet closes the sheet only, never the record under it (the
  // sheet's own Esc runs too; its dialog is still in the DOM at this point).
  when: {
    edit: () => canEdit.value && !copy.value && !stepping.value && !overSheet(),
    close: () => !overSheet(),
  },
})
function overSheet() {
  return !!document.querySelector('[role="dialog"], [role="alertdialog"]')
}

// The assistant knows which record this is (D6: «Pregúntale sobre esta ficha»).
useAssistantContext(() =>
  record.value && !standing.value
    ? { doctype: doctype.value, name: name.value, title: view.value?.title }
    : null,
)

// The record routes whose reads utils/recordLoaders.js starts ahead.
const RECORD_ROUTES = ['Documento', 'InventarioDocumento']
let seq = 0
async function load() {
  if (!doctype.value || !name.value) return
  const mine = ++seq
  loading.value = true
  error.value = ''
  denied.value = false
  const profiled = loadProfile({ doctype: doctype.value, entry: entry.value })
  // A new document's save answered with its record: no read.
  const ready = takeAnswered(doctype.value, name.value)
  try {
    const [loaded, own] = await Promise.all([
      ready ||
        loadRecord(
          RECORD_ROUTES.includes(route.name) ? route.name : '',
          { slug: route.params.slug, name: name.value },
          {
            read: () =>
              docApi('record', { doctype: doctype.value, name: name.value }),
            // The last copy while the read runs: its actions are off.
            paint: (saved) =>
              profiled.then(
                (painted) => {
                  if (mine !== seq || record.value) return
                  profile.value = painted
                  record.value = saved
                  copy.value = true
                },
                () => {},
              ),
          },
        ),
      profiled,
    ])
    if (mine !== seq) return
    copy.value = false
    // One doctype, several lists (Payment Entry: cobros · pagos): land on the right one.
    const right = profileFor(doctype.value, loaded.doc)
    if (entry.value && right && right.slug !== entry.value.slug) {
      const to = documentRoute(doctype.value, name.value, { hint: loaded.doc })
      if (to) return router.replace(to)
    }
    profile.value = own
    record.value = loaded
    if (ready) remember(tappedAt(), name.value, loaded)
    loadExtras()
  } catch (e) {
    if (mine !== seq) return
    if (copy.value) record.value = null
    copy.value = false
    denied.value =
      e?.exc_type === 'PermissionError' ||
      /permission|permiso/i.test(e?.message || '')
    error.value = denied.value
      ? 'Pide al dueño o al encargado que revise tu usuario.'
      : e?.exc_type === 'DoesNotExistError'
        ? 'Este documento ya no existe o cambió de número.'
        : errorText(e)
  } finally {
    if (mine === seq) loading.value = false
  }
}

// A stand-in (a new document still saving) paints what was typed; the saved
// name replaces it when the server answers.
function paintStandIn() {
  const seed = documentOnTheWay(name.value)
  if (!seed) return false
  const mine = ++seq
  loading.value = false
  error.value = ''
  loadProfile({ doctype: doctype.value, entry: entry.value }).then(
    (own) => {
      if (mine !== seq) return
      profile.value = own
      record.value = seed
      stepping.value = { act: 'save' }
    },
    () => {},
  )
  return true
}

watch(
  () => [doctype.value, name.value],
  () => {
    record.value = null
    stepping.value = null
    if (standing.value && paintStandIn()) return
    load()
  },
  { immediate: true },
)
</script>
<style scoped>
/* The activity column sits beside Datos only when the record's own column has
   room for both; the window's width says nothing once the list, the rail and
   the assistant share it. Below that, activity follows Datos. */
.documento-scroll {
  container-type: inline-size;
}
@container (min-width: 54rem) {
  .documento-grid {
    grid-template-columns: minmax(0, 1fr) 22rem;
  }
}
@container (min-width: 52rem) {
  .documento-grid-pane {
    grid-template-columns: minmax(0, 1fr) 20rem;
  }
}
</style>
