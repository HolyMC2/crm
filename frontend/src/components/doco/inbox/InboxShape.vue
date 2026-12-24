<!-- The Bandeja while its code loads: the queue where it will be (the whole
     phone, the desktop's first column) and its list's shape, so the page that
     arrives fills it instead of replacing a loader. -->
<template>
  <div
    class="flex min-h-0 w-full flex-1 overflow-hidden"
    role="status"
    aria-busy="true"
    data-inbox-shape
  >
    <span class="sr-only">{{ __('Loading...') }}</span>
    <div
      class="flex flex-col overflow-hidden"
      :class="
        isMobile
          ? 'w-full flex-1'
          : 'w-[360px] flex-none border-r border-outline-gray-1'
      "
      aria-hidden="true"
    >
      <!-- the desktop queue's tools: the search, its buttons, one line of chips -->
      <div v-if="!isMobile" class="flex-none px-3 pb-1.5 pt-2.5">
        <div class="flex h-10 items-center gap-2">
          <span class="skel h-10 flex-1 rounded-full" />
          <span class="skel size-10 rounded-full" />
        </div>
        <div class="flex h-11 items-center gap-2">
          <span class="skel h-8 w-20 rounded-4" />
          <span class="skel h-8 w-24 rounded-4" />
        </div>
      </div>
      <QueueSkeleton class="px-2 pt-0.5" />
    </div>
  </div>
</template>

<script setup>
import { isMobile } from '@/composables/breakpoint'
import QueueSkeleton from './QueueSkeleton.vue'
</script>
