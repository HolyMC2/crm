<!--
  A supplier's terms on its page (doco workspaces/proveedor_condiciones): its
  credit (what is left, the limit, whether it agrees with the supplier, «Solo a
  crédito», the pencil to set it and «Confirmar saldo»), its newest price list
  against its cadence with «Pedir lista», and its delivery days. The page frames
  it with its own heading. Amounts reach only who sees the shop's money.
-->
<template>
  <div v-if="board" class="flex flex-col gap-2" data-pv-condiciones>
    <ErrorMessage v-if="error" :message="error" />

    <!-- Credit: one tonal group; its edits open in sheets. -->
    <ListGroup v-if="board.credit" data-pv-credito>
      <div class="flex items-start gap-3 px-4 py-3">
        <div class="min-w-0 flex-1">
          <p class="text-sm text-[var(--muelle-on-surface-variant)]">
            {{ hero.label }} · {{ kindText }}
          </p>
          <p
            v-if="hero.value"
            class="num text-2xl font-semibold tabular-nums"
            :class="hero.warn ? 'text-ink-amber-8' : 'text-ink-gray-9'"
            data-pv-disponible
          >
            {{ hero.value }}
          </p>
          <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusChip
              :label="standing.label"
              :tone="standing.tone"
              data-pv-estado
            />
            <span
              v-for="f in figures"
              :key="f.key"
              class="text-sm text-ink-gray-7"
              :data-pv-cifra="f.key"
              >{{ f.label }}
              <span class="num font-medium tabular-nums text-ink-gray-8">{{
                f.value
              }}</span></span
            >
          </div>
        </div>
        <button
          v-if="board.can_set_credit"
          type="button"
          class="press -mr-2 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Edit credit', null, 'ProveedorCredito')"
          :title="__('Edit credit', null, 'ProveedorCredito')"
          data-pv-editar
          @click="openEdit"
        >
          <span class="lucide-pencil size-5" aria-hidden="true" />
        </button>
      </div>
      <div
        v-if="board.can_set_credit"
        class="flex flex-wrap items-center gap-2 px-4 pb-3"
      >
        <Button
          :label="confirmedLabel"
          data-pv-confirmar
          @click="openConfirm"
        />
        <Switch
          class="ml-auto"
          :model-value="Boolean(board.credit.credit_only)"
          :label="__('Credit only', null, 'ProveedorCredito')"
          :disabled="busy"
          data-pv-solo
          @update:model-value="(on) => save({ credit_only: on ? 1 : 0 })"
        />
      </div>
    </ListGroup>
    <div v-else-if="board.can_set_credit">
      <Button
        variant="ghost"
        :label="__('Add credit', null, 'ProveedorCredito')"
        icon-left="lucide-plus"
        data-pv-anadir
        @click="openEdit"
      />
    </div>

    <!-- The newest list and the days: rows of one group. -->
    <ListGroup v-if="board.lista || board.lead_days !== undefined" tag="ul">
      <li
        v-if="board.lista?.fuente === 'lista'"
        class="flex min-h-14 items-center gap-2 pr-2"
        data-pv-lista
      >
        <RouterLink
          :to="{ name: 'CompraLista', params: { name: board.lista.name } }"
          class="state-layer flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4"
        >
          <span
            class="lucide-file-spreadsheet size-5 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
            __('List {0}', [shortDay(board.lista.date)], 'ProveedorCredito')
          }}</span>
          <span
            class="num flex-none text-sm tabular-nums"
            :class="board.lista.stale ? 'text-ink-amber-8' : 'text-ink-gray-7'"
            data-pv-lista-edad
            >{{ daysText(board.lista.age_days || 0) }}</span
          >
        </RouterLink>
        <Button
          v-if="board.can_edit_supplier"
          variant="ghost"
          :label="__('Ask for the list', null, 'ProveedorCredito')"
          :loading="asking"
          data-pv-pedir
          @click="askList"
        />
      </li>
      <li
        v-else-if="board.lista && board.can_edit_supplier"
        class="flex min-h-14 items-center gap-3 px-4"
        data-pv-lista
      >
        <span class="min-w-0 flex-1 text-base text-ink-gray-8">{{
          __('No list', null, 'ProveedorCredito')
        }}</span>
        <Button
          variant="ghost"
          :label="__('Ask for the list', null, 'ProveedorCredito')"
          :loading="asking"
          data-pv-pedir
          @click="askList"
        />
      </li>
      <li
        v-if="board.lista"
        class="flex min-h-14 items-center gap-3 px-4"
        data-pv-cadencia
      >
        <span class="min-w-0 flex-1 text-base text-ink-gray-8">{{
          __('New list every', null, 'ProveedorCredito')
        }}</span>
        <DiasStepper
          v-if="board.can_edit_supplier"
          :model-value="days.list"
          :large="false"
          :max="365"
          :label="__('Days between lists', null, 'ProveedorCredito')"
          @update:model-value="(n) => setDays('list', n)"
        />
        <span v-else class="num text-sm tabular-nums text-ink-gray-7">{{
          daysText(days.list)
        }}</span>
      </li>
      <li class="flex min-h-14 items-center gap-3 px-4" data-pv-entrega>
        <span class="min-w-0 flex-1 text-base text-ink-gray-8">{{
          __('Delivery days', null, 'ProveedorCredito')
        }}</span>
        <DiasStepper
          v-if="board.can_edit_supplier"
          :model-value="days.lead"
          :large="false"
          :max="365"
          :label="__('Delivery days', null, 'ProveedorCredito')"
          @update:model-value="(n) => setDays('lead', n)"
        />
        <span v-else class="num text-sm tabular-nums text-ink-gray-7">{{
          daysText(days.lead)
        }}</span>
      </li>
    </ListGroup>

    <!-- Set the credit. -->
    <BottomSheet
      v-model:open="edit.open"
      :title="
        board.credit
          ? __('Edit credit', null, 'ProveedorCredito')
          : __('Add credit', null, 'ProveedorCredito')
      "
      :dismissible="!editDirty"
    >
      <div class="flex flex-col gap-3" data-pv-hoja-credito>
        <Field
          v-model="edit.draft.kind"
          type="select"
          :label="__('Type', null, 'ProveedorCredito')"
          :options="kindChoices"
          data-pv-tipo
        />
        <Field
          v-model="edit.draft.credit_limit"
          type="money"
          :label="__('Limit', null, 'ProveedorCredito')"
          :currency="currency"
          data-pv-limite
        />
        <Field
          v-model="edit.draft.account"
          type="select"
          :label="__('Account', null, 'ProveedorCredito')"
          :placeholder="
            edit.draft.kind === 'saldo'
              ? __('Choose the account', null, 'ProveedorCredito')
              : ''
          "
          :options="accountChoices"
          data-pv-cuenta
        />
        <ComprasPicker
          :model-value="edit.draft.lender"
          :display="edit.draft.lender_label"
          :label="
            edit.draft.kind === 'saldo'
              ? __('Funded by', null, 'ProveedorCredito')
              : __('Repaid to', null, 'ProveedorCredito')
          "
          :placeholder="supplierTitle"
          :load="(q) => condicionesApi('prestamistas', { search: q })"
          :codes="false"
          @pick="pickLender"
        />
        <Switch
          v-model="edit.draft.credit_only"
          :label="__('Credit only', null, 'ProveedorCredito')"
          data-pv-hoja-solo
        />
        <ErrorMessage v-if="edit.error" :message="edit.error" />
        <div v-if="board.credit">
          <Button
            variant="ghost"
            :label="
              edit.closing
                ? __('Close the credit', null, 'ProveedorCredito')
                : __('Close credit', null, 'ProveedorCredito')
            "
            :theme="edit.closing ? 'red' : 'gray'"
            data-pv-cerrar
            @click="closeCredit"
          />
        </div>
      </div>
      <template #actions>
        <Button
          :label="__('Cancel', null, 'ProveedorCredito')"
          @click="edit.open = false"
        />
        <Button
          variant="solid"
          :label="__('Save credit', null, 'ProveedorCredito')"
          :loading="busy"
          :disabled="Boolean(draftProblem(edit.draft))"
          data-pv-guardar
          @click="saveDraft"
        />
      </template>
    </BottomSheet>

    <!-- The supplier's figure, what makes the books differ, and the one entry. -->
    <BottomSheet
      v-model:open="confirm.open"
      :title="__('Confirm balance', null, 'ProveedorCredito')"
      :dismissible="!confirm.amount"
    >
      <div class="flex flex-col gap-3" data-pv-hoja-confirmar>
        <template v-if="!confirm.result">
          <Field
            v-model="confirm.amount"
            type="money"
            :label="confirmWords"
            :currency="currency"
            data-pv-cifra-proveedor
          />
          <DateField
            v-model="confirm.on"
            :label="__('As of', null, 'ProveedorCredito')"
            required
          />
        </template>
        <template v-else>
          <ul
            v-if="confirm.result.explicacion?.lines?.length"
            class="flex flex-col gap-2"
            data-pv-explicacion
          >
            <li
              v-for="(line, i) in confirm.result.explicacion.lines"
              :key="i"
              class="text-base text-ink-gray-8"
            >
              {{ line }}
            </li>
          </ul>
          <p v-else class="text-base text-ink-gray-8" data-pv-cuadra>
            {{
              __(
                'Your books say the same as the supplier.',
                null,
                'ProveedorCredito',
              )
            }}
          </p>
          <template v-if="confirm.result.propuesta">
            <template v-if="aside.length">
              <p class="text-sm text-ink-gray-7">
                {{
                  __(
                    'Left out of the entry: {0}',
                    [aside.map((a) => a.text).join('; ')],
                    'ProveedorCredito',
                  )
                }}
              </p>
              <Switch
                v-model="confirm.include"
                :label="
                  __('Include them in the entry', null, 'ProveedorCredito')
                "
                data-pv-incluir
              />
            </template>
            <p class="font-medium text-ink-gray-9" data-pv-propuesta>
              {{
                proposalText(
                  confirm.result.propuesta,
                  currency,
                  confirm.include,
                )
              }}
            </p>
            <Field
              v-if="adjustAmount"
              v-model="confirm.contra"
              type="select"
              :label="__('Against the account', null, 'ProveedorCredito')"
              :placeholder="__('Choose the account', null, 'ProveedorCredito')"
              :options="contraChoices"
              data-pv-contra
            />
          </template>
        </template>
        <ErrorMessage v-if="confirm.error" :message="confirm.error" />
      </div>
      <template #actions>
        <Button
          :label="
            confirm.result
              ? __('Done', null, 'ProveedorCredito')
              : __('Cancel', null, 'ProveedorCredito')
          "
          @click="confirm.open = false"
        />
        <Button
          v-if="!confirm.result"
          variant="solid"
          :label="__('Confirm', null, 'ProveedorCredito')"
          :loading="busy"
          :disabled="confirm.amount === '' || confirm.amount === null"
          data-pv-confirmar-cifra
          @click="sendFigure"
        />
        <Button
          v-else-if="adjustAmount && board.credit?.can_adjust"
          variant="solid"
          :label="__('Adjust', null, 'ProveedorCredito')"
          :loading="busy"
          :disabled="!confirm.contra"
          data-pv-ajustar
          @click="adjust"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Button, ErrorMessage, toast } from 'frappe-ui'
import {
  BottomSheet,
  DateField,
  Field,
  ListGroup,
  StatusChip,
  Switch,
} from '@/components/ui'
import ComprasPicker from '@/components/compras/ComprasPicker.vue'
import DiasStepper from '@/components/compras/porcomprar/DiasStepper.vue'
import { daysText, shortDay } from '@/components/compras/porcomprar/porComprar'
import { offerUndo, runUndo } from '@/composables/powerUndo'
import { errorText } from '@/utils/errorText'
import { saveSoon } from '@/utils/saveSoon'
import {
  accountOptions,
  asideLines,
  condicionesApi,
  confirmLabel,
  contraOptions,
  draftOf,
  draftProblem,
  figuresOf,
  heroOf,
  kindLabel,
  kinds,
  proposalAmount,
  proposalText,
  standingOf,
  valuesOf,
} from './proveedorCondiciones'

const props = defineProps({
  supplier: { type: String, required: true },
  supplierTitle: { type: String, default: '' },
})

const board = ref(null)
const error = ref('')
const busy = ref(false)
const asking = ref(false)
const accounts = ref([])
const days = reactive({ list: 0, lead: 0 })
const edit = reactive({
  open: false,
  draft: draftOf(null),
  start: '',
  error: '',
  closing: false,
})
const confirm = reactive({
  open: false,
  amount: '',
  on: '',
  result: null,
  contra: '',
  include: false,
  error: '',
})
const SAVE_AFTER_MS = 600
// The days save once the taps stop, or at once when the page leaves or shows
// another supplier.
const saves = saveSoon(SAVE_AFTER_MS)
let gone = false

const currency = computed(() => board.value?.credit?.currency || '')
const hero = computed(() => heroOf(board.value?.credit) || {})
const figures = computed(() => figuresOf(board.value?.credit))
const standing = computed(() => standingOf(board.value?.credit) || {})
const kindChoices = computed(() => kinds())
const kindText = computed(() => kindLabel(board.value?.credit?.kind))
const confirmWords = computed(() => confirmLabel(board.value?.credit?.kind))
const confirmedLabel = computed(() =>
  board.value?.credit?.confirmed_on
    ? __(
        'Confirm balance · {0}',
        [shortDay(board.value.credit.confirmed_on)],
        'ProveedorCredito',
      )
    : __('Confirm balance', null, 'ProveedorCredito'),
)
const aside = computed(() =>
  asideLines(confirm.result?.propuesta, currency.value),
)
const adjustAmount = computed(() =>
  proposalAmount(confirm.result?.propuesta, confirm.include),
)
const accountChoices = computed(() =>
  accountOptions(accounts.value, edit.draft.kind),
)
const contraChoices = computed(() =>
  contraOptions(confirm.result?.contras || []),
)
const editDirty = computed(() => JSON.stringify(edit.draft) !== edit.start)

function show(out) {
  board.value = out
  days.list = Number(out?.lista?.cadence_days) || 0
  days.lead = Number(out?.lead_days) || 0
}

async function load() {
  const supplier = props.supplier
  error.value = ''
  try {
    const out = await condicionesApi('condiciones', { supplier })
    if (supplier === props.supplier) show(out)
  } catch (e) {
    if (supplier === props.supplier) error.value = errorText(e)
  }
}

async function loadAccounts(kind) {
  try {
    const out = await condicionesApi('cuentas', {
      supplier: props.supplier,
      kind,
    })
    accounts.value = out.accounts || []
  } catch (e) {
    edit.error = errorText(e)
  }
}

function openEdit() {
  edit.draft = draftOf(board.value?.credit)
  edit.start = JSON.stringify(edit.draft)
  edit.error = ''
  edit.closing = false
  edit.open = true
  loadAccounts(edit.draft.kind)
}

watch(
  () => edit.draft.kind,
  (kind, old) => {
    if (edit.open && old && kind !== old) loadAccounts(kind)
  },
)

function pickLender(option) {
  edit.draft.lender = option?.value || ''
  edit.draft.lender_label = option?.label || ''
}

async function save(values) {
  busy.value = true
  try {
    const out = await condicionesApi('guardar_credito', {
      supplier: props.supplier,
      values,
    })
    show(out)
    const undo = out.undo
    const said = undo?.created
      ? __('Credit saved', null, 'ProveedorCredito')
      : __('Credit changed', null, 'ProveedorCredito')
    offerUndo(said, () =>
      runUndo(
        async () =>
          show(
            await condicionesApi('deshacer_credito', {
              supplier: props.supplier,
              name: undo.name,
            }),
          ),
        { done: __('Credit as it was', null, 'ProveedorCredito') },
      ),
    )
    return true
  } catch (e) {
    toast.error(errorText(e))
    return false
  } finally {
    busy.value = false
  }
}

async function saveDraft() {
  edit.error = draftProblem(edit.draft)
  if (edit.error) return
  if (await save(valuesOf(edit.draft))) edit.open = false
}

async function closeCredit() {
  if (!edit.closing) {
    edit.closing = true
    return
  }
  if (await save({ active: 0 })) edit.open = false
}

function openConfirm() {
  confirm.amount = ''
  confirm.on = localDay()
  confirm.result = null
  confirm.contra = ''
  confirm.include = false
  confirm.error = ''
  confirm.open = true
}

async function sendFigure() {
  busy.value = true
  confirm.error = ''
  try {
    const out = await condicionesApi('confirmar_saldo', {
      supplier: props.supplier,
      amount: Number(confirm.amount),
      on: confirm.on || undefined,
    })
    show(out)
    confirm.result = out.confirmacion || { explicacion: null }
    const name = out.credit?.name
    offerUndo(__('Balance confirmed', null, 'ProveedorCredito'), () =>
      runUndo(
        async () =>
          show(
            await condicionesApi('deshacer_confirmacion', {
              supplier: props.supplier,
              name,
            }),
          ),
        { done: __('Confirmation undone', null, 'ProveedorCredito') },
      ),
    )
  } catch (e) {
    confirm.error = errorText(e)
  } finally {
    busy.value = false
  }
}

async function adjust() {
  busy.value = true
  confirm.error = ''
  try {
    const proposal = confirm.result.propuesta
    const out = await condicionesApi('ajustar', {
      supplier: props.supplier,
      contra: confirm.contra,
      amount: adjustAmount.value,
      since: proposal.since || undefined,
      include_aside: confirm.include && proposal.aside_amount ? 1 : undefined,
    })
    show(out)
    confirm.open = false
    const entry = out.ajuste?.journal_entry
    offerUndo(__('Entry {0} posted', [entry], 'ProveedorCredito'), () =>
      runUndo(
        async () =>
          show(
            await condicionesApi('deshacer_ajuste', {
              supplier: props.supplier,
              journal_entry: entry,
            }),
          ),
        { done: __('Entry {0} cancelled', [entry], 'ProveedorCredito') },
      ),
    )
  } catch (e) {
    confirm.error = errorText(e)
  } finally {
    busy.value = false
  }
}

/** Today on this device's calendar («2026-12-07»), never the UTC one. */
function localDay(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

function setDays(which, value) {
  days[which] = value
  // the supplier as tapped: the save goes there whatever shows next
  const supplier = props.supplier
  const title = props.supplierTitle || supplier
  saves.later(which, async () => {
    try {
      const out = await condicionesApi('dias', {
        supplier,
        [which === 'list' ? 'list_days' : 'lead_days']: value,
      })
      if (supplier === props.supplier && !gone) show(out)
    } catch (e) {
      if (supplier === props.supplier && !gone) {
        toast.error(errorText(e))
        load()
        return
      }
      // the page shows another supplier or none: name whose days stayed
      const why = errorText(e)
      toast.error(
        which === 'list'
          ? __('The days between lists of {0} were not saved: {1}', [
              title,
              why,
            ])
          : __('The delivery days of {0} were not saved: {1}', [title, why]),
      )
    }
  })
}

async function askList() {
  asking.value = true
  try {
    const out = await condicionesApi('pedir_lista', {
      supplier: props.supplier,
    })
    if (out?.link) window.open(out.link, '_blank', 'noopener')
  } catch (e) {
    toast.error(errorText(e))
  } finally {
    asking.value = false
  }
}

onBeforeUnmount(() => {
  gone = true
  saves.now()
})

watch(
  () => props.supplier,
  () => {
    saves.now()
    load()
  },
  { immediate: true },
)

defineExpose({ load })
</script>
