<template>
  <!-- A link to nowhere: one tap back to where this worker works; the bar's
       «Buscar o ir a…» is the other way out. Without a boot the start page
       ('/', which the router sends to each worker's landing) is the way. -->
  <EmptyState
    state="empty"
    :title="__('We could not find this page')"
    data-testid="invalid-page"
  >
    <Button
      variant="solid"
      class="min-h-11"
      :label="landing ? __('Go to {0}', [landing.label]) : __('Go to start')"
      @click="router.push(landing?.to || '/')"
    />
  </EmptyState>
</template>

<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import EmptyState from '@/components/ui/EmptyState.vue'
import { firstModuleRoute, shellBoot } from '@/composables/muelleShell'

// The shell asks for the boot and opens this page once it answered (or
// failed): asking again from here would hide the page behind «Opening
// Muelle…» and mount it again, in a loop while the boot fails.
const router = useRouter()
const landing = computed(() => firstModuleRoute(shellBoot.value))
</script>
