<template>
  <section
    aria-labelledby="hoy-onboarding-title"
    class="mb-4 rounded-7 border border-outline-gray-1 bg-surface-gray-1 px-4 py-4 sm:px-5"
    data-testid="hoy-onboarding-hero"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h2
        id="hoy-onboarding-title"
        class="flex items-center gap-2 text-base font-semibold text-ink-gray-9"
      >
        <span
          class="lucide-sparkles size-5 shrink-0 text-[var(--muelle-accent)]"
          aria-hidden="true"
        />
        {{ __('First steps', null, CTX) }}
      </h2>
      <span
        class="text-sm font-medium tabular-nums text-ink-gray-6"
        data-testid="onboarding-hero-progress"
      >
        {{ progressLabel }}
      </span>
    </div>

    <div
      class="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-surface-gray-3"
      role="progressbar"
      :aria-valuenow="hero.done"
      :aria-valuemin="0"
      :aria-valuemax="hero.total"
      :aria-label="progressLabel"
      data-testid="onboarding-hero-bar"
    >
      <div
        class="h-full rounded-full bg-[var(--muelle-accent)] transition-[width] duration-300 motion-reduce:transition-none"
        :style="{ width: `${hero.percent}%` }"
      />
    </div>

    <div
      v-if="hero.nextStep"
      class="mt-3.5 flex flex-wrap items-center justify-between gap-3 rounded-6 border border-outline-gray-1 bg-surface-base px-3.5 py-3"
    >
      <div class="min-w-0 flex-1 basis-52">
        <p class="text-sm font-medium text-ink-gray-6">
          {{ __('Next recommended step', null, CTX) }}
        </p>
        <p
          class="mt-0.5 text-base font-semibold text-ink-gray-9 [text-wrap:balance]"
          data-testid="onboarding-hero-step-title"
        >
          {{ hero.nextStep.title }}
        </p>
        <p v-if="hero.nextStep.detail" class="mt-0.5 text-sm text-ink-gray-6">
          {{ hero.nextStep.detail }}
        </p>
      </div>

      <Button
        v-if="hero.nextStep.hoja"
        :variant="primary ? 'solid' : 'subtle'"
        class="min-h-11 shrink-0 max-sm:w-full"
        :label="__('Open step', null, CTX)"
        data-testid="onboarding-hero-cta"
        @click="emit('hoja', hero.nextStep.hoja)"
      />
      <RouterLink
        v-else-if="hero.nextStep.to"
        :to="hero.nextStep.to"
        :class="ctaLinkClass"
        data-testid="onboarding-hero-cta"
      >
        {{ __('Open step', null, CTX) }}
        <span class="lucide-arrow-right size-4" aria-hidden="true" />
      </RouterLink>
      <a
        v-else-if="hero.nextStep.href"
        :href="hero.nextStep.href"
        :class="ctaLinkClass"
        data-testid="onboarding-hero-cta"
      >
        {{ __('Open step', null, CTX) }}
        <span class="lucide-arrow-right size-4" aria-hidden="true" />
      </a>
    </div>

    <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
      <button
        type="button"
        class="press inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-7 hover:text-ink-gray-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
        data-testid="onboarding-hero-all"
        @click="emit('all')"
      >
        {{ __('View all steps', null, CTX) }}
      </button>
      <RouterLink
        to="/empezar"
        class="press inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-7 hover:text-ink-gray-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
        data-testid="onboarding-hero-quick-setup"
      >
        {{ __('Quick setup', null, CTX) }}
        <span class="lucide-arrow-right size-4" aria-hidden="true" />
      </RouterLink>
    </div>
  </section>
</template>
<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Button } from 'frappe-ui'

const props = defineProps({
  hero: { type: Object, required: true },
  primary: { type: Boolean, default: true },
})
const emit = defineEmits(['hoja', 'all'])

const CTX = 'Primeros pasos'
const progressLabel = computed(() =>
  __('{0} of {1} setup steps done', [props.hero.done, props.hero.total], CTX),
)
const ctaLinkClass = computed(() =>
  props.primary
    ? 'press inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-6 bg-[var(--muelle-accent)] px-4 text-sm font-medium text-[var(--muelle-accent-ink)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link max-sm:w-full'
    : 'press inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-6 bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link max-sm:w-full',
)
</script>
