<!--
  WhatsAppReviewCard — one row of the supervised WhatsApp Send Review queue.
  Leads with WHO the message goes to and WHAT it is about (customer, repair order
  and its status, deal + stage, owner — resolved server-side in
  doco_marketing.api.review_queue._enrich), then the rendered message, then the
  actions. Used by the standalone Aprobaciones page (WhatsAppQueue.vue) and, with
  `showContext=false`, by the in-conversation strip (ConversationReviewStrip.vue)
  where the surrounding page already is the customer.

  Its decisions go through reviewSends.js: the card leaves its lists at the tap
  with «Deshacer» (a list that also shows the new status keeps it in place, its
  button saying what is on its way), and the write follows after the undo window.
  `decided` tells the parent at the tap.
-->
<template>
  <div class="rounded-[10px] border border-outline-gray-2 bg-surface-base">
    <!-- who + what -->
    <div v-if="showContext" class="flex items-start gap-2.5 px-3 pt-3">
      <Avatar :label="customerName || '?'" size="lg" class="mt-0.5 shrink-0" />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <component
            :is="recordLink ? RouterLink : 'span'"
            :to="recordLink || undefined"
            class="truncate text-[0.84375rem] font-bold text-ink-gray-9"
            :class="recordLink ? 'hover:underline' : ''"
            >{{ customerName || __('Sin nombre') }}</component
          >
          <span class="text-2xs text-ink-gray-6" :title="row.to">{{
            phone
          }}</span>
        </div>
        <div
          v-if="about"
          class="mt-0.5 truncate text-[0.75rem] text-ink-gray-7"
        >
          {{ about }}
        </div>
        <div class="mt-1.5 flex flex-wrap items-center gap-1.5">
          <a
            v-if="ctx.repair_order"
            :href="repairHref"
            target="_blank"
            rel="noopener"
            class="inline-flex items-center gap-1 rounded-4 bg-surface-gray-2 px-1.5 py-0.5 text-2xs text-ink-gray-7 hover:bg-surface-gray-3"
            :title="__('Abrir la orden')"
          >
            <LucideWrench class="size-3" />
            {{ __('Reparación')
            }}<span v-if="ctx.repair_status"> · {{ ctx.repair_status }}</span>
          </a>
          <component
            :is="refLink ? RouterLink : 'span'"
            v-if="row.reference_name && ctx.kind !== 'Repair Order'"
            :to="refLink || undefined"
            class="inline-flex items-center gap-1 rounded-4 bg-surface-gray-2 px-1.5 py-0.5 text-2xs text-ink-gray-7"
            :class="refLink ? 'hover:bg-surface-gray-3' : ''"
          >
            {{ kindLabel
            }}<template v-if="!looksLikeId(row.reference_name)">
              {{ row.reference_name }}</template
            ><span v-if="ctx.status"> · {{ ctx.status }}</span>
          </component>
          <span
            v-if="ctx.owner_name"
            class="inline-flex items-center gap-1 rounded-4 px-1 py-0.5 text-2xs text-ink-gray-5"
            :title="__('Responsable')"
          >
            <LucideUser class="size-3" />{{ ctx.owner_name }}
          </span>
        </div>
      </div>
      <div class="flex shrink-0 flex-col items-end gap-1">
        <span
          v-if="!hideStatus"
          class="rounded-full px-2 py-0.5 text-2xs-semibold"
          :class="statusChip.cls"
          >{{ statusChip.label }}</span
        >
        <span class="text-2xs text-ink-gray-5" :title="fullTs">{{
          relTime
        }}</span>
      </div>
    </div>

    <!-- the message: template + provenance, rendered preview, variable editor -->
    <div
      class="rounded-5 bg-surface-gray-1"
      :class="showContext ? 'mx-3 mt-2.5' : 'm-2'"
    >
      <div
        class="flex items-center justify-between gap-2 border-b border-outline-gray-1 px-2.5 py-1.5 text-2xs text-ink-gray-5"
      >
        <span class="flex min-w-0 items-center gap-1.5">
          <LucideMessageSquare class="size-3 shrink-0" />
          <span class="truncate">{{ templateLabel }}</span>
          <span v-if="provenance" class="shrink-0" :title="provenance.tip"
            >· {{ provenance.icon }} {{ provenance.label }}</span
          >
          <template v-if="!showContext">
            <span
              class="shrink-0 rounded-full px-1.5 py-0.5 text-2xs-semibold"
              :class="statusChip.cls"
              >{{ statusChip.label }}</span
            >
            <span class="shrink-0" :title="fullTs">{{ relTime }}</span>
          </template>
        </span>
        <button
          v-if="canAct && row.status === 'Pendiente' && !onWay && !final"
          type="button"
          class="shrink-0 text-2xs-semibold text-ink-blue-link hover:underline disabled:opacity-50"
          :disabled="varsLoading"
          data-review-variables
          @click="toggleEdit"
        >
          {{
            editing
              ? __('Ocultar variables')
              : varsLoading
                ? __('Cargando…')
                : __('Editar variables')
          }}
        </button>
      </div>
      <div
        v-if="row.preview"
        class="whitespace-pre-line break-words px-2.5 py-2 text-[0.78125rem] leading-snug text-ink-gray-8"
        v-html="whatsappHtml(row.preview)"
      />
      <div
        v-if="editing && vars.length && !final"
        class="flex flex-col gap-1.5 border-t border-outline-gray-1 px-2.5 py-2"
      >
        <div v-for="v in vars" :key="v.index" class="flex items-center gap-1.5">
          <span class="w-7 shrink-0 font-mono text-2xs text-ink-gray-5">{{
            v.placeholder
          }}</span>
          <select
            v-model="v.field"
            class="w-1/3 shrink-0 rounded-4 border border-outline-gray-2 bg-surface-base px-1 py-0.5 text-[0.6875rem] text-ink-gray-7 focus:outline-none dark:bg-surface-gray-1"
            @change="onFieldChange(v)"
          >
            <option value="">{{ __('(libre)') }}</option>
            <option v-for="o in fieldOptions" :key="o.value" :value="o.value">
              {{ o.label }}
            </option>
          </select>
          <input
            v-model="v.value"
            type="text"
            class="min-w-0 flex-1 rounded-4 border border-outline-gray-2 bg-surface-base px-1.5 py-0.5 text-[0.71875rem] text-ink-gray-8 focus:outline-none dark:bg-surface-gray-1"
            @input="keepEdits"
          />
        </div>
      </div>
    </div>

    <!-- why the last decision did not go through, else why the send failed; the
         foot (reason and buttons) is what a refusal brings into view -->
    <div ref="pie">
      <div
        v-if="refused"
        role="alert"
        class="mx-3 mt-2 rounded-5 bg-surface-red-1 px-2.5 py-1.5 text-2xs text-ink-red-8"
        data-review-motivo
      >
        {{ refused.reason }}
      </div>
      <div
        v-else-if="row.status === 'Fallido' && row.error"
        class="mx-3 mt-2 rounded-5 bg-surface-red-1 px-2.5 py-1.5 text-2xs text-ink-red-8"
      >
        {{ shortError }}
        <span v-if="row.attempts" class="opacity-70"
          >· {{ row.attempts }} {{ __('intentos') }}</span
        >
      </div>

      <!-- actions + the way into the record; a card kept in place while its
         decision is on its way shows only that decision, without a tap; after
         a refusal sending again cannot change, «No enviar» is the way on -->
      <div
        class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
      >
        <div v-if="canAct" class="flex items-center gap-2">
          <button
            v-if="row.status === 'Pendiente' && onWay !== 'Cancelado' && !final"
            class="rounded-6 px-3 py-1.5 text-[0.75rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:cursor-default"
            :disabled="!!onWay"
            data-review-enviar
            @click="decide('approve')"
          >
            {{
              onWay
                ? __('Enviando…')
                : refused?.kind === 'approve'
                  ? __('Reintentar')
                  : __('Enviar')
            }}
          </button>
          <button
            v-if="row.status === 'Fallido' && onWay !== 'Cancelado' && !final"
            class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-gray-8 disabled:cursor-default"
            :disabled="!!onWay"
            data-review-reintentar
            @click="decide('retry')"
          >
            {{ onWay ? __('Enviando…') : __('Reintentar') }}
          </button>
          <!-- a decline the server cannot take back: the first tap turns it into
             «Sí, no enviar», the second (within a few seconds) declines -->
          <button
            v-if="onWay !== 'Enviado'"
            class="rounded-6 px-3 py-1.5 text-[0.75rem] font-semibold text-ink-red-8"
            :class="
              armed || onWay ? 'bg-surface-red-1' : 'hover:bg-surface-red-1'
            "
            :disabled="!!onWay"
            data-review-no-enviar
            :data-review-no-enviar-armado="armed ? '' : undefined"
            @click="noEnviar"
          >
            {{ armed ? __('Sí, no enviar') : __('No enviar') }}
          </button>
        </div>
        <span v-else />
        <RouterLink
          v-if="showContext && recordLink"
          :to="recordLink"
          class="inline-flex items-center gap-1 text-2xs-semibold text-ink-gray-6 hover:text-ink-gray-9"
          >{{ openLabel }}</RouterLink
        >
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Avatar, call as frappeCall, toast } from 'frappe-ui'
import { usersStore } from '@/stores/users'
import {
  decideReview,
  fieldChoices,
  keepDraft,
  onItsWay,
  reviewDraft,
  reviewRefused,
  warmFieldOptions,
} from '@/components/doco/reviewSends'
import {
  aboutLine,
  displayPhone,
  recordRoute,
  relativeAge,
} from '@/utils/reviewCardFormat'
import { tallerOrderHref } from '@/utils/repairOrders'
import { scrollWithin } from '@/utils/scrollWithin'
import { looksLikeId, relativeTime } from '@/utils/display'
import LucideWrench from '~icons/lucide/wrench'
import LucideUser from '~icons/lucide/user'
import LucideMessageSquare from '~icons/lucide/message-square'

const props = defineProps({
  row: { type: Object, required: true },
  // false inside a conversation, where the page already is the customer
  showContext: { type: Boolean, default: true },
  // the list is already filtered to this status: the chip would repeat it
  hideStatus: { type: Boolean, default: false },
})
const emit = defineEmits(['decided'])

const { isManager } = usersStore()

const ctx = computed(() => props.row.context || {})
const customerName = computed(() => ctx.value.customer_name || '')
// the contact's own number reads better than the raw WhatsApp recipient
// «+521 …» is WhatsApp's old mobile prefix; Mexico dials «+52 …» since 2019.
const phone = computed(() =>
  displayPhone(ctx.value.customer_phone || props.row.to).replace(
    /^\+521 /,
    '+52 ',
  ),
)
const about = computed(() => aboutLine(ctx.value))
// the reference's own page (deal / lead) — what the reference chip opens
const refLink = computed(() =>
  recordRoute(props.row.reference_doctype, props.row.reference_name),
)
// where the person's name opens: the reference, else the Contact behind the number
const recordLink = computed(
  () => refLink.value || recordRoute('', '', ctx.value.contact),
)
// The Taller order record (Taller workers no longer open the native form).
const repairHref = computed(() =>
  tallerOrderHref(ctx.value.repair_order, customerName.value),
)
const kindLabel = computed(
  () =>
    ({
      'CRM Deal': __('Trato'),
      'CRM Lead': __('Lead'),
    })[props.row.reference_doctype] ||
    props.row.reference_doctype ||
    '',
)
const openLabel = computed(
  () =>
    ({
      'Deal 360': __('Abrir trato'),
      Lead: __('Abrir prospecto'),
      Contact: __('Abrir contacto'),
    })[recordLink.value?.name] || __('Abrir'),
)
// A template id («equipo_listo») is never shown raw: humanize it when the
// server sent no label.
const templateLabel = computed(() => {
  const label = props.row.template_label
  // the server falls back to the id itself («equipo_listo») when a template
  // has no title: treat that as an id too
  if (label && !/^[a-z0-9_]+$/.test(label)) return label
  const id = String(label || props.row.template || '')
    .replace(/_/g, ' ')
    .trim()
  return id ? id.charAt(0).toUpperCase() + id.slice(1) : ''
})

// The stored preview carries WhatsApp markup (*bold*, _italic_, ~strike~).
// Escape first, then render only those three marks.
function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}
function whatsappHtml(text) {
  const mark = (src, open, close, tag) =>
    src.replace(
      new RegExp(
        `(^|[\\s(])${open}([^${open}\\n]+)${close}(?=$|[\\s).,;:!?])`,
        'g',
      ),
      `$1<${tag}>$2</${tag}>`,
    )
  let html = escapeHtml(String(text || ''))
  html = mark(html, '\\*', '\\*', 'strong')
  html = mark(html, '_', '_', 'em')
  return mark(html, '~', '~', 's')
}

// The queue rows carry their values (and the field choices are read once per
// visit), so the fields open at the tap; an older row without them is read first.
// A card that comes back with values the reviewer edited («Deshacer», a refusal)
// opens with them, so «Enviar» sends what was corrected.
const draft = reviewDraft(props.row.name)
const editing = ref(!!draft)
const varsLoading = ref(false)
const vars = ref(draft?.vars || [])
const refDoctype = ref(draft?.doctype || '')
const refName = ref(draft?.record || '')
const fieldOptions = computed(() => fieldChoices(refDoctype.value))
if (draft) warmFieldOptions([draft.doctype])

async function toggleEdit() {
  if (editing.value) {
    editing.value = false
    return
  }
  if (!vars.value.length) {
    const data = props.row.variables ? props.row : await readVariables()
    if (!data) return
    vars.value = (data.variables || []).map((v) => ({ ...v }))
    refDoctype.value = data.reference_doctype || ''
    refName.value = data.reference_name || ''
    // read once per visit (the list already asked); a failed read asks again here
    warmFieldOptions([refDoctype.value])
  }
  editing.value = true
}

async function readVariables() {
  varsLoading.value = true
  try {
    return await frappeCall(
      'doco_marketing.api.review_queue.get_row_template_vars',
      { name: props.row.name },
    )
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudieron cargar las variables'))
    return null
  } finally {
    varsLoading.value = false
  }
}

function keepEdits() {
  keepDraft(props.row.name, {
    vars: vars.value,
    doctype: refDoctype.value,
    record: refName.value,
  })
}

async function onFieldChange(v) {
  keepEdits()
  if (!v.field || !refDoctype.value || !refName.value) return
  try {
    const r = await frappeCall('crm.api.whatsapp.resolve_field_value', {
      reference_doctype: refDoctype.value,
      reference_name: refName.value,
      fieldname: v.field,
    })
    v.value = r?.value ?? ''
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo leer el campo'))
  }
}

// Manager-eyes policy: only managers act on customer-facing sends (server
// enforces via _APPROVER_ROLES; this just hides buttons that would 403).
const canAct = computed(
  () => isManager() && ['Pendiente', 'Fallido'].includes(props.row.status),
)

const provenance = computed(() => {
  const r = props.row
  if (r.auto)
    return {
      icon: '⚙',
      label: __('Auto'),
      tip: r.source || __('Mensaje automático'),
    }
  if (r.sent_by_name)
    return {
      icon: '',
      label: __('Aprobado por') + ' ' + r.sent_by_name,
      tip: r.sent_at || '',
    }
  return null
})

const statusChip = computed(() => {
  return (
    {
      Pendiente: {
        label: __('Pendiente'),
        cls: 'bg-surface-amber-1 text-ink-amber-9',
      },
      Enviado: {
        label: __('Enviado'),
        cls: 'bg-surface-green-2 text-ink-green-8',
      },
      Fallido: { label: __('Fallido'), cls: 'bg-surface-red-1 text-ink-red-8' },
      Cancelado: {
        label: __('Cancelado'),
        cls: 'bg-surface-gray-2 text-ink-gray-5',
      },
    }[props.row.status] || {
      label: props.row.status,
      cls: 'bg-surface-gray-2 text-ink-gray-5',
    }
  )
})

const shortError = computed(() => {
  const e = String(props.row.error || '').trim()
  return e.length > 180 ? e.slice(-180) : e
})

const fullTs = computed(() => props.row.creation || '')
const relTime = computed(
  () =>
    relativeTime(props.row.creation) ||
    relativeAge(props.row.creation, Date.now(), { now: __('ahora') }),
)

// the server's «no» for this card's last decision (or the answer that never came)
const refused = computed(() => reviewRefused.get(props.row.name) || null)
// a «no» that sending again cannot change (the customer opted out)
const final = computed(() => !!refused.value?.final)
// kept in place while its decision is on its way: the status it is heading to
const onWay = computed(() => onItsWay(props.row.name))
// The card comes back in its place with the reason over its buttons: the list
// moves once, only as far as it takes to show them (a long card at 305 px puts
// them under the bar), and not at all when they show already.
const pie = ref(null)
function reveal() {
  const said = refused.value
  if (!said || said.revealed || !pie.value) return
  said.revealed = true
  scrollWithin(pie.value, { block: 'nearest' })
}
onMounted(reveal)
watch(refused, () => nextTick(reveal))

function decide(kind) {
  disarm()
  // carry the reviewer's edited variable values on approve
  const bodyParam =
    kind === 'approve' && editing.value && vars.value.length
      ? Object.fromEntries(
          vars.value.map((v) => [String(v.index), v.value ?? '']),
        )
      : null
  decideReview(props.row, kind, { bodyParam })
  emit('decided', { kind, name: props.row.name })
}

// «No enviar» cannot be taken back on the server: the first tap turns it into
// «Sí, no enviar», the second within a few seconds declines; a second tap sooner
// than SURE_MS (a double click) is not a yes, and any other tap forgets it.
const ARMED_MS = 3000
const SURE_MS = 350
const armed = ref(false)
let armedAt = 0
let disarmTimer = null
function noEnviar() {
  if (!armed.value) {
    armed.value = true
    armedAt = Date.now()
    disarmTimer = setTimeout(disarm, ARMED_MS)
    document.addEventListener('pointerdown', otherTap, true)
    return
  }
  if (Date.now() - armedAt < SURE_MS) return
  decide('reject')
}
function disarm() {
  armed.value = false
  clearTimeout(disarmTimer)
  disarmTimer = null
  document.removeEventListener('pointerdown', otherTap, true)
}
function otherTap(event) {
  if (!event.target?.closest?.('[data-review-no-enviar-armado]')) disarm()
}
onBeforeUnmount(disarm)
</script>
