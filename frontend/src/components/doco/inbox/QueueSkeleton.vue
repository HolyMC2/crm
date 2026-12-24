<!-- The shape of the Bandeja's list while its first read runs: the groups'
     header rows and the conversations, each as tall as the real one. -->
<template>
  <div aria-hidden="true" data-cola-forma>
    <div v-for="i in groups" :key="'grupo' + i" class="mb-1.5">
      <div class="flex min-h-12 items-center gap-2 pl-[14px] pr-[11px]">
        <span class="skel h-3 rounded-4" :style="{ width: `${26 + i * 5}%` }" />
        <span class="skel ml-auto h-3 w-8 flex-none rounded-4" />
      </div>
      <div class="mx-1 mt-0.5 border-b border-outline-gray-1" />
    </div>
    <div
      v-for="i in 7"
      :key="'fila' + i"
      class="mb-1 flex items-start gap-3 p-[11px]"
    >
      <span class="skel mt-0.5 size-12 flex-none rounded-full" />
      <div class="min-w-0 flex-1">
        <div class="flex h-6 items-center gap-2">
          <span
            class="skel h-3 rounded-4"
            :style="{ width: `${45 + ((i * 13) % 30)}%` }"
          />
          <span class="skel ml-auto h-3 w-8 flex-none rounded-4" />
        </div>
        <div class="mt-0.5 flex h-5 items-center">
          <span
            class="skel h-3 rounded-4"
            :style="{ width: `${88 - ((i * 9) % 30)}%` }"
          />
        </div>
        <div class="mt-1 flex h-5 items-center">
          <span
            class="skel h-3 rounded-4"
            :style="{ width: `${30 + ((i * 7) % 20)}%` }"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
defineProps({
  /** Header rows over the conversations: Sin asignar, Limpiados, Archivados. */
  groups: { type: Number, default: 3 },
})
</script>
