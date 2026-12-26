<template>
  <!-- Structured multi-part preview for Owner Bot Power Compiler approval cards:
       calm tonal pills on 360–412px phone screens and desktop, ≥44px touch targets,
       zero raw code, and direct links to /crm/negocio/campos & /crm/disparadores. -->
  <section
    class="power-preview mt-2 space-y-2.5"
    :aria-label="__('Power configuration preview', null, 'Power compiler')"
    data-testid="power-compiler-preview"
  >
    <ul class="space-y-2" data-testid="power-items">
      <li
        v-for="item in preview.items"
        :key="item.id"
        class="rounded-6 border border-outline-gray-1 bg-surface-gray-1 p-2.5"
        :data-testid="`power-item-${item.kind}`"
      >
        <div class="flex flex-wrap items-center gap-1.5">
          <span
            class="inline-flex items-center gap-1 rounded-full bg-[var(--muelle-secondary-container)] px-2.5 py-0.5 text-xs font-medium text-[var(--muelle-on-secondary-container)]"
            :data-testid="`power-badge-${item.kind}`"
          >
            <span
              :class="[BADGE_ICONS[item.kind], 'size-3.5 flex-none']"
              aria-hidden="true"
            />
            {{ badgeLabel(item.kind) }}
          </span>
          <span
            v-if="item.meta"
            class="min-w-0 break-words text-xs text-ink-gray-6"
          >
            {{ item.meta }}
          </span>
        </div>

        <p
          class="mt-1.5 break-words text-sm font-semibold leading-snug text-ink-gray-9"
          data-testid="power-item-title"
        >
          {{ item.title }}
        </p>

        <div
          v-if="item.kind === 'campo' && item.placement"
          class="mt-1.5 flex flex-wrap gap-1.5"
        >
          <span
            class="inline-flex items-center rounded-full bg-surface-gray-2 px-2.5 py-0.5 text-xs text-ink-gray-7"
            data-testid="power-field-placement"
          >
            {{ item.placement }}
          </span>
        </div>

        <dl
          v-if="item.kind === 'regla' && (item.cuando || item.si || item.haz)"
          class="power-rule-grid mt-2 grid gap-x-2 gap-y-1 text-xs"
          data-testid="power-rule-summary"
        >
          <template v-if="item.cuando">
            <dt class="font-medium text-ink-gray-6">
              {{ __('When', null, 'Power compiler') }}
            </dt>
            <dd class="min-w-0 break-words text-ink-gray-9">
              {{ item.cuando }}
            </dd>
          </template>
          <template v-if="item.si">
            <dt class="font-medium text-ink-gray-6">
              {{ __('If', null, 'Power compiler') }}
            </dt>
            <dd class="min-w-0 break-words text-ink-gray-9">{{ item.si }}</dd>
          </template>
          <template v-if="item.haz">
            <dt class="font-medium text-ink-gray-6">
              {{ __('Do', null, 'Power compiler') }}
            </dt>
            <dd class="min-w-0 break-words text-ink-gray-9">{{ item.haz }}</dd>
          </template>
        </dl>

        <dl
          v-if="item.kind === 'boton' && (item.si || item.haz)"
          class="power-rule-grid mt-2 grid gap-x-2 gap-y-1 text-xs"
          data-testid="power-button-summary"
        >
          <template v-if="item.si">
            <dt class="font-medium text-ink-gray-6">
              {{ __('If', null, 'Power compiler') }}
            </dt>
            <dd class="min-w-0 break-words text-ink-gray-9">{{ item.si }}</dd>
          </template>
          <template v-if="item.haz">
            <dt class="font-medium text-ink-gray-6">
              {{ __('Do', null, 'Power compiler') }}
            </dt>
            <dd class="min-w-0 break-words text-ink-gray-9">{{ item.haz }}</dd>
          </template>
        </dl>

        <div
          v-if="item.dryRunChip || item.safetyNote"
          class="mt-2 flex flex-wrap items-center gap-1.5"
        >
          <span
            v-if="item.dryRunChip"
            class="num inline-flex items-center gap-1 rounded-full bg-surface-gray-2 px-2.5 py-0.5 text-xs font-medium text-ink-gray-8"
            data-testid="power-dry-run-chip"
          >
            <span
              class="lucide-activity size-3.5 flex-none text-ink-gray-6"
              aria-hidden="true"
            />
            {{ item.dryRunChip }}
          </span>
          <span
            v-if="item.safetyNote"
            class="inline-flex items-center gap-1 rounded-full bg-surface-gray-2 px-2.5 py-0.5 text-xs text-ink-gray-7"
            data-testid="power-safety-note"
          >
            <span
              class="lucide-shield-check size-3.5 flex-none text-ink-gray-6"
              aria-hidden="true"
            />
            {{ item.safetyNote }}
          </span>
        </div>
      </li>
    </ul>

    <nav
      v-if="preview.deepLinks.length"
      class="flex flex-wrap gap-2 pt-0.5"
      :aria-label="__('Open in Muelle', null, 'Power compiler')"
      data-testid="power-deep-links"
    >
      <a
        v-for="link in preview.deepLinks"
        :key="link.to"
        :href="link.href"
        class="press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface-gray-2 px-3.5 text-xs font-medium text-ink-gray-9"
        data-testid="power-deep-link"
        :data-to="link.to"
        @click.prevent="openLink(link)"
      >
        <span
          :class="[
            link.to.includes('/campos')
              ? 'lucide-sliders-horizontal'
              : 'lucide-zap',
            'size-3.5 flex-none text-ink-gray-7',
          ]"
          aria-hidden="true"
        />
        <span>{{ linkLabel(link) }}</span>
        <span
          class="lucide-arrow-up-right size-3.5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
      </a>
    </nav>
  </section>
</template>
<script setup>
defineProps({
  preview: { type: Object, required: true },
})
const emit = defineEmits(['open-link'])

const BADGE_ICONS = {
  campo: 'lucide-sliders-horizontal',
  regla: 'lucide-zap',
  boton: 'lucide-mouse-pointer-click',
}

function badgeLabel(kind) {
  if (kind === 'campo') return __('Custom field', null, 'Power compiler')
  if (kind === 'regla') return __('Rule', null, 'Power compiler')
  return __('Quick button', null, 'Power compiler')
}

function linkLabel(link) {
  if (link.to.includes('/campos'))
    return __('Custom fields', null, 'Power compiler')
  if (link.to.includes('/disparadores'))
    return __('Triggers', null, 'Power compiler')
  return link.label
}

function openLink(link) {
  emit('open-link', link)
}
</script>
<style scoped>
.power-preview {
  container-type: inline-size;
}
.power-rule-grid {
  grid-template-columns: auto minmax(0, 1fr);
}
</style>
