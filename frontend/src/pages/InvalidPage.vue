<template>
  <!-- A link to nowhere: one tap back to where this worker works; the bar's
       «Buscar o ir a…» is the other way out. -->
  <EmptyState
    state="empty"
    :title="__('We could not find this page')"
    data-testid="invalid-page"
  >
    <Button
      v-if="landing"
      variant="solid"
      class="min-h-11"
      :label="__('Go to {0}', [landing.label])"
      @click="router.push(landing.to)"
    />
  </EmptyState>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import EmptyState from '@/components/ui/EmptyState.vue'
import {
  firstModuleRoute,
  loadShell,
  shellBoot,
} from '@/composables/muelleShell'

const router = useRouter()
const landing = computed(() => firstModuleRoute(shellBoot.value))
onMounted(() => loadShell().catch(() => null))
</script>
