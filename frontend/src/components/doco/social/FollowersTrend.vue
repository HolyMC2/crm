<!--
  FollowersTrend — how each account's followers moved in the period: one small
  chart per network, each on its own scale, since a page of 20,000 and an account
  of 300 on one axis would flatten the second.
-->
<template>
  <div
    class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-2"
    data-testid="followers"
  >
    <figure
      v-for="s in drawn"
      :key="s.network"
      class="min-w-0 rounded-7 bg-surface-gray-1 px-4 py-3"
      :data-testid="`followers-${s.network}`"
    >
      <figcaption class="flex items-baseline justify-between gap-2">
        <span class="text-sm text-[var(--muelle-on-surface-variant)]">{{
          s.label
        }}</span>
        <span v-if="s.change !== null" class="num text-sm text-ink-gray-7">{{
          __('{0} en el periodo', [s.signed])
        }}</span>
      </figcaption>
      <p class="num text-4xl font-semibold leading-tight text-ink-gray-9">
        {{ countText(at(s) ? at(s).value : s.now) }}
        <span
          class="text-sm font-normal text-[var(--muelle-on-surface-variant)]"
          >{{ dayWords((at(s) || s.points[s.points.length - 1]).date) }}</span
        >
      </p>
      <div
        v-if="s.points.length > 1"
        class="relative mt-2 h-16 touch-pan-y rounded-4 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
        tabindex="0"
        role="img"
        :aria-label="s.summary"
        @pointermove="(e) => point(s, e)"
        @pointerdown="(e) => point(s, e)"
        @pointerleave="active = null"
        @blur="active = null"
        @keydown="(e) => step(s, e)"
      >
        <svg
          class="absolute inset-0 h-full w-full overflow-visible"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            :d="s.path"
            fill="none"
            stroke="var(--muelle-accent)"
            stroke-width="2"
            stroke-linejoin="round"
            stroke-linecap="round"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <template v-if="at(s)">
          <span
            class="pointer-events-none absolute inset-y-0 border-l border-outline-gray-3"
            :style="{ left: `${at(s).x}%` }"
          />
          <span
            class="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--muelle-surface-container-low)] bg-[var(--muelle-accent)]"
            :style="{ left: `${at(s).x}%`, top: `${at(s).y}%` }"
          />
        </template>
      </div>
      <div
        v-if="s.points.length > 1"
        class="mt-1 flex justify-between text-xs text-[var(--muelle-on-surface-variant)]"
        aria-hidden="true"
      >
        <span>{{ dayWords(s.points[0].date) }}</span>
        <span>{{ dayWords(s.points[s.points.length - 1].date) }}</span>
      </div>
      <table class="sr-only">
        <caption>
          {{
            s.label
          }}
        </caption>
        <tr v-for="p in s.points" :key="p.date">
          <th scope="row">{{ dayWords(p.date) }}</th>
          <td>{{ countText(p.value) }}</td>
        </tr>
      </table>
    </figure>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { countText, dayWords } from '@/composables/socialResults'

const props = defineProps({
  /** [{ network, points: [{ date, value }], now, change }] */
  series: { type: Array, default: () => [] },
})

const NAMES = { facebook: 'Facebook', instagram: 'Instagram', tiktok: 'TikTok' }
const day = (iso) => Date.parse(`${iso}T00:00:00Z`)

const drawn = computed(() =>
  props.series.map((s) => {
    const from = day(s.points[0].date)
    const span = day(s.points[s.points.length - 1].date) - from || 1
    const values = s.points.map((p) => p.value)
    const low = Math.min(...values)
    const high = Math.max(...values)
    // A day the snapshot missed keeps its width: the line crosses it.
    const points = s.points.map((p) => ({
      ...p,
      x: ((day(p.date) - from) / span) * 100,
      y: high === low ? 50 : 92 - ((p.value - low) / (high - low)) * 84,
    }))
    const label = NAMES[s.network] || s.network
    const signed =
      s.change === null
        ? ''
        : `${s.change > 0 ? '+' : s.change < 0 ? '−' : ''}${countText(Math.abs(s.change))}`
    return {
      ...s,
      points,
      label,
      signed,
      path: points
        .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(' '),
      summary: __('{0}: {1} seguidores, {2} en el periodo', [
        label,
        countText(s.now),
        signed || '0',
      ]),
    }
  }),
)

const active = ref(null)
const at = (s) =>
  active.value?.network === s.network ? s.points[active.value.i] : null

function point(s, event) {
  const box = event.currentTarget.getBoundingClientRect()
  const x = ((event.clientX - box.left) / (box.width || 1)) * 100
  let i = 0
  s.points.forEach((p, n) => {
    if (Math.abs(p.x - x) < Math.abs(s.points[i].x - x)) i = n
  })
  active.value = { network: s.network, i }
}

function step(s, event) {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (!by) return
  event.preventDefault()
  const last = s.points.length - 1
  const i =
    active.value?.network === s.network
      ? active.value.i
      : last + (by < 0 ? 1 : 0)
  active.value = { network: s.network, i: Math.max(0, Math.min(last, i + by)) }
}
</script>
