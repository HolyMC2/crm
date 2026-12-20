<template>
  <!-- «Conciliar» on the phone (Xero «Reconcile on the go»): the bank line,
       the suggested payment in a green card with one filled «Conciliar»,
       other candidates, then «¿No está?»: register the open invoice's payment
       (a draft you confirm here) or capture the expense. Nothing is linked
       without a tap; a movement left alone stays «Sin conciliar». -->
  <BottomSheet
    :open="open"
    :title="detail?.movement?.title || movement?.title || 'Movimiento'"
    :subtitle="subtitle"
    layer="bancos-conciliar"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="space-y-4 pb-2" data-bancos-conciliar>
      <!-- The bank line. -->
      <div v-if="m" class="flex items-baseline justify-between gap-3">
        <p class="min-w-0 break-words text-sm text-ink-gray-6">
          {{
            [m.detail, m.reference ? `Ref. ${m.reference}` : '']
              .filter(Boolean)
              .join(' · ')
          }}
        </p>
        <p
          class="whitespace-nowrap text-2xl font-semibold tabular-nums"
          :class="amountTone(m.amount)"
          data-bancos-sheet-amount
        >
          {{ signedMoney(m.amount, m.currency) }}
        </p>
      </div>

      <!-- also where an undo's candidates come back, until the books answer -->
      <div
        v-if="(loading && !detail) || detail?.skeleton"
        role="status"
        aria-label="Buscando su pago…"
        class="space-y-3"
        data-bancos-buscando
      >
        <div class="h-24 animate-pulse rounded-7 bg-surface-gray-2" />
        <div class="h-12 animate-pulse rounded-7 bg-surface-gray-2" />
      </div>
      <p
        v-if="problem"
        ref="problemEl"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-bancos-problem
      >
        {{ problem }}
      </p>

      <template v-if="detail">
        <!-- Already linked: what it was matched with, and «Deshacer». -->
        <section
          v-if="detail.matches.length"
          class="rounded-7 bg-surface-green-2 p-4 text-ink-green-8"
          aria-label="Conciliado"
          data-bancos-matched
        >
          <p class="flex items-center gap-2 text-sm font-semibold">
            <!-- a tap's match shows at once, saving until the books answer -->
            <span
              v-if="saving"
              class="lucide-loader-circle size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            <span v-else class="lucide-check-check size-4" aria-hidden="true" />
            {{ m.remaining > 0 ? 'Conciliado en parte con' : 'Conciliado con' }}
          </p>
          <ul class="mt-2 space-y-2">
            <li
              v-for="match in detail.matches"
              :key="match.doctype + match.name"
              class="flex items-start justify-between gap-3"
            >
              <span class="min-w-0">
                <span class="block break-words text-base text-ink-gray-9">{{
                  match.party || match.word
                }}</span>
                <span class="block text-sm text-ink-gray-7"
                  >{{ match.word }} · {{ match.name }}</span
                >
              </span>
              <span class="flex flex-none flex-col items-end gap-1">
                <span class="whitespace-nowrap tabular-nums text-ink-gray-9">{{
                  money(match.amount, m.currency)
                }}</span>
                <!-- a match still saving keeps its link's place -->
                <button
                  v-if="match.readable || match.pending"
                  type="button"
                  class="min-h-11 text-sm font-medium underline"
                  :class="match.pending ? 'invisible' : ''"
                  @click="openVoucher(match)"
                >
                  Ver {{ match.word.toLowerCase() }}
                </button>
              </span>
            </li>
          </ul>
          <!-- its place is kept until the books' read says who may undo -->
          <Button
            v-if="detail.can.deshacer"
            class="mt-3 min-h-11"
            :class="held ? 'invisible' : ''"
            variant="outline"
            label="Deshacer"
            :loading="busy.has('deshacer')"
            :data-bancos-deshacer="held ? undefined : ''"
            @click="deshacer"
          />
        </section>

        <!-- What stops the worker, in their words (closed month, read-only). -->
        <div
          v-for="block in shownBlocks"
          :key="block.code"
          class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
          data-bancos-blocked
        >
          <p>{{ block.message }}</p>
          <!-- Contador's way out: whoever cannot reconcile can still ask for it. -->
          <Button
            v-if="askLabel(block)"
            class="mt-3 min-h-11 w-full"
            :label="askLabel(block)"
            data-bancos-pedir
            @click="ask(block)"
          />
          <p v-if="asked[block.code]" role="status" class="mt-2 break-words">
            {{ asked[block.code] }}
          </p>
        </div>

        <!-- The suggestion, one tap. -->
        <section
          v-if="suggested"
          class="rounded-7 bg-surface-green-1 p-4"
          aria-label="Coincide con"
          data-bancos-suggested
        >
          <p
            class="flex items-center gap-2 text-sm font-semibold text-ink-green-8"
          >
            <span class="lucide-link size-4" aria-hidden="true" />
            Coincide con
          </p>
          <CandidateLine :candidate="suggested" :currency="m.currency" />
          <p class="mt-2 text-sm text-ink-gray-7">{{ suggested.reason }}</p>
          <!-- an undo's candidates keep the button's place until the books answer -->
          <Button
            v-if="detail.can.conciliar"
            class="mt-3 min-h-11 w-full"
            :class="rereading ? 'invisible' : ''"
            variant="solid"
            label="Conciliar"
            :loading="busy.has(suggested.name)"
            :data-bancos-conciliar-btn="rereading ? undefined : ''"
            @click="conciliar(suggested)"
          />
        </section>

        <section v-if="others.length" aria-label="Otros pagos posibles">
          <h3 class="pb-1 text-sm font-semibold text-ink-gray-7">
            {{ suggested ? 'Otros pagos posibles' : 'Pagos posibles' }}
          </h3>
          <ul class="divide-y divide-outline-gray-1">
            <li
              v-for="option in others"
              :key="option.doctype + option.name"
              class="py-2"
            >
              <CandidateLine :candidate="option" :currency="m.currency" />
              <p class="text-sm text-ink-gray-6">{{ option.reason }}</p>
              <Button
                v-if="detail.can.conciliar"
                class="mt-2 min-h-11"
                :class="rereading ? 'invisible' : ''"
                label="Conciliar con este"
                :loading="busy.has(option.name)"
                @click="conciliar(option)"
              />
            </li>
          </ul>
        </section>

        <!-- «¿No está?»: drafts made here, open invoices for this amount, the expense. -->
        <section
          v-if="
            m.remaining > 0 &&
            !detail.skeleton &&
            (detail.drafts.length ||
              detail.invoices.length ||
              detail.can.gasto ||
              detail.scope === 'near')
          "
          aria-label="¿No está?"
          class="space-y-2"
        >
          <h3 class="text-sm font-semibold text-ink-gray-7">
            {{ suggested || others.length ? '¿No es ninguno?' : '¿No está?' }}
          </h3>
          <!-- a draft made or confirmed at the tap says so, its buttons keeping their places
               until the books answer -->
          <div
            v-for="draft in detail.drafts"
            :key="draft.name"
            class="rounded-7 border border-outline-gray-2 p-3"
            data-bancos-draft
            :data-bancos-guardando="
              draft.pending || draft.confirming ? '' : undefined
            "
          >
            <p class="flex items-center gap-2 text-sm text-ink-gray-6">
              <span
                v-if="draft.pending || draft.confirming"
                class="lucide-loader-circle size-4 flex-none animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
              {{
                draft.confirming
                  ? `Confirmando ${draft.word.toLowerCase()}…`
                  : `${draft.word} en borrador`
              }}
            </p>
            <p class="flex items-baseline justify-between gap-3">
              <span class="min-w-0 break-words text-base text-ink-gray-9">{{
                draft.party || draft.name
              }}</span>
              <span class="whitespace-nowrap tabular-nums">{{
                money(draft.amount, m.currency)
              }}</span>
            </p>
            <div
              class="mt-2 flex flex-wrap gap-2"
              :class="
                draft.pending || draft.confirming || rereading
                  ? 'invisible'
                  : ''
              "
            >
              <Button
                v-if="draft.can_submit || draft.pending"
                class="min-h-11"
                variant="solid"
                :label="`Confirmar ${draft.word.toLowerCase()}`"
                :loading="busy.has(draft.name)"
                data-bancos-confirmar-pago
                @click="confirmarPago(draft)"
              />
              <Button
                class="min-h-11"
                variant="ghost"
                label="Revisar"
                @click="openVoucher(draft)"
              />
            </div>
          </div>
          <div
            v-for="invoice in detail.invoices"
            :key="invoice.name"
            class="flex items-center justify-between gap-3 rounded-7 border border-outline-gray-2 p-3"
            data-bancos-invoice
          >
            <span class="min-w-0">
              <span class="block break-words text-base text-ink-gray-9">{{
                invoice.party || invoice.name
              }}</span>
              <span class="block text-sm text-ink-gray-6"
                >{{
                  invoice.doctype === 'Sales Invoice'
                    ? 'Factura'
                    : 'Factura de proveedor'
                }}
                abierta por {{ money(invoice.amount, invoice.currency) }}</span
              >
            </span>
            <Button
              class="min-h-11 flex-none"
              :class="rereading ? 'invisible' : ''"
              :label="
                invoice.doctype === 'Sales Invoice'
                  ? 'Registrar cobro'
                  : 'Registrar pago'
              "
              :loading="busy.has(invoice.name)"
              data-bancos-crear-pago
              @click="crearPago(invoice)"
            />
          </div>
          <CapturarDocumentoButton
            v-if="detail.can.gasto"
            :targets="['Purchase Invoice']"
            label="Capturar el gasto (foto o PDF)"
            return-label="Bancos"
          />
          <Button
            v-if="detail.scope === 'near' && !detail.matches.length"
            class="min-h-11"
            :class="rereading ? 'invisible' : ''"
            variant="ghost"
            label="Buscar en todo el mes"
            @click="load('month')"
          />
        </section>
      </template>
    </div>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        :label="detail?.matches?.length ? 'Listo' : 'Más tarde'"
        @click="emit('update:open', false)"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import {
  computed,
  defineComponent,
  h,
  nextTick,
  reactive,
  ref,
  toRaw,
  watch,
} from 'vue'
import { useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import CapturarDocumentoButton from '@/components/captura/CapturarDocumentoButton.vue'
import { shellBoot } from '@/composables/muelleShell'
import { useTapWrites } from '@/composables/useTapWrites'
import { formatDate } from '@/utils/display'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  amountTone,
  bancosApi,
  errorText,
  money,
  signedMoney,
  voucherRoute,
} from './bancos'
import { tenantCurrency } from '@/utils/tenantFormat'

const props = defineProps({
  open: { type: Boolean, default: false },
  /** The row tapped ({ name, title, … }) or just { name } from the URL. */
  movement: { type: Object, default: null },
})
const emit = defineEmits(['update:open', 'changed'])
const router = useRouter()

const detail = ref(null)
const loading = ref(false)
// what a tap is saving (a candidate, a draft, an invoice, «deshacer»); the
// sheet's writes go one by one, and the other buttons keep taking taps
const busy = reactive(new Set())
const writes = useTapWrites()
const problem = ref('')
const problemEl = ref(null)
let requestId = ''
// the movement's last read with nothing matched: what «Deshacer» paints at the tap
let unmatched = null

const m = computed(() => detail.value?.movement || props.movement || null)
const saving = computed(() =>
  (detail.value?.matches || []).some((match) => match.pending),
)
// an undo drawn at the tap: its candidates wait for the books' answer to be tapped
const rereading = computed(() => Boolean(detail.value?.rereading))
// a match or an undo drawn at the tap: «Deshacer» waits for the books to say
// whether this worker may undo
const held = computed(
  () => saving.value || Boolean(detail.value?.optimistic) || rereading.value,
)
const subtitle = computed(() => {
  const row = m.value
  if (!row?.date) return ''
  return [formatDate(row.date, { weekday: true }), row.account_label]
    .filter(Boolean)
    .join(' · ')
})
const suggested = computed(
  () => (detail.value?.candidates || []).find((c) => c.suggested) || null,
)
const others = computed(() =>
  (detail.value?.candidates || []).filter((c) => !c.suggested),
)
const shownBlocks = computed(() =>
  (detail.value?.blocked || []).filter(
    (b) => b.code !== 'no_candidates' || !detail.value.invoices.length,
  ),
)

// A refusal with no way out is a dead end: when the server says the worker may
// ask (Contador's «actions»), the sheet writes the request for them. There is no
// endpoint for it — the shell copies the words, like «Pedir acceso» does.
const asked = ref({})
const ASK = {
  request_authorization: 'Pedir autorización',
  request_review: 'Pedir revisión',
}
function askLabel(block) {
  return (block.actions || []).map((a) => ASK[a]).find(Boolean) || ''
}
async function ask(block) {
  const row = m.value || {}
  const what = (block.actions || []).includes('request_authorization')
    ? 'autorices conciliar'
    : 'revises'
  const text =
    `Hola: te pido que ${what} este movimiento de Bancos. ` +
    [
      row.title || row.description,
      row.date ? formatDate(row.date) : '',
      row.account_label,
      signedMoney(row.amount, row.currency),
      row.reference ? `Ref. ${row.reference}` : '',
      row.name,
    ]
      .filter(Boolean)
      .join(' · ') +
    '. Lo dejo pendiente; no cambié nada.'
  try {
    await navigator.clipboard.writeText(text)
    asked.value = {
      ...asked.value,
      [block.code]: 'Copiado. Mándaselo a quien lleva la contabilidad.',
    }
  } catch {
    asked.value = { ...asked.value, [block.code]: text }
  }
}

// One line per candidate: who, what and when, and the amount it applies.
const CandidateLine = defineComponent({
  props: {
    candidate: { type: Object, required: true },
    currency: { type: String, default: tenantCurrency },
  },
  setup(p) {
    return () =>
      h('div', { class: 'mt-1 flex items-start justify-between gap-3' }, [
        h('span', { class: 'min-w-0' }, [
          h(
            'span',
            { class: 'block break-words text-base text-ink-gray-9' },
            p.candidate.party || p.candidate.word,
          ),
          h(
            'span',
            { class: 'block text-sm text-ink-gray-6' },
            [
              p.candidate.word,
              p.candidate.posting_date
                ? formatDate(p.candidate.posting_date)
                : '',
              p.candidate.reference_number
                ? `Ref. ${p.candidate.reference_number}`
                : '',
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        ]),
        h(
          'span',
          { class: 'whitespace-nowrap tabular-nums text-base text-ink-gray-9' },
          money(p.candidate.apply_amount ?? p.candidate.amount, p.currency),
        ),
      ])
  },
})

// `quiet`: the read after a write on `name`, behind what the sheet already shows:
// none once the sheet shows another movement, and a read a write overtook leaves
// the sheet to the read after that write. A read the worker opened always paints.
// `kept`: a match whose answer failed ({ doctype, name, reason }); when the books
// show it matched after all, its reason goes.
let reads = 0
async function load(
  scope = 'near',
  { quiet = false, name = props.movement?.name, kept = null } = {},
) {
  if (!name || name !== props.movement?.name) return
  const mine = ++reads
  const from = writes.readFrom()
  loading.value = true
  if (!quiet) problem.value = ''
  try {
    const answer = await bancosApi('movimiento', {
      bank_transaction: name,
      scope,
    })
    if (mine === reads && (!quiet || writes.isFresh(from))) {
      paint(answer)
      const matched = (answer?.matches || []).some(
        (x) => x.doctype === kept?.doctype && x.name === kept?.name,
      )
      if (matched && problem.value === kept.reason) problem.value = ''
    }
  } catch (error) {
    if (!quiet && mine === reads) problem.value = errorText(error)
  } finally {
    if (mine === reads) loading.value = false
  }
}

// The books' movement on the sheet; one with nothing matched is kept for an undo's tap.
function paint(answer) {
  detail.value = answer
  if (answer && !answer.matches?.length) unmatched = answer
}

// The movement as the books have it now, for a write whose answer was lost (null if
// this read fails too): nothing is called refused before it.
async function reread(name, scope) {
  try {
    return await bancosApi('movimiento', { bank_transaction: name, scope })
  } catch {
    return null
  }
}

// What a tap drew answers with the books' movement, or with `before` and the reason
// when there is none; a sheet another tap or movement changed since is left to the
// read after the run.
function tapAnswer(name, before, shown) {
  const tap = { painted: false }
  tap.settle = (answer, reason = '') => {
    if (props.movement?.name !== name || toRaw(detail.value) !== shown) return
    tap.painted = true
    if (answer) paint(answer)
    else detail.value = before
    problem.value = reason
    if (reason) showReason()
  }
  return tap
}

// A refusal's reason sits above the candidates: a sheet scrolled down to the tap
// brings it into view.
async function showReason() {
  await nextTick()
  if (!problemEl.value) return
  const still = globalThis.matchMedia?.(
    '(prefers-reduced-motion: reduce)',
  )?.matches
  scrollWithin(problemEl.value, {
    block: 'nearest',
    behavior: still ? 'auto' : 'smooth',
  })
}

function rowOf(d) {
  const remaining = d.movement.remaining
  return {
    state:
      remaining <= 0
        ? 'conciliado'
        : d.matches.length
          ? 'parcial'
          : 'pendiente',
    remaining,
    matches: d.matches,
  }
}

// The sheet as the books will read once the tap is saved: the candidate is its match.
function matchedWith(d, candidate) {
  const applied = Number(candidate.apply_amount ?? candidate.amount) || 0
  const remaining = Math.max(
    0,
    Math.round((Number(d.movement?.remaining || 0) - applied) * 100) / 100,
  )
  const left = remaining > 0
  return {
    ...d,
    movement: { ...d.movement, remaining },
    matches: [
      ...d.matches,
      {
        doctype: candidate.doctype,
        name: candidate.name,
        word: candidate.word,
        party: candidate.party,
        amount: applied,
        readable: false,
        pending: true,
      },
    ],
    // its undo's place is kept (hidden) until a read of the movement says who may undo
    optimistic: true,
    can: { ...d.can, deshacer: d.can.conciliar },
    candidates: left ? d.candidates.filter((c) => c !== candidate) : [],
    invoices: left ? d.invoices : [],
    drafts: left ? d.drafts : [],
    blocked: d.blocked.filter((b) => b.code !== 'no_candidates'),
  }
}

function changed(name, result) {
  emit('changed', {
    name,
    row: {
      state: result.state,
      remaining: result.remaining,
      matches: result.matches,
    },
  })
}

// «Conciliado con» shows the chosen payment at the tap; the books' answer fills
// it in, and a refusal (closed month, moved payment) puts the sheet back with
// the reason. The movement is read again behind it.
async function conciliar(candidate) {
  if (busy.has(candidate.name) || !detail.value || rereading.value) return
  busy.add(candidate.name)
  problem.value = ''
  const name = m.value.name
  const here = () => props.movement?.name === name
  const before = detail.value
  const shown = matchedWith(before, candidate)
  detail.value = shown
  const args = {
    bank_transaction: name,
    doctype: candidate.doctype,
    name: candidate.name,
    fingerprint: candidate.fingerprint,
    apply_amount: candidate.apply_amount,
    request_id: requestId,
    scope: before.scope,
  }
  let kept = null
  const refuse = (reason) => {
    if (!here()) return
    if (toRaw(detail.value) === shown) detail.value = before
    problem.value = reason
    kept = { doctype: candidate.doctype, name: candidate.name, reason }
  }
  await writes.run(async () => {
    try {
      const result = await bancosApi('conciliar', args)
      if (result.ok === false) return refuse(result.message)
      changed(name, result)
      if (detail.value && here())
        detail.value = {
          ...detail.value,
          movement: { ...detail.value.movement, remaining: result.remaining },
          matches: result.matches || [],
        }
    } catch (error) {
      refuse(errorText(error))
    } finally {
      busy.delete(candidate.name)
    }
  })
  load(before.scope, { quiet: true, name, kept })
}

// The sheet as the books will read once the undo is saved: the movement's last read
// with nothing matched when the sheet has one, else «Sin conciliar» with its
// candidates still to come. Contador undoes the whole movement, ERPNext one link.
function undoneFrom(d, target) {
  const gone = d.matches.filter(
    (x) =>
      d.engine === 'contador' ||
      (x.doctype === target.doctype && x.name === target.name),
  )
  const left = d.matches.filter((x) => !gone.includes(x))
  if (!left.length && unmatched?.movement?.name === d.movement?.name)
    return { ...unmatched, rereading: true }
  const freed = gone.reduce((sum, x) => sum + (Number(x.amount) || 0), 0)
  const remaining = Math.min(
    Math.abs(Number(d.movement?.amount) || 0),
    Math.round((Number(d.movement?.remaining || 0) + freed) * 100) / 100,
  )
  return {
    ...d,
    movement: { ...d.movement, remaining },
    matches: left,
    optimistic: false,
    rereading: true,
    skeleton: true,
    candidates: [],
    invoices: [],
    drafts: [],
  }
}

// «Sin conciliar» at the tap: the undo answers with the movement, so nothing is read
// after it. A refusal (closed month, Contador) puts the match back with the reason;
// a lost answer reads the movement before it says anything.
async function deshacer() {
  if (busy.has('deshacer') || held.value || !detail.value) return
  const before = detail.value
  const target =
    before.matches.find((x) => !x.created_here) || before.matches[0]
  if (!target) return
  busy.add('deshacer')
  problem.value = ''
  const name = m.value.name
  const scope = before.scope
  const shown = undoneFrom(before, target)
  detail.value = shown
  const tap = tapAnswer(name, before, shown)
  const undone = (d) =>
    Boolean(d) &&
    !d.matches.some(
      (x) => x.doctype === target.doctype && x.name === target.name,
    )
  const done = (row) => {
    changed(name, row)
    if (props.movement?.name === name) requestId = writes.requestId()
  }
  await writes.run(async () => {
    try {
      const result = await bancosApi('deshacer', {
        bank_transaction: name,
        doctype: target.doctype,
        name: target.name,
        scope,
      })
      // a retry of an undo the books already made answers «no link» with the movement unmatched
      if (result.ok === false && !undone(result.detail))
        return tap.settle(result.detail, result.message)
      done(result)
      if (result.detail) tap.settle(result.detail)
    } catch (error) {
      const read = await reread(name, scope)
      if (undone(read)) done(rowOf(read))
      tap.settle(read, undone(read) ? '' : errorText(error))
    } finally {
      busy.delete('deshacer')
    }
  })
  if (!tap.painted) load(scope, { quiet: true, name })
}

// The sheet once the draft is saved: the invoice is its draft card, «Pago en borrador».
function withDraft(d, invoice) {
  return {
    ...d,
    invoices: [],
    drafts: [
      {
        doctype: 'Payment Entry',
        name: `${invoice.doctype}:${invoice.name}`,
        word: invoice.doctype === 'Sales Invoice' ? 'Cobro' : 'Pago',
        party: invoice.party,
        amount: invoice.amount,
        pending: true,
      },
    ],
  }
}

// The draft card at the tap; crear_pago answers with the movement. A refusal (the
// invoice paid meanwhile) reads the movement first: a draft already in the books is
// the next step, not an error.
async function crearPago(invoice) {
  if (busy.has(invoice.name) || rereading.value || !detail.value) return
  busy.add(invoice.name)
  problem.value = ''
  const name = m.value.name
  const before = detail.value
  const scope = before.scope
  const shown = withDraft(before, invoice)
  detail.value = shown
  const tap = tapAnswer(name, before, shown)
  await writes.run(async () => {
    try {
      const made = await bancosApi('crear_pago', {
        bank_transaction: name,
        invoice_doctype: invoice.doctype,
        invoice: invoice.name,
        scope,
      })
      if (made?.detail) tap.settle(made.detail)
    } catch (error) {
      const read = await reread(name, scope)
      tap.settle(read, read?.drafts?.length ? '' : errorText(error))
    } finally {
      busy.delete(invoice.name)
    }
  })
  if (!tap.painted) load(scope, { quiet: true, name })
}

// «Confirmando pago…» at the tap: submitting is the books' to say, so the card shows
// what was asked until they answer with the movement, where the payment waits to be
// conciliated. A lost answer reads the movement before it says anything.
async function confirmarPago(draft) {
  if (busy.has(draft.name) || draft.pending || rereading.value) return
  busy.add(draft.name)
  problem.value = ''
  const name = m.value.name
  const before = detail.value
  const scope = before.scope
  const shown = {
    ...before,
    drafts: before.drafts.map((x) =>
      x === draft ? { ...x, confirming: true } : x,
    ),
  }
  detail.value = shown
  const tap = tapAnswer(name, before, shown)
  await writes.run(async () => {
    try {
      tap.settle(
        await bancosApi('confirmar_pago', {
          bank_transaction: name,
          payment_entry: draft.name,
        }),
      )
    } catch (error) {
      const read = await reread(name, scope)
      const submitted = read && !read.drafts.some((x) => x.name === draft.name)
      tap.settle(read, submitted ? '' : errorText(error))
    } finally {
      busy.delete(draft.name)
    }
  })
  if (!tap.painted) load(scope, { quiet: true, name })
}

async function openVoucher(voucher) {
  const to = await voucherRoute(voucher, shellBoot.value)
  if (!to) return
  emit('update:open', false)
  router.push(to)
}

watch(
  () => [props.open, props.movement?.name],
  ([open]) => {
    if (!open) return
    detail.value = null
    unmatched = null
    requestId = writes.requestId()
    load()
  },
  { immediate: true },
)
</script>
