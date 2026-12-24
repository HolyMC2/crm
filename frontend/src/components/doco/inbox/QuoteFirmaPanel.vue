<!--
  «Pedir firma» on a deal quote: the quote as the customer's own page (/f/<link>),
  where they review it, sign and accept it, and pay it when the shop turned
  «Cobro en línea» on. Accepting creates the same Sales Order draft as
  «Cliente aceptó». Engine: doco.firma; the quote's rules: doco.docoutils.quote_firma.
-->
<template>
  <div class="mt-2 rounded-5 border border-outline-gray-2 bg-surface-base p-2">
    <div class="flex items-center justify-between">
      <span class="text-[0.71875rem] font-semibold text-ink-gray-8">{{
        __('Página para firmar')
      }}</span>
      <button
        class="text-ink-gray-5 hover:text-ink-gray-9"
        :aria-label="__('Cerrar')"
        :title="__('Cerrar')"
        @click="$emit('close')"
      >
        ✕
      </button>
    </div>

    <p v-if="loading && !sheet" class="py-1.5 text-[0.6875rem] text-ink-gray-5">
      {{ __('Cargando…') }}
    </p>
    <p v-else-if="error" class="py-1.5 text-[0.6875rem] text-ink-red-7">
      {{ error }}
      <button class="ml-1 font-semibold underline" @click="load">
        {{ __('Reintentar') }}
      </button>
    </p>

    <template v-else-if="sheet">
      <!-- switched off: say why and offer the fix -->
      <div v-if="sheet.off" class="mt-1 text-[0.6875rem] text-ink-gray-6">
        <p>{{ sheet.off.message }}</p>
        <button
          v-if="sheet.off.actions?.includes('enable')"
          class="press mt-1.5 inline-grid place-items-center rounded-6 px-2.5 py-1.5 text-[0.71875rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
          :disabled="!!acting && acting !== 'enable'"
          :aria-disabled="acting === 'enable' ? 'true' : undefined"
          :aria-busy="acting === 'enable' ? 'true' : undefined"
          @click="enable"
        >
          <span
            class="col-start-1 row-start-1"
            :class="{ 'opacity-0': acting === 'enable' }"
            >{{ __('Encender aceptación en línea') }}</span
          >
          <span
            v-if="acting === 'enable'"
            class="lucide-loader-circle col-start-1 row-start-1 size-3.5 animate-spin"
            aria-hidden="true"
          />
        </button>
      </div>

      <p
        v-else-if="sheet.problems?.length && !request"
        class="mt-1 text-[0.6875rem] text-ink-gray-6"
      >
        {{ sheet.problems[0].message }}
      </p>

      <template v-else>
        <p v-if="request" class="mt-1 text-[0.6875rem] text-ink-gray-7">
          {{ firmaLine(request) }}
        </p>
        <p
          v-if="paymentText"
          class="mt-0.5 text-[0.6875rem] font-semibold"
          :class="
            sheet.payment?.state === 'paid'
              ? 'text-ink-green-7'
              : 'text-ink-gray-7'
          "
        >
          {{ paymentText }}
        </p>
        <p v-if="!request" class="mt-1 text-[0.6875rem] text-ink-gray-6">
          {{
            sheet.payment_enabled
              ? __(
                  'El cliente revisa la cotización, la firma y la paga desde su teléfono. Al aceptar se crea la orden de venta.',
                )
              : __(
                  'El cliente revisa la cotización y la acepta con su firma desde su teléfono. Al aceptar se crea la orden de venta.',
                )
          }}
        </p>
        <p
          v-if="sheet.problems?.length && request"
          class="mt-1 text-[0.6875rem] text-ink-gray-5"
        >
          {{ sheet.problems[0].message }}
        </p>

        <!-- A step's button keeps its width and its full ink while it works: its
             label stays in the cell, hidden, under «Enviando…» or the spinner. -->
        <div class="mt-1.5 flex flex-wrap gap-1.5">
          <button
            v-if="canSend"
            class="press inline-grid place-items-center rounded-6 px-2.5 py-1.5 text-[0.71875rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
            :disabled="acting === 'cancel'"
            :aria-disabled="acting === 'send' ? 'true' : undefined"
            :aria-busy="acting === 'send' ? 'true' : undefined"
            data-firma-send
            @click="sendToChat"
          >
            <span
              class="col-start-1 row-start-1"
              :class="{ invisible: acting === 'send' }"
              >{{
                open
                  ? __('Enviar el enlace al chat')
                  : __('Crear enlace y enviarlo al chat')
              }}</span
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
            v-if="canSend"
            class="press inline-grid place-items-center rounded-6 border border-outline-gray-2 px-2.5 py-1.5 text-[0.71875rem] font-semibold text-ink-gray-8 disabled:opacity-50"
            :disabled="acting === 'cancel'"
            :aria-disabled="acting === 'copy' ? 'true' : undefined"
            :aria-busy="acting === 'copy' ? 'true' : undefined"
            data-firma-copy
            @click="copyLink"
          >
            <span
              class="col-start-1 row-start-1"
              :class="{ 'opacity-0': acting === 'copy' }"
              >{{ __('Copiar enlace') }}</span
            >
            <span
              v-if="acting === 'copy'"
              class="lucide-loader-circle col-start-1 row-start-1 size-3.5 animate-spin"
              aria-hidden="true"
            />
          </button>
          <a
            v-if="sheet.share?.url"
            class="press rounded-6 border border-outline-gray-2 px-2.5 py-1.5 text-[0.71875rem] font-semibold text-ink-gray-8"
            :href="sheet.share.url"
            target="_blank"
            rel="noopener noreferrer"
            >{{ __('Ver la página') }}</a
          >
          <button
            v-if="open"
            class="press rounded-6 px-2.5 py-1.5 text-[0.71875rem] text-ink-red-7 disabled:opacity-50"
            :disabled="!!acting"
            data-firma-cancel
            @click="cancel"
          >
            {{ __('Cancelar enlace') }}
          </button>
        </div>
      </template>
      <p
        v-if="refusal"
        role="alert"
        class="mt-1.5 text-[0.6875rem] text-ink-red-7"
        data-firma-reason
      >
        {{ refusal }}
      </p>
    </template>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import { formatMoney } from '@/composables/crmFormat'
import {
  cancelQuoteFirma,
  enableQuoteFirma,
  getQuoteFirma,
  newRequestKey,
  reloadSalesSummary,
  requestQuoteFirma,
  sendQuoteFirmaText,
} from '@/composables/salesDocs'
import { useTapWrites } from '@/composables/useTapWrites'
import { conversationKey, queueSends } from '@/composables/threadSends'
import { errorText, lost } from '@/utils/errorText'
import { firmaLine, paymentLine } from '@/utils/quoteFirma'

const props = defineProps({
  deal: { type: String, required: true },
  quotation: { type: String, required: true },
  // the conversation's phone (QuoteEditor `to`); the backend proves it is the deal's
  to: { type: String, default: '' },
})
const emit = defineEmits(['close', 'changed'])

const sheet = ref(null)
const loading = ref(false)
const error = ref('')
// The step whose button spins ('send', 'copy', 'cancel', 'enable'); the others stay.
const acting = ref('')
// Why the last step was refused, under the buttons.
const refusal = ref('')
// One key per «Crear enlace» intent: a lost response replays the same request.
let requestKey = newRequestKey()
// Panel writes one after another; a new link is read once more after its run.
const writes = useTapWrites({
  settle: () => load({ quiet: true }),
  settleMs: 0,
})
let gone = false
onBeforeUnmount(() => (gone = true))

const request = computed(() => sheet.value?.request || null)
const open = computed(() => request.value?.state === 'Pendiente')
const canSend = computed(
  () =>
    sheet.value?.can_ask &&
    !sheet.value?.off &&
    (open.value || !sheet.value?.problems?.length),
)
const paymentText = computed(() =>
  paymentLine(sheet.value?.payment, (n) =>
    formatMoney(n, sheet.value?.payment?.currency || sheet.value?.currency),
  ),
)

function message(e, fallback) {
  return errorText(e, fallback)
}
function refuse(reason) {
  if (gone) toast.error(reason)
  else refusal.value = reason
}

let readId = 0
async function load({ quiet = false } = {}) {
  const id = ++readId
  const from = writes.readFrom()
  if (!quiet) loading.value = true
  try {
    const out = await getQuoteFirma(props.deal, props.quotation)
    if (id === readId && writes.isFresh(from)) {
      sheet.value = out
      error.value = ''
    }
  } catch (e) {
    if (!quiet && id === readId)
      error.value = message(
        e,
        __('No se pudo cargar la firma de la cotización.'),
      )
  } finally {
    if (!quiet && id === readId) loading.value = false
  }
}
watch(
  () => props.quotation,
  () => load(),
  { immediate: true },
)

// A read inside a write of the queue: the server's sheet, painted at once.
async function reread() {
  try {
    sheet.value = await getQuoteFirma(props.deal, props.quotation)
  } catch {
    // the panel stays as last answered; the read after the run tries again
  }
}

// The open link, or a new one for the quote as it is now (shown in the panel at once).
async function link() {
  if (open.value && sheet.value?.share) return sheet.value.share
  const out = await requestQuoteFirma(
    props.deal,
    props.quotation,
    requestKey,
    sheet.value?.stamp,
  )
  if (!out?.ok) {
    await reread()
    // the server answered: a refusal in its words, never a lost connection
    throw Object.assign(
      new Error(out?.refusal?.message || __('No se pudo crear el enlace.')),
      { status: 409 },
    )
  }
  requestKey = newRequestKey()
  sheet.value = {
    ...sheet.value,
    request: { ...out.request, state: 'Pendiente' },
    share: out.share,
  }
  emit('changed')
  return out.share
}

// The message goes into the deal's conversation: its bubble shows there as soon
// as the link is known, and only the worker sends it again.
function sendToChat() {
  if (acting.value === 'send') return
  acting.value = 'send'
  refusal.value = ''
  return writes.run(
    async () => {
      let sending = false
      try {
        const share = await link()
        sending = true
        const send = () =>
          sendQuoteFirmaText(props.deal, share.text, props.to).then(() => ({
            ok: true,
          }))
        let answer
        const outcome = new Promise(
          (resolve, reject) => (answer = { resolve, reject }),
        )
        queueSends(
          conversationKey('CRM Deal', props.deal),
          [
            {
              message: share.text,
              to: props.to || '',
              match: { message: share.text, attach: null },
              again: send,
            },
          ],
          async () => [await outcome],
        )
        try {
          answer.resolve(await send())
        } catch (e) {
          // a refusal is the bubble's to say; a lost answer waits for a read of the thread
          if (lost(e)) answer.reject(e)
          else answer.resolve({ reason: message(e, '') })
          throw e
        }
        toast.success(__('Enlace enviado al chat.'))
        reloadSalesSummary(props.deal)
      } catch (e) {
        refuse(
          !lost(e)
            ? message(e, __('No se pudo enviar el enlace.'))
            : sending
              ? __(
                  'No answer came back. Check the chat before sending it again.',
                )
              : __('No connection'),
        )
      } finally {
        acting.value = ''
      }
    },
    { settle: false },
  )
}

function copied(text) {
  return navigator.clipboard.writeText(text).then(() => {
    toast.success(__('Enlace copiado.'))
  })
}

// An open link is in the panel's read: copied at the tap. Without one, the link
// is made first (its button spins) and copied when it arrives.
function copyLink() {
  refusal.value = ''
  if (open.value && sheet.value?.share) {
    return copied(sheet.value.share.text).catch(() =>
      refuse(__('No se pudo copiar el enlace.')),
    )
  }
  if (acting.value === 'copy') return
  acting.value = 'copy'
  const made = writes.run(link)
  const text = made.then((share) => share.text)
  // a clipboard item takes the text still to come inside the tap (Safari asks for it)
  const write =
    globalThis.ClipboardItem && navigator.clipboard.write
      ? navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': text.then(
              (words) => new Blob([words], { type: 'text/plain' }),
            ),
          }),
        ])
      : text.then((words) => navigator.clipboard.writeText(words))
  return write
    .then(() => toast.success(__('Enlace copiado.')))
    .catch(async (e) => {
      const cause = await made.then(
        () => e,
        (refused) => refused,
      )
      refuse(message(cause, __('No se pudo copiar el enlace.')))
    })
    .finally(() => (acting.value = ''))
}

// The link stops at the tap; the server's sheet replaces this one, or the link
// comes back with the reason.
function cancel() {
  if (acting.value) return
  const before = sheet.value
  const name = request.value.name
  refusal.value = ''
  sheet.value = {
    ...before,
    request: { ...before.request, state: 'Cancelada' },
    share: null,
  }
  acting.value = 'cancel'
  return writes.run(
    async () => {
      try {
        sheet.value = await cancelQuoteFirma(props.deal, props.quotation, name)
        emit('changed')
      } catch (e) {
        if (lost(e)) {
          // the server may have cancelled it: its own sheet says
          const now = await getQuoteFirma(props.deal, props.quotation).catch(
            () => null,
          )
          sheet.value = now || before
          if (now && now.request?.state !== 'Pendiente') return
          refuse(__('No connection'))
          return
        }
        sheet.value = before
        refuse(message(e, __('No se pudo cancelar el enlace.')))
      } finally {
        acting.value = ''
      }
    },
    { settle: false },
  )
}

function enable() {
  if (acting.value) return
  acting.value = 'enable'
  refusal.value = ''
  return writes.run(
    async () => {
      try {
        sheet.value = await enableQuoteFirma(props.deal, props.quotation)
        toast.success(__('Aceptación en línea encendida.'))
      } catch (e) {
        refuse(message(e, __('No se pudo encender.')))
      } finally {
        acting.value = ''
      }
    },
    { settle: false },
  )
}
</script>
