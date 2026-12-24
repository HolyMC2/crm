<template>
  <!-- frappe-ui's list footer, which only speaks English: how many a page, how
       many of all, and the button for more. -->
  <Footer v-model="count" :options="options">
    <template #right>
      <div class="flex items-center gap-3 text-base text-ink-gray-5">
        <Button
          v-if="options.rowCount < options.totalCount"
          :label="__('Load More')"
          @click="emit('loadMore')"
        />
        <span class="tabular-nums">{{
          __('{0} of {1}', [options.rowCount || 0, options.totalCount || 0])
        }}</span>
      </div>
    </template>
  </Footer>
</template>
<script setup>
import { Button } from 'frappe-ui'
import { ListFooter as Footer } from 'frappe-ui/experimental'

defineProps({
  /** { rowCount, totalCount } */
  options: { type: Object, required: true },
})
const emit = defineEmits(['loadMore'])
const count = defineModel({ type: Number })
</script>
