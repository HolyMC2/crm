<template>
  <!-- A person on the team. The bar names them (photo, state, job); the island
       reaches them, the bolt holds the next steps and «⋯» every tool. The hero
       is their week: where they are now and seven days of plan against clock.
       Then what they are owed, their hours, goals and vacation as doors, how
       they are doing, their data, and in the side column what the shop decided
       for them. A vacation request the page was opened for leads, with its
       one decision. -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      island
      :back="true"
      :back-label="__('Back to Equipo')"
      :title="shown ? shownName : ''"
      :bell="isPhone"
      :loading="!!shown && !person"
      @back="onBack"
    >
      <template v-if="shown" #title>
        <div class="flex min-h-12 min-w-0 items-center gap-3 px-3 py-1.5">
          <img
            v-if="shown.image"
            :src="shown.image"
            alt=""
            class="size-11 flex-none rounded-full object-cover"
          />
          <!-- Name, then the state chip with the job title, then the company
               on its own line: each wraps, none is cut to «Grupo …». -->
          <div class="flex min-w-0 flex-col justify-center">
            <span
              class="title-face line-clamp-2 break-words text-xl font-semibold leading-tight [text-wrap:balance]"
              data-appbar-title
              >{{ shownName }}</span
            >
            <span
              v-if="chip || kindLines.length"
              class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5"
            >
              <StatusChip
                v-if="chip"
                :label="chip.label"
                :tone="chip.tone"
                data-testid="equipo-status"
              />
              <span
                v-if="kindLines[0]"
                class="min-w-0 break-words text-sm leading-tight text-ink-gray-6"
                data-testid="equipo-kind"
                >{{ kindLines[0] }}</span
              >
            </span>
            <span
              v-if="kindLines[1] || serviceLine"
              class="flex min-w-0 flex-wrap gap-x-3 text-sm leading-tight text-ink-gray-6"
            >
              <span
                v-if="kindLines[1]"
                class="min-w-0 break-words"
                data-testid="equipo-kind"
                >{{ kindLines[1] }}</span
              >
              <span v-if="serviceLine" data-testid="equipo-service">{{
                serviceLine
              }}</span>
            </span>
          </div>
        </div>
      </template>
      <template #actions>
        <RecordIsland
          v-if="person"
          :reach="kit.record.value?.header?.reach || {}"
          :who="shownName"
          :groups="boltGroups"
          :phone="isPhone"
          :subtitle="kit.scopeTitle.value"
          @pick="onBolt"
          @tools="kit.openTools()"
        />
      </template>
    </AppBar>

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <EmptyState
        v-if="failure"
        role="alert"
        state="error"
        :title="failure.title"
        :message="failure.detail"
        :action="__('Retry', null, 'Equipo')"
        @action="load"
      />
      <EmptyState
        v-else-if="!person"
        role="status"
        state="loading"
        :title="__('Loading person…')"
      />

      <div
        v-else
        class="mx-auto grid w-full max-w-6xl gap-x-6 lg:grid-cols-[minmax(0,1fr)_22rem]"
      >
        <div class="flex min-w-0 flex-col gap-5 pt-4">
          <div
            v-if="notice"
            role="status"
            class="mx-4 flex items-start gap-2 rounded-6 bg-surface-green-1 p-3 text-base text-ink-green-8"
          >
            <span
              class="lucide-circle-check size-5 flex-none"
              aria-hidden="true"
            />
            {{ notice }}
          </div>
          <div
            v-if="problem"
            role="alert"
            class="mx-4 space-y-2 rounded-6 bg-surface-red-1 p-3 text-base text-ink-red-7"
          >
            <p>{{ problem.message }}</p>
            <div v-if="problem.lift" class="flex flex-wrap gap-2">
              <button
                v-if="!confirmingLift"
                type="button"
                :class="['press', BTN.filled]"
                @click="confirmingLift = true"
              >
                {{ problem.lift.label }}
              </button>
              <template v-else>
                <p class="w-full">
                  {{
                    __(
                      'Your user permission limited to your own employee record will be removed. Continue?',
                    )
                  }}
                </p>
                <button
                  type="button"
                  :class="['press', BTN.filled]"
                  :disabled="lifting"
                  @click="liftLimit"
                >
                  <span
                    v-if="lifting"
                    class="lucide-loader-circle size-5 animate-spin"
                    aria-hidden="true"
                  />
                  {{ __('Yes, remove the limit') }}
                </button>
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="confirmingLift = false"
                >
                  {{ __('Cancel', null, 'Equipo') }}
                </button>
              </template>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" :class="['press', BTN.tonal]" @click="load">
                <span class="lucide-refresh-cw size-5" aria-hidden="true" />
                {{ __('Refresh', null, 'Equipo') }}
              </button>
              <button
                v-if="problem.request"
                type="button"
                :class="['press', BTN.tonal]"
                @click="openAsistencia(problem.request)"
              >
                <span class="lucide-calendar-days size-5" aria-hidden="true" />
                {{ __('Open in Asistencia') }}
              </button>
            </div>
          </div>

          <!-- What waits for an answer: the request it was opened for, or a
               site without the staff module. -->
          <section
            v-if="!person.hr || current"
            class="flex flex-col gap-2 px-4"
            :aria-label="__('Next step', null, 'Compras')"
            data-testid="equipo-hero"
          >
            <template v-if="!person.hr">
              <p class="break-words text-base text-ink-gray-8">
                {{ person.hr_reason }}
              </p>
              <p v-if="asked" class="text-base text-ink-gray-7">{{ asked }}</p>
            </template>
            <template v-else-if="current">
              <h2
                class="title-face text-2xl font-semibold leading-tight text-ink-gray-9"
              >
                {{ __('Vacation request: {0}', [current.label]) }}
              </h2>
              <p class="flex flex-wrap gap-x-3 text-base text-ink-gray-7">
                <span class="num tabular-nums">{{
                  __('{0} days', [current.days])
                }}</span>
                <span v-if="current.state_label">{{
                  current.state_label
                }}</span>
                <span v-if="current.next">{{ current.next }}</span>
              </p>
              <p
                v-if="current.reason"
                class="break-words text-base text-ink-gray-8"
              >
                {{ current.reason }}
              </p>
              <p v-if="vacationLine" class="text-base text-ink-gray-8">
                {{ vacationLine }}
              </p>
            </template>
            <PasosPersona
              v-if="nextSteps.length"
              class="pt-2"
              :steps="nextSteps"
              :busy="deciding"
            />
            <div
              v-if="rejecting && current"
              class="space-y-2 rounded-6 bg-surface-gray-1 p-3"
              data-testid="equipo-reject"
            >
              <Field
                v-model="note"
                type="textarea"
                :label="__('Why it is not approved (they will see it)')"
              />
              <div class="flex flex-wrap gap-2">
                <button
                  type="button"
                  :class="['press', BTN.danger]"
                  :disabled="!note.trim() || !!deciding"
                  @click="decide('reject')"
                >
                  <span
                    :class="[
                      deciding === 'reject'
                        ? 'lucide-loader-circle animate-spin'
                        : 'lucide-x',
                      'size-5',
                    ]"
                    aria-hidden="true"
                  />
                  {{ __('Reject request') }}
                </button>
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="rejecting = false"
                >
                  {{ __('Cancel', null, 'Equipo') }}
                </button>
              </div>
            </div>
          </section>

          <!-- Someone who left: how long they were here, and the access that
               may still be open. -->
          <p
            v-if="stayLine"
            class="title-face px-4 text-2xl font-semibold leading-tight text-ink-gray-9"
            data-testid="equipo-estancia"
          >
            {{ stayLine }}
          </p>
          <SemanaPersona
            v-else-if="week"
            :week="week"
            :can-assign="canAssign"
            :busy="weekBusy"
            data-testid="equipo-semana"
            @move="moveWeek"
            @assign="openShift"
          />
          <!-- Its place is held while it reads: nothing under it jumps. -->
          <div
            v-else-if="weekBusy"
            class="mx-4 h-64 rounded-7 bg-surface-gray-1"
            aria-hidden="true"
          />

          <KpiGrid v-if="tiles.length" class="px-4" data-testid="equipo-cifras">
            <KpiTile
              v-for="tile in tiles"
              :key="tile.key"
              :label="tile.label"
              :value="tile.value"
              :hint="tile.hint"
              :to="tile.to"
              :data-cifra="tile.key"
            />
          </KpiGrid>

          <PersonaTrabajo
            v-if="work"
            :work="work"
            :start="week?.period?.start || ''"
          />

          <!-- What their vacation still lacks: the leave type, days carried,
               the law's row. The balance is a figure above. -->
          <ListGroup
            v-if="person.hr && vacationRows.length"
            class="mx-4"
            data-testid="equipo-vacaciones"
          >
            <div
              v-for="row in vacationRows"
              :key="row.key"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
            >
              <span
                :class="[row.icon, 'size-5 flex-none text-ink-gray-7']"
                aria-hidden="true"
              />
              <span
                class="min-w-0 flex-1 break-words text-base text-ink-gray-9"
                >{{ row.text }}</span
              >
              <StatusChip
                v-if="row.chip"
                :label="row.chip.label"
                :tone="row.chip.tone"
              />
            </div>
          </ListGroup>

          <DatosList
            v-if="kit.record.value"
            :fields="kit.record.value.fields || []"
            :hide="HIDDEN_DATA"
            :boot="shellBoot"
          >
            <template v-if="canEdit" #action>
              <button
                type="button"
                class="press flex size-11 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8"
                :aria-label="__('Edit their data', null, 'Equipo')"
                :title="__('Edit their data', null, 'Equipo')"
                data-testid="equipo-editar"
                @click="openEdit"
              >
                <span class="lucide-pencil size-5" aria-hidden="true" />
              </button>
            </template>
          </DatosList>

          <!-- «Errores»: for the owner or the encargado. -->
          <ErroresSection
            v-if="person.errores && person.user"
            :errores="person.errores"
            :user="person.user"
            :name="shownName"
            @update="(e) => patch({ errores: e })"
          />
        </div>

        <aside class="flex min-w-0 flex-col gap-5 pt-5 lg:pt-4">
          <div class="flex flex-col gap-3 px-4">
            <PersonaAjustes
              :person="person"
              :employee="props.employee"
              :who="shownName"
              @patch="patch"
              @changed="load"
            />
            <PasosPersona
              v-if="person.hr && !current && nextSteps.length"
              :steps="nextSteps"
              :busy="deciding"
            />
          </div>
          <ListGroup
            v-if="person.hr && person.requests?.length"
            tag="ul"
            class="mx-4"
            :aria-label="__('Vacation requests')"
            data-testid="equipo-solicitudes"
          >
            <li v-for="r in person.requests" :key="r.name">
              <ListRow
                icon="lucide-calendar-days"
                :title="r.label"
                :subtitle="requestLine(r)"
                :selected="current?.name === r.name"
                @click="selectRequest(r.name)"
              />
            </li>
          </ListGroup>
          <!-- Shell SPEC §6 DD2: Actividad of their Employee record and the «⋯» sheets. -->
          <RecordPendientes
            class="px-4"
            reference-type="Employee"
            :reference-name="props.employee"
            :reference-label="shownName"
            :return-label="shownName"
          />
          <RecordKit :kit="kit" :title="shownName" :cadena="false" files />
        </aside>
      </div>
    </div>
    <SeatStepSheet v-if="seatStep" :step="seatStep" />
    <EditSheet
      v-if="editOpened && canEdit"
      v-model:open="editOpen"
      :title="__('Data of {0}', [shownName], 'Equipo')"
      :record="kit.record.value"
      :edit-fields="employeeProfile.editFields"
      :more-fields="employeeProfile.moreFields"
      :field-labels="employeeProfile.fieldLabels"
      @saved="onEdited"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  AppBar,
  EmptyState,
  Field,
  KpiGrid,
  KpiTile,
  ListGroup,
  ListRow,
  StatusChip,
} from '@/components/ui'
import DatosList from '@/components/documentos/DatosList.vue'
import PasosPersona from '@/components/equipo/PasosPersona.vue'
import PersonaAjustes from '@/components/equipo/PersonaAjustes.vue'
import SemanaPersona from '@/components/equipo/SemanaPersona.vue'
import RecordIsland from '@/components/documentos/RecordIsland.vue'
import RecordPendientes from '@/components/pendientes/RecordPendientes.vue'
import RecordKit from '@/components/documentos/compras/RecordKit.vue'
import { useRecordKit } from '@/components/documentos/compras/recordKit'
import { recordActionsFor } from '@/documentos/acciones'
import employeeProfile from '@/documentos/profiles/employee'
import { BTN } from '@/documentos/tools'
import { hoursWords, WEEK, WORK } from '@/components/equipo/semana'
import {
  AUSENCIAS,
  PAGO_FIELDS,
  PERSON,
  balanceLine,
  dayLabel,
  decisions,
  equipoApi,
  equipoBoot,
  knownPerson,
  lazySeatStep,
  lftLabel,
  lftTheme,
  liftAction,
  loadEquipoBoot,
  loadSheet,
  nextRequest,
  openAccessAfterLeaving,
  periodQuery,
  personRoute,
  problemOf,
  rememberPerson,
  requestId,
} from '@/composables/useEquipo'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { shellBoot } from '@/composables/muelleShell'
import { formatMoney } from '@/utils/display'
import { cuentaAllowed } from '@/utils/shellRoutes'

// Mi cuenta's quote sheet, on the first alta the plan's cap refuses.
const SeatStepSheet = defineAsyncComponent(
  () => import('@/components/cuenta/SeatStepSheet.vue'),
)
// «Errores» mounts only for the owner or the encargado.
const ErroresSection = defineAsyncComponent(
  () => import('@/components/equipo/ErroresSection.vue'),
)
// The goals and the week's work arrive after the page (get_work).
const PersonaTrabajo = defineAsyncComponent(
  () => import('@/components/equipo/PersonaTrabajo.vue'),
)
const EditSheet = defineAsyncComponent(
  () => import('@/components/documentos/EditSheet.vue'),
)

// The law row's Badge themes, as StatusChip tones.
const TONE = {
  green: 'success',
  blue: 'info',
  orange: 'warning',
  amber: 'warning',
  red: 'danger',
  gray: 'neutral',
}

const props = defineProps({ employee: { type: String, required: true } })
const route = useRoute()
const router = useRouter()
const caps = computed(() => equipoBoot.value?.capabilities || {})
const person = ref(null)
// The list row they were opened from: the bar names them at the tap.
const seed = ref(null)
const shown = computed(() => person.value || seed.value)
const week = ref(null)
const weekBusy = ref(false)
const work = ref(null)
const editOpened = ref(false)
const editOpen = ref(false)
const failure = ref(null)
const problem = ref(null)
const notice = ref('')
const asked = ref('')
const current = ref(null)
const revision = ref(null)
const deciding = ref('')
const rejecting = ref(false)
const note = ref('')
const confirmingLift = ref(false)
const lifting = ref(false)
// A full plan in «Completar alta»: the owner adds one user in place.
const {
  step: seatStep,
  offer: seatOffer,
  dispose: disposeSeatStep,
} = lazySeatStep({
  allowed: () => cuentaAllowed(shellBoot.value),
  navigate: (to) => router.push(to),
})
onBeforeUnmount(disposeSeatStep)
// One key per decision the worker makes; a retry of the same click reuses it.
let decisionKey = null

const employee = computed(() => props.employee)
const vacation = computed(() => person.value?.vacation || null)
const vacationLine = computed(() => balanceLine(vacation.value))
// «Menos de un año de antigüedad», «1 año…», «3 años…»: never «0 años».
const serviceLine = computed(() => {
  if (vacation.value?.year === undefined || person.value?.employment === 'Left')
    return ''
  const years = Number(vacation.value.year) || 0
  if (years < 1) return __('Less than a year of service')
  if (years === 1) return __('1 year of service')
  return __('{0} years of service', [years])
})
const canAssign = computed(() => person.value?.asistencia?.can_assign !== false)
// An account nobody named yet reads «Sin nombre», never its login.
const shownName = computed(
  () => shown.value?.full_name || __('No name', null, 'Equipo'),
)
// The engine's «⋯» tools, Conexiones and Actividad of their Employee record.
const kit = useRecordKit('Employee', {
  name: () => props.employee,
  title: () => (person.value ? shownName.value : ''),
  changed: () => load(),
})

// The employee record's state in the owner's words, never the stored status.
function employmentLabel(status) {
  if (status === 'Suspended') return __('Suspended', null, 'Equipo')
  if (status === 'Left') return __('No longer works here', null, 'Equipo')
  return __('Inactive', null, 'Equipo')
}
const chip = computed(() => {
  const p = shown.value || {}
  if (openAccessAfterLeaving(p))
    return {
      label: __('Left, and can still sign in', null, 'Equipo'),
      tone: 'danger',
    }
  if (p.user && !p.enabled)
    return { label: __('No access', null, 'Equipo'), tone: 'warning' }
  if (p.employment && p.employment !== 'Active')
    return { label: employmentLabel(p.employment), tone: 'warning' }
  return p.puesto ? { label: p.puesto, tone: 'neutral' } : null
})
// The job title and the company, each on its own line (never «A · B» cut short).
const kindLines = computed(() => {
  const p = shown.value || {}
  return [p.designation, p.company].filter(Boolean)
})

// ── the figures: each is a door to the page that explains it
const tiles = computed(() => {
  const out = []
  const { pay, hours, period } = week.value || {}
  const list = route.fullPath
  if (pay) {
    const money = (value) => formatMoney(value, pay.currency)
    const owed = Number(pay.le_falta) || 0
    const paid = Number(pay.pagado) || 0
    const row = owed > 0 || !paid
    const known = pay.le_falta !== null || paid > 0
    if (known)
      out.push({
        key: 'pago',
        label: row
          ? __('Left to pay', null, 'Equipo')
          : __('Paid', null, 'Equipo'),
        value: money(row ? Math.max(owed, 0) : paid),
        hint:
          row && paid
            ? __('{0} already given', [money(paid)], 'Equipo')
            : pay.bonus
              ? __('{0} of it bonus', [money(pay.bonus)], 'Equipo')
              : '',
        to: {
          name: 'EquipoPrenomina',
          query: { ...periodQuery(pay.period.kind, pay.period.start), list },
        },
      })
  }
  // Who does not use the clock has a schedule, never «0 h» of it.
  if (hours && !hours.worked && !hours.clocks && hours.planned)
    out.push({
      key: 'horas',
      label: __('Scheduled hours', null, 'Equipo'),
      value: hoursWords(hours.planned),
    })
  else if (hours && (hours.worked || hours.planned))
    out.push({
      key: 'horas',
      label: __('Hours', null, 'Equipo'),
      value: hoursWords(hours.worked),
      hint: hours.late
        ? hours.late === 1
          ? __('1 late day', null, 'Equipo')
          : __('{0} late days', [hours.late], 'Equipo')
        : hours.planned
          ? __('of {0}', [hoursWords(hours.planned)], 'Equipo')
          : '',
    })
  if (work.value?.score !== null && work.value?.score !== undefined)
    out.push({
      key: 'metas',
      label: __('Goals', null, 'Equipo'),
      value: `${work.value.score} %`,
      to: {
        name: 'EquipoMetas',
        query: { ...periodQuery('week', period?.start), list },
      },
    })
  if (person.value?.hr && vacation.value)
    out.push({
      key: 'vacaciones',
      label: __('Vacation days', null, 'Equipo'),
      value: String(Number(vacation.value.balance?.days) || 0),
      hint: vacation.value.balance
        ? __('until {0}', [dayLabel(vacation.value.balance.to_date)], 'Equipo')
        : vacation.value.next_anniversary
          ? __(
              '{0} more on {1}',
              [
                vacation.value.next_days,
                dayLabel(vacation.value.next_anniversary),
              ],
              'Equipo',
            )
          : '',
      to: caps.value.configure
        ? {
            name: 'EquipoVacaciones',
            query: { employee: employee.value, list },
          }
        : null,
    })
  return out
})
const stayLine = computed(() => {
  const p = person.value
  if (p?.employment !== 'Left') return ''
  if (p.joined && p.relieved)
    return __(
      'Worked here from {0} to {1}',
      [dayLabel(p.joined), dayLabel(p.relieved)],
      'Equipo',
    )
  return p.relieved
    ? __('Worked here until {0}', [dayLabel(p.relieved)], 'Equipo')
    : __('No longer works here', null, 'Equipo')
})

// ── the steps: the decision (filled), then access and the law's days
const nextSteps = computed(() => {
  const p = person.value
  if (!p) return []
  const out = []
  if (!p.hr) {
    out.push({
      key: 'ask-hr',
      label: __('Ask to turn it on'),
      icon: 'lucide-send',
      filled: true,
      run: askHr,
    })
    out.push({
      key: 'access',
      label: __('Continue with people and puestos'),
      icon: 'lucide-key',
      run: openPersonSheet,
    })
    return out
  }
  const choices = current.value ? decisions(current.value) : []
  if (choices.includes('approve'))
    out.push({
      key: 'approve',
      label: __('Approve', null, 'Equipo'),
      icon: 'lucide-check',
      filled: true,
      run: () => decide('approve'),
    })
  if (choices.includes('reject'))
    out.push({
      key: 'reject',
      label: __('Reject', null, 'Equipo'),
      icon: 'lucide-x',
      run: () => (rejecting.value = true),
    })
  if (vacation.value?.row?.status === 'ready' && caps.value.configure)
    out.push({
      key: 'statutory',
      label: __('Assign statutory days'),
      icon: 'lucide-calendar-plus',
      filled: !out.length,
      run: () =>
        router.push({
          name: 'EquipoVacaciones',
          query: { employee: employee.value, list: route.fullPath },
        }),
    })
  out.push({
    key: 'access',
    label: __('Access and puesto'),
    icon: 'lucide-key',
    run: openPersonSheet,
  })
  return out
})

const vacationRows = computed(() => {
  const v = vacation.value
  if (!v) return []
  return [
    // The balance is the hero's line; here only what it is missing.
    !v.leave_type && {
      key: 'leave-type',
      icon: 'lucide-calendar-days',
      text: __(
        'Choose which leave type counts as vacation in Statutory vacations.',
      ),
    },
    v.balance?.carried && {
      key: 'carried',
      icon: 'lucide-history',
      text: __('{0} days carried from last year, until {1}', [
        v.balance.carried,
        dayLabel(v.balance.carried_until),
      ]),
    },
    // «First year» is the figure's own line.
    v.row?.message &&
      v.row.status !== 'first_year' && {
        key: 'law',
        icon: 'lucide-file-text',
        text: v.row.message,
        chip: {
          label: lftLabel(v.row.status),
          tone: TONE[lftTheme(v.row.status)],
        },
      },
  ].filter(Boolean)
})
function requestLine(r) {
  return [__('{0} days', [r.days]), r.state_label].filter(Boolean).join(' · ')
}

// ── «Datos»: what the generic record showed, edited here
const HIDDEN_DATA = [
  'status',
  'company',
  'designation',
  'employee_name',
  'first_name',
  'middle_name',
  'last_name',
  'user_id',
  'image',
  ...PAGO_FIELDS,
]
const canEdit = computed(() => !!kit.record.value?.actions?.edit?.allowed)
function openEdit() {
  editOpened.value = true
  editOpen.value = true
}
async function onEdited() {
  await Promise.all([kit.load(), load()])
}
/** Part of the person as the server sent it back. */
function patch(part) {
  person.value = { ...person.value, ...part }
  rememberPerson(props.employee, person.value)
}

const boltGroups = computed(() =>
  recordActionsFor({ steps: nextSteps.value, tools: kit.tools.value }),
)
function onBolt({ key }) {
  if (key.startsWith('paso:')) nextSteps.value[Number(key.slice(5))]?.run()
  else kit.onTool(key)
}

const listPath = computed(() => {
  const list = typeof route.query.list === 'string' ? route.query.list : ''
  // From Equipo, or from Documentos › Empleados with its filters.
  return /^\/(equipo|documentos)(\/|\?|$)/.test(list) ? list : '/equipo'
})

let asking = 0
async function load() {
  const ticket = ++asking
  const { employee } = props
  failure.value = null
  try {
    const found = await equipoApi(PERSON, { employee })
    if (ticket !== asking) return
    person.value = found
    rememberPerson(employee, found)
    await loadRequest()
  } catch (error) {
    if (ticket === asking) failure.value = problemOf(error)
  }
}

/** The week first (it leads the page), then how they are doing in it. */
let weekAsked = 0
async function loadWeek(start = '') {
  const ticket = ++weekAsked
  const { employee } = props
  if (caps.value.hr === false) return
  weekBusy.value = true
  let answer = null
  try {
    answer = await equipoApi(WEEK, { employee, ...(start && { start }) })
  } catch {
    // Someone who may not read the record's week, or an older server: the
    // page goes on without it.
  }
  if (ticket !== weekAsked) return
  weekBusy.value = false
  if (answer?.days?.length) week.value = { ...answer, readAt: Date.now() }
  loadWork(ticket, answer?.period?.start || start)
}
async function loadWork(ticket, start) {
  if (!start) return
  try {
    const answer = await equipoApi(WORK, { employee: props.employee, start })
    if (ticket === weekAsked && Array.isArray(answer?.areas))
      work.value = answer
  } catch {
    // Without goals or workload on this site the block stays out.
  }
}
function moveWeek(start) {
  loadWeek(start)
}

// The open week keeps time: the line of now moves, and coming back to the tab
// after a while reads who came in or left.
const TICK_MS = 30 * 1000
const STALE_MS = 2 * 60 * 1000
let ticking = null
function tick() {
  if (document.visibilityState === 'hidden' || !week.value) return
  const now = new Date()
  const { today, period, readAt } = week.value
  if (today < period.start || today > period.end) return
  if (Date.now() - readAt > STALE_MS) loadWeek(period.start)
  else {
    const minute = now.getHours() * 60 + now.getMinutes()
    const drift = Math.abs(minute - week.value.minute)
    // The shop's clock rules: a device in another zone never moves the line.
    if (drift && drift < 5) week.value = { ...week.value, minute }
  }
}

async function loadRequest() {
  current.value = null
  const name =
    typeof route.query.request === 'string' ? route.query.request : ''
  if (!name || !person.value?.hr) return
  const answer = await equipoApi(`${AUSENCIAS}.get_request`, { name })
  // The URL is the truth: a later pick or person already left this one.
  if (route.query.request !== name) return
  if (answer?.ok) {
    current.value = answer.request
    revision.value = answer.revision
  } else if (answer) {
    problem.value = { message: answer.message, request: name }
  }
}

function selectRequest(name) {
  router.replace({ query: { ...route.query, request: name } })
}

async function decide(decision) {
  if (!current.value) return
  deciding.value = decision
  problem.value = null
  decisionKey ??= requestId()
  try {
    const answer = await equipoApi(`${AUSENCIAS}.decide`, {
      name: current.value.name,
      decision,
      key: decisionKey,
      revision: revision.value,
      note: decision === 'reject' ? note.value.trim() : '',
    })
    if (!answer?.ok) {
      problem.value = {
        message: answer?.message,
        request: current.value.name,
        lift: liftAction(answer),
      }
      if (answer?.request) current.value = answer.request
      return
    }
    decisionKey = null
    rejecting.value = false
    note.value = ''
    await afterDecision(answer.message)
  } catch (error) {
    problem.value = {
      message: problemOf(error).detail,
      request: current.value?.name,
    }
  } finally {
    deciding.value = ''
  }
}

async function liftLimit() {
  lifting.value = true
  try {
    const answer = await equipoApi('lift_own_limit', {
      employee: problem.value.lift.employee,
    })
    problem.value = null
    confirmingLift.value = false
    notice.value = answer.message
    await loadRequest()
  } catch (error) {
    problem.value = { message: problemOf(error).detail }
  } finally {
    lifting.value = false
  }
}

/** Back to the queue's next request, or the queue itself when it is empty. */
async function afterDecision(message) {
  const decided = current.value.name
  let queue
  try {
    queue =
      (await equipoApi('list_people', { segment: 'por-revisar' })).rows || []
  } catch {
    queue = []
  }
  const next = nextRequest(queue, decided)
  if (next) {
    notice.value = message
    router.replace(
      personRoute(next.employee, { request: next.name, list: listPath.value }),
    )
    return
  }
  router.push({
    path: '/equipo',
    query: { segment: 'por-revisar', notice: message },
  })
}

async function openPersonSheet() {
  try {
    const sheet = await loadSheet()
    sheet.openPerson({
      user: person.value?.user,
      employee: props.employee,
      seatStep: seatOffer,
      onChange: load,
      onClose: load,
    })
  } catch (error) {
    problem.value = { message: problemOf(error).detail }
  }
}
async function openShift(date) {
  try {
    const sheet = await loadSheet()
    sheet.openShift({ employee: props.employee, date, onDone: load })
  } catch (error) {
    problem.value = { message: problemOf(error).detail }
  }
}
async function askHr() {
  try {
    asked.value = (await equipoApi('ask_hr_module')).message
  } catch (error) {
    asked.value = problemOf(error).detail
  }
}
function openAsistencia(request) {
  window.location.href = `/app/asistencia?v=ausencias&request=${encodeURIComponent(request)}`
}
function onBack(event) {
  event?.preventDefault?.()
  goBack()
}
function goBack() {
  router.push(listPath.value)
}

/** What the tab knows of them paints at once; the reads follow together. */
function open() {
  const known = knownPerson(props.employee)
  // A whole page seen before, or the list row's name.
  person.value = known && 'hr' in known ? known : null
  seed.value = known
  week.value = null
  work.value = null
  load()
  loadWeek()
}
watch(
  () => [props.employee, route.query.request],
  ([emp], [before]) => (emp !== before ? open() : loadRequest()),
)
onMounted(async () => {
  seed.value = knownPerson(props.employee)
  await loadEquipoBoot()
  open()
  ticking = setInterval(tick, TICK_MS)
  document.addEventListener('visibilitychange', tick)
})
onBeforeUnmount(() => {
  clearInterval(ticking)
  document.removeEventListener('visibilitychange', tick)
})
</script>
