<!--
  What the business told the assistant about this record (doco memorias_api): one tonal
  group of facts, each with who said it, when and its confirmed date; the pencil edits it
  in a sheet, the bin then «Borrar» deletes it in place, «Añadir» adds one. The assistant
  reads the same memories in every turn that touches the record. The page frames it with
  its own heading. Shown only on sites with doco.
-->
<template>
  <div
    v-if="available"
    class="flex flex-col gap-2"
    data-testid="record-memoria"
  >
    <ErrorMessage v-if="memorias.state.error" :message="memorias.state.error" />
    <ListGroup v-if="memorias.state.rows.length" tag="ul">
      <MemoriaRow
        v-for="row in memorias.state.rows"
        :key="row.name"
        :row="row"
        :currency="memorias.state.currency"
        :busy="memorias.state.forgetting === row.name"
        @edit="memorias.openEdit"
        @forget="memorias.forget"
      />
    </ListGroup>
    <p
      v-else-if="memorias.state.loaded && !memorias.state.error"
      class="text-sm text-[var(--muelle-on-surface-variant)]"
    >
      {{ __('Nothing remembered yet.') }}
    </p>
    <div>
      <Button
        variant="ghost"
        :label="__('Add', null, 'Memoria')"
        icon-left="lucide-plus"
        data-testid="memoria-anadir"
        @click="memorias.openAdd"
      />
    </div>
    <MemoriaSheet
      v-model:open="memorias.state.sheetOpen"
      :row="memorias.state.editing"
      :money="memorias.state.money"
      :currency="memorias.state.currency"
      :can-add-shop="memorias.state.canAddShop"
      :busy="memorias.state.saving"
      :error="memorias.state.sheetError"
      @save="(draft) => memorias.save(draft, { doctype, name })"
    />
  </div>
</template>

<script setup>
import { ListGroup } from '@/components/ui'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import { Button, ErrorMessage } from 'frappe-ui'
import { computed, watch } from 'vue'
import MemoriaRow from './MemoriaRow.vue'
import MemoriaSheet from './MemoriaSheet.vue'
import { RECORD_DOCTYPES } from './memoria'
import { useMemorias } from './useMemorias'

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
})

// a shell module (Contactos, Productos) opens without the router's capability load
loadCapabilities()
const available = computed(
  () =>
    hasApp('doco') && RECORD_DOCTYPES.includes(props.doctype) && !!props.name,
)
const memorias = useMemorias(() =>
  available.value ? { doctype: props.doctype, name: props.name } : null,
)
watch(
  () => [props.doctype, props.name, available.value],
  () => memorias.load(),
  { immediate: true },
)
</script>
