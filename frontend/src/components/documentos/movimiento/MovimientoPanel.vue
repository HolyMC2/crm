<template>
  <!-- What one ledger row did, in a sentence, and the documents behind it. -->
  <section
    v-if="view"
    class="flex flex-col gap-3 px-4"
    data-testid="movimiento-panel"
  >
    <div v-if="view.headline">
      <p
        class="title-face break-words text-2xl font-semibold leading-tight text-ink-gray-9"
        data-testid="movimiento-que"
      >
        {{ view.headline }}
      </p>
      <p v-if="view.note" class="break-words pt-1 text-base text-ink-gray-7">
        {{ view.note }}
      </p>
      <p v-if="view.warning" class="pt-1 text-base text-ink-amber-8">
        {{ view.warning }}
      </p>
    </div>
    <ListGroup v-if="rows.length" tag="ul">
      <li v-for="row in rows" :key="row.title + row.detail">
        <ListRow
          :icon="row.icon"
          :title="row.title"
          :subtitle="row.detail"
          :to="row.to"
        />
      </li>
    </ListGroup>
  </section>
</template>
<script setup>
import { computed } from 'vue'
import { ListGroup, ListRow } from '@/components/ui'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { tenantCurrency } from '@/utils/tenantFormat'
import { movementView } from './movimiento'

const props = defineProps({
  record: { type: Object, required: true },
  doctype: { type: String, default: '' },
  name: { type: String, default: '' },
})
const view = computed(() =>
  movementView(props.record, props.record.header?.currency || tenantCurrency()),
)
const rows = computed(() => {
  const boot = shellBoot.value
  return (view.value?.rows || []).map((row) => ({
    ...row,
    to: row.link
      ? documentRoute(row.link.doctype, row.link.name, { boot })
      : !boot?.modules || boot.modules[row.module]?.enabled
        ? row.to
        : null,
  }))
})
</script>
