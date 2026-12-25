<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
    <!-- Phone: one app bar with up to the list, the task as its title, the
         state chip in #summary, and pencil + «⋯» in #actions; «Marcar hecho»
         docks in the shell's command bar via Fab dock="extended". -->
    <AppBar
      v-if="phone"
      :back="backTarget"
      :back-label="backLabel"
      :context="__('Pendientes')"
      :title="title || __('Pendiente')"
    >
      <template
        v-if="detail?.canAct && detail?.row?.status === 'Open'"
        #actions
      >
        <button
          type="button"
          class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-8"
          :aria-label="__('Edit pendiente')"
          :title="__('Edit pendiente')"
          :disabled="detail?.busy"
          data-testid="pendiente-edit"
          @click="detail?.edit()"
        >
          <span class="lucide-pencil size-6" aria-hidden="true" />
        </button>
        <Dropdown :options="detail?.moreOptions || []" align="end">
          <button
            type="button"
            class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-8"
            :aria-label="__('More actions')"
            :title="__('More actions')"
            :disabled="detail?.busy"
            data-testid="pendiente-more"
          >
            <span class="lucide-ellipsis size-6" aria-hidden="true" />
          </button>
        </Dropdown>
      </template>
      <template v-if="detail?.row" #summary>
        <div
          class="flex flex-wrap items-center gap-2 text-xs"
          data-testid="pendiente-summary"
        >
          <span
            class="rounded-full px-2 py-0.5 font-medium"
            :class="detail.statusClass"
            >{{ detail.statusText }}</span
          >
          <span
            v-if="detail.row.doctype === 'CRM Task'"
            class="rounded-full bg-surface-gray-2 px-2 py-0.5 text-ink-gray-7"
            >{{ sourceLabel(detail.row) }}</span
          >
          <span
            v-if="detail.row.priority === 'High'"
            class="rounded-full bg-surface-amber-1 px-2 py-0.5 text-ink-amber-9"
            >{{ priorityLabel(detail.row.priority) }}</span
          >
        </div>
      </template>
    </AppBar>
    <div
      class="mx-auto w-full max-w-3xl px-4 pb-8 pt-2 sm:px-6 sm:pb-10 sm:pt-6"
    >
      <RouterLink
        v-if="!phone"
        :to="backTarget"
        class="inline-flex min-h-11 items-center gap-1 rounded-6 text-sm text-ink-gray-6 hover:text-ink-gray-9 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
      >
        <LucideArrowLeft class="h-4 w-4" />{{ backLabel }}
      </RouterLink>
      <PendienteDetail
        ref="detail"
        :doctype="doctype || ''"
        :name="name"
        :docked="true"
        @loaded="(row) => (title = row.description)"
        @changed="(row) => (title = row.description)"
        @redirect="
          (target) => router.replace(pendienteRoute(target, route.query))
        "
      >
        <template #leave>
          <Button :label="backLabel" @click="router.push(backTarget)" />
        </template>
      </PendienteDetail>
    </div>
  </div>
</template>
<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, Dropdown } from 'frappe-ui'
import { AppBar } from '@/components/ui'
import { isMobile as phone } from '@/composables/breakpoint'
import PendienteDetail from '@/components/pendientes/PendienteDetail.vue'
import { safeIntendedRoute } from '@/utils/shellRoutes'
import {
  pendienteRoute,
  priorityLabel,
  sourceFromSlug,
  sourceLabel,
} from '@/composables/usePendientes'
import LucideArrowLeft from '~icons/lucide/arrow-left'

const props = defineProps({
  source: { type: String, required: true },
  name: { type: String, required: true },
})
const route = useRoute(),
  router = useRouter()
const detail = ref(null)
const title = ref('')
const doctype = computed(() => sourceFromSlug(props.source))
// Opened from another shell page (Hoy) with the return protocol: back goes there.
const returnTo = computed(() => {
  const value = route.query.return_to
  return typeof value === 'string' && value.startsWith('/crm/')
    ? safeIntendedRoute(value, '')
    : ''
})
const backTarget = computed(() =>
  returnTo.value
    ? returnTo.value.replace(/^\/crm/, '')
    : {
        name: 'Pendientes',
        query: Object.fromEntries(
          new URLSearchParams(String(route.query.list || '')),
        ),
      },
)
const backLabel = computed(() =>
  returnTo.value
    ? __('Back to {0}', [
        String(route.query.return_label || 'Hoy').slice(0, 40),
      ])
    : __('Back to Pendientes'),
)
</script>
