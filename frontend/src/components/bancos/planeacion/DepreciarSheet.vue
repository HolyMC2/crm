<template>
  <!-- The depreciation still to book, up to a date: what it is made of, then
       booked, or left as a draft for whoever reviews. -->
  <BottomSheet
    v-model:open="open"
    :title="__('Book depreciation', null, 'Planeación')"
    :dismissible="!saving"
    layer="bancos-depreciar"
  >
    <div class="space-y-3 pb-2">
      <Fecha
        v-model="until"
        required
        :label="__('Up to', null, 'Planeación')"
        data-testid="input-dep-date"
      />
      <p
        v-if="problem"
        role="alert"
        class="text-base text-ink-red-7"
        data-testid="dep-error"
      >
        {{ problem }}
      </p>
      <EmptyState
        v-if="!due && !problem"
        state="loading"
        :title="__('Adding up what is due…', null, 'Planeación')"
      />
      <p
        v-else-if="due && !due.count"
        class="py-3 text-base text-[var(--muelle-on-surface-variant)]"
        data-testid="dep-empty"
      >
        {{
          __(
            'Nothing left to book up to {0}.',
            [date(due.as_of_date)],
            'Planeación',
          )
        }}
      </p>
      <ul v-else-if="due" class="num text-base" data-testid="dep-preview">
        <li
          v-for="row in due.rows"
          :key="row.schedule_row || row.asset + row.schedule_date"
          class="flex items-baseline justify-between gap-3 border-b border-outline-gray-1 py-2.5"
        >
          <span class="min-w-0 break-words text-ink-gray-8"
            >{{ row.asset_name }}
            <span
              class="block text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ date(row.schedule_date) }}</span
            ></span
          >
          <span class="flex-none text-ink-gray-9">{{
            money(row.depreciation_amount, code)
          }}</span>
        </li>
        <li
          class="flex justify-between gap-3 py-2.5 font-semibold text-ink-gray-9"
        >
          <span>{{ __('Total', null, 'Planeación') }}</span>
          <span>{{ money(due.total_amount, code) }}</span>
        </li>
      </ul>
    </div>
    <template #actions>
      <Button
        v-if="canDraft"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Leave the month as a draft', null, 'Planeación')"
        :disabled="!until || saving === 'book'"
        :loading="saving === 'draft'"
        data-testid="btn-batch-dep-draft"
        @click="draft"
      />
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="
          due?.count
            ? __('Book {0}', [money(due.total_amount, code)], 'Planeación')
            : __('Nothing to book', null, 'Planeación')
        "
        :disabled="!due?.count || saving === 'draft'"
        :loading="saving === 'book'"
        data-testid="btn-confirm-dep"
        @click="book"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet, Button, EmptyState } from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { money } from '@/components/bancos/bancos'
import Fecha from './Fecha.vue'
import { date, planApi, why } from './lectura'

const props = defineProps({
  company: { type: String, default: '' },
  currency: { type: String, default: '' },
  today: { type: String, default: '' },
  canDraft: { type: Boolean, default: false },
})
// `done` carries the sentence that says what happened
const emit = defineEmits(['done'])
const open = defineModel('open', { type: Boolean, default: false })
const assets = planApi('activos_monedas')
const cycle = planApi('activos_ciclo')

const until = ref('')
const due = ref(null)
const problem = ref('')
// '' | 'book' | 'draft': the write on its way
const saving = ref('')
let requestId = ''
const code = computed(() => due.value?.currency || props.currency)

let turn = 0
async function load() {
  const mine = ++turn
  due.value = null
  problem.value = ''
  try {
    const answer = await assets('depreciacion_pendiente', {
      company: props.company,
      as_of_date: until.value,
    })
    if (mine === turn) due.value = answer
  } catch (error) {
    if (mine === turn) problem.value = why(error)
  }
}

async function send(kind, run, words) {
  saving.value = kind
  problem.value = ''
  try {
    const answer = await run()
    open.value = false
    emit('done', words(answer))
  } catch (error) {
    problem.value = why(error)
  } finally {
    saving.value = ''
  }
}
const book = () =>
  send(
    'book',
    () =>
      assets('ejecutar_depreciacion', {
        company: props.company,
        as_of_date: until.value,
        request_id: requestId,
      }),
    (answer) =>
      __(
        'Booked {0} of depreciation',
        [money(answer.total_amount, code.value)],
        'Planeación',
      ),
  )
const draft = () =>
  send(
    'draft',
    () =>
      cycle('generar_borrador_depreciacion_mes', {
        company: props.company,
        posting_date: until.value,
      }),
    (answer) =>
      // One draft per day of the calendar: several when months were left unbooked.
      answer?.journal_entries?.length > 1
        ? __(
            '{0} drafts for {1} are waiting for review',
            [
              answer.journal_entries.length,
              money(answer.total_amount, code.value),
            ],
            'Planeación',
          )
        : answer?.journal_entry
          ? __(
              'Draft {0} for {1} is waiting for review',
              [answer.journal_entry, money(answer.total_amount, code.value)],
              'Planeación',
            )
          : __('Nothing to book', null, 'Planeación'),
  )

watch(
  open,
  (now) => {
    if (!now) return
    requestId = newRequestId()
    until.value = ''
    until.value = props.today
  },
  { immediate: true },
)
watch(
  () => [open.value, until.value],
  ([now, day]) => {
    if (now && day) load()
  },
  { immediate: true },
)
</script>
