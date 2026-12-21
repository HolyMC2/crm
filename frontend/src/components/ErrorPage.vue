<template>
  <div
    class="grid h-full place-items-center px-4 py-20 text-center text-lg text-ink-gray-5"
  >
    <div class="flex flex-col justify-between items-center gap-3">
      <span
        class="lucide-x-octagon h-12 w-12 text-ink-red-7"
        aria-hidden="true"
      />
      <div class="text-3xl-semibold">{{ errorTitle }}</div>
      <!-- eslint-disable-next-line vue/no-v-html -->
      <div v-html="sanitizeHTML(errorMessage)" />
      <Button
        v-if="canReport()"
        variant="subtle"
        class="mt-2 min-h-11"
        :label="__('Report problem')"
        data-testid="error-report"
        @click="reportProblem"
      />
    </div>
  </div>
</template>

<script setup>
import { Button } from 'frappe-ui'
import { sanitizeHTML } from '@/utils'

const props = defineProps({
  errorTitle: { type: String, required: true },
  errorMessage: { type: String, required: true },
})

const canReport = () =>
  typeof window !== 'undefined' &&
  typeof window.docoSupport?.openReport === 'function'

function reportProblem() {
  const plainMessage = String(props.errorMessage || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const description = [props.errorTitle, plainMessage]
    .filter(Boolean)
    .join(': ')
  window.docoSupport?.openReport?.({ description })
}
</script>
