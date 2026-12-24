<template>
  <!-- The team's day: who is missing first, each person in the words of their
       own page. Their name opens that page; the button marks for them. -->
  <div class="space-y-3" data-testid="asistencia-equipo">
    <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
      <p
        class="title-face min-w-0 text-2xl font-semibold leading-tight text-ink-gray-9"
        data-titular
      >
        {{ headline(people, isToday) }}
      </p>
      <div class="-mr-2 ml-auto flex flex-none items-center">
        <button
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Previous day', null, 'Asistencia')"
          :title="__('Previous day', null, 'Asistencia')"
          data-testid="date-prev"
          @click="emit('move', -1)"
        >
          <span class="lucide-chevron-left size-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="press num min-h-11 whitespace-nowrap rounded-full px-2 text-base text-ink-gray-7"
          :aria-label="__('Choose a day', null, 'Asistencia')"
          data-testid="date-pick"
          @click="picking = true"
        >
          {{ dayName }}
        </button>
        <button
          type="button"
          class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
          :aria-label="__('Next day', null, 'Asistencia')"
          :title="__('Next day', null, 'Asistencia')"
          data-testid="date-next"
          @click="emit('move', 1)"
        >
          <span class="lucide-chevron-right size-5" aria-hidden="true" />
        </button>
      </div>
    </div>

    <FilterChips
      class="-mx-4"
      :model-value="view"
      :chips="viewChips"
      :label="__('Attendance', null, 'Asistencia')"
      :filters-count="branch ? 1 : 0"
      @update:model-value="(value) => (view = value || '')"
      @clear-filters="emit('branch', '')"
    >
      <template v-if="branches.length > 1" #filters>
        <Field
          :model-value="branch"
          type="select"
          :label="__('Branch', null, 'Asistencia')"
          :options="[
            { value: '', label: __('All branches', null, 'Asistencia') },
            ...branches.map((name) => ({ value: name, label: name })),
          ]"
          data-testid="asistencia-branch"
          @update:model-value="(value) => emit('branch', value)"
        />
      </template>
    </FilterChips>

    <EmptyState
      v-if="!people.length"
      :title="__('Nobody works here yet', null, 'Asistencia')"
      :message="__('Whoever you add in Equipo shows here.', null, 'Asistencia')"
      :action="__('Go to Equipo', null, 'Asistencia')"
      @action="emit('team')"
    />
    <EmptyState
      v-else-if="!shown.length"
      :title="__('Nobody here', null, 'Asistencia')"
      :action="view ? __('See everyone', null, 'Asistencia') : ''"
      @action="view = ''"
    />
    <ListGroup v-else tag="ul" data-testid="asistencia-roster">
      <li
        v-for="p in shown"
        :key="p.employee"
        class="flex items-center gap-1 pr-3"
        :data-employee="p.employee"
      >
        <ListRow
          class="min-w-0 flex-1"
          :avatar="phone ? undefined : p.employee_name"
          :title="p.employee_name"
          :to="{
            path: `/equipo/persona/${encodeURIComponent(p.employee)}`,
          }"
        >
          <template #subtitle>
            <span
              class="block whitespace-normal break-words"
              :class="INK[p.tone] || ''"
              data-donde
              >{{ p.words }}</span
            >
          </template>
        </ListRow>
        <Button
          v-if="canRegister && isToday"
          size="md"
          :variant="
            p.status === 'sin_entrada' || p.status === 'dentro'
              ? 'subtle'
              : 'ghost'
          "
          :label="
            p.next_log_type === 'OUT'
              ? __('Exit', null, 'Asistencia')
              : __('Entry', null, 'Asistencia')
          "
          :aria-label="
            p.next_log_type === 'OUT'
              ? __('Mark the exit of {0}', [p.employee_name], 'Asistencia')
              : __('Mark the entry of {0}', [p.employee_name], 'Asistencia')
          "
          class="min-h-11 flex-none"
          :data-testid="`punch-btn-${p.employee}`"
          @click="emit('punch', p)"
        />
      </li>
    </ListGroup>

    <BottomSheet
      v-model:open="picking"
      :title="__('Choose a day', null, 'Asistencia')"
    >
      <DateField
        :model-value="date"
        :label="__('Day', null, 'Asistencia')"
        required
        data-testid="asistencia-date"
        @update:model-value="choose"
      />
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
import {
  BottomSheet,
  Button,
  DateField,
  EmptyState,
  Field,
  FilterChips,
  ListGroup,
  ListRow,
} from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import { formatDate } from '@/utils/display'
import { matchTokens } from '@/vendor/muelle-shell/contracts'
import { VISTAS, chips, headline, ordered, person } from './equipoHoy'

const props = defineProps({
  rows: { type: Array, default: () => [] },
  date: { type: String, required: true },
  today: { type: String, required: true },
  search: { type: String, default: '' },
  branch: { type: String, default: '' },
  branches: { type: Array, default: () => [] },
  canRegister: { type: Boolean, default: false },
})
const emit = defineEmits(['move', 'day', 'branch', 'punch', 'team'])

const INK = {
  success: 'text-ink-green-8',
  warning: 'text-ink-amber-8',
}
const view = ref('')
const picking = ref(false)
const isToday = computed(() => props.date === props.today)
const people = computed(() =>
  ordered(props.rows.map((row) => person(row, props.today))),
)
const viewChips = computed(() => chips(people.value, view.value))
const shown = computed(() =>
  people.value.filter(
    (p) =>
      VISTAS[view.value](p) &&
      matchTokens(
        props.search,
        p.employee_name,
        p.branch,
        p.department,
        p.designation,
      ),
  ),
)
const dayName = computed(() =>
  isToday.value ? __('Today', null, 'Asistencia') : formatDate(props.date),
)
function choose(value) {
  if (!value) return
  picking.value = false
  emit('day', value)
}
</script>

<!-- a line for a proof; this lane is thrown away -->
