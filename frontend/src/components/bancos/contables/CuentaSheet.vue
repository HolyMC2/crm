<template>
  <!-- The chart of accounts to choose from: type any part of a name or a
       number, in any order. -->
  <BottomSheet
    v-model:open="open"
    flush
    :title="__('Account', null, 'Contabilidad')"
  >
    <template #header>
      <Field
        v-model="query"
        type="search"
        :label="__('Name or number', null, 'Contabilidad')"
        data-autofocus
        data-testid="cuenta-buscar"
      />
    </template>
    <EmptyState
      v-if="!found.length"
      state="empty"
      :title="__('No account matches', null, 'Contabilidad')"
    />
    <ul v-else class="divide-y divide-outline-gray-1">
      <li v-for="account in found" :key="account.value">
        <ListRow
          :title="account.display || account.label"
          :strong="account.is_group"
          :selected="account.value === selected"
          :data-cuenta="account.value"
          @click="pick(account)"
        />
      </li>
    </ul>
  </BottomSheet>
</template>

<script setup>
import { computed, ref } from 'vue'
import { BottomSheet, EmptyState, Field, ListRow } from '@/components/ui'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

const props = defineProps({
  accounts: { type: Array, default: () => [] },
  selected: { type: String, default: '' },
})
const emit = defineEmits(['pick'])
const open = defineModel('open', { type: Boolean, default: false })
const query = ref('')

const found = computed(() =>
  props.accounts.filter((account) =>
    matchTokens(query.value, account.display, account.label),
  ),
)
function pick(account) {
  open.value = false
  query.value = ''
  emit('pick', account.value)
}
</script>
