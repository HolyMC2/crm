<!--
  Mensajes por revisar — standalone /whatsapp-queue route wrapping ReviewQueue
  with its title, pending count and way back (when opened from Pendientes ›
  Por aprobar or Hoy). Inside Bandeja › Por aprobar, Inbox.vue mounts
  ReviewQueue bare without this toolbar.
-->
<template>
  <div class="flex min-h-0 w-full flex-1 flex-col bg-surface-gray-2">
    <!-- toolbar (a phone has the title in the shell bar and the count on the
         chip; it keeps only the way back when it was opened from elsewhere) -->
    <div
      v-if="!isMobile || back"
      class="flex min-h-13 flex-none flex-wrap items-center justify-between gap-2 border-b border-outline-gray-1 bg-surface-base px-5 py-1.5"
      data-review-toolbar
    >
      <div class="flex min-w-0 items-center gap-2">
        <button
          v-if="back"
          type="button"
          class="press flex min-h-11 items-center gap-1 rounded-6 pr-2 text-sm text-ink-gray-7 sm:min-h-8"
          @click="goBack"
        >
          <LucideArrowLeft class="h-4 w-4" />
          {{ __('Back to {0}', [back.label]) }}
        </button>
        <span
          v-if="!isMobile"
          class="truncate text-base font-bold text-ink-gray-9"
          >{{ __('Messages to review') }}</span
        >
        <StatusChip
          v-if="pendingCount && !isMobile"
          tone="warning"
          :label="
            pendingCount === 1
              ? __('1 pending')
              : __('{0} pending', [pendingCount])
          "
        />
      </div>
    </div>

    <ReviewQueue @decided="acted = true" />
  </div>
</template>

<script setup>
import ReviewQueue from '@/components/Inbox/ReviewQueue.vue'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { completeTo, goTo, ownerReturn } from '@/composables/useAprobaciones'
import { countsNow } from '@/components/doco/reviewSends'
import { StatusChip } from '@/components/ui'
import { isMobile } from '@/composables/breakpoint'
import LucideArrowLeft from '~icons/lucide/arrow-left'

const route = useRoute()
const router = useRouter()
// Opened from Pendientes «Por aprobar» (or Hoy): the way back, validated.
const back = computed(() => ownerReturn(route.query))
// Something was sent or declined here: the way back says so.
const acted = ref(false)
const pendingCount = computed(() => countsNow().pendiente)

function goBack() {
  if (!back.value) return
  goTo(
    router,
    acted.value
      ? completeTo(back.value.to, 'WhatsApp Send Review', 'Pendiente')
      : back.value.to,
  )
}
</script>
