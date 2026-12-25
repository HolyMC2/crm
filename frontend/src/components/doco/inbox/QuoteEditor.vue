<!--
  Cotización inline (ERP_INTEGRATION_SPEC P2.2/P2.3) — the minimal line editor
  for a deal quotation inside the 💰 Documentos panel. Deliberately small:
  qty + discount + remove on drafts; submit («Emitir»), «Cliente aceptó» → SO
  draft, «Enviar por WhatsApp» (PDF document into the conversation) and «Pedir
  firma» (the quote as the customer's page to sign, accept and pay: «Enviar documento»).
  A line edit shows its line and the total at the tap, worked out on the device
  and marked pending until the server's answer replaces them.
-->
<template>
  <div
    class="rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-2"
    data-quote-editor
  >
    <div class="mb-1.5 flex items-center justify-between">
      <span class="text-[0.6875rem] font-bold text-ink-gray-8">
        {{ quotation }}
        <span
          v-if="detail && detail.docstatus === 0"
          class="ml-1 rounded-4 bg-surface-gray-3 px-1 py-px text-[0.59375rem] font-semibold text-ink-gray-6"
          >{{ __('Borrador') }}</span
        >
      </span>
      <button
        class="text-ink-gray-5 hover:text-ink-gray-9"
        :aria-label="__('Cerrar editor')"
        @click="$emit('close')"
      >
        ✕
      </button>
    </div>

    <div v-if="loading" class="py-2 text-[0.71875rem] text-ink-gray-5">
      {{ __('Cargando…') }}
    </div>
    <div v-else-if="error" class="py-2 text-[0.71875rem] text-ink-red-7">
      {{ error }}
    </div>

    <template v-else-if="detail">
      <div class="flex flex-col gap-1">
        <div
          v-for="l in detail.lines"
          :key="l.name"
          class="rounded-5 bg-surface-base px-2 py-1.5 text-[0.71875rem] shadow-sm"
          :data-quote-line="l.name"
        >
          <div class="flex items-center justify-between gap-2">
            <span
              class="min-w-0 truncate font-medium text-ink-gray-8"
              :title="l.item_code"
              >{{ l.item_name || l.item_code }}</span
            >
            <span
              class="flex-none font-semibold tabular-nums"
              :class="l.pending ? 'text-ink-gray-6' : 'text-ink-gray-9'"
              :aria-busy="l.pending ? 'true' : undefined"
              data-quote-line-amount
              >{{ money(l.amount) }}</span
            >
          </div>
          <div v-if="editable" class="mt-1 flex items-center gap-2">
            <label
              class="flex items-center gap-1 text-[0.625rem] text-ink-gray-5"
            >
              {{ __('Cant.') }}
              <input
                type="number"
                min="1"
                max="999"
                step="1"
                class="w-14 rounded-4 border border-outline-gray-2 bg-surface-base px-1 py-0.5 text-[0.6875rem]"
                :value="l.qty"
                :disabled="locked"
                data-quote-qty
                @change="patchLine(l, 'qty', $event.target)"
              />
            </label>
            <label
              class="flex items-center gap-1 text-[0.625rem] text-ink-gray-5"
            >
              {{ __('Desc.') }}
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                class="w-14 rounded-4 border border-outline-gray-2 bg-surface-base px-1 py-0.5 text-[0.6875rem]"
                :value="l.discount_percentage"
                :disabled="locked"
                data-quote-discount
                @change="patchLine(l, 'discount_percentage', $event.target)"
              />%
            </label>
            <span class="text-[0.625rem] text-ink-gray-4"
              >× {{ money(l.rate) }}</span
            >
            <button
              class="ml-auto text-[0.6875rem] text-ink-red-7 hover:text-ink-red-7"
              :disabled="locked"
              :title="__('Quitar línea')"
              data-quote-remove
              @click="dropLine(l)"
            >
              ✕
            </button>
          </div>
          <div v-else class="mt-0.5 text-[0.625rem] text-ink-gray-5">
            {{ l.qty }} × {{ money(l.rate)
            }}<template v-if="l.discount_percentage">
              · −{{ l.discount_percentage }}%</template
            >
          </div>
          <p
            v-if="refusals[l.name]"
            role="alert"
            class="mt-1 text-[0.6875rem] text-ink-red-7"
            data-quote-line-reason
          >
            {{ refusals[l.name] }}
          </p>
        </div>
      </div>

      <div class="mt-1.5 flex items-center justify-between text-[0.75rem]">
        <span
          class="font-bold uppercase tracking-wide text-ink-gray-5 text-[0.625rem]"
          >{{ __('Total') }}</span
        >
        <span
          class="font-bold tabular-nums"
          :class="detail.pending ? 'text-ink-gray-6' : 'text-ink-gray-9'"
          :aria-busy="detail.pending ? 'true' : undefined"
          data-quote-total
          >{{ money(detail.total) }}</span
        >
      </div>

      <!-- what the customer will receive, and in which of the shop's formats -->
      <button
        v-if="detail.lines.length && sendFormat.format.value"
        type="button"
        class="press mt-2 flex min-h-11 w-full items-center gap-2 rounded-6 bg-surface-gray-2 px-3 text-left text-sm text-ink-gray-9 sm:min-h-9"
        data-quote-preview
        @click="previewOpen = previewWanted = true"
      >
        <span class="lucide-eye size-4 flex-none" aria-hidden="true" />
        <span class="font-medium">{{ __('Vista previa') }}</span>
        <span class="ml-auto min-w-0 truncate text-ink-gray-6">{{
          sendFormat.label.value
        }}</span>
        <span
          class="lucide-chevron-right size-4 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
      </button>

      <div class="mt-2 flex flex-wrap gap-1.5">
        <!-- A step's button keeps its width while it works (its label stays in the
             cell, hidden) and its full ink; the other steps wait greyed. -->
        <button
          class="inline-grid place-items-center rounded-6 px-2.5 py-1.5 text-[0.71875rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
          :disabled="(!!acting && acting !== 'send') || !detail.lines.length"
          :aria-disabled="acting === 'send' ? 'true' : undefined"
          :aria-busy="acting === 'send' ? 'true' : undefined"
          :title="
            __('Enviar la cotización en PDF a la conversación de WhatsApp')
          "
          data-quote-send
          @click="sendWhatsapp"
        >
          <span
            class="col-start-1 row-start-1"
            :class="{ invisible: acting === 'send' }"
            >{{ __('Enviar por WhatsApp') }}</span
          >
          <span
            v-if="acting === 'send'"
            class="col-start-1 row-start-1 inline-flex items-center gap-1"
            ><span
              class="lucide-loader-circle size-3.5 animate-spin"
              aria-hidden="true"
            />{{ __('Sending…') }}</span
          >
        </button>
        <button
          class="inline-grid place-items-center rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 py-1.5 text-[0.71875rem] font-semibold text-ink-gray-8 disabled:opacity-50"
          :disabled="(!!acting && acting !== 'accept') || !detail.lines.length"
          :aria-disabled="acting === 'accept' ? 'true' : undefined"
          :aria-busy="acting === 'accept' ? 'true' : undefined"
          :title="__('Crea la orden de venta (borrador)')"
          data-quote-accept
          @click="accept"
        >
          <span
            class="col-start-1 row-start-1"
            :class="{ 'opacity-0': acting === 'accept' }"
            >{{ __('Cliente aceptó') }}</span
          >
          <span
            v-if="acting === 'accept'"
            class="lucide-loader-circle col-start-1 row-start-1 size-3.5 animate-spin"
            aria-hidden="true"
          />
        </button>
        <button
          class="press rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 py-1.5 text-[0.71875rem] font-semibold text-ink-gray-8 disabled:opacity-50"
          :disabled="!detail.lines.length"
          data-quote-page
          :title="
            __('Mandar la cotización como página para que el cliente la firme')
          "
          @click="pageOpen = pageWanted = true"
        >
          {{ __('Pedir firma') }}
        </button>
        <button
          v-if="editable"
          class="inline-grid place-items-center rounded-6 border border-outline-gray-2 bg-surface-base px-2.5 py-1.5 text-[0.71875rem] text-ink-gray-7 disabled:opacity-50"
          :disabled="(!!acting && acting !== 'submit') || !detail.lines.length"
          :aria-disabled="acting === 'submit' ? 'true' : undefined"
          :aria-busy="acting === 'submit' ? 'true' : undefined"
          :title="__('Emitir la cotización (ya no será editable aquí)')"
          data-quote-submit
          @click="submit"
        >
          <span
            class="col-start-1 row-start-1"
            :class="{ 'opacity-0': acting === 'submit' }"
            >{{ __('Emitir') }}</span
          >
          <span
            v-if="acting === 'submit'"
            class="lucide-loader-circle col-start-1 row-start-1 size-3.5 animate-spin"
            aria-hidden="true"
          />
        </button>
      </div>
      <p
        v-if="actionError"
        role="alert"
        class="mt-1.5 text-[0.6875rem] text-ink-red-7"
        data-quote-action-reason
      >
        {{ actionError }}
      </p>
      <!-- the same «Enviar documento», on this quote's page to sign and pay -->
      <SendDocumentDialog
        v-if="pageWanted"
        v-model="pageOpen"
        reference-doctype="CRM Deal"
        :reference-name="deal"
        doctype="Quotation"
        :open-on="quotation"
        open-as="page"
        :recipient="to"
        :send="deliver"
        @changed="onFirmaChanged"
        @sent="onPageSent"
      />
      <PrintPreview
        v-if="previewWanted"
        v-model:open="previewOpen"
        sends
        doctype="Quotation"
        :name="quotation"
        :title="quotation"
        :formato="sendFormat.format.value"
        :formats="sendFormat.formats.value"
        @update:formato="sendFormat.pick"
        @saved="sendFormat.added"
      />
    </template>
  </div>
</template>

<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { call, toast } from 'frappe-ui'
import { formatMoney } from '@/composables/crmFormat'
import {
  getQuotationDetail,
  quoteTotalAnswered,
  reloadSalesSummary,
  salesRollup,
} from '@/composables/salesDocs'
import { requestNextStep } from '@/composables/useNextStep'
import { useTapWrites } from '@/composables/useTapWrites'
import {
  conversationKey,
  queueSends,
  updateSend,
} from '@/composables/threadSends'
import { errorText, httpStatus, lost } from '@/utils/errorText'
import { keptIn, quoteOnScreen } from '@/utils/quoteLines'
import { sendDocument } from '@/composables/composerCommands'
import { useSendFormat } from '@/composables/sendFormat'

const SendDocumentDialog = defineAsyncComponent(
  () => import('@/components/Composer/SendDocumentDialog.vue'),
)
const PrintPreview = defineAsyncComponent(
  () => import('@/components/impresion/PrintPreview.vue'),
)

const props = defineProps({
  deal: { type: String, required: true },
  quotation: { type: String, required: true },
  // conversation phone (DealHeader row.mobile_no); backend falls back to the deal's
  to: { type: String, default: '' },
})
const emit = defineEmits(['close', 'changed'])

const API = 'doco_marketing.api.sales_docs.'
// Edits close together share the one summary read after them.
const SETTLE_MS = 800

// The quote as the server last answered; the edits still saving, in tap order.
const server = ref(null)
const ops = shallowRef([])
// line → why the server refused its edit (the line is back as it was)
const refusals = reactive({})
// Line writes that ended refused, or lost and not kept: a step tapped before one
// of them ended does not run on a quote the worker did not see.
let failedWrites = 0
const loading = ref(false)
const error = ref('')
// The document step running ('send', 'accept', 'submit'): its own button spins.
const acting = ref('')
const actionError = ref('')
const pageWanted = ref(false)
const pageOpen = ref(false)
const detail = computed(() => quoteOnScreen(server.value, ops.value))
const editable = computed(() => detail.value?.docstatus === 0)
// Emitir and «Cliente aceptó» end the draft: no line edit meanwhile.
const locked = computed(
  () => acting.value === 'submit' || acting.value === 'accept',
)
const writes = useTapWrites({
  settle: () => reloadSalesSummary(props.deal),
  settleMs: SETTLE_MS,
})
let gone = false
onBeforeUnmount(() => (gone = true))

let readId = 0
async function load({ quiet = false } = {}) {
  const id = ++readId
  const from = writes.readFrom()
  if (!quiet) {
    loading.value = true
    error.value = ''
  }
  try {
    const out = await getQuotationDetail(props.deal, props.quotation)
    // a read that a write overtook would paint the quote from before it
    if (id === readId && writes.isFresh(from)) server.value = out
    return out
  } catch (e) {
    if (!quiet && id === readId)
      error.value = e?.messages?.[0] || __('No se pudo cargar la cotización.')
    return null
  } finally {
    if (!quiet && id === readId) loading.value = false
  }
}
watch(
  () => props.quotation,
  () => {
    ops.value = []
    for (const row of Object.keys(refusals)) delete refusals[row]
    load()
  },
  { immediate: true },
)

// A read inside a write of the queue: what the server holds now, painted at once.
async function reread() {
  try {
    server.value = await getQuotationDetail(props.deal, props.quotation)
  } catch {
    // the quote stays as last answered; the next answer or read puts it right
  }
}

function money(v) {
  return formatMoney(v, detail.value?.currency || salesRollup.value?.currency)
}

const reasonOf = (e) => errorText(e, __('No se pudo completar la acción.'))

// The last line's removal deletes the draft; the summary read after the run drops its row.
function deleted() {
  toast.success(__('Cotización eliminada.'))
  emit('close')
}

// One line write in the queue: its answer replaces the quote on screen; a refusal
// brings the line back with the reason; a lost answer asks the quote itself first.
function queueLine(op, request) {
  ops.value = [...ops.value, op]
  delete refusals[op.row]
  return writes.run(async () => {
    try {
      const out = await request()
      if (out?.deleted) return deleted()
      server.value = out
      quoteTotalAnswered(props.deal, props.quotation, out.total)
      // an earlier write on this line that came back refused is behind this one
      delete refusals[op.row]
    } catch (e) {
      let reason = reasonOf(e)
      if (lost(e)) {
        reason = __('No connection')
        try {
          const now = await getQuotationDetail(props.deal, props.quotation)
          server.value = now
          if (keptIn(now, op)) return
        } catch (again) {
          // the last line's removal took the draft with it
          if (op.kind === 'remove' && httpStatus(again) === 404)
            return deleted()
        }
      }
      failedWrites++
      if (gone) toast.error(reason)
      else refusals[op.row] = reason
    } finally {
      ops.value = ops.value.filter((o) => o !== op)
    }
  })
}

function patchLine(l, field, input) {
  const value = Number(input.value)
  const valid =
    input.value !== '' &&
    Number.isFinite(value) &&
    (field === 'qty' ? value > 0 && value <= 999 : value >= 0 && value <= 100)
  if (!valid) {
    input.value = l[field]
    refusals[l.name] =
      field === 'qty'
        ? __('La cantidad debe ser mayor que cero y no superar 999.')
        : __('El descuento va de 0 a 100 %.')
    return
  }
  if (value === Number(l[field])) return
  return queueLine(
    { kind: 'patch', row: l.name, patch: { [field]: value } },
    () =>
      call(`${API}update_quotation_line`, {
        deal: props.deal,
        quotation: props.quotation,
        row_name: l.name,
        [field]: value,
      }),
  )
}
function dropLine(l) {
  return queueLine({ kind: 'remove', row: l.name }, () =>
    call(`${API}remove_quotation_line`, {
      deal: props.deal,
      quotation: props.quotation,
      row_name: l.name,
    }),
  )
}

// A document step: its button spins until the server answers, behind the line
// writes queued before it; it is never sent again on its own. When one of those
// writes did not save, the step does not go (`halted` takes back what it showed).
function step(kind, request, done, { halted, kept } = {}) {
  if (acting.value) return
  const seen = failedWrites
  acting.value = kind
  actionError.value = ''
  const say = (reason) => {
    if (gone) toast.error(reason)
    else actionError.value = reason
  }
  return writes.run(async () => {
    try {
      if (failedWrites !== seen) {
        halted?.()
        return say(HALTED[kind]())
      }
      await done(await request())
    } catch (e) {
      if (!lost(e)) return say(reasonOf(e))
      // what the server kept, if it kept anything
      await reread()
      if (kept?.()) return
      say(
        kind === 'send'
          ? __('No answer came back. Check the chat before sending it again.')
          : __('No connection'),
      )
    } finally {
      acting.value = ''
    }
  })
}
const HALTED = {
  send: () =>
    __('No se envió: una línea no se guardó. Revísala y vuelve a intentarlo.'),
  submit: () =>
    __('No se emitió: una línea no se guardó. Revísala y vuelve a intentarlo.'),
  accept: () =>
    __(
      'No se creó la orden: una línea no se guardó. Revísala y vuelve a intentarlo.',
    ),
}
function submit() {
  return step(
    'submit',
    () =>
      call(`${API}submit_quotation`, {
        deal: props.deal,
        quotation: props.quotation,
      }),
    (out) => {
      server.value = out
      issued()
    },
    // a lost answer: the quote read again says whether it went
    {
      kept: () => {
        if (server.value?.docstatus !== 1) return false
        issued()
        return true
      },
    },
  )
}
function issued() {
  toast.success(__('Cotización emitida.'))
  requestNextStep({ deal: props.deal, reason: 'quote' })
}
function accept() {
  // A draft is submitted and its order made in one write: submitted now means made.
  const draft = server.value?.docstatus === 0
  return step(
    'accept',
    () =>
      call(`${API}accept_quotation`, {
        deal: props.deal,
        quotation: props.quotation,
      }),
    async (out) => {
      toast.success(
        out.already_existed
          ? __('Ya existía la orden {0}.', [out.sales_order])
          : __('Orden de venta {0} creada (borrador).', [out.sales_order]),
      )
      await reread()
    },
    {
      kept: () => {
        if (!draft || server.value?.docstatus !== 1) return false
        toast.success(__('Orden de venta creada (borrador).'))
        return true
      },
    },
  )
}
function onPageSent() {
  onFirmaChanged()
  reloadSalesSummary(props.deal)
  requestNextStep({ deal: props.deal, reason: 'quote' })
}
// On WhatsApp the message goes into the deal's conversation: its bubble shows there at
// the tap, and only the worker sends it again. Another channel shows a toast instead.
function deliver(payload) {
  if (payload.channel !== 'whatsapp') return null
  return new Promise((resolve, reject) => {
    queueSends(
      conversationKey('CRM Deal', props.deal),
      [
        {
          message: payload.caption || '',
          to: payload.to,
          match: { message: payload.caption || '' },
        },
      ],
      async () => {
        let res
        try {
          res = await sendDocument(payload)
        } catch (e) {
          if (lost(e)) throw e
          reject(e)
          return [{ drop: true }]
        }
        resolve({ ...(res || {}), inThread: true })
        return [{ ok: true, serverId: res?.sent?.[0] || null }]
      },
    )
  })
}
function onFirmaChanged() {
  emit('changed')
  load({ quiet: true })
}
// The format its PDF goes out in; nothing to choose until the server names its own.
const usualFormat = computed(() => server.value?.print_format || '')
const sendFormat = useSendFormat(
  () => (usualFormat.value ? 'Quotation' : ''),
  usualFormat,
)
const previewWanted = ref(false)
const previewOpen = ref(false)
// The PDF goes into the deal's conversation: its bubble shows there at the tap
// («Enviando»), and only the worker sends it again.
function sendWhatsapp() {
  if (acting.value) return
  const onScreen = (total) =>
    __('Quote {0} · Total {1}', [props.quotation, money(total)])
  // The server's caption is the one its row in the chat carries, so a read of the
  // thread finds the bubble's row; while a line edit saves, the total on screen.
  const caption = () => server.value?.caption || onScreen(server.value?.total)
  let words = ops.value.length ? onScreen(detail.value?.total) : caption()
  const request = () =>
    call(`${API}send_quotation_whatsapp`, {
      deal: props.deal,
      quotation: props.quotation,
      to: props.to || undefined,
      print_format: sendFormat.format.value || undefined,
    })
  let answer
  const outcome = new Promise(
    (resolve, reject) => (answer = { resolve, reject }),
  )
  const [bubble] = queueSends(
    conversationKey('CRM Deal', props.deal),
    [
      {
        message: words,
        to: props.to || '',
        match: { message: words, attach: null },
        again: () => request().then(() => ({ ok: true })),
      },
    ],
    async () => [await outcome],
  )
  return step(
    'send',
    () => {
      // the line writes before the send have answered: the server's caption now
      const now = caption()
      if (now !== words) {
        words = now
        bubble.message = now
        updateSend(bubble, { match: { message: now, attach: null } })
      }
      return request().catch((e) => {
        // a refusal is the bubble's to say; a lost answer waits for a read of the thread
        if (lost(e)) answer.reject(e)
        else answer.resolve({ reason: reasonOf(e) })
        throw e
      })
    },
    () => {
      answer.resolve({ ok: true })
      toast.success(__('Cotización enviada a la conversación.'))
      requestNextStep({ deal: props.deal, reason: 'quote' })
    },
    { halted: () => answer.resolve({ drop: true }) },
  )
}
</script>
