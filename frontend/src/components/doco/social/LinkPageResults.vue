<!--
  LinkPageResults — what the page of links brought in the period: visits, taps of
  each link, who wrote and the paid orders of the store. One line per page the
  person may read, its links under it; nothing while no page was ever opened.
-->
<template>
  <ListGroup v-if="rows.length" tag="ul" data-testid="link-results">
    <li v-for="row in rows" :key="row.page">
      <button
        type="button"
        class="state-layer flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left"
        :aria-expanded="String(open === row.page)"
        :data-testid="`link-results-${row.page}`"
        @click="open = open === row.page ? '' : row.page"
      >
        <span
          class="lucide-link size-5 flex-none text-ink-gray-7"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">
          <span class="block truncate text-base text-ink-gray-9">{{
            rows.length > 1
              ? __('Página de enlaces, {0}', [row.label])
              : __('Página de enlaces')
          }}</span>
          <span
            class="num block text-sm text-[var(--muelle-on-surface-variant)]"
            >{{ sums(row) }}</span
          >
        </span>
        <span
          class="lucide-chevron-down size-4 flex-none text-ink-gray-6 transition-transform"
          :class="open === row.page ? 'rotate-180' : ''"
          aria-hidden="true"
        />
      </button>
      <ExpandTransition>
        <ul v-if="open === row.page" class="space-y-2 px-4 pb-4 pt-1">
          <li v-for="link in row.links" :key="link.label">
            <div class="flex items-baseline justify-between gap-3 text-sm">
              <span class="min-w-0 truncate text-ink-gray-8">{{
                link.label
              }}</span>
              <span class="num flex-none text-ink-gray-9">{{
                countText(link.taps)
              }}</span>
            </div>
            <div class="mt-1 h-1.5 rounded-full bg-surface-gray-3">
              <div
                class="h-full rounded-full bg-[var(--muelle-accent)]"
                :style="{ width: `${(100 * link.taps) / row.most}%` }"
              />
            </div>
          </li>
          <li v-if="!row.links.length" class="text-sm text-ink-gray-7">
            {{ __('Nadie tocó un enlace en este periodo.') }}
          </li>
        </ul>
      </ExpandTransition>
    </li>
  </ListGroup>
</template>

<script setup>
import { ref, watch } from 'vue'
import { ExpandTransition, ListGroup } from '@/components/ui'
import { linkNumbers } from '@/composables/linkPage'
import { countText } from '@/composables/socialResults'

const props = defineProps({
  // The board's own question: { shop, start, end }.
  query: { type: Object, required: true },
})

const rows = ref([])
const open = ref('')
let ticket = 0

const LINES = {
  visits: (n) => (n === 1 ? __('1 visita') : __('{0} visitas', [countText(n)])),
  taps: (n) => (n === 1 ? __('1 toque') : __('{0} toques', [countText(n)])),
  wrote: (n) =>
    n === 1 ? __('1 escribió') : __('{0} escribieron', [countText(n)]),
  orders: (n) => (n === 1 ? __('1 pedido') : __('{0} pedidos', [countText(n)])),
}
/** «340 visitas, 120 toques, 12 escribieron»: a zero is said only of visits and taps. */
const sums = (row) =>
  Object.entries(LINES)
    .filter(([key]) => row[key] || key === 'visits' || key === 'taps')
    .map(([key, words]) => words(row[key]))
    .join(', ')

watch(
  () => props.query,
  async (query) => {
    if (!query.start || !query.end) return
    const mine = ++ticket
    try {
      const answer = await linkNumbers(query)
      if (mine !== ticket) return
      rows.value = (Array.isArray(answer) ? answer : [])
        .filter((row) => row.on || row.visits || row.taps)
        .map((row) => ({
          ...row,
          most: Math.max(...row.links.map((link) => link.taps), 1),
        }))
    } catch {
      // The board above says when the results cannot be read; this block just leaves.
      if (mine === ticket) rows.value = []
    }
  },
  { immediate: true, deep: true },
)
</script>
