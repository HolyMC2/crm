<template>
  <!-- A póliza as the path of the money: what it leaves on one side, where it
       goes on the other, each with its party and its document one tap away.
       The largest line leads; with several, a bar gives its share. -->
  <section class="poliza flex flex-col gap-3 px-4" data-testid="poliza-panel">
    <p
      v-if="path.concept"
      class="whitespace-pre-line break-words text-base text-ink-gray-8"
      data-testid="poliza-concepto"
    >
      {{ path.concept }}
    </p>
    <div class="poliza-lados grid items-start gap-2">
      <template v-for="(side, i) in sides" :key="side.key">
        <span
          v-if="i"
          class="poliza-flecha lucide-arrow-down mx-auto size-5 text-ink-gray-6"
          aria-hidden="true"
        />
        <ListGroup tag="ul" :aria-label="side.label" :data-lado="side.key">
          <li class="flex items-baseline justify-between gap-3 px-4 py-2">
            <span class="text-sm text-[var(--muelle-on-surface-variant)]">{{
              side.label
            }}</span>
            <span
              v-if="side.rows.length > 1"
              class="num text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ money(side.total) }}</span
            >
          </li>
          <li v-for="row in side.shown" :key="row.key" class="px-4 py-3">
            <div class="flex items-baseline justify-between gap-3">
              <component
                :is="row.to ? RouterLink : 'span'"
                :to="row.to || undefined"
                class="min-w-0 break-words text-md font-medium text-ink-gray-9"
                :class="
                  row.to
                    ? 'underline decoration-outline-gray-3 underline-offset-4'
                    : ''
                "
                >{{ row.party || row.account }}</component
              >
              <span class="num flex-none text-md font-medium text-ink-gray-9">{{
                money(row.amount)
              }}</span>
            </div>
            <p
              v-if="row.party || row.remark"
              class="break-words text-sm text-[var(--muelle-on-surface-variant)]"
            >
              {{
                [row.party && row.account, row.remark]
                  .filter(Boolean)
                  .join(', ')
              }}
            </p>
            <RouterLink
              v-if="row.document"
              :to="row.document"
              class="inline-flex min-h-8 items-center text-sm text-ink-gray-8 underline decoration-outline-gray-3 underline-offset-4"
              >{{ kindLabel(row.reference.doctype) }}
              {{ row.reference.name }}</RouterLink
            >
            <span
              v-if="side.rows.length > 1"
              class="mt-2 block h-1 overflow-hidden rounded-full bg-surface-gray-4"
              aria-hidden="true"
            >
              <span
                class="block h-full rounded-full bg-surface-gray-7"
                :style="{ width: `${Math.max(row.share * 100, 1)}%` }"
              />
            </span>
          </li>
          <li v-if="side.rows.length > side.shown.length">
            <button
              type="button"
              class="state-layer min-h-12 w-full px-4 text-left text-base text-ink-gray-8"
              @click="open[side.key] = true"
            >
              Ver {{ side.rows.length - side.shown.length }} más
            </button>
          </li>
        </ListGroup>
      </template>
    </div>
    <p v-if="!path.balanced" role="alert" class="text-base text-ink-red-7">
      No cuadra: hay {{ money(Math.abs(path.to.total - path.from.total)) }} de
      diferencia entre cargos y abonos.
    </p>
  </section>
</template>
<script setup>
import { computed, reactive } from 'vue'
import { RouterLink } from 'vue-router'
import { ListGroup } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { formatMoney, kindLabel } from '@/utils/display'
import { tenantCurrency } from '@/utils/tenantFormat'
import { moneyPath } from './poliza'

// A payroll or an opening entry can carry hundreds of lines.
const SHOWN = 6
const props = defineProps({
  record: { type: Object, required: true },
  doctype: { type: String, default: '' },
  name: { type: String, default: '' },
})
const path = computed(() => moneyPath(props.record.doc))
const open = reactive({ from: false, to: false })
// The lines' cargo and abono are kept in the company's currency.
const money = (value) =>
  formatMoney(value, props.record.header?.currency || tenantCurrency())

function linked(row) {
  const boot = shellBoot.value
  return {
    ...row,
    to: row.party ? documentRoute(row.partyType, row.party, { boot }) : null,
    document: row.reference
      ? documentRoute(row.reference.doctype, row.reference.name, { boot })
      : null,
  }
}
const sides = computed(() =>
  [
    { key: 'from', label: 'Sale de (abono)', ...path.value.from },
    { key: 'to', label: 'Va a (cargo)', ...path.value.to },
  ].map((side) => ({
    ...side,
    shown: (open[side.key] ? side.rows : side.rows.slice(0, SHOWN)).map(linked),
  })),
)
</script>
<style scoped>
/* Side by side where the pane has room; scoped so the global sheet stays in budget. */
.poliza {
  container-type: inline-size;
}
@container (min-width: 36rem) {
  .poliza-lados {
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  }
  .poliza-flecha {
    margin-top: 3.25rem;
    transform: rotate(-90deg);
  }
}
</style>
