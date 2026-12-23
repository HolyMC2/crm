<template>
  <!-- Books the difference today's rates make on each balance. -->
  <BottomSheet
    v-model:open="open"
    :title="__('Book the difference', null, 'Planeación')"
    :dismissible="!saving"
    layer="bancos-revaluar"
  >
    <div class="space-y-3 pb-2">
      <div>
        <p class="mb-0.5 text-xs font-medium text-ink-gray-6">
          {{ __('Date', null, 'Planeación') }}
        </p>
        <DateField
          v-model="when"
          required
          :label="__('Date', null, 'Planeación')"
          data-testid="input-reval-date"
        />
      </div>
      <ul class="num text-base" data-testid="reval-preview">
        <li
          v-for="row in rows"
          :key="`${row.account}${row.party}${row.currency}`"
          class="flex items-baseline justify-between gap-3 border-b border-outline-gray-1 py-2.5"
        >
          <span class="min-w-0 break-words text-ink-gray-8"
            >{{ row.account_name
            }}<span
              v-if="row.party"
              class="block text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ row.party }}</span
            ></span
          >
          <span
            class="flex-none"
            :class="
              row.unrealized_gain_loss < 0
                ? 'text-ink-red-7'
                : 'text-ink-gray-9'
            "
            >{{ signedMoney(row.unrealized_gain_loss, currency) }}</span
          >
        </li>
        <li
          class="flex justify-between gap-3 py-2.5 font-semibold text-ink-gray-9"
        >
          <span>{{ __('Total', null, 'Planeación') }}</span>
          <span>{{ signedMoney(total, currency) }}</span>
        </li>
      </ul>
      <p
        v-if="problem"
        role="alert"
        class="text-base text-ink-red-7"
        data-testid="reval-error"
      >
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <Button
        variant="solid"
        size="lg"
        class="min-h-11 w-full"
        :label="__('Book {0}', [signedMoney(total, currency)], 'Planeación')"
        :disabled="!rows.length"
        :loading="saving"
        data-testid="btn-confirm-reval"
        @click="book"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet, Button, DateField } from '@/components/ui'
import { newRequestId } from '@/composables/useTapWrites'
import { signedMoney } from '@/components/bancos/bancos'
import { changedRows } from './monedas'
import { planApi, why } from './lectura'

const props = defineProps({ data: { type: Object, default: null } })
const emit = defineEmits(['done'])
const open = defineModel('open', { type: Boolean, default: false })
const api = planApi('activos_monedas')

const when = ref('')
const saving = ref(false)
const problem = ref('')
let requestId = ''
const currency = computed(() => props.data?.company_currency || '')
const rows = computed(() => changedRows(props.data))
const total = computed(() =>
  rows.value.reduce(
    (all, row) => all + (Number(row.unrealized_gain_loss) || 0),
    0,
  ),
)

async function book() {
  saving.value = true
  problem.value = ''
  try {
    const answer = await api('revaluar_monedas', {
      company: props.data.company,
      posting_date: when.value,
      request_id: requestId,
    })
    open.value = false
    emit(
      'done',
      answer.voucher_name
        ? __(
            'Booked {0} in {1}',
            [
              signedMoney(
                answer.net_fx_impact,
                answer.currency || currency.value,
              ),
              answer.voucher_name,
            ],
            'Planeación',
          )
        : __('There was no difference to book', null, 'Planeación'),
    )
  } catch (error) {
    problem.value = why(error)
  } finally {
    saving.value = false
  }
}
watch(
  open,
  (now) => {
    if (!now) return
    requestId = newRequestId()
    problem.value = ''
    when.value = props.data?.as_of_date || ''
  },
  { immediate: true },
)
</script>
