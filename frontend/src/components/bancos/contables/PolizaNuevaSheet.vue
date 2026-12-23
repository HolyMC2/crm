<template>
  <!-- A journal entry by hand: its lines, and at the foot, always in sight,
       what is left to balance beside the button that saves it. -->
  <BottomSheet
    v-model:open="open"
    :title="__('New journal entry', null, 'Contabilidad')"
    :dismissible="!saving"
  >
    <div class="space-y-3" data-poliza-composer>
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-base text-ink-red-7"
        data-composer-error
      >
        {{ problem }}
      </p>

      <Field
        v-model="form.user_remark"
        :label="__('Concept', null, 'Contabilidad')"
        data-composer-remark
      />
      <Field
        v-model="form.voucher_type"
        type="select"
        :label="__('Kind of entry', null, 'Contabilidad')"
        :options="voucherTypes"
      />
      <DateField
        v-model="form.posting_date"
        :label="__('Entry date', null, 'Contabilidad')"
        mode="date"
        required
      />

      <ListGroup data-composer-lines>
        <div
          v-for="(line, idx) in form.lines"
          :key="line.id"
          class="space-y-2 p-3"
          :data-composer-line="idx"
        >
          <div class="flex items-center gap-1">
            <Field
              v-model="line.account"
              class="min-w-0 flex-1"
              type="select"
              :label="__('Account {0}', [idx + 1], 'Contabilidad')"
              :options="accounts"
              :data-line-account="idx"
            />
            <button
              v-if="form.lines.length > 2"
              type="button"
              class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7"
              :aria-label="__('Remove line {0}', [idx + 1], 'Contabilidad')"
              :title="__('Remove line {0}', [idx + 1], 'Contabilidad')"
              :data-composer-remove-line="idx"
              @click="form.lines.splice(idx, 1)"
            >
              <span class="lucide-trash-2 size-5" aria-hidden="true" />
            </button>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <Field
              :model-value="line.debit"
              type="money"
              :currency="currency"
              :label="__('Debit', null, 'Contabilidad')"
              :data-line-debit="idx"
              @update:model-value="(value) => fill(line, 'debit', value)"
            />
            <Field
              :model-value="line.credit"
              type="money"
              :currency="currency"
              :label="__('Credit', null, 'Contabilidad')"
              :data-line-credit="idx"
              @update:model-value="(value) => fill(line, 'credit', value)"
            />
          </div>
          <Field
            v-model="line.user_remark"
            :label="__('Note (optional)', null, 'Contabilidad')"
          />
        </div>
      </ListGroup>
      <Button
        icon-left="lucide-plus"
        size="lg"
        :label="__('Add a line', null, 'Contabilidad')"
        data-composer-add-line
        @click="form.lines.push(blankLine())"
      />

      <Switch
        v-if="data.can_submit"
        v-model="form.submit"
        :label="__('Post it when saving', null, 'Contabilidad')"
        data-composer-submit-switch
      />
    </div>

    <template #actions>
      <div
        class="flex flex-wrap items-baseline gap-x-4 text-base text-ink-gray-7"
        aria-live="polite"
        data-composer-balance
      >
        <span
          class="font-medium"
          :class="
            balanced
              ? 'text-ink-green-8'
              : missing > 0
                ? 'text-ink-red-7'
                : 'text-ink-gray-7'
          "
          data-composer-balance-text
          >{{ balanceText }}</span
        >
        <span class="num ml-auto"
          >{{ __('Debits', null, 'Contabilidad') }}
          <span data-composer-total-debit>{{
            money(debits / 100, currency)
          }}</span></span
        >
        <span class="num"
          >{{ __('Credits', null, 'Contabilidad') }}
          <span data-composer-total-credit>{{
            money(credits / 100, currency)
          }}</span></span
        >
      </div>
      <Button
        variant="solid"
        size="lg"
        :disabled="!ready || saving"
        :loading="saving"
        :label="
          posts
            ? __('Post the entry', null, 'Contabilidad')
            : __('Save draft', null, 'Contabilidad')
        "
        data-poliza-submit
        @click="save"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import {
  BottomSheet,
  Button,
  DateField,
  Field,
  ListGroup,
  Switch,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import { todayIso } from '@/components/bancos/contables/periodos'
import {
  newRequestId,
  polizasApi,
  voucherTypeLabel,
} from '@/components/bancos/contables/poliza'

const props = defineProps({
  /** The list's answer: the accounts, the kinds and what this person may do. */
  data: { type: Object, required: true },
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
})
const emit = defineEmits(['saved'])
const open = defineModel('open', { type: Boolean, default: false })

let lineId = 1
const blankLine = () => ({
  id: lineId++,
  account: '',
  debit: '',
  credit: '',
  user_remark: '',
})
const blankForm = () => ({
  posting_date: todayIso(),
  voucher_type: 'Journal Entry',
  user_remark: '',
  submit: Boolean(props.data.can_submit),
  lines: [blankLine(), blankLine()],
})

const form = reactive(blankForm())
const saving = ref(false)
const problem = ref('')
const requestId = ref('')
watch(
  open,
  (is) => {
    if (!is) return
    problem.value = ''
    requestId.value = newRequestId('je')
    Object.assign(form, blankForm())
  },
  { immediate: true },
)

const voucherTypes = computed(() =>
  (props.data.voucher_types || ['Journal Entry']).map((value) => ({
    value,
    label: voucherTypeLabel(value),
  })),
)
const accounts = computed(() =>
  (props.data.accounts || []).map((a) => ({
    value: a.name,
    label: a.account_number ? `${a.account_number} · ${a.label}` : a.label,
  })),
)

// One side per line: an amount on one clears the other.
function fill(line, side, value) {
  line[side] = value
  if (toCents(value) > 0) line[side === 'debit' ? 'credit' : 'debit'] = ''
}
function toCents(raw) {
  const cleaned = String(raw ?? '')
    .replace(/,/g, '')
    .trim()
  if (!cleaned) return 0
  const n = Number(cleaned)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}

const lines = computed(() =>
  form.lines.map((line) => ({
    account: String(line.account || '').trim(),
    debit: toCents(line.debit),
    credit: toCents(line.credit),
    user_remark: String(line.user_remark || '').trim(),
  })),
)
const total = (side) =>
  lines.value.reduce((sum, line) => sum + (line[side] || 0), 0)
const debits = computed(() => total('debit'))
const credits = computed(() => total('credit'))
const missing = computed(() => Math.abs(debits.value - credits.value))
const balanced = computed(
  () =>
    lines.value.every((l) => !Number.isNaN(l.debit + l.credit)) &&
    debits.value > 0 &&
    missing.value === 0,
)
const ready = computed(
  () =>
    Boolean(form.posting_date) &&
    balanced.value &&
    lines.value.every((l) => l.account && l.debit > 0 !== l.credit > 0),
)
const posts = computed(() => Boolean(form.submit && props.data.can_submit))
const balanceText = computed(() => {
  if (balanced.value)
    return ready.value
      ? __('It balances', null, 'Contabilidad')
      : __(
          'It balances. Each line needs its account and one amount.',
          null,
          'Contabilidad',
        )
  return missing.value > 0
    ? __(
        '{0} left to balance',
        [money(missing.value / 100, props.currency)],
        'Contabilidad',
      )
    : __('Write one debit and one credit', null, 'Contabilidad')
})

async function save() {
  if (!ready.value || saving.value) return
  saving.value = true
  problem.value = ''
  try {
    const saved = await polizasApi('crear_poliza', {
      company: props.company,
      posting_date: form.posting_date,
      user_remark: form.user_remark,
      voucher_type: form.voucher_type,
      accounts: JSON.stringify(
        lines.value.map((l) => ({
          account: l.account,
          debit: l.debit / 100,
          credit: l.credit / 100,
          ...(l.user_remark ? { user_remark: l.user_remark } : {}),
        })),
      ),
      submit: posts.value ? 1 : 0,
      request_id: requestId.value,
    })
    open.value = false
    emit(
      'saved',
      saved.docstatus === 1
        ? __('Entry {0} posted.', [saved.name], 'Contabilidad')
        : __('Draft {0} saved.', [saved.name], 'Contabilidad'),
    )
  } catch (error) {
    problem.value = errorText(error)
  } finally {
    saving.value = false
  }
}
</script>
