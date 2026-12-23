<template>
  <!-- What the team paid out of pocket: what is still owed to them first, and
       one sheet to write down a new one for Contabilidad. -->
  <div class="space-y-3" data-testid="gastos-reembolso-panel">
    <p
      v-if="board"
      class="title-face flex min-h-11 items-center text-2xl font-semibold leading-tight text-ink-gray-9"
      data-titular
    >
      {{ headline }}
    </p>
    <EmptyState
      v-if="problem && !board"
      role="alert"
      state="error"
      :title="__('The expenses did not load', null, 'Asistencia')"
      :message="problem"
      :action="__('Try again', null, 'Asistencia')"
      @action="load"
    />
    <EmptyState
      v-else-if="!board"
      state="loading"
      :title="__('Loading expenses…', null, 'Asistencia')"
    />
    <EmptyState
      v-else-if="!items.length"
      :title="__('No team expenses yet', null, 'Asistencia')"
      :message="
        __(
          'What someone pays with their own money goes here.',
          null,
          'Asistencia',
        )
      "
      :action="board.can_create ? __('Write one down', null, 'Asistencia') : ''"
      @action="open"
    />
    <template v-else>
      <FilterChips
        class="-mx-4"
        :model-value="view"
        :chips="viewChips"
        :label="__('Team expenses', null, 'Asistencia')"
        @update:model-value="(value) => (view = value || '')"
      />
      <EmptyState
        v-if="!shown.length"
        :title="__('Nothing here', null, 'Asistencia')"
        :action="view ? __('See all', null, 'Asistencia') : ''"
        @action="view = ''"
      />
      <ListGroup v-else tag="ul" data-testid="gastos-list">
        <li v-for="item in shown" :key="item.name">
          <ListRow
            :title="item.employee_name || item.employee"
            :meta="formatMoney(item.amount, item.currency || board.currency)"
            :to="
              item.sending
                ? null
                : documentRoute(item.doctype, item.name, { boot: shellBoot })
            "
            :data-gasto-name="item.name"
          >
            <template #subtitle>
              <span class="block truncate">{{
                [item.category, formatDate(item.expense_date), item.description]
                  .filter(Boolean)
                  .join(', ')
              }}</span>
              <span
                class="block truncate"
                :class="item.has_receipt ? '' : 'text-ink-amber-8'"
                >{{
                  item.has_receipt
                    ? item.receipt_ref || __('With receipt', null, 'Asistencia')
                    : __('No receipt', null, 'Asistencia')
                }}</span
              >
            </template>
            <template #trailing>
              <span
                class="text-sm"
                :class="INK[item.estado] || 'text-ink-gray-6'"
                >{{
                  item.sending
                    ? __('Saving…', null, 'Asistencia')
                    : stateWord(item.estado)
                }}</span
              >
            </template>
          </ListRow>
        </li>
      </ListGroup>
    </template>
    <Fab
      v-if="board?.can_create && items.length && phone"
      :label="__('New expense', null, 'Asistencia')"
      data-nuevo
      @click="open"
    />
    <div v-else-if="board?.can_create && items.length" class="flex">
      <Button
        icon-left="lucide-plus"
        :label="__('New expense', null, 'Asistencia')"
        data-nuevo
        @click="open"
      />
    </div>
    <BottomSheet
      v-model:open="writing"
      :title="__('New expense', null, 'Asistencia')"
      :dismissible="!form.amount"
    >
      <form class="space-y-3" data-testid="gasto-form" @submit.prevent="save">
        <Field
          v-model="form.amount"
          type="money"
          :label="__('How much', null, 'Asistencia')"
          :currency="board?.currency || ''"
          data-autofocus
          data-testid="gasto-amount"
        />
        <Field
          v-model="form.employee"
          type="select"
          :label="__('Who paid', null, 'Asistencia')"
          :options="
            (board?.employees || []).map((e) => ({
              value: e.name,
              label: e.employee_name,
            }))
          "
          data-testid="gasto-employee"
        />
        <Field
          v-model="form.category"
          type="select"
          :label="__('What for', null, 'Asistencia')"
          :options="
            (board?.categories || []).map((c) => ({ value: c, label: c }))
          "
          data-testid="gasto-category"
        />
        <DateField
          v-model="form.expense_date"
          :label="__('Day of the receipt', null, 'Asistencia')"
          required
          data-testid="gasto-date"
        />
        <Field
          v-model="form.receipt_ref"
          :label="__('Receipt number', null, 'Asistencia')"
          maxlength="120"
          data-testid="gasto-receipt-ref"
        />
        <Field
          v-model="form.description"
          :label="__('Note', null, 'Asistencia')"
          maxlength="240"
          data-testid="gasto-description"
        />
        <p v-if="refused" role="alert" class="text-sm text-ink-red-7">
          {{ refused }}
        </p>
      </form>
      <template #actions>
        <Button
          :label="__('Cancel', null, 'Asistencia')"
          @click="writing = false"
        />
        <Button
          variant="solid"
          :label="__('Send to Contabilidad as a draft', null, 'Asistencia')"
          :disabled="
            !(Number(form.amount) > 0) || !form.employee || !form.category
          "
          data-testid="gasto-submit"
          @click="save"
        />
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  DateField,
  EmptyState,
  Fab,
  Field,
  FilterChips,
  ListGroup,
  ListRow,
} from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import { comprasApi } from '@/composables/useCompras'
import { documentRoute } from '@/documentos/registry'
import { formatDate, formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

const API = 'doco.workspaces.equipo_turnos_gastos.'
const props = defineProps({
  company: { type: String, default: '' },
  today: { type: String, required: true },
  search: { type: String, default: '' },
})

const INK = {
  borrador: 'text-ink-amber-8',
  aprobado: 'text-ink-green-8',
  rechazado: 'text-ink-red-7',
}
const STATES = ['borrador', 'pendiente', 'aprobado', 'rechazado']
function stateWord(state) {
  return (
    {
      borrador: __('Draft', null, 'Asistencia'),
      pendiente: __('Waiting', null, 'Asistencia'),
      aprobado: __('Approved', null, 'Asistencia'),
      rechazado: __('Refused', null, 'Asistencia'),
    }[state] || state
  )
}

const board = ref(null)
const problem = ref('')
const view = ref('')
const writingNow = ref(null)
const items = computed(() => [
  ...(writingNow.value ? [writingNow.value] : []),
  ...(board.value?.items || []),
])
const viewChips = computed(() =>
  [
    { value: '', label: __('All', null, 'Asistencia') },
    ...STATES.map((value) => ({ value, label: stateWord(value) })),
  ]
    .map((chip) => ({
      ...chip,
      count: items.value.filter((i) => !chip.value || i.estado === chip.value)
        .length,
    }))
    .filter((chip) => !chip.value || chip.count || chip.value === view.value),
)
const shown = computed(() =>
  items.value.filter(
    (item) =>
      (!view.value || item.estado === view.value) &&
      matchTokens(
        props.search,
        item.employee_name,
        item.category,
        item.receipt_ref,
        item.description,
        item.name,
      ),
  ),
)
const headline = computed(() => {
  const owed = Number(board.value?.kpis?.monto_pendiente || 0)
  return owed
    ? __(
        '{0} to pay back',
        [formatMoney(owed, board.value.currency)],
        'Asistencia',
      )
    : __('Nobody is owed anything', null, 'Asistencia')
})

let ticket = 0
async function load() {
  const mine = ++ticket
  problem.value = ''
  const args = { estado: 'todos', limit: 50 }
  if (props.company) args.company = props.company
  try {
    const got = await comprasApi(`${API}listar_gastos_reembolso`, args)
    if (mine !== ticket) return
    board.value = got
    writingNow.value = null
  } catch (error) {
    if (mine !== ticket) return
    problem.value = errorText(
      error,
      __('The server did not answer.', null, 'Asistencia'),
    )
    if (board.value) toast.error(problem.value)
  }
}

const writing = ref(false)
const refused = ref('')
const form = reactive({
  employee: '',
  expense_date: '',
  category: '',
  amount: '',
  receipt_ref: '',
  description: '',
})
function open() {
  refused.value = ''
  Object.assign(form, {
    employee: form.employee || board.value.employees?.[0]?.name || '',
    category: form.category || board.value.categories?.[0] || '',
    expense_date: props.today,
    amount: '',
    receipt_ref: '',
    description: '',
  })
  writing.value = true
}
// On the list at the tap; a refusal opens the sheet again with what was written.
async function save() {
  const args = { ...form, amount: Number(form.amount) }
  writingNow.value = {
    ...args,
    name: 'nuevo',
    sending: true,
    estado: 'borrador',
    has_receipt: Boolean(form.receipt_ref),
    employee_name: board.value.employees.find((e) => e.name === form.employee)
      ?.employee_name,
  }
  writing.value = false
  refused.value = ''
  try {
    const got = await comprasApi(`${API}crear_borrador_gasto_empleado`, {
      ...args,
      company: props.company || board.value.company || '',
    })
    toast.success(
      got?.message || __('Draft ready for Contabilidad', null, 'Asistencia'),
    )
    load()
  } catch (error) {
    writingNow.value = null
    refused.value = errorText(
      error,
      __('The expense was not saved. Try again.', null, 'Asistencia'),
    )
    writing.value = true
  }
}
watch(() => props.company, load)
onMounted(load)
</script>
