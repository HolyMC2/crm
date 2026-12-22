<template>
  <!-- How they are doing this week: each goal with how far it is, then what
       they contributed next to the rest of the team. -->
  <section
    v-if="work.goals.length || work.areas.length"
    class="px-4"
    :aria-label="__('How they are doing', null, 'Equipo')"
    data-testid="equipo-trabajo"
  >
    <ListGroup>
      <div
        v-for="goal in work.goals"
        :key="goal.goal"
        class="px-4 py-3"
        :data-meta="goal.goal"
      >
        <div class="flex items-baseline justify-between gap-3">
          <span class="min-w-0 break-words text-base text-ink-gray-9">{{
            goal.label
          }}</span>
          <span class="num flex-none text-md font-medium text-ink-gray-9"
            >{{ goal.value_text
            }}<span
              class="ml-1 font-normal text-[var(--muelle-on-surface-variant)]"
              >{{ __('of {0}', [goal.target_text], 'Equipo') }}</span
            ></span
          >
        </div>
        <div
          class="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-gray-4"
          role="progressbar"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="percent(goal)"
          :aria-label="goal.label"
        >
          <span
            class="block h-full rounded-full"
            :class="goal.reached ? 'bg-surface-green-5' : 'bg-surface-gray-7'"
            :style="{ width: `${percent(goal)}%` }"
          />
        </div>
      </div>
      <RouterLink
        v-if="work.areas.length"
        :to="{ name: 'EquipoCarga', query: { periodo: 'week', dia: start } }"
        class="state-layer flex flex-col gap-2 px-4 py-3"
        data-testid="equipo-areas"
      >
        <span class="flex items-center justify-between gap-3">
          <span class="min-w-0 break-words text-base text-ink-gray-9">{{
            work.reason
          }}</span>
          <StatusChip
            v-if="verdictTone(work.verdict) !== 'neutral'"
            :label="verdictLabel(work.verdict)"
            :tone="verdictTone(work.verdict)"
          />
        </span>
        <span class="flex flex-wrap gap-1.5">
          <span
            v-for="area in work.areas"
            :key="area.key"
            class="inline-flex min-h-7 items-center gap-1.5 rounded-4 px-2.5 text-sm"
            :class="levelClass(area.level)"
            >{{ area.label }}
            <span class="num font-medium">{{
              area.detail || area.value
            }}</span></span
          >
        </span>
      </RouterLink>
    </ListGroup>
  </section>
</template>
<script setup>
import { RouterLink } from 'vue-router'
import { ListGroup, StatusChip } from '@/components/ui'
import { levelClass, verdictLabel, verdictTone } from './carga'

defineProps({
  // get_work's answer
  work: { type: Object, required: true },
  // the week's first day, for the door to Carga
  start: { type: String, default: '' },
})
const percent = (goal) =>
  Math.round(Math.min(Math.max(Number(goal.progress) || 0, 0), 1) * 100)
</script>
