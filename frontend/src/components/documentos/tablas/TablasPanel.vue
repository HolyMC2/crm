<template>
  <!-- Every table a record carries, for the types without a page of their own:
       a set of names as chips, anything else as rows. A long one shows its
       first rows and the rest on a tap. -->
  <section
    v-for="table in shown"
    :key="table.fieldname"
    class="px-4"
    :aria-label="table.label"
    :data-tabla="table.fieldname"
  >
    <div class="flex items-baseline gap-2 pb-2">
      <h2 class="text-base font-semibold text-ink-gray-9">{{ table.label }}</h2>
      <span class="num text-sm text-ink-gray-6">{{ table.count }}</span>
    </div>
    <div v-if="table.words" class="flex flex-wrap gap-1.5">
      <UiTag
        v-for="row in table.rows"
        :key="row.key"
        :as="row.to ? RouterLink : 'span'"
        :to="row.to || undefined"
        class="inline-flex min-h-8 items-center rounded-4 bg-surface-gray-2 px-3 text-base text-ink-gray-8"
        :class="row.to ? 'press' : ''"
        >{{ row.title }}</UiTag
      >
    </div>
    <ListGroup v-else tag="ul">
      <li v-for="row in table.rows" :key="row.key">
        <ListRow
          :title="row.title"
          :subtitle="row.detail"
          :subtitle-lines="2"
          :meta="row.meta"
          :to="row.to"
        />
      </li>
    </ListGroup>
    <button
      v-if="table.more"
      type="button"
      class="min-h-11 text-base-medium text-ink-gray-8"
      @click="open[table.fieldname] = true"
    >
      Ver {{ table.more }} más
    </button>
  </section>
</template>
<script setup>
import { computed, reactive } from 'vue'
import { RouterLink } from 'vue-router'
import { ListGroup, ListRow } from '@/components/ui'
import UiTag from '@/components/ui/UiTag'
import { shellBoot } from '@/composables/muelleShell'
import { documentRoute } from '@/documentos/registry'
import { isWordList, tableRows } from './tablas'

const ROWS = 6
const WORDS = 16
const props = defineProps({
  tables: { type: Array, default: () => [] },
  currency: { type: String, default: '' },
})
const open = reactive({})
const shown = computed(() =>
  props.tables.map((table) => {
    const words = isWordList(table)
    const all = tableRows(table, { currency: props.currency })
    const rows = open[table.fieldname]
      ? all
      : all.slice(0, words ? WORDS : ROWS)
    return {
      ...table,
      words,
      rows: rows.map((row) => ({
        ...row,
        to: row.link
          ? documentRoute(row.link.doctype, row.link.name, {
              boot: shellBoot.value,
            })
          : null,
      })),
      more: all.length - rows.length,
    }
  }),
)
</script>
