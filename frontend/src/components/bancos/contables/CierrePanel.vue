<template>
  <!-- Closing a month: what is left to do, each thing a door to where it is
       done, and the lock as the last step. Where the tax app is installed, the
       month's taxes stand beside the books. -->
  <div
    class="mx-auto w-full max-w-4xl flex-none px-4 pb-24 lg:pb-10"
    data-tab-cierre
  >
    <PeriodoPaso
      class="pt-2"
      :from="month.from"
      :to="month.to"
      data-cierre-period
      @change="(next) => $emit('query', { mes: next.from.slice(0, 7) })"
    />

    <EmptyState
      v-if="problem"
      :state="problem.state"
      :title="
        problem.state === 'denied'
          ? __('You cannot see the close', null, 'Contabilidad')
          : __('The close could not be read', null, 'Contabilidad')
      "
      :message="problem.message"
      :action="
        problem.state === 'denied' ? '' : __('Retry', null, 'Contabilidad')
      "
      data-cierre-error
      @action="load"
    />
    <EmptyState
      v-else-if="!data"
      state="loading"
      :title="__('Reviewing the month…', null, 'Contabilidad')"
    />

    <div
      v-else
      class="grid gap-x-8 gap-y-6"
      :class="[
        data.sat_installed ? 'lg:grid-cols-2' : '',
        stale ? 'opacity-40' : '',
      ]"
      :aria-busy="stale || undefined"
    >
      <section class="min-w-0 space-y-3" data-cierre-hero>
        <h2
          class="title-face text-3xl font-semibold leading-tight text-ink-gray-9"
          data-cierre-titulo
        >
          {{ heading }}
        </h2>
        <!-- One mark per control and the lock: how far the month is. -->
        <div class="flex gap-1" aria-hidden="true">
          <span
            v-for="step in steps"
            :key="step.key"
            class="h-2 flex-1 rounded-full"
            :class="MARK[step.state]"
          />
        </div>

        <ListGroup
          tag="ul"
          :aria-label="__('Controls of the month', null, 'Contabilidad')"
          data-cierre-checklist
        >
          <li
            v-for="item in books"
            :key="item.key"
            :data-cierre-check="item.key"
          >
            <component
              :is="item.to ? RouterLink : 'div'"
              :to="item.to || undefined"
              class="flex min-h-14 items-center gap-3 px-4 py-2.5"
              :class="item.to ? 'state-layer' : ''"
            >
              <span
                :class="ICON[item.state]"
                class="size-5 flex-none"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span
                  class="block break-words text-md leading-snug"
                  :class="
                    item.state === 'ok'
                      ? 'text-ink-gray-7'
                      : 'font-medium text-ink-gray-9'
                  "
                  >{{ item.title }}</span
                >
                <span
                  v-if="item.detail"
                  class="num block text-base text-ink-gray-7"
                  >{{ item.detail }}</span
                >
              </span>
            </component>
            <div
              v-if="item.links?.length"
              class="-mt-1.5 flex flex-wrap gap-x-2 pb-1 pl-12 pr-4"
            >
              <RouterLink
                v-for="link in item.links"
                :key="link.label"
                :to="link.to"
                :class="chipClass(false)"
                data-cierre-borrador
                >{{ link.label }}</RouterLink
              >
            </div>
          </li>
          <li v-if="data.freeze.period_closing_voucher">
            <p class="flex min-h-14 items-center gap-3 px-4 py-2.5">
              <span
                :class="ICON.ok"
                class="size-5 flex-none"
                aria-hidden="true"
              />
              <span class="text-md text-ink-gray-7">{{
                __(
                  'Year closed with {0}',
                  [data.freeze.period_closing_voucher.name],
                  'Contabilidad',
                )
              }}</span>
            </p>
          </li>
          <li>
            <div class="space-y-3 px-4 py-3">
              <p class="flex items-center gap-3 text-md" data-cierre-lock-chip>
                <span
                  :class="
                    data.freeze.is_locked
                      ? 'lucide-lock text-ink-green-8'
                      : 'lucide-lock-open text-ink-gray-6'
                  "
                  class="size-5 flex-none"
                  aria-hidden="true"
                />
                <span class="text-ink-gray-9">{{ lockText }}</span>
              </p>
              <Button
                v-if="data.can_lock"
                class="w-full sm:w-auto"
                size="lg"
                :variant="canCloseNow ? 'solid' : 'subtle'"
                icon-left="lucide-lock"
                :label="
                  data.freeze.is_locked
                    ? __('Change the lock date', null, 'Contabilidad')
                    : __(
                        'Lock up to {0}',
                        [shortDay(data.period.end)],
                        'Contabilidad',
                      )
                "
                data-cierre-lock-open
                @click="openLock"
              />
              <p
                v-else-if="!data.freeze.is_locked"
                class="text-base text-ink-gray-7"
              >
                {{
                  __(
                    'An accounts manager locks the month.',
                    null,
                    'Contabilidad',
                  )
                }}
              </p>
            </div>
          </li>
        </ListGroup>
      </section>

      <section
        v-if="data.sat_installed"
        class="min-w-0 space-y-3"
        data-cierre-sat
      >
        <h2
          class="title-face text-3xl font-semibold leading-tight text-ink-gray-9"
        >
          {{ taxHeading }}
        </h2>
        <div v-if="taxes.length" class="flex gap-1" aria-hidden="true">
          <span
            v-for="item in taxes"
            :key="item.key"
            class="h-2 flex-1 rounded-full"
            :class="MARK[item.state]"
          />
        </div>
        <p
          v-if="data.sat_error"
          role="alert"
          class="rounded-6 bg-surface-amber-1 p-3 text-base text-ink-amber-8"
          data-cierre-sat-error
        >
          {{ data.sat_error }}
        </p>
        <ListGroup v-if="taxes.length" tag="ul">
          <li
            v-for="item in taxes"
            :key="item.key"
            :data-cierre-sat-check="item.key"
          >
            <component
              :is="item.href ? Anchor : 'div'"
              :href="item.href || undefined"
              class="flex min-h-14 items-center gap-3 px-4 py-2.5"
              :class="item.href ? 'state-layer' : ''"
            >
              <span
                :class="ICON[item.state]"
                class="size-5 flex-none"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span
                  class="block break-words text-md leading-snug"
                  :class="
                    item.state === 'ok'
                      ? 'text-ink-gray-7'
                      : 'font-medium text-ink-gray-9'
                  "
                  >{{ item.title }}</span
                >
                <span
                  v-if="item.state !== 'ok'"
                  class="block break-words text-base text-ink-gray-7"
                  >{{ item.detail }}</span
                >
              </span>
            </component>
          </li>
        </ListGroup>
        <Button
          class="w-full sm:w-auto"
          size="lg"
          icon-left="lucide-landmark"
          :label="__('Close the taxes in Contador', null, 'Contabilidad')"
          href="/contador/impuestos?tab=cierre"
          data-cierre-contador
        />
      </section>
    </div>

    <BottomSheet
      v-if="data && lockUsed"
      v-model:open="lockOpen"
      :title="__('Lock the books', null, 'Contabilidad')"
      :subtitle="
        __(
          'Nobody will add or change entries dated on or before that day.',
          null,
          'Contabilidad',
        )
      "
      :dismissible="!lockSaving"
    >
      <div class="space-y-3" data-lock-sheet>
        <p
          v-if="lockError"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-base text-ink-red-7"
          data-lock-error
        >
          {{ lockError }}
        </p>
        <p
          v-for="warning in warnings"
          :key="warning.text"
          class="rounded-6 p-3 text-base"
          :class="
            warning.bad
              ? 'bg-surface-red-1 text-ink-red-7'
              : 'bg-surface-amber-1 text-ink-amber-8'
          "
          data-lock-warning
        >
          {{ warning.text }}
        </p>
        <DateField
          v-model="lockDate"
          :label="__('Lock up to', null, 'Contabilidad')"
          mode="date"
          required
        />
      </div>
      <template #actions>
        <Button
          variant="solid"
          size="lg"
          :disabled="!lockDate || lockSaving"
          :loading="lockSaving"
          :label="__('Lock the books', null, 'Contabilidad')"
          data-lock-confirm
          @click="confirmLock"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, h, ref, shallowReactive, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import {
  BottomSheet,
  Button,
  DateField,
  EmptyState,
  ListGroup,
  chipClass,
} from '@/components/ui'
import { errorText, money } from '@/components/bancos/bancos'
import PeriodoPaso from '@/components/bancos/contables/PeriodoPaso.vue'
import { readProblem } from '@/components/bancos/contables/contable'
import {
  lastEndedMonth,
  periodOf,
  shortDay,
  todayIso,
} from '@/components/bancos/contables/periodos'
import { newRequestId, polizasApi } from '@/components/bancos/contables/poliza'
import { useReloadOnReturn } from '@/composables/reloadOnReturn'
import { tenantCurrency } from '@/utils/tenantFormat'

const ICON = {
  ok: 'lucide-circle-check text-ink-green-8',
  warn: 'lucide-circle-alert text-ink-amber-8',
  bad: 'lucide-circle-x text-ink-red-7',
}
const MARK = {
  ok: 'bg-surface-green-5',
  warn: 'bg-surface-amber-3',
  bad: 'bg-surface-red-7',
  waiting: 'bg-surface-gray-3',
}
const ORDER = { bad: 0, warn: 1, ok: 2 }
// Another app's page, in its own document.
const Anchor = (_, { slots, attrs }) => h('a', attrs, slots.default?.())
Anchor.inheritAttrs = false

const props = defineProps({
  company: { type: String, default: '' },
  /** YYYY-MM from the address; without it, the last month that ended. */
  mes: { type: String, default: '' },
})
const emit = defineEmits(['banner', 'loading', 'query'])

const month = computed(() =>
  /^\d{4}-\d{2}$/u.test(props.mes)
    ? periodOf('mes', `${props.mes}-01`)
    : lastEndedMonth(),
)

const readings = shallowReactive({})
const last = shallowRef(null)
const problem = ref(null)
const key = computed(() => `${props.company}|${month.value.from}`)
const stale = computed(() => !readings[key.value] && Boolean(last.value))
const data = computed(() => readings[key.value] || last.value)
const currency = computed(() => data.value?.currency || tenantCurrency())

const n = (count, one, many) => (count === 1 ? one : many)

// The drafts the server counted, each kind in the list where it is finished.
const draftLinks = computed(() => {
  const drafts = data.value?.drafts || {}
  const { start, end } = data.value?.period || {}
  const list = (doctype) => ({
    name: 'DocumentosTipo',
    params: { doctype },
    query: {
      de: JSON.stringify([
        ['docstatus', '=', 0],
        ['posting_date', 'between', [start, end]],
        ['company', '=', data.value?.company],
      ]),
      de_label: __('Drafts of the month', null, 'Contabilidad'),
    },
  })
  return [
    {
      count: drafts.journal_entries,
      label: n(
        drafts.journal_entries,
        __('1 journal entry', null, 'Contabilidad'),
        __('{0} journal entries', [drafts.journal_entries], 'Contabilidad'),
      ),
      to: {
        name: 'Polizas',
        query: {
          ...(props.company ? { empresa: props.company } : {}),
          estado: 'draft',
        },
      },
    },
    {
      count: drafts.sales_invoices,
      label: n(
        drafts.sales_invoices,
        __('1 sales invoice', null, 'Contabilidad'),
        __('{0} sales invoices', [drafts.sales_invoices], 'Contabilidad'),
      ),
      to: list('Sales Invoice'),
    },
    {
      count: drafts.purchase_invoices,
      label: n(
        drafts.purchase_invoices,
        __('1 supplier bill', null, 'Contabilidad'),
        __('{0} supplier bills', [drafts.purchase_invoices], 'Contabilidad'),
      ),
      to: list('Purchase Invoice'),
    },
    {
      count: drafts.payment_entries,
      label: n(
        drafts.payment_entries,
        __('1 payment', null, 'Contabilidad'),
        __('{0} payments', [drafts.payment_entries], 'Contabilidad'),
      ),
      to: list('Payment Entry'),
    },
  ].filter((link) => link.count > 0)
})

// Each control in the shop's words; one this page does not know keeps the
// server's own.
function wording(check) {
  const ok = check.estado === 'ok'
  const balance = data.value.trial_balance || {}
  switch (check.key) {
    case 'bancos_sin_conciliar':
      return {
        title: ok
          ? __('The bank matches the books', null, 'Contabilidad')
          : n(
              check.count,
              __('1 bank movement to match', null, 'Contabilidad'),
              __('{0} bank movements to match', [check.count], 'Contabilidad'),
            ),
      }
    case 'documentos_borrador':
      return {
        title: ok
          ? __('No drafts left', null, 'Contabilidad')
          : n(
              check.count,
              __('1 draft to finish', null, 'Contabilidad'),
              __('{0} drafts to finish', [check.count], 'Contabilidad'),
            ),
        ...(ok
          ? {}
          : draftLinks.value.length === 1
            ? { to: draftLinks.value[0].to, detail: draftLinks.value[0].label }
            : { to: null, links: draftLinks.value }),
      }
    case 'por_explicar':
      return {
        title: ok
          ? __('Every movement is explained', null, 'Contabilidad')
          : n(
              check.count,
              __('1 movement to explain', null, 'Contabilidad'),
              __('{0} movements to explain', [check.count], 'Contabilidad'),
            ),
        detail: ok || !check.amount ? '' : money(check.amount, currency.value),
      }
    case 'balanza_cuadrada':
      return {
        title: ok
          ? __('Debits and credits match', null, 'Contabilidad')
          : __(
              'Debits and credits are off by {0}',
              [money(balance.difference, currency.value)],
              'Contabilidad',
            ),
        detail: ok
          ? money(balance.debit, currency.value)
          : __(
              '{0} in debits, {1} in credits',
              [
                money(balance.debit, currency.value),
                money(balance.credit, currency.value),
              ],
              'Contabilidad',
            ),
      }
    default:
      return { title: check.label, detail: check.detail }
  }
}

const books = computed(() =>
  data.value.checks
    .filter((check) => check.key !== 'bloqueo_periodo')
    .map((check) => ({
      key: check.key,
      state: check.estado,
      to: check.estado === 'ok' ? null : check.route,
      ...wording(check),
    }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]),
)
const pending = computed(
  () => books.value.filter((item) => item.state !== 'ok').length,
)
const steps = computed(() => [
  ...books.value,
  { key: 'bloqueo', state: data.value.freeze.is_locked ? 'ok' : 'waiting' },
])
const heading = computed(() => {
  if (data.value.freeze.is_locked)
    return __('This month is closed', null, 'Contabilidad')
  if (!data.value.ready)
    return __('The books do not balance', null, 'Contabilidad')
  if (pending.value)
    return n(
      pending.value,
      __('1 thing left before closing', null, 'Contabilidad'),
      __('{0} things left before closing', [pending.value], 'Contabilidad'),
    )
  return month.value.to >= todayIso()
    ? __('In order so far', null, 'Contabilidad')
    : __('Ready to close', null, 'Contabilidad')
})
// The filled button is the next step only when nothing else is.
const canCloseNow = computed(
  () =>
    !data.value.freeze.is_locked &&
    data.value.ready &&
    !pending.value &&
    month.value.to < todayIso(),
)
const lockText = computed(() => {
  const { is_locked: locked, acc_frozen_upto: upto } = data.value.freeze
  if (locked) return __('Locked up to {0}', [shortDay(upto)], 'Contabilidad')
  return upto
    ? __('Open. Last lock: {0}', [shortDay(upto)], 'Contabilidad')
    : __('Open. It has never been locked.', null, 'Contabilidad')
})

const taxes = computed(() =>
  (data.value.sat_cierre?.checks || [])
    .map((check) => ({
      key: check.key,
      state: check.estado,
      title: check.titulo || check.label,
      detail: check.detail,
      href:
        check.estado !== 'ok' && check.accion?.ruta
          ? `/contador${check.accion.ruta}`
          : '',
    }))
    .sort((a, b) => ORDER[a.state] - ORDER[b.state]),
)
const taxHeading = computed(() => {
  const left = taxes.value.filter((item) => item.state !== 'ok').length
  if (!taxes.value.length) return __('Taxes', null, 'Contabilidad')
  if (!left) return __('Taxes in order', null, 'Contabilidad')
  return n(
    left,
    __('1 tax step left', null, 'Contabilidad'),
    __('{0} tax steps left', [left], 'Contabilidad'),
  )
})

let sequence = 0
async function load() {
  const mine = ++sequence
  const asked = key.value
  const [year, number] = month.value.from.split('-').map(Number)
  emit('loading', true)
  problem.value = null
  try {
    const answer = await polizasApi('cierre_estado', {
      company: props.company,
      year,
      month: number,
    })
    readings[asked] = answer
    if (mine === sequence) last.value = answer
  } catch (error) {
    if (mine === sequence && !readings[asked])
      problem.value = readProblem(error)
  } finally {
    if (mine === sequence) emit('loading', false)
  }
}
watch(key, load, { immediate: true })
useReloadOnReturn(() => lockOpen.value || load(), { minIntervalMs: 30000 })

const lockOpen = ref(false)
const lockUsed = ref(false)
const lockSaving = ref(false)
const lockError = ref('')
const lockDate = ref('')
const lockRequestId = ref('')

function openLock() {
  lockDate.value = data.value.period.end || todayIso()
  lockError.value = ''
  lockRequestId.value = newRequestId('lock')
  lockUsed.value = true
  lockOpen.value = true
}
const warnings = computed(() =>
  [
    !data.value.ready && {
      bad: true,
      text: __(
        'The month’s debits and credits do not match. Review them before locking.',
        null,
        'Contabilidad',
      ),
    },
    data.value.ready &&
      pending.value > 0 && {
        text: __(
          'There are things left to review in this month.',
          null,
          'Contabilidad',
        ),
      },
    lockDate.value >= todayIso() && {
      bad: true,
      text: __(
        'That day has not passed: today’s sales and payments could not be recorded.',
        null,
        'Contabilidad',
      ),
    },
  ].filter(Boolean),
)

async function confirmLock() {
  if (!lockDate.value || lockSaving.value) return
  lockSaving.value = true
  lockError.value = ''
  try {
    const locked = await polizasApi('bloquear_periodo', {
      company: props.company || data.value.company || '',
      upto_date: lockDate.value,
      request_id: lockRequestId.value,
    })
    lockOpen.value = false
    emit(
      'banner',
      __(
        'Books locked up to {0}.',
        [shortDay(locked.acc_frozen_upto)],
        'Contabilidad',
      ),
    )
    // The lock reaches every month before it, so no kept reading stands.
    for (const kept of Object.keys(readings)) delete readings[kept]
    await load()
  } catch (error) {
    lockError.value = errorText(error)
  } finally {
    lockSaving.value = false
  }
}
</script>
