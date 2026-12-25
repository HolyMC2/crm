<!--
  «Enviar documento»: send a deal's Cotización / Orden de venta / Orden de
  reparación / Adeudo on WhatsApp, Email or another chat channel through
  doco_marketing.api.composer.send_document. Document, channel and recipient
  come preselected; the caption is prefilled from preview_document_message and
  stays editable. A quote goes out as its own page to sign and pay (PageToSign)
  or as its PDF; the page leads where the shop has it on. Recipient, subject and caption are remembered on success.
  Ctrl/⌘+Enter sends. Emits `sent` so the parent reloads its thread.
-->
<template>
  <Dialog v-model="show" :title="__('Enviar documento')" size="2xl">
    <template #default>
      <div
        class="space-y-4"
        @keydown.ctrl.enter.prevent.stop="submit"
        @keydown.meta.enter.prevent.stop="submit"
      >
        <div
          v-if="loadingCatalog && !cat"
          class="py-6 text-center text-sm text-ink-gray-5"
        >
          {{ __('Cargando documentos…') }}
        </div>
        <div
          v-else-if="!cat"
          class="rounded-5 bg-surface-amber-1 p-3 text-sm text-ink-amber-9"
        >
          {{
            __(
              'No se pudieron cargar los documentos de este trato. Intenta de nuevo en un momento.',
            )
          }}
        </div>
        <template v-else>
          <!-- document kind -->
          <div
            role="group"
            :aria-label="__('Documento')"
            class="flex flex-wrap gap-x-2"
          >
            <button
              v-for="c in docCommands"
              :key="c.key"
              type="button"
              class="disabled:cursor-not-allowed disabled:opacity-50"
              :class="chipClass(dt === c.doctype)"
              :aria-pressed="String(dt === c.doctype)"
              :disabled="c.available === false"
              :title="c.available === false ? c.reason : ''"
              @click="selectDoctype(c.doctype)"
            >
              {{ c.label || c.doctype }}
            </button>
          </div>

          <!-- documents, newest first -->
          <div
            v-if="!docs.length"
            class="rounded-6 bg-surface-gray-2 p-3 text-sm text-ink-gray-6"
          >
            {{
              currentReason || __('No hay documentos de este tipo en el trato.')
            }}
          </div>
          <div
            v-else
            role="radiogroup"
            :aria-label="__('Documento')"
            class="flex max-h-48 flex-col gap-0.5 overflow-y-auto rounded-6"
          >
            <label
              v-for="d in docs"
              :key="d.name"
              class="state-layer flex cursor-pointer items-start gap-3 px-3 py-2.5 text-sm focus-within:ring-2 focus-within:ring-inset focus-within:ring-[var(--muelle-accent)]"
              :class="
                docname === d.name
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : 'bg-surface-gray-2'
              "
            >
              <input
                v-model="docname"
                type="radio"
                class="sr-only"
                :value="d.name"
              />
              <span class="min-w-0 flex-1">
                <span class="flex items-baseline gap-2">
                  <span class="min-w-0 truncate font-semibold">{{
                    d.title || d.name
                  }}</span>
                  <span
                    v-if="d.total_label"
                    class="num ml-auto flex-none font-semibold"
                    >{{ d.total_label }}</span
                  >
                </span>
                <span class="block text-xs">
                  {{
                    [
                      d.title && d.title !== d.name && d.name,
                      d.status && __(d.status),
                      formatDate(d.date, { relative: false }),
                    ]
                      .filter(Boolean)
                      .join(', ')
                  }}
                </span>
                <span
                  v-for="inv in d.invoices || []"
                  :key="inv.name"
                  class="block text-xs"
                >
                  {{ inv.name }}, {{ inv.outstanding_label
                  }}<template v-if="inv.due_date"
                    >, {{ __('vence {0}', [inv.due_date]) }}</template
                  >
                </span>
              </span>
            </label>
          </div>

          <!-- a quote: its own page, or the PDF -->
          <div
            v-if="hasPage"
            role="group"
            :aria-label="__('Cómo se manda')"
            class="flex flex-wrap gap-x-2"
          >
            <button
              v-for="m in modes"
              :key="m.value"
              type="button"
              :class="chipClass(m.value === mode)"
              :aria-pressed="String(m.value === mode)"
              :data-modo="m.value"
              @click="picked = m.value"
            >
              {{ m.label }}
            </button>
          </div>
          <PageToSign v-if="asPage" :page="page" />

          <!-- what the customer receives, in the format it goes out in -->
          <SendFormat
            v-if="docname && !asPage && !deciding && preview?.print_format"
            v-model:format="printFormat"
            :doctype="dt"
            :name="docname"
            :usual="preview.print_format"
          />

          <!-- channel -->
          <div>
            <div
              role="group"
              :aria-label="__('Canal')"
              class="flex flex-wrap gap-x-2"
            >
              <button
                v-for="c in channels"
                :key="c.value"
                type="button"
                class="disabled:cursor-not-allowed disabled:opacity-50"
                :class="chipClass(ch === c.value)"
                :aria-pressed="String(ch === c.value)"
                :disabled="c.available === false"
                :title="c.available === false ? c.reason : ''"
                @click="selectChannel(c.value)"
              >
                {{ c.label || c.value }}
              </button>
            </div>
            <p
              v-for="reason in unavailableChannelReasons"
              :key="reason"
              class="text-xs text-ink-gray-6"
            >
              {{ reason }}
            </p>
          </div>

          <!-- recipient / subject -->
          <div v-if="needsRecipient" class="space-y-1">
            <label class="text-xs font-medium text-ink-gray-6">{{
              __('Para')
            }}</label>
            <MemoryInput
              v-model="to"
              :scope="`${ch}.to`"
              :context="referenceName"
              :suggestions="channelRecipients"
              :static-label="__('Trato')"
              :type="ch === 'email' ? 'email' : 'text'"
              :placeholder="
                ch === 'email' ? __('correo@cliente.com') : __('Número')
              "
              :aria-label="__('Para')"
            />
          </div>
          <div v-if="ch === 'email'" class="space-y-1">
            <label class="text-xs font-medium text-ink-gray-6">{{
              __('Asunto')
            }}</label>
            <MemoryInput
              v-model="subject"
              scope="email.subject"
              :context="referenceName"
              :suggestions="preview?.subject ? [preview.subject] : []"
              :aria-label="__('Asunto')"
            />
          </div>

          <!-- caption -->
          <div class="space-y-1">
            <div class="flex items-center">
              <label
                :for="captionId"
                class="text-xs font-medium text-ink-gray-6"
                >{{
                  ch === 'email' ? __('Mensaje') : __('Texto del mensaje')
                }}</label
              >
              <button
                type="button"
                class="press ml-auto min-h-9 rounded-full px-2 text-xs font-medium text-ink-gray-8 disabled:opacity-50"
                :disabled="previewLoading || !docname"
                @click="loadPreview({ fresh: true, overwrite: true })"
              >
                {{ previewLoading ? __('Generando…') : __('Volver a generar') }}
              </button>
            </div>
            <textarea
              :id="captionId"
              v-model="caption"
              rows="4"
              class="ui-focus w-full rounded-6 border-0 bg-surface-gray-3 px-4 py-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-0"
              :placeholder="__('Mensaje que acompaña al documento')"
              @input="captionDirty = true"
            />
            <div
              v-if="preview?.attachment && preview.attachment.kind !== 'none'"
              class="flex items-center gap-1.5 text-xs text-ink-gray-6"
            >
              <span
                class="size-3.5 flex-none"
                :class="
                  preview.attachment.kind === 'pdf'
                    ? 'lucide-paperclip'
                    : 'lucide-link'
                "
                aria-hidden="true"
              />
              {{ preview.attachment.label }}
              <a
                v-if="preview.link_url"
                :href="preview.link_url"
                target="_blank"
                rel="noopener"
                class="font-medium text-ink-gray-8 underline"
                >{{ __('Ver') }}</a
              >
            </div>
          </div>

          <!-- warnings -->
          <div
            v-if="windowClosed"
            class="rounded-6 bg-surface-amber-2 px-3 py-2.5 text-sm leading-snug text-ink-amber-9"
          >
            <span class="font-semibold">{{
              __('Ventana de 24h de WhatsApp cerrada.')
            }}</span>
            {{
              __(
                'Meta solo entrega plantillas aprobadas fuera de la ventana. Envía por otro canal o manda una plantilla desde la conversación.',
              )
            }}
          </div>
          <p
            v-for="(w, i) in otherWarnings"
            :key="i"
            class="text-sm text-ink-amber-9"
          >
            {{ w }}
          </p>
        </template>
      </div>
    </template>
    <template #actions>
      <!-- the send came back refused: why, over the button that tries again -->
      <p
        v-if="refusal"
        ref="refusalLine"
        class="mb-3 text-sm text-ink-gray-7"
        role="alert"
        data-testid="document-refused"
      >
        <!-- a lost answer may have gone out: no «No se envió.» for it -->
        <span v-if="!refusalLost" class="font-semibold text-ink-red-7">{{
          __('Not sent.')
        }}</span>
        {{ refusal }}
      </p>
      <div class="flex items-center justify-end gap-2">
        <span class="mr-auto hidden text-xs text-ink-gray-4 sm:inline">{{
          __('Ctrl/⌘+Enter para enviar')
        }}</span>
        <Button :label="__('Cancelar')" @click="show = false" />
        <Button
          variant="solid"
          :label="__('Enviar')"
          :disabled="!canSend"
          @click="submit"
        />
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import {
  ref,
  computed,
  watch,
  onBeforeUnmount,
  defineAsyncComponent,
} from 'vue'
import { Dialog, Button, toast } from 'frappe-ui'
import { chipClass } from '@/components/ui'
import MemoryInput from '@/components/Composer/MemoryInput.vue'
import { remember } from '@/composables/fieldMemory'
import { newRequestKey, usePageToSign } from '@/composables/pageToSign'
import { lost as answerLost } from '@/composables/threadSends'
import { formatDate } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  fetchCatalog,
  previewDocument,
  sendDocument,
  sortDocuments,
} from '@/composables/composerCommands'

const SendFormat = defineAsyncComponent(
  () => import('@/components/impresion/SendFormat.vue'),
)
const PageToSign = defineAsyncComponent(() => import('./PageToSign.vue'))

const props = defineProps({
  referenceDoctype: { type: String, required: true },
  referenceName: { type: String, required: true },
  doctype: { type: String, default: '' },
  /** The document it opens on; the newest one without it. */
  openOn: { type: String, default: '' },
  /** 'page' opens a quote on its page to sign, whatever the shop's default is. */
  openAs: { type: String, default: '' },
  /** The number the conversation is with, when the record has several. */
  recipient: { type: String, default: '' },
  channel: { type: String, default: 'whatsapp' },
  catalog: { type: Object, default: null },
  // The composer's way to send (WhatsAppBox: a bubble in the thread at the tap): a
  // promise whose answer carries `inThread`, or null when no bubble will show it.
  send: { type: Function, default: null },
})
const emit = defineEmits(['sent', 'changed'])
const show = defineModel({ type: Boolean, default: false })

const captionId = `sd-caption-${Math.random().toString(36).slice(2, 8)}`
const loadedCatalog = ref(null)
const loadingCatalog = ref(false)
const cat = computed(() => props.catalog || loadedCatalog.value)

const dt = ref('')
const docname = ref('')
const ch = ref('')
const to = ref('')
const subject = ref('')
const caption = ref('')
const captionDirty = ref(false)
const preview = ref(null)
// what the PDF goes out in; '' leaves the choice to the server
const printFormat = ref('')
const previewLoading = ref(false)
const refusal = ref('')
const refusalLost = ref(false)

const docCommands = computed(() =>
  (cat.value?.commands || []).filter((c) => c.kind === 'document'),
)
const currentReason = computed(
  () => docCommands.value.find((c) => c.doctype === dt.value)?.reason || '',
)
const docs = computed(() => sortDocuments(cat.value?.documents?.[dt.value]))

// A quote's own page to sign (and pay): the way it goes out where the shop has it on.
const picked = ref('')
const pageOf = computed(() =>
  show.value &&
  props.referenceDoctype === 'CRM Deal' &&
  dt.value === 'Quotation'
    ? docname.value
    : '',
)
const page = usePageToSign(
  () => props.referenceName,
  pageOf,
  () => emit('changed'),
)
// a signed quote has nothing left to send as a page, but its state is still told here
const hasPage = computed(() => !!pageOf.value && !!page.sheet.value?.available)
const mode = computed(() => {
  if (!hasPage.value) return 'pdf'
  if (picked.value) return picked.value
  return page.canSend.value ? 'page' : 'pdf'
})
const asPage = computed(() => mode.value === 'page')
// until the shop answers whether the page is on, neither way is drawn
const deciding = computed(() => !!pageOf.value && page.loading.value)
const modes = computed(() => [
  {
    value: 'page',
    label: page.pays.value
      ? __('Página para firmar y pagar')
      : __('Página para firmar'),
  },
  { value: 'pdf', label: 'PDF' },
])
let requestKey = newRequestKey()

const channels = computed(() => {
  const list = cat.value?.channels
  if (Array.isArray(list) && list.length) return list
  return [{ value: props.channel, label: props.channel, available: true }]
})
const channelObj = computed(
  () => channels.value.find((c) => c.value === ch.value) || null,
)
const unavailableChannelReasons = computed(() =>
  channels.value
    .filter((c) => c.available === false && c.reason)
    .map((c) => `${c.label || c.value}: ${c.reason}`),
)
const channelRecipients = computed(() => [
  ...new Set([
    ...(channelObj.value?.recipients || []),
    ...(preview.value?.recipients || []),
  ]),
])
const needsRecipient = computed(
  () =>
    ['whatsapp', 'email'].includes(ch.value) ||
    channelRecipients.value.length > 0,
)
const windowClosed = computed(
  () =>
    ch.value === 'whatsapp' &&
    (preview.value?.window_open === false ||
      channelObj.value?.window_open === false),
)
// The closed-window warning has its own banner; list the rest.
const otherWarnings = computed(() =>
  (preview.value?.warnings || []).filter(
    (w) => !(windowClosed.value && /24\s*h/i.test(w)),
  ),
)
const canSend = computed(
  () =>
    !!cat.value &&
    !!docname.value &&
    !!ch.value &&
    !deciding.value &&
    (!asPage.value || page.canSend.value) &&
    channelObj.value?.available !== false &&
    !windowClosed.value &&
    (!needsRecipient.value || !!to.value.trim()),
)

function firstAvailableDoctype() {
  const wanted = docCommands.value.find(
    (c) => c.doctype === props.doctype && c.available !== false,
  )
  if (wanted) return wanted.doctype
  if (props.doctype) return props.doctype
  return docCommands.value.find((c) => c.available !== false)?.doctype || ''
}
function firstAvailableChannel() {
  const wanted = channels.value.find(
    (c) => c.value === props.channel && c.available !== false,
  )
  return (
    (wanted || channels.value.find((c) => c.available !== false))?.value ||
    props.channel
  )
}

function selectDoctype(value) {
  // the last kind's format is not this one's
  if (value !== dt.value) preview.value = null
  dt.value = value
  docname.value = docs.value[0]?.name || ''
}
function selectChannel(value) {
  ch.value = value
  to.value = channelObj.value?.recipients?.[0] || ''
}

let timer = null
let seq = 0
function loadPreview({ fresh = false, overwrite = false } = {}) {
  clearTimeout(timer)
  if (!docname.value || !ch.value) {
    preview.value = null
    return
  }
  if (deciding.value) return
  const mine = ++seq
  previewLoading.value = true
  timer = setTimeout(
    async () => {
      const r = await previewDocument(
        {
          referenceDoctype: props.referenceDoctype,
          referenceName: props.referenceName,
          doctype: dt.value,
          docname: docname.value,
          channel: ch.value,
          asPage: asPage.value,
        },
        { fresh },
      )
      if (mine !== seq) return
      previewLoading.value = false
      preview.value = r
      if (!r) return
      if (overwrite || !captionDirty.value) {
        caption.value = r.caption || ''
        captionDirty.value = false
      }
      if (ch.value === 'email' && (overwrite || !subject.value))
        subject.value = r.subject || ''
      if (!to.value && r.recipients?.length) to.value = r.recipients[0]
    },
    fresh ? 0 : 200,
  )
}

async function init() {
  preview.value = null
  caption.value = ''
  captionDirty.value = false
  subject.value = ''
  if (!cat.value) {
    loadingCatalog.value = true
    loadedCatalog.value = await fetchCatalog(
      props.referenceDoctype,
      props.referenceName,
      props.channel,
    )
    loadingCatalog.value = false
  }
  picked.value = props.openAs
  requestKey = newRequestKey()
  dt.value = firstAvailableDoctype()
  docname.value =
    (props.openOn && docs.value.some((d) => d.name === props.openOn)
      ? props.openOn
      : docs.value[0]?.name) || ''
  ch.value = firstAvailableChannel()
  to.value = props.recipient || channelObj.value?.recipients?.[0] || ''
  loadPreview()
}

// A refused send opens the dialog again as it was, with why.
let reopening = false
let gone = false
onBeforeUnmount(() => {
  gone = true
  // a preview still waiting out its 200 ms reads nothing once the dialog is gone
  clearTimeout(timer)
})
// the reason and its buttons in view on a short screen, where the dialog opens at its top
const refusalLine = ref(null)
watch(
  refusalLine,
  (el) => el && scrollWithin(el.nextElementSibling || el, { block: 'nearest' }),
)

watch(
  show,
  (open) => {
    if (!open) return
    if (reopening) {
      reopening = false
      return
    }
    refusal.value = ''
    init()
  },
  { immediate: true },
)
watch([docname, ch, asPage, deciding], ([, , now], [, , before]) => {
  // the page and the PDF go with different words
  if (show.value)
    loadPreview({ overwrite: now !== before && !captionDirty.value })
})

// The dialog closes at the tap; the thread's bubble or a loading toast shows the
// document going, and a refusal opens the dialog again with why.
async function submit() {
  if (!canSend.value) return
  const payload = {
    referenceDoctype: props.referenceDoctype,
    referenceName: props.referenceName,
    doctype: dt.value,
    docname: docname.value,
    channel: ch.value,
    to: needsRecipient.value ? to.value.trim() : '',
    caption: caption.value,
    subject: ch.value === 'email' ? subject.value.trim() : '',
    // only while the server says the document has a format to choose
    printFormat:
      !asPage.value && preview.value?.print_format ? printFormat.value : '',
    ...(asPage.value
      ? {
          asPage: true,
          requestId: requestKey,
          stamp: page.sheet.value?.stamp || '',
        }
      : {}),
  }
  const memory = [
    {
      scope: `${payload.channel}.to`,
      value: payload.to,
      context: props.referenceName,
    },
    ...(payload.channel === 'email'
      ? [
          {
            scope: 'email.subject',
            value: payload.subject,
            context: props.referenceName,
          },
        ]
      : []),
    // Only a caption the operator wrote is worth remembering.
    ...(captionDirty.value
      ? [
          {
            scope: `caption.${payload.doctype}`,
            value: payload.caption,
            context: props.referenceName,
          },
        ]
      : []),
  ]
  refusal.value = ''
  show.value = false
  // the composer's bubble carries the send (props.send answers null when none will);
  // otherwise a toast says it is going until the server answers
  const thread = props.send?.(payload) || null
  const going = thread ? null : toast.loading(__('Enviando documento…'))
  try {
    const res = await (thread || sendDocument(payload))
    if (going !== null) toast.success(__('Documento enviado'), { id: going })
    else if (!res?.inThread) toast.success(__('Documento enviado'))
    remember(memory)
    emit('sent', { ...(res || {}), channel: payload.channel })
  } catch (e) {
    if (going !== null) toast.dismiss(going)
    // no answer: it may have gone out, so it is never offered again as unsent
    const lostAnswer = answerLost(e)
    const reason = lostAnswer
      ? __(
          'Sin respuesta del servidor: revisa si llegó antes de enviarlo otra vez.',
        )
      : errorText(e, __('No se pudo enviar el documento'))
    if (gone || show.value) return toast.error(reason)
    refusal.value = reason
    refusalLost.value = lostAnswer
    reopening = true
    show.value = true
  }
}
</script>
