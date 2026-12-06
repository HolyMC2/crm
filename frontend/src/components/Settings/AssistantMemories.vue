<!--
  Every memory the assistant keeps (doco memorias_api): what the business told it about a
  supplier, customer, product or contact, or about the business. Chips filter by the kind
  of record and the search by record or words; each row edits and deletes in place, as on
  the record's own page. Shown only on sites with doco.
-->
<template>
  <section
    v-if="available"
    class="flex flex-col gap-2 px-2 py-3"
    data-testid="assistant-memories"
  >
    <div class="text-p-base-medium text-ink-gray-7">{{ __('Memories') }}</div>
    <FilterChips v-model="chip" :chips="chips" :label="__('Memories')" />
    <Field
      v-model="texto"
      type="search"
      :label="__('Search memories')"
      data-testid="memorias-buscar"
    />
    <ErrorMessage v-if="memorias.state.error" :message="memorias.state.error" />
    <ListGroup v-if="memorias.state.rows.length" tag="ul">
      <MemoriaRow
        v-for="row in memorias.state.rows"
        :key="row.name"
        :row="row"
        :currency="memorias.state.currency"
        :busy="memorias.state.forgetting === row.name"
        show-record
        @edit="memorias.openEdit"
        @forget="memorias.forget"
      />
    </ListGroup>
    <p
      v-else-if="memorias.state.loaded && !memorias.state.error"
      class="text-p-sm text-ink-gray-5"
    >
      {{ __('Nothing remembered yet.') }}
    </p>
    <div>
      <Button
        variant="ghost"
        :label="__('Add', null, 'Memoria')"
        icon-left="lucide-plus"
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
      @save="(draft) => memorias.save(draft, null)"
    />
  </section>
</template>

<script setup>
import MemoriaRow from '@/components/memoria/MemoriaRow.vue'
import MemoriaSheet from '@/components/memoria/MemoriaSheet.vue'
import { filterArgs, recordChips } from '@/components/memoria/memoria'
import { useMemorias } from '@/components/memoria/useMemorias'
import { Field, FilterChips, ListGroup } from '@/components/ui'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import { Button, ErrorMessage } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

// Ajustes opens over a shell module too, which never ran the router's capability load
loadCapabilities()
const available = computed(() => hasApp('doco'))
const chips = recordChips()
const chip = ref('')
const texto = ref('')
const memorias = useMemorias(() =>
  available.value ? filterArgs(chip.value, texto.value) : null,
)

let timer = 0
watch([chip, available], () => memorias.load(), { immediate: true })
// search as you type
watch(texto, () => {
  clearTimeout(timer)
  timer = setTimeout(() => memorias.load(), 250)
})
</script>
