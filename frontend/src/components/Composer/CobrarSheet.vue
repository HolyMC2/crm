<!--
  «Cobrar»: what this deal's customer owes, how they can pay it, and the message with
  it. Only the ways the shop has working are offered; the amount, the account and the
  reference are the server's (doco.docoutils.cobro) and show locked under the words.
-->
<template>
  <BottomSheet v-model:open="open" :title="__('Cobrar')">
    <div class="space-y-4" data-testid="cobrar">
      <div v-if="loading" class="space-y-2" aria-busy="true">
        <span v-for="i in 3" :key="i" class="skel block h-14 rounded-6" />
      </div>
      <p
        v-else-if="problem"
        class="rounded-6 bg-surface-gray-2 px-4 py-3 text-sm text-ink-gray-8"
        role="alert"
      >
        {{ problem }}
      </p>
      <EmptyState
        v-else-if="!owed.length"
        icon="lucide-circle-check"
        :title="__('No debe nada')"
      />
      <template v-else>
        <div
          role="radiogroup"
          :aria-label="__('Qué le cobras')"
          class="flex max-h-56 flex-col gap-0.5 overflow-y-auto rounded-6"
        >
          <button
            v-for="d in owed"
            :key="d.name"
            type="button"
            role="radio"
            class="state-layer flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left text-sm"
            :class="
              picked === d
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'bg-surface-gray-2 text-ink-gray-9'
            "
            :aria-checked="String(picked === d)"
            :data-documento="d.name"
            @click="pick(d)"
          >
            <span class="min-w-0 flex-1">
              <span class="block font-semibold">{{ d.etiqueta }}</span>
              <span v-if="under(d)" class="block text-xs">{{ under(d) }}</span>
            </span>
            <span class="num flex-none font-semibold">{{ d.monto_texto }}</span>
          </button>
        </div>

        <!-- a quote nobody accepted yet: its page is the way to get paid -->
        <div
          v-if="picked?.estado === 'unsigned'"
          class="flex flex-wrap items-center gap-3 rounded-6 bg-surface-gray-2 px-4 py-3"
          data-testid="cobrar-sin-firma"
        >
          <p class="min-w-0 flex-1 basis-52 text-sm text-ink-gray-8">
            {{ __('El cliente todavía no la acepta.') }}
          </p>
          <Button
            :label="__('Mandar su página')"
            @click="toPage(picked.name)"
          />
        </div>
        <p
          v-else-if="picked?.estado === 'billed'"
          class="rounded-6 bg-surface-gray-2 px-4 py-3 text-sm text-ink-gray-8"
        >
          {{ picked.motivo }}
        </p>

        <template v-else>
          <div v-if="waysLoading && !ways" class="flex gap-2">
            <span v-for="i in 2" :key="i" class="skel h-14 flex-1 rounded-6" />
          </div>
          <template v-else-if="ways">
            <div
              v-if="ways.formas.length"
              role="radiogroup"
              :aria-label="__('Cómo te paga')"
              class="grid grid-cols-2 gap-2 large-text:grid-cols-1 max-[340px]:grid-cols-1"
            >
              <button
                v-for="f in ways.formas"
                :key="f.forma"
                type="button"
                role="radio"
                class="press flex min-h-16 flex-col items-start justify-center gap-0.5 rounded-7 px-4 py-2 text-left disabled:opacity-60"
                :class="
                  way === f.forma
                    ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                    : 'bg-surface-gray-2 text-ink-gray-9'
                "
                :aria-checked="String(way === f.forma)"
                :disabled="f.estado === 'unavailable'"
                :data-forma="f.forma"
                @click="takeWay(f.forma)"
              >
                <span class="flex items-center gap-2 text-sm font-semibold">
                  <span
                    :class="[ICONS[f.forma], 'size-4.5 flex-none']"
                    aria-hidden="true"
                  />
                  {{ f.etiqueta }}
                </span>
                <span class="text-xs">{{ f.motivo || f.detalle }}</span>
              </button>
            </div>
            <p
              v-else
              class="rounded-6 bg-surface-gray-2 px-4 py-3 text-sm text-ink-gray-8"
              data-testid="cobrar-sin-formas"
            >
              {{ nobody }}
            </p>

            <!-- what is missing, only to who can set it up -->
            <ul v-if="ways.faltan.length" class="space-y-1">
              <li
                v-for="f in ways.faltan"
                :key="f.forma"
                class="flex items-center gap-2 text-sm text-ink-gray-7"
                :data-falta="f.forma"
              >
                <span class="min-w-0 flex-1">
                  <span class="font-medium text-ink-gray-8">{{
                    f.etiqueta
                  }}</span
                  >, {{ f.motivo }}
                </span>
                <Button
                  variant="ghost"
                  :label="__('Configurar')"
                  @click="configure(f.ruta)"
                />
              </li>
            </ul>
          </template>

          <template v-if="chosen">
            <!-- the account customers are told, when there are several -->
            <div
              v-if="way === 'transferencia' && ways.cuentas.length"
              role="group"
              :aria-label="__('Cuenta donde te pagan')"
              class="flex flex-wrap gap-x-2"
            >
              <button
                v-for="c in ways.cuentas"
                :key="c.bank_account"
                type="button"
                :class="chipClass(c.elegida)"
                :aria-pressed="String(c.elegida)"
                @click="chooseAccount(c)"
              >
                {{ c.nombre }} <span class="num">•{{ c.fin }}</span>
              </button>
            </div>

            <div class="overflow-hidden rounded-6 bg-surface-gray-3">
              <label :for="id" class="sr-only">{{
                __('Texto del mensaje')
              }}</label>
              <textarea
                :id="id"
                v-model="text"
                rows="4"
                class="ui-focus w-full resize-none rounded-6 border-0 bg-transparent px-4 pb-2 pt-3 text-base text-ink-gray-9 focus:ring-0"
                data-testid="cobrar-texto"
                @input="edited = true"
              />
              <!-- facts of the shop's records: they go as they are -->
              <dl
                class="space-y-0.5 border-t border-outline-gray-1 px-4 py-2.5 text-sm"
                data-testid="cobrar-datos"
              >
                <div
                  v-for="d in facts"
                  :key="d.clave"
                  class="flex items-baseline gap-3"
                >
                  <dt class="w-24 flex-none text-ink-gray-7">{{ d.label }}</dt>
                  <dd
                    class="num min-w-0 flex-1 break-words font-medium text-ink-gray-9"
                  >
                    {{ d.value }}
                  </dd>
                </div>
                <div class="flex items-center gap-1.5 pt-1 text-ink-gray-7">
                  <span class="lucide-link size-3.5" aria-hidden="true" />
                  {{
                    way === 'transferencia'
                      ? __('Enlace para mandar su comprobante')
                      : __('Enlace para pagar')
                  }}
                </div>
              </dl>
            </div>
            <p
              v-if="confirms"
              class="text-sm text-ink-gray-7"
              data-testid="cobrar-confirma"
            >
              {{ __('Al enviarlo se confirma el pedido.') }}
            </p>

            <div
              v-if="channels.length > 1"
              role="group"
              :aria-label="__('Canal')"
              class="flex flex-wrap gap-x-2"
            >
              <button
                v-for="c in channels"
                :key="c.value"
                type="button"
                class="disabled:cursor-not-allowed disabled:opacity-50"
                :class="chipClass(channel === c.value)"
                :aria-pressed="String(channel === c.value)"
                :disabled="c.available === false"
                :title="c.available === false ? c.reason : ''"
                @click="takeChannel(c.value)"
              >
                {{ c.label || c.value }}
              </button>
            </div>
            <div
              v-if="recipients.length > 1"
              role="group"
              :aria-label="__('Para')"
              class="flex flex-wrap gap-x-2"
            >
              <button
                v-for="r in recipients"
                :key="r"
                type="button"
                :class="chipClass(to === r)"
                :aria-pressed="String(to === r)"
                @click="to = r"
              >
                {{ r }}
              </button>
            </div>
            <p
              v-if="closedWindow"
              class="rounded-6 bg-surface-amber-2 px-3 py-2.5 text-sm text-ink-amber-9"
            >
              {{
                __(
                  'Pasaron 24 horas desde su último mensaje: WhatsApp solo entrega plantillas. Mándalo por otro canal o espera a que escriba.',
                )
              }}
            </p>
          </template>
        </template>
      </template>
    </div>
    <template #actions>
      <p
        v-if="refusal"
        role="alert"
        class="mb-3 text-sm text-ink-gray-8"
        data-testid="cobrar-motivo"
      >
        {{ refusal }}
      </p>
      <div class="flex items-center justify-end gap-2">
        <Button :label="__('Cancelar')" @click="open = false" />
        <Button
          variant="solid"
          :label="amount ? __('Cobrar {0}', [amount]) : __('Cobrar')"
          :disabled="!canSend"
          :loading="sending"
          data-testid="cobrar-enviar"
          @click="submit"
        />
      </div>
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Button, call, toast } from 'frappe-ui'
import { BottomSheet, EmptyState, chipClass } from '@/components/ui'
import { fetchCatalog, sendCharge } from '@/composables/composerCommands'
import { newRequestKey } from '@/composables/pageToSign'
import { errorText, lost } from '@/utils/errorText'

const props = defineProps({
  /** The CRM Deal of the conversation. */
  deal: { type: String, required: true },
  /** The conversation's channel and number: where it goes unless the person changes it. */
  channel: { type: String, default: 'whatsapp' },
  recipient: { type: String, default: '' },
  catalog: { type: Object, default: null },
})
const emit = defineEmits(['sent', 'page'])
const open = defineModel('open', { type: Boolean, default: false })

const API = 'doco.docoutils.cobro.api.'
const ICONS = {
  mercadopago: 'lucide-credit-card',
  oxxo: 'lucide-store',
  spei: 'lucide-arrow-right-left',
  transferencia: 'lucide-landmark',
}
const id = `cobrar-${Math.random().toString(36).slice(2, 8)}`
const router = useRouter()

const owed = ref([])
const picked = ref(null)
const ways = ref(null)
const way = ref('')
const text = ref('')
const edited = ref(false)
const loading = ref(false)
const waysLoading = ref(false)
const problem = ref('')
const refusal = ref('')
const sending = ref(false)
const channel = ref(props.channel)
const to = ref('')
const listed = ref(null)
// one id per charge meant: a lost answer sends the same one again, never a second
let requestId = newRequestKey()

const chosen = computed(() =>
  ways.value?.formas.find((f) => f.forma === way.value),
)
const amount = computed(() => (chosen.value ? ways.value.monto_texto : ''))
const facts = computed(() => (chosen.value?.datos || []).filter((d) => d.value))
// OXXO and SPEI need the order confirmed to give their reference
const confirms = computed(
  () => ways.value?.confirma && ['oxxo', 'spei'].includes(way.value),
)
const nobody = computed(() => {
  const who = ways.value?.pedir_a || []
  return ways.value?.faltan?.length || !who.length
    ? __('Todavía no hay una forma de cobrar lista.')
    : __('Todavía no hay una forma de cobrar lista. Pídesela a {0}.', [
        who.join(', '),
      ])
})
const channels = computed(() => (props.catalog || listed.value)?.channels || [])
const channelNow = computed(() =>
  channels.value.find((c) => c.value === channel.value),
)
const recipients = computed(() => channelNow.value?.recipients || [])
const closedWindow = computed(
  () => channel.value === 'whatsapp' && channelNow.value?.window_open === false,
)
const canSend = computed(
  () =>
    !!chosen.value &&
    chosen.value.estado !== 'unavailable' &&
    channelNow.value?.available !== false &&
    !closedWindow.value &&
    !sending.value,
)

function under(d) {
  if (d.estado === 'unsigned') return __('Sin aceptar')
  if (d.abonado_texto) return __('Ya abonó {0}', [d.abonado_texto])
  return d.facturas.join(', ')
}

let readId = 0
async function load() {
  const mine = ++readId
  owed.value = []
  picked.value = null
  ways.value = null
  problem.value = refusal.value = ''
  requestId = newRequestKey()
  loading.value = true
  channel.value = props.channel
  to.value = props.recipient
  if (!props.catalog)
    fetchCatalog('CRM Deal', props.deal, props.channel).then((c) => {
      if (mine === readId) listed.value = c
    })
  try {
    const out = await call(`${API}adeudos`, { deal: props.deal })
    if (mine !== readId) return
    owed.value = out?.documentos || []
    const first =
      owed.value.find((d) => d.estado === 'payable') || owed.value[0]
    if (first) pick(first)
  } catch (e) {
    if (mine === readId)
      problem.value = errorText(e, __('No se pudo leer lo que debe.'))
  } finally {
    if (mine === readId) loading.value = false
  }
}
watch(open, (on) => on && load(), { immediate: true })

async function pick(d) {
  picked.value = d
  ways.value = null
  refusal.value = ''
  if (d.estado !== 'payable') return
  waysLoading.value = true
  try {
    const out = await call(`${API}formas`, {
      deal: props.deal,
      doctype: d.doctype,
      name: d.name,
    })
    if (picked.value === d) take(out)
  } catch (e) {
    if (picked.value === d)
      refusal.value = errorText(e, __('No se pudo leer cómo cobrarle.'))
  } finally {
    if (picked.value === d) waysLoading.value = false
  }
}
function take(out) {
  ways.value = out
  const usable = out.formas.filter((f) => f.estado !== 'unavailable')
  const same = usable.find((f) => f.forma === way.value)
  takeWay((same || usable[0])?.forma || '')
}
function takeWay(forma) {
  if (forma !== way.value) edited.value = false
  way.value = forma
  refusal.value = ''
  if (!edited.value) text.value = chosen.value?.texto || ''
}
function takeChannel(value) {
  channel.value = value
  to.value = recipients.value[0] || ''
}
async function chooseAccount(c) {
  if (c.elegida) return
  const before = ways.value
  ways.value = {
    ...before,
    cuentas: before.cuentas.map((x) => ({ ...x, elegida: x === c })),
  }
  try {
    take(
      await call(`${API}elegir_cuenta`, {
        deal: props.deal,
        doctype: picked.value.doctype,
        name: picked.value.name,
        bank_account: c.bank_account,
      }),
    )
  } catch (e) {
    ways.value = before
    refusal.value = errorText(e, __('No se pudo cambiar la cuenta.'))
  }
}
function configure(route) {
  if (route.startsWith('/crm/')) {
    open.value = false
    router.push(route.slice(4))
  } else window.open(route, '_blank', 'noopener')
}
function toPage(name) {
  open.value = false
  emit('page', name)
}

async function submit() {
  if (!canSend.value) return
  sending.value = true
  refusal.value = ''
  try {
    const out = await sendCharge({
      referenceDoctype: 'CRM Deal',
      referenceName: props.deal,
      doctype: picked.value.doctype,
      docname: picked.value.name,
      way: way.value,
      channel: channel.value,
      requestId,
      to: to.value || recipients.value[0] || '',
      text: text.value,
    })
    requestId = newRequestKey()
    open.value = false
    toast.success(__('Cobro enviado'))
    emit('sent', { ...out, channel: channel.value })
  } catch (e) {
    refusal.value = lost(e)
      ? __('Sin respuesta. Vuelve a tocar: no se le cobra dos veces.')
      : errorText(e, __('No se pudo enviar el cobro.'))
  } finally {
    sending.value = false
  }
}
</script>
