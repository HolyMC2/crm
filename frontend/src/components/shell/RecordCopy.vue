<template>
  <!-- A record page's saved copy (utils/recordPrefetch.js) shows at once while
       its fresh read runs; the page makes it inert meanwhile, and this says
       why. What the worker may do waits for the server. -->
  <Teleport to="body">
    <p
      v-if="copy"
      role="status"
      class="pointer-events-none fixed inset-x-0 top-16 z-50 mx-auto w-fit max-w-sm rounded-full bg-surface-gray-7 px-3 py-1.5 text-center text-sm text-ink-base shadow"
      data-testid="record-copy"
    >
      <span
        class="mr-1.5 inline-block size-2 animate-pulse rounded-full bg-surface-base align-middle"
        aria-hidden="true"
      />{{
        money
          ? __('Saved copy, updating… Amounts may change.')
          : __('Saved copy, updating…')
      }}
    </p>
  </Teleport>
</template>
<script setup>
defineProps({
  // True while the saved copy is on screen.
  copy: { type: Boolean, default: false },
  // The record shows money: its amounts are not final yet.
  money: { type: Boolean, default: false },
})
</script>
