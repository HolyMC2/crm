<template>
  <!-- What a tap did, in the place where the worker tapped: what was booked, how
       the account stands now, and its undo. -->
  <div
    role="status"
    class="flex items-start gap-2.5 py-3 sm:gap-3"
    data-por-explicar-recibo
    :data-por-explicar-hecho="item.title"
    :data-por-explicar-guardando="item.pending ? '' : undefined"
  >
    <!-- Still saving: the tap's result shows at once, its undo when it is saved. -->
    <span
      v-if="item.pending"
      class="lucide-loader-circle mt-0.5 size-5 flex-none animate-spin text-ink-gray-6 motion-reduce:animate-none"
      aria-hidden="true"
    />
    <span
      v-else
      class="lucide-check-circle-2 mt-0.5 size-5 flex-none text-ink-green-7"
      aria-hidden="true"
    />
    <div class="min-w-0 flex-1">
      <p
        class="break-words text-sm font-medium leading-snug text-ink-gray-9 sm:text-base"
      >
        {{ item.title }}
      </p>
      <p
        v-for="(line, i) in item.lines"
        :key="i"
        class="mt-0.5 break-words text-xs leading-snug text-ink-gray-6 sm:text-sm"
      >
        {{ line }}
      </p>
      <p v-if="item.problem" role="alert" class="mt-1 text-sm text-ink-red-7">
        {{ item.problem }}
      </p>
    </div>
    <span v-if="item.pending" class="sr-only">Guardando…</span>
    <!-- while it saves, its undo's place is kept: nothing moves when it arrives -->
    <Button
      v-if="item.pending || item.canUndo"
      class="min-h-11 flex-none"
      :class="item.pending ? 'invisible' : ''"
      variant="subtle"
      label="Deshacer"
      :loading="item.busy"
      :data-por-explicar-deshacer="item.pending ? undefined : ''"
      @click="emit('undo')"
    />
  </div>
</template>

<script setup>
import { Button } from 'frappe-ui'

defineProps({
  /** {title, lines[], canUndo, busy, problem, pending} */
  item: { type: Object, required: true },
})
const emit = defineEmits(['undo'])
</script>
